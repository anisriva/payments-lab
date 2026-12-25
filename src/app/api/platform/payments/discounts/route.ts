export const runtime = 'nodejs';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/common/connectors/prisma';
import { handleRouteError } from '@/lib/common/utils/api-error-handler';
import { platformDiscountCreateSchema } from '@/schemas/common/payments/discount.schema';
import { PlatformPaymentService } from '@/lib/platform/services/payments/platform-payment-service';
import { rejectNonAdmin } from '@/lib/platform/utils/admin-auth';
import type { ApiResponse } from '@/types/common';

export async function GET(request: NextRequest): Promise<NextResponse<ApiResponse<unknown>>> {
  const denied = await rejectNonAdmin(request);
  if (denied) return denied;

  try {
    const discounts = await new PlatformPaymentService(prisma).listDiscounts();
    return NextResponse.json({ success: true, data: discounts });
  } catch (error: unknown) {
    return handleRouteError(error, 'GET /api/platform/payments/discounts');
  }
}

export async function POST(request: NextRequest): Promise<NextResponse<ApiResponse<unknown>>> {
  const denied = await rejectNonAdmin(request);
  if (denied) return denied;

  try {
    const data = platformDiscountCreateSchema.parse(await request.json());
    const { platformPlanPriceIds = [], platformOfferingPriceIds = [], ...fields } = data;
    const discount = await new PlatformPaymentService(prisma).createDiscount({
      ...fields,
      priceIds: [
        ...platformPlanPriceIds.map((platformPlanPriceId) => ({ platformPlanPriceId })),
        ...platformOfferingPriceIds.map((platformOfferingPriceId) => ({ platformOfferingPriceId })),
      ],
    });
    return NextResponse.json({ success: true, data: discount }, { status: 201 });
  } catch (error: unknown) {
    return handleRouteError(error, 'POST /api/platform/payments/discounts');
  }
}
