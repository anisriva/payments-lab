export const runtime = 'nodejs';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/common/connectors/prisma';
import { handleRouteError } from '@/lib/common/utils/api-error-handler';
import { platformDiscountValidateSchema } from '@/schemas/common/payments/discount.schema';
import { PlatformPaymentService } from '@/lib/platform/services/payments/platform-payment-service';
import { validatePlatformAuthWithResponse } from '@/lib/platform/utils/auth';
import type { ApiResponse } from '@/types/common';

export async function POST(request: NextRequest): Promise<NextResponse<ApiResponse<unknown>>> {
  const { response, user } = await validatePlatformAuthWithResponse(request);
  if (response) return response;

  try {
    const data = platformDiscountValidateSchema.parse(await request.json());
    const result = await new PlatformPaymentService(prisma).previewDiscount({ ...data, platformUserId: user.sub });
    return NextResponse.json({ success: true, data: result });
  } catch (error: unknown) {
    return handleRouteError(error, 'POST /api/platform/payments/discounts/validate');
  }
}
