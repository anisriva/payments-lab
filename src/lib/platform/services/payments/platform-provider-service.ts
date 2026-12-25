import type { Prisma, PrismaClient } from '@/generated/prisma';
import { getPlatformCredentials } from '@/config/payments/platform-credentials';
import { failedReport, runConnectionChecks, type ConnectionCheckResult, type ValidationReport } from '@/lib/common/payments/core/connection-checks';
import type { ProviderKey } from '@/lib/common/payments/core/contracts/provider';
import { ProviderNotImplementedError } from '@/lib/common/payments/core/errors';
import { getManifest, isProviderKey } from '@/lib/common/payments/core/registry.server';
import { getPlatformProvider } from '@/lib/common/services/payments/payment-config';
import { PLATFORM_RECEIVER_COUNTRY } from '@/lib/common/services/payments/payment-constants';
import { isPublicBaseUrl, webhookUrlFor } from '@/lib/common/services/payments/payment-paths';
import { ProviderRulesService } from '@/lib/common/services/payments/provider-rules-service';
import { PlatformProviderEventDAO } from '@/lib/platform/dao/payments/platform-provider-event-dao';
import { PlatformProviderRuleDAO } from '@/lib/platform/dao/payments/platform-provider-rule-dao';

/** The platform's own provider accounts: the same checks a creator's connection gets, on env credentials. */
export class PlatformProviderService {
  private readonly ruleDAO: PlatformProviderRuleDAO;
  private readonly eventDAO: PlatformProviderEventDAO;
  private readonly providerRules: ProviderRulesService;

  constructor(prisma: PrismaClient) {
    this.ruleDAO = new PlatformProviderRuleDAO(prisma);
    this.eventDAO = new PlatformProviderEventDAO(prisma);
    this.providerRules = new ProviderRulesService(prisma);
  }

  async validate(provider: string): Promise<ValidationReport> {
    if (!isProviderKey(provider) || !getManifest(provider).audiences.includes('platform')) throw new ProviderNotImplementedError(provider);
    await this.providerRules.ensureRule(provider, 'platform');
    const { report, webhook } = await this.runChecks(provider);
    await this.ruleDAO.update(provider, {
      // A skipped or failed registration keeps the ref we already had
      ...(webhook?.ref && { webhookRef: webhook.ref, webhookRegisteredAt: webhook.registeredAt }),
      webhookError: webhook?.error ?? null,
      validationReport: report as unknown as Prisma.InputJsonObject,
      validatedAt: new Date(),
    });
    return report;
  }

  async getStatus(provider: string) {
    if (!isProviderKey(provider)) throw new ProviderNotImplementedError(provider);
    const row = await this.ruleDAO.findByProvider(provider);
    return {
      webhookUrl: webhookUrlFor({ kind: 'platform' }, provider),
      webhookRef: row?.webhookRef ?? null,
      webhookRegisteredAt: row?.webhookRegisteredAt ?? null,
      webhookError: row?.webhookError ?? null,
      validationReport: row?.validationReport ?? null,
      validatedAt: row?.validatedAt ?? null,
      lastEvent: await this.eventDAO.findLatest(provider),
    };
  }

  private async runChecks(provider: ProviderKey): Promise<ConnectionCheckResult> {
    let secret: string | undefined;
    try {
      ({ webhookSecret: secret } = getPlatformCredentials(provider) as { webhookSecret?: string });
    } catch (e) {
      return { report: failedReport(e instanceof Error ? e.message : String(e)) };
    }
    return runConnectionChecks(getPlatformProvider(provider), {
      rules: await this.providerRules.getRule(provider, 'platform'),
      receiverCountry: PLATFORM_RECEIVER_COUNTRY,
      webhook: { url: webhookUrlFor({ kind: 'platform' }, provider), secret, isPublicBaseUrl: isPublicBaseUrl() },
    });
  }
}
