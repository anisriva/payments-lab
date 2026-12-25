export const runtime = 'nodejs';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/common/connectors/prisma';
import { handleRouteError } from '@/lib/common/utils/api-error-handler';
import { discountUpdateSchema } from '@/schemas/common/payments/discount.schema';
import { PlatformPaymentService } from '@/lib/platform/services/payments/platform-payment-service';
import { rejectNonAdmin } from '@/lib/platform/utils/admin-auth';
import type { ApiResponse } from '@/types/common';

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse<ApiResponse<unknown>>> {
  const denied = await rejectNonAdmin(request);
  if (denied) return denied;

  try {
    const { id } = await params;
    const { isActive } = discountUpdateSchema.parse(await request.json());
    const discount = await new PlatformPaymentService(prisma).setDiscountActive(id, isActive);
    return NextResponse.json({ success: true, data: discount });
  } catch (error: unknown) {
    return handleRouteError(error, 'PATCH /api/platform/payments/discounts/[id]');
  }
}
