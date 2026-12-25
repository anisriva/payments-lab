import { prisma } from '@/lib/common/connectors/prisma';
import { PaymentWebhookService } from '@/lib/common/services/payments/payment-webhook-service';
import { ProjectPaymentConnectionDAO } from '@/lib/project/dao/payments/project-payment-connection-dao';
import { EventSheet } from './event-sheet';

export async function EventSheetLoader({ id, audience = 'platform' }: { id: string; audience?: 'platform' | 'project' }) {
  const service = new PaymentWebhookService(prisma);
  const event = await (audience === 'project' ? service.getProjectEvent(id) : service.getPlatformEvent(id)).catch(() => null);
  if (!event) return null;
  const connectionId = 'connectionId' in event ? (event as { connectionId: string }).connectionId : null;
  const projectId = audience === 'project' && connectionId
    ? (await new ProjectPaymentConnectionDAO(prisma).findById(connectionId))?.projectId
    : undefined;
  return (
    <EventSheet
      audience={audience}
      projectId={projectId}
      event={{
        id: event.id,
        provider: event.provider,
        scope: ('connectionId' in event ? event.connectionId : 'platform') as string,
        providerEventId: event.providerEventId,
        eventType: event.eventType,
        headers: event.headers,
        rawBody: event.rawBody,
        processedAt: event.processedAt?.toISOString() ?? null,
        note: event.note,
        error: event.error,
        receivedAt: event.receivedAt.toISOString(),
      }}
    />
  );
}
