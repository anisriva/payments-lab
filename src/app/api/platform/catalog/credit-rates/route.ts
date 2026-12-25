export const runtime = 'nodejs';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/common/connectors/prisma';
import { handleRouteError } from '@/lib/common/utils/api-error-handler';
import { creditRateCreateSchema } from '@/schemas/platform/catalog/credit-rate.schema';
import { PlatformCatalogService } from '@/lib/platform/services/payments/platform-catalog-service';
import { rejectNonAdmin } from '@/lib/platform/utils/admin-auth';
import type { ApiResponse } from '@/types/common';

export async function POST(request: NextRequest): Promise<NextResponse<ApiResponse<unknown>>> {
  const denied = await rejectNonAdmin(request);
  if (denied) return denied;

  try {
    const data = creditRateCreateSchema.parse(await request.json());
    const rate = await new PlatformCatalogService(prisma).createCreditRate(data);
    return NextResponse.json({ success: true, data: rate }, { status: 201 });
  } catch (error: unknown) {
    return handleRouteError(error, 'POST /api/platform/catalog/credit-rates');
  }
}
