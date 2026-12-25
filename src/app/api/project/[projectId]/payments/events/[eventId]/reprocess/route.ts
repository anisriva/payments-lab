export const runtime = 'nodejs';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/common/connectors/prisma';
import { handleRouteError } from '@/lib/common/utils/api-error-handler';
import { PaymentWebhookService } from '@/lib/common/services/payments/payment-webhook-service';
import { validateProjectManagerWithResponse } from '@/lib/platform/utils/project-auth';
import type { ApiResponse } from '@/types/common';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string; eventId: string }> }
): Promise<NextResponse<ApiResponse<null>>> {
  try {
    const { projectId, eventId } = await params;
    const { response } = await validateProjectManagerWithResponse(request, projectId);
    if (response) return response;

    const service = new PaymentWebhookService(prisma);
    await service.reprocessProjectEvent(eventId, projectId);
    return NextResponse.json({ success: true, data: null }, { status: 200 });
  } catch (error: unknown) {
    return handleRouteError(error, 'POST .../events/[eventId]/reprocess');
  }
}
