import { PrismaTransaction } from '@/lib/common/dao';
import { DatabaseException } from '@/lib/common/exceptions';
import type { PrismaClient, ProjectDiscount, Prisma } from '@/generated/prisma';

export type ProjectDiscountWithPrices = Prisma.ProjectDiscountGetPayload<{
  include: { prices: true };
}>;

export type ProjectDiscountCreateInput = {
  projectId: string;
  code: string;
  name: string;
  type: 'percentage' | 'fixed_amount';
  value: number;
  currencyCode?: string;
  duration: 'once' | 'repeating' | 'forever';
  durationCycles?: number;
  maxRedemptions?: number;
  maxRedemptionsPerCustomer?: number;
  startsAt?: Date;
  endsAt?: Date;
  providerDiscountRefs?: Prisma.InputJsonValue;
  projectOfferingPriceIds?: string[];
};

export class ProjectDiscountDAO {
  constructor(private prisma: PrismaClient | PrismaTransaction) {}

  async findById(id: string): Promise<ProjectDiscountWithPrices | null> {
    return this.prisma.projectDiscount.findUnique({ where: { id }, include: { prices: true } });
  }

  async findByCode(projectId: string, code: string): Promise<ProjectDiscountWithPrices | null> {
    return this.prisma.projectDiscount.findUnique({
      where: { projectId_code: { projectId, code } },
      include: { prices: true },
    });
  }

  async listByProject(projectId: string): Promise<ProjectDiscountWithPrices[]> {
    return this.prisma.projectDiscount.findMany({
      where: { projectId },
      include: { prices: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async create(data: ProjectDiscountCreateInput): Promise<ProjectDiscount> {
    try {
      const { projectOfferingPriceIds = [], ...fields } = data;
      return await this.prisma.projectDiscount.create({
        data: {
          ...fields,
          prices: { create: projectOfferingPriceIds.map((projectOfferingPriceId) => ({ projectOfferingPriceId })) },
        },
      });
    } catch (error) {
      throw new DatabaseException(error, 'project discount');
    }
  }

  async setActive(id: string, isActive: boolean): Promise<ProjectDiscount> {
    try {
      return await this.prisma.projectDiscount.update({ where: { id }, data: { isActive } });
    } catch (error) {
      throw new DatabaseException(error, 'project discount');
    }
  }

  async setProviderRefs(id: string, refs: Prisma.InputJsonValue): Promise<ProjectDiscount> {
    try {
      return await this.prisma.projectDiscount.update({ where: { id }, data: { providerDiscountRefs: refs } });
    } catch (error) {
      throw new DatabaseException(error, 'project discount');
    }
  }

  async countRedemptions(discountId: string): Promise<number> {
    const [orders, subs] = await Promise.all([
      this.prisma.projectOrder.count({ where: { discountId } }),
      this.prisma.projectSubscription.count({ where: { discountId } }),
    ]);
    return orders + subs;
  }

  async countRedemptionsForUser(discountId: string, projectUserId: string): Promise<number> {
    const [orders, subs] = await Promise.all([
      this.prisma.projectOrder.count({ where: { discountId, projectUserId } }),
      this.prisma.projectSubscription.count({ where: { discountId, projectUserId } }),
    ]);
    return orders + subs;
  }
}
