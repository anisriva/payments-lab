import { randomUUID } from 'node:crypto';
import type { Prisma, PrismaClient } from '@/generated/prisma';
import type { PrismaTransaction } from '@/lib/common/dao';
import { ProjectPaymentConnectionDAO } from '@/lib/project/dao/payments/project-payment-connection-dao';
import { ProjectDAO } from '@/lib/platform/dao/projects/project-dao';
import { ProjectProviderEventDAO } from '@/lib/project/dao/payments/project-provider-event-dao';
import { createProvider, getCredentials, getManifest, isProviderKey } from '@/lib/common/payments/core/registry.server';
import { ProviderNotImplementedError } from '@/lib/common/payments/core/errors';
import { ProviderRulesService } from '@/lib/common/services/payments/provider-rules-service';
import { removeWebhook, runConnectionChecks, type ConnectionCheckResult, type ValidationReport } from '@/lib/common/payments/core/connection-checks';
import { isPublicBaseUrl, webhookUrlFor } from '@/lib/common/services/payments/payment-paths';
import { getPaymentEnvironment } from '@/config/payments/env';
import { ProjectCredentialStore } from './project-credential-store';
import type { PaginationInput } from '@/types/common/pagination';
import type { PaymentProvider, ProviderKey } from '@/lib/common/payments/core/contracts/provider';
import { ProjectNotFoundError } from '@/lib/platform/services/projects/errors';
import { PaymentConnectionDisabledError, PaymentConnectionNotFoundError } from './errors';

export class ProjectPaymentConnectionService {
  private connectionDAO: ProjectPaymentConnectionDAO;
  private projectDAO: ProjectDAO;
  private providerEventDAO: ProjectProviderEventDAO;
  private providerRulesService: ProviderRulesService;
  private credentialStore: ProjectCredentialStore;

  constructor(private readonly prisma: PrismaClient | PrismaTransaction) {
    this.connectionDAO = new ProjectPaymentConnectionDAO(prisma);
    this.projectDAO = new ProjectDAO(prisma);
    this.providerEventDAO = new ProjectProviderEventDAO(prisma);
    this.providerRulesService = new ProviderRulesService(prisma);
    this.credentialStore = new ProjectCredentialStore(prisma);
  }

  async listForProject(projectId: string, pagination?: PaginationInput) {
    const result = await this.connectionDAO.listByProject(projectId, { pagination });
    return {
      ...result,
      data: await Promise.all(result.data.map(async (c) => ({
        ...c,
        webhookUrl: webhookUrlFor({ kind: 'project', projectId }, c.provider),
        lastEvent: await this.providerEventDAO.findLatest(c.provider, c.id),
      }))),
    };
  }

  async getForProject(projectId: string, provider: string) {
    if (!isProviderKey(provider)) return null;
    return this.connectionDAO.findByProjectAndProvider(projectId, provider, getPaymentEnvironment());
  }

  async connect(input: { projectId: string; provider: string; credentials: Record<string, string> }) {
    const { projectId, provider, credentials } = input;

    const project = await this.projectDAO.findById(projectId);
    if (!project) throw new ProjectNotFoundError(projectId);
    if (!isProviderKey(provider)) throw new ProviderNotImplementedError(provider);
    const manifest = getManifest(provider);
    if (!manifest.audiences.includes('project')) throw new ProviderNotImplementedError(provider);

    // Credentials: parsed with the same schema as the form
    const cleaned = this.credentialStore.parseInput(provider, credentials);

    const existing = await this.connectionDAO.findByProjectAndProvider(projectId, provider, getPaymentEnvironment());
    const id = existing?.id ?? randomUUID();
    let runtime = await this.credentialStore.buildRuntime(provider, id, cleaned);

    const { report, webhook, providerSecret } = await this.runChecks({
      provider, projectId, receiverCountry: project.countryCode, environment: getPaymentEnvironment(),
      credentials: runtime, webhookRef: existing?.webhookRef,
    });
    if (providerSecret) runtime = this.credentialStore.withWebhookSecret(provider, runtime, providerSecret);

    if (!report.canSave) {
      return { saved: false, connection: null, report };
    }

    const connection = await this.connectionDAO.upsert({
      id,
      projectId,
      provider,
      environment: getPaymentEnvironment(),
      credentialsEnc: this.credentialStore.encrypt(id, runtime),
      displayHint: this.credentialStore.displayHint(provider, runtime),
      isEnabled: true,
      verifiedAt: new Date(),
    });

    await this.connectionDAO.update(id, checkResultFields(report, webhook));
    return { saved: true, connection, report };
  }

