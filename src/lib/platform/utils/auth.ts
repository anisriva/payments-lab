import { NextResponse } from 'next/server';
import { prisma } from '@/lib/common/connectors/prisma';
import { PlatformUserDAO } from '@/lib/platform/dao/payments/platform-user-dao';
import type { ApiErrorResponse } from '@/types/common';

/**
 * LAB STAND-IN — do not copy to Folio. Folio has the real validatePlatformAuthWithResponse at this
 * path with this signature (5.apis.md); here everyone is the one seeded platform user.
 */
interface PlatformClaims { sub: string; email: string; type: 'platform' }
type AuthResult = { response: NextResponse<ApiErrorResponse>; user: null } | { response: null; user: PlatformClaims };

export async function validatePlatformAuthWithResponse(_request: Request): Promise<AuthResult> {
  const user = await new PlatformUserDAO(prisma).findFirst();
  if (!user) return { response: NextResponse.json({ success: false, error: 'No platform user — run the seed' }, { status: 401 }), user: null };
  return { response: null, user: { sub: user.id, email: user.email, type: 'platform' } };
}
