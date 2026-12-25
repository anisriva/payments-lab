export const runtime = 'nodejs';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/common/connectors/prisma';
import { handleRouteError } from '@/lib/common/utils/api-error-handler';
import { projectDiscountCreateSchema } from '@/schemas/common/payments/discount.schema';
import { ProjectPaymentService } from '@/lib/project/services/payments/project-payment-service';
import { validateProjectManagerWithResponse } from '@/lib/platform/utils/project-auth';
import type { ApiResponse } from '@/types/common';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> }
): Promise<NextResponse<ApiResponse<unknown>>> {
  try {
    const { projectId } = await params;
    const { response } = await validateProjectManagerWithResponse(request, projectId);
    if (response) return response;

    const discounts = await new ProjectPaymentService(prisma).listDiscounts(projectId);
    return NextResponse.json({ success: true, data: discounts });
  } catch (error: unknown) {
    return handleRouteError(error, 'GET /api/project/[projectId]/payments/discounts');
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> }
): Promise<NextResponse<ApiResponse<unknown>>> {
  try {
    const { projectId } = await params;
    const { response } = await validateProjectManagerWithResponse(request, projectId);
    if (response) return response;

    const data = projectDiscountCreateSchema.parse(await request.json());
    const discount = await new ProjectPaymentService(prisma).createDiscount(projectId, data);
    return NextResponse.json({ success: true, data: discount }, { status: 201 });
  } catch (error: unknown) {
    return handleRouteError(error, 'POST /api/project/[projectId]/payments/discounts');
  }
}
