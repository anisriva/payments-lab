import { NextResponse } from 'next/server';
import { prisma } from '@/lib/common/connectors/prisma';
import type { WebhookTarget } from '@/lib/common/services/payments/payment-paths';
import { PaymentWebhookService } from '@/lib/common/services/payments/payment-webhook-service';
import { log } from '@/lib/common/utils';

/** Providers read only the status, and retry on anything but 2xx. Everything not listed is a 500: retry. */
const STATUS_BY_ERROR: Record<string, number> = {
  InvalidPaymentSignatureError: 400,
  UnsupportedWebhookProviderError: 404,
  ProjectNotFoundError: 404,
  PaymentConnectionNotFoundError: 404,
  PaymentValidationError: 200, // malformed for us; sending it again won't help
};

export async function handlePaymentWebhook(request: Request, provider: string, target: WebhookTarget): Promise<NextResponse> {
  const rawBody = await request.text(); // signatures cover the exact bytes, so never request.json()
  const headers = Object.fromEntries([...request.headers.entries()].map(([k, v]) => [k.toLowerCase(), v]));
  try {
    await new PaymentWebhookService(prisma).ingest({ provider, target, rawBody, headers });
    return NextResponse.json({ received: true });
  } catch (error: unknown) {
    const name = error instanceof Error ? error.name : '';
    log(`${target.kind} webhook from ${provider} failed`, { name, message: error instanceof Error ? error.message : String(error) }, 'error');
    const status = STATUS_BY_ERROR[name] ?? 500;
    return NextResponse.json(status === 200 ? { received: true } : { error: 'Webhook not processed' }, { status });
  }
}
