export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/common/connectors/prisma';
import { handleRouteError } from '@/lib/common/utils/api-error-handler';
import { platformSubscriptionCreateSchema } from '@/schemas/platform/payments/subscription.schema';
import { PlatformPaymentService } from '@/lib/platform/services/payments/platform-payment-service';
import { validateProjectManagerWithResponse } from '@/lib/platform/utils/project-auth';
import type { ApiResponse } from '@/types/common';

export async function POST(
  request: NextRequest
): Promise<NextResponse<ApiResponse<unknown>>> {
  try {
    const body = await request.json();
    const data = platformSubscriptionCreateSchema.parse(body);
    const { response, user } = await validateProjectManagerWithResponse(request, data.projectId);
    if (response) return response;

    const service = new PlatformPaymentService(prisma);
    const result = await service.startSubscription({ ...data, platformUserId: user.sub });
    return NextResponse.json({ success: true, data: result }, { status: 201 });
  } catch (error: unknown) {
    return handleRouteError(error, 'POST /api/platform/payments/subscriptions');
  }
}
