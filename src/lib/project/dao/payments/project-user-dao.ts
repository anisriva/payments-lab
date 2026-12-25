import type { PrismaTransaction } from '@/lib/common/dao';
import { DatabaseException } from '@/lib/common/exceptions';
import type { PrismaClient, ProjectUser } from '@/generated/prisma';

/** LAB STAND-IN for the host app's project users (buyers). Here a buyer is just an email. */
export class ProjectUserDAO {
  constructor(private prisma: PrismaClient | PrismaTransaction) {}

  async findByEmail(projectId: string, email: string): Promise<ProjectUser | null> {
    return this.prisma.projectUser.findUnique({ where: { projectId_email: { projectId, email } } });
  }

  async ensure(projectId: string, email: string): Promise<ProjectUser> {
    try {
      return await this.prisma.projectUser.upsert({
        where: { projectId_email: { projectId, email } },
        create: { projectId, email },
        update: {},
      });
    } catch (error) {
      throw new DatabaseException(error, 'project user');
    }
  }
}
