export const runtime = 'nodejs';
import { handlePaymentWebhook } from '@/lib/common/utils/payment-webhook-route';

export async function POST(request: Request, { params }: { params: Promise<{ projectId: string; provider: string }> }) {
  const { projectId, provider } = await params;
  return handlePaymentWebhook(request, provider, { kind: 'project', projectId });
}