  async revalidate(projectId: string, connectionId: string) {
    const row = await this.connectionDAO.findWithCredentials(connectionId);
    if (!row || row.projectId !== projectId) throw new PaymentConnectionNotFoundError(connectionId);
    if (!row.isEnabled) throw new PaymentConnectionDisabledError(connectionId);

    const credentials = await this.credentialStore.read(row.provider, connectionId);
    const project = await this.projectDAO.findById(projectId);
    const { report, webhook, providerSecret } = await this.runChecks({
      provider: row.provider, projectId, receiverCountry: project?.countryCode, environment: row.environment,
      credentials, webhookRef: row.webhookRef,
    });

    await this.connectionDAO.update(connectionId, {
      ...checkResultFields(report, webhook),
      ...(providerSecret && {
        credentialsEnc: this.credentialStore.encrypt(
          connectionId, this.credentialStore.withWebhookSecret(row.provider, credentials, providerSecret),
        ),
      }),
    });
    return report;
  }

  /** The same checks for connect and revalidate, including who owns the webhook's signing secret. */
  private async runChecks(input: {
    provider: ProviderKey; projectId: string; receiverCountry?: string; environment: 'test' | 'live';
    credentials: Record<string, string>; webhookRef?: string | null;
  }) {
    const { provider, projectId, credentials } = input;
    // Some providers set the secret themselves, once, when the endpoint is created. Then an endpoint
    // whose secret we don't hold is useless and gets replaced.
    const secretSetByProvider = getCredentials(provider).providerSet.includes('webhookSecret');
    return runConnectionChecks(createProvider(provider, credentials, input.environment), {
      rules: await this.providerRulesService.getRule(provider, 'project'),
      receiverCountry: input.receiverCountry,
      webhook: {
        url: webhookUrlFor({ kind: 'project', projectId }, provider),
        secret: credentials.webhookSecret,
        secretMissing: secretSetByProvider && !credentials.webhookSecret,
        knownRef: secretSetByProvider ? input.webhookRef : undefined,
        isPublicBaseUrl: isPublicBaseUrl(),
      },
    });
  }

  async disconnect(projectId: string, connectionId: string) {
    const connection = await this.connectionDAO.findById(connectionId);
    if (!connection || connection.projectId !== projectId) throw new PaymentConnectionNotFoundError(connectionId);
    const updated = await this.connectionDAO.update(connectionId, { isEnabled: false });

    // Removal degrades gracefully: delete → disable → manual step (surfaced to the UI)
    if (connection.webhookRef) {
      try {
        const { adapter } = await this.getAdapter(connectionId, { requireEnabled: false });
        const creds = await this.credentialStore.read(connection.provider, connectionId);
        const url = webhookUrlFor({ kind: 'project', projectId }, connection.provider);
        const result = await removeWebhook(adapter, connection.webhookRef, { url, secret: creds.webhookSecret! });
        await this.connectionDAO.update(connectionId, {
          webhookActive: result.removed === 'manual' ? connection.webhookActive : false,
          webhookError: result.removed === 'manual' ? result.step?.title ?? 'Delete the webhook in the provider dashboard' : null,
        });
      } catch (e) {
        await this.connectionDAO.update(connectionId, { webhookError: e instanceof Error ? e.message : String(e) });
      }
    }
    return updated;
  }

  /** Events, refreshes and cancellations must keep working after a disconnect; new checkouts must not. */
  async getAdapter(connectionId: string, opts: { requireEnabled: boolean }): Promise<{
    connection: { id: string; projectId: string; provider: ProviderKey; isEnabled: boolean };
    adapter: PaymentProvider;
  }> {
    const row = await this.connectionDAO.findWithCredentials(connectionId);
    if (!row) throw new PaymentConnectionNotFoundError(connectionId);
    if (opts.requireEnabled && !row.isEnabled) throw new PaymentConnectionDisabledError(connectionId);
    const { id, projectId, provider, isEnabled } = row;
    const adapter = createProvider(provider, await this.credentialStore.read(provider, id), row.environment);
    return { connection: { id, projectId, provider, isEnabled }, adapter };
  }
}

/** What to store after the checks ran. A skipped or failed registration keeps the ref we already had. */
function checkResultFields(report: ValidationReport, webhook: ConnectionCheckResult['webhook']) {
  return {
    ...(webhook?.ref && { webhookRef: webhook.ref, webhookActive: webhook.active, webhookRegisteredAt: webhook.registeredAt }),
    webhookError: webhook?.error ?? null,
    validationReport: report as unknown as Prisma.InputJsonObject,
    validatedAt: new Date(),
  };
}
