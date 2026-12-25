import { NextResponse } from 'next/server';
import { AdminAuthService } from '@/lib/platform/services/auth/admin-auth-service';
import type { ApiErrorResponse } from '@/types/common';

/** One-line guard for admin routes: null when allowed, else the 401 to return. */
export async function rejectNonAdmin(request: Request): Promise<NextResponse<ApiErrorResponse> | null> {
  const admin = await AdminAuthService.requireAdmin(request).catch(() => null);
  return admin ? null : NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
}
