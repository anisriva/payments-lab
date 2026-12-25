import type { PrismaClient, PaymentProvider as DbProvider } from '@/generated/prisma';
import { PlatformProviderEventDAO } from '@/lib/platform/dao/payments/platform-provider-event-dao';
import { ProjectProviderEventDAO } from '@/lib/project/dao/payments/project-provider-event-dao';
import { ProjectPaymentConnectionDAO } from '@/lib/project/dao/payments/project-payment-connection-dao';
import { PlatformPaymentService } from '@/lib/platform/services/payments/platform-payment-service';
import { ProjectPaymentService } from '@/lib/project/services/payments/project-payment-service';
import { ProjectPaymentConnectionService } from '@/lib/project/services/payments/project-payment-connection-service';
import { PaymentConnectionNotFoundError } from '@/lib/project/services/payments/errors';
import { UniqueConstraintException } from '@/lib/common/exceptions';
import { log } from '@/lib/common/utils';
import { getManifest, isProviderKey } from '@/lib/common/payments/core/registry.server';
import type { NormalizedEvent } from '@/lib/common/payments/core/contracts/events';
import type { PaymentProvider, ProviderKey } from '@/lib/common/payments/core/contracts/provider';
import type { PaginationInput } from '@/types/common/pagination';
import { ProviderEventNotFoundError, UnsupportedWebhookProviderError } from './errors';
import { getPlatformProvider } from './payment-config';
import type { WebhookTarget } from './payment-paths';
import type { EventStore, StoredEvent } from '@/lib/common/dao/payments/stores';

/** Where an event belongs: one provider account, its event log, and the service that applies it. */
interface EventScope {
  adapter: PaymentProvider;
  events: EventStore;
  payments: {
    applyEvent(event: NormalizedEvent, connectionId?: string): Promise<string>;
    setChargeRef(providerPaymentId: string, chargeRef: string): Promise<void>;
  };
  connectionId?: string;
  /** A disconnected project keeps its log, but nothing is applied until someone reprocesses it. */
  isEnabled: boolean;
}

/** Webhooks for both audiences: verify → store → apply → mark. Reprocessing replays the stored event. */
export class PaymentWebhookService {
  private readonly platformEvents: PlatformProviderEventDAO;
  private readonly projectEvents: ProjectProviderEventDAO;
  private readonly connectionDAO: ProjectPaymentConnectionDAO;
  private readonly connectionService: ProjectPaymentConnectionService;

  constructor(private readonly prisma: PrismaClient) {
    this.platformEvents = new PlatformProviderEventDAO(prisma);
    this.projectEvents = new ProjectProviderEventDAO(prisma);
    this.connectionDAO = new ProjectPaymentConnectionDAO(prisma);
    this.connectionService = new ProjectPaymentConnectionService(prisma);
  }

  async ingest(input: {
    provider: string;
    target: WebhookTarget;
    rawBody: string;
    headers: Record<string, string>;
  }): Promise<'processed' | 'duplicate'> {
    const { provider, target, rawBody, headers } = input;
    if (!isProviderKey(provider) || !getManifest(provider).audiences.includes(target.kind)) {
      throw new UnsupportedWebhookProviderError(provider);
    }

    // 1. Whose event is it? The signing secret depends on it, so this one read comes before the check
    const scope = target.kind === 'platform' ? this.platformScope(provider) : await this.projectScope(target.projectId, provider);

    // 2. Verify and normalise. A bad signature throws and stores nothing
    const event = scope.adapter.parseWebhook(rawBody, headers);

    // 3. Store before applying, so a failure can be replayed
    const stored = await this.store(scope, provider, event, { rawBody, headers });
    if (stored.processedAt) return 'duplicate';

    // 4. Apply
    if (scope.isEnabled) await this.apply(scope, stored.id, event);
    else await scope.events.markProcessed(stored.id, 'connection disconnected');
    return 'processed';
  }

  async reprocessPlatformEvent(eventId: string): Promise<void> {
    const stored = await this.getPlatformEvent(eventId);
    await this.replay(this.platformScope(stored.provider), stored);
  }

