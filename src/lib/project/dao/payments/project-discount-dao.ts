import { PrismaTransaction } from '@/lib/common/dao';
import { DatabaseException } from '@/lib/common/exceptions';
import type { DiscountStore } from '@/lib/common/dao/payments/stores';
import type { PrismaClient, ProjectDiscount, Prisma } from '@/generated/prisma';

export type ProjectDiscountWithPriceIds = ProjectDiscount & { priceIds: string[] };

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

const withPriceIds = ({ prices, ...discount }: Prisma.ProjectDiscountGetPayload<{ include: { prices: true } }>): ProjectDiscountWithPriceIds => ({
  ...discount,
  priceIds: prices.map((p) => p.projectOfferingPriceId),
});

export class ProjectDiscountDAO implements DiscountStore {
  constructor(private prisma: PrismaClient | PrismaTransaction) {}

  async findById(id: string): Promise<ProjectDiscountWithPriceIds | null> {
    const row = await this.prisma.projectDiscount.findUnique({ where: { id }, include: { prices: true } });
    return row && withPriceIds(row);
  }

  async findByCode(projectId: string, code: string): Promise<ProjectDiscountWithPriceIds | null> {
    const row = await this.prisma.projectDiscount.findUnique({ where: { projectId_code: { projectId, code } }, include: { prices: true } });
    return row && withPriceIds(row);
  }

  async listByProject(projectId: string): Promise<ProjectDiscountWithPriceIds[]> {
    const rows = await this.prisma.projectDiscount.findMany({ where: { projectId }, include: { prices: true }, orderBy: { createdAt: 'desc' } });
    return rows.map(withPriceIds);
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

  /** A code is redeemed when money arrived with it: abandoned and failed checkouts don't count. */
  async countRedemptions(discountId: string, projectUserId?: string): Promise<number> {
    const where = { discountId, projectUserId, payments: { some: {} } };
    const [orders, subscriptions] = await Promise.all([
      this.prisma.projectOrder.count({ where }),
      this.prisma.projectSubscription.count({ where }),
    ]);
    return orders + subscriptions;
  }
}
