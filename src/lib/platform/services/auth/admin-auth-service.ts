/**
 * LAB STAND-IN — do not copy to Folio. Folio has the real AdminAuthService at this path (5.apis.md);
 * here everyone is an admin.
 */
export class AdminAuthService {
  static async requireAdmin(_request: Request): Promise<{ sub: string }> {
    return { sub: 'lab-admin' };
  }
}
