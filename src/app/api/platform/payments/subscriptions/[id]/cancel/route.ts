export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/common/connectors/prisma';
import { handleRouteError } from '@/lib/common/utils/api-error-handler';
import { subscriptionCancelSchema } from '@/schemas/common/payments/subscription-cancel.schema';
import { PlatformPaymentService } from '@/lib/platform/services/payments/platform-payment-service';
import { validatePlatformAuthWithResponse } from '@/lib/platform/utils/auth';
import type { ApiResponse } from '@/types/common';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse<ApiResponse<unknown>>> {
  const { response, user } = await validatePlatformAuthWithResponse(request);
  if (response) return response;

  try {
    const { id } = await params;
    const body = await request.json();
    const data = subscriptionCancelSchema.parse(body);
    const service = new PlatformPaymentService(prisma);
    const subscription = await service.cancelSubscription(user.sub, id, data.atCycleEnd);
    return NextResponse.json({ success: true, data: subscription }, { status: 200 });
  } catch (error: unknown) {
    return handleRouteError(error, 'POST /api/platform/payments/subscriptions/[id]/cancel');
  }
}
