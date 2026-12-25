import type { validatePlatformAuthWithResponse as Validate } from './auth';
import { validatePlatformAuthWithResponse } from './auth';

/**
 * "Signed in, and allowed to manage this project." Guards everything a creator does with their own
 * payments: connections, offerings, discounts, refreshes, billing.
 *
 * HOST APP: the lab has no project members, so only the sign-in is checked. In Folio, add the
 * membership check here (assertUserCanAccessProject) and return a 403 when it fails.
 */
export async function validateProjectManagerWithResponse(request: Request, projectId: string): ReturnType<typeof Validate> {
  const auth = await validatePlatformAuthWithResponse(request);
  if (auth.response) return auth;
  void projectId;
  return auth;
}
