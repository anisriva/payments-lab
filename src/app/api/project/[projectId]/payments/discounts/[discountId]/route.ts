export const runtime = 'nodejs';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/common/connectors/prisma';
import { handleRouteError } from '@/lib/common/utils/api-error-handler';
import { discountUpdateSchema } from '@/schemas/common/payments/discount.schema';
import { ProjectPaymentService } from '@/lib/project/services/payments/project-payment-service';
import { validateProjectManagerWithResponse } from '@/lib/platform/utils/project-auth';
import type { ApiResponse } from '@/types/common';

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string; discountId: string }> }
): Promise<NextResponse<ApiResponse<unknown>>> {
  try {
    const { projectId, discountId } = await params;
    const { response } = await validateProjectManagerWithResponse(request, projectId);
    if (response) return response;

    const { isActive } = discountUpdateSchema.parse(await request.json());
    const discount = await new ProjectPaymentService(prisma).setDiscountActive(projectId, discountId, isActive);
    return NextResponse.json({ success: true, data: discount });
  } catch (error: unknown) {
    return handleRouteError(error, 'PATCH /api/project/[projectId]/payments/discounts/[discountId]');
  }
}