  /** `projectId` is the caller's project: an event of another project is reported as not found. */
  async reprocessProjectEvent(eventId: string, projectId: string): Promise<void> {
    const stored = await this.getProjectEvent(eventId);
    const connection = await this.connectionDAO.findById(stored.connectionId);
    if (connection?.projectId !== projectId) throw new ProviderEventNotFoundError(eventId);
    await this.replay(await this.connectionScope(connection.id), stored);
  }

  async listPlatformEvents(options: { provider?: DbProvider; pagination?: PaginationInput }) {
    return this.platformEvents.list({ pagination: options.pagination, filters: { provider: options.provider } });
  }

  async listProjectEvents(options: { provider?: DbProvider; connectionId?: string; connectionIds?: string[]; pagination?: PaginationInput }) {
    const { pagination, ...filters } = options;
    return this.projectEvents.list({ pagination, filters });
  }

  async getPlatformEvent(id: string) {
    const event = await this.platformEvents.findById(id);
    if (!event) throw new ProviderEventNotFoundError(id);
    return event;
  }

  async getProjectEvent(id: string) {
    const event = await this.projectEvents.findById(id);
    if (!event) throw new ProviderEventNotFoundError(id);
    return event;
  }

  // ── Scopes ──

  private platformScope(provider: ProviderKey): EventScope {
    return {
      adapter: getPlatformProvider(provider),
      events: this.platformEvents,
      payments: new PlatformPaymentService(this.prisma),
      isEnabled: true,
    };
  }

  private async projectScope(projectId: string, provider: ProviderKey): Promise<EventScope> {
    const connection = await this.connectionService.getForProject(projectId, provider);
    if (!connection) throw new PaymentConnectionNotFoundError(`${projectId}/${provider}`);
    return this.connectionScope(connection.id);
  }

  private async connectionScope(connectionId: string): Promise<EventScope> {
    const { adapter, connection } = await this.connectionService.getAdapter(connectionId, { requireEnabled: false });
    return {
      adapter,
      events: this.projectEvents,
      payments: new ProjectPaymentService(this.prisma),
      connectionId,
      isEnabled: connection.isEnabled,
    };
  }

  // ── Store, apply, replay ──

  private async store(
    scope: EventScope,
    provider: ProviderKey,
    event: NormalizedEvent,
    raw: { rawBody: string; headers: Record<string, string> },
  ): Promise<StoredEvent> {
    const key = { provider, providerEventId: event.providerEventId, connectionId: scope.connectionId };
    const existing = await scope.events.findByKey(key);
    if (existing) return existing;
    try {
      return await scope.events.create({ ...key, eventType: event.rawType, ...raw });
    } catch (e) {
      // Two deliveries of the same event at once: the other one stored it
      const other = e instanceof UniqueConstraintException ? await scope.events.findByKey(key) : null;
      if (!other) throw e;
      return other;
    }
  }

  private async replay(scope: EventScope, stored: StoredEvent): Promise<void> {
    // Verified when it was stored; a timestamped signature can't be checked again later
    await this.apply(scope, stored.id, scope.adapter.normalizeWebhook(stored.rawBody, stored.headers as Record<string, string>));
  }

  private async apply(scope: EventScope, storedId: string, event: NormalizedEvent): Promise<void> {
    try {
      await scope.events.markProcessed(storedId, await scope.payments.applyEvent(event, scope.connectionId));
    } catch (e) {
      await scope.events.markFailed(storedId, e instanceof Error ? e.message : 'Unknown error');
      throw e; // non-2xx: the provider retries
    }
    await this.recordChargeRef(scope, event);
  }

  /** Best effort, after the payment is recorded: without it, that charge's refund needs a manual look. */
  private async recordChargeRef(scope: EventScope, event: NormalizedEvent): Promise<void> {
    if (!event.paymentId || (event.type !== 'payment.succeeded' && event.type !== 'subscription.charged')) return;
    try {
      const ref = await scope.adapter.resolveChargeRef?.(event.paymentId);
      if (ref) await scope.payments.setChargeRef(event.paymentId, ref);
    } catch (e) {
      log(`Could not resolve the charge ref for ${event.paymentId}`, e, 'warn');
    }
  }
}
