export const runtime = 'nodejs';
import { handlePaymentWebhook } from '@/lib/common/utils/payment-webhook-route';

export async function POST(request: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  return handlePaymentWebhook(request, provider, { kind: 'platform' });
}
