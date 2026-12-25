import type { PrismaTransaction } from '@/lib/common/dao';
import type { PrismaClient, PlatformUser } from '@/generated/prisma';

/** LAB STAND-IN for the host app's platform users. */
export class PlatformUserDAO {
  constructor(private prisma: PrismaClient | PrismaTransaction) {}

  async findFirst(): Promise<PlatformUser | null> {
    return this.prisma.platformUser.findFirst();
  }
}
