import { PrismaTransaction } from '@/lib/common/dao';
import { DatabaseException } from '@/lib/common/exceptions';
import type { PrismaClient, PlatformDiscount, Prisma } from '@/generated/prisma';

export type PlatformDiscountWithPrices = Prisma.PlatformDiscountGetPayload<{
  include: { prices: true };
}>;

export type PlatformDiscountCreateInput = {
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
  priceIds?: { platformPlanPriceId?: string; platformOfferingPriceId?: string }[];
};

export class PlatformDiscountDAO {
  constructor(private prisma: PrismaClient | PrismaTransaction) {}

  async findById(id: string): Promise<PlatformDiscountWithPrices | null> {
    return this.prisma.platformDiscount.findUnique({ where: { id }, include: { prices: true } });
  }

  async findByCode(code: string): Promise<PlatformDiscountWithPrices | null> {
    return this.prisma.platformDiscount.findUnique({ where: { code }, include: { prices: true } });
  }

  async list(): Promise<PlatformDiscountWithPrices[]> {
    return this.prisma.platformDiscount.findMany({ include: { prices: true }, orderBy: { createdAt: 'desc' } });
  }

  async create(data: PlatformDiscountCreateInput): Promise<PlatformDiscount> {
    try {
      const { priceIds = [], ...fields } = data;
      return await this.prisma.platformDiscount.create({
        data: {
          ...fields,
          prices: { create: priceIds },
        },
      });
    } catch (error) {
      throw new DatabaseException(error, 'platform discount');
    }
  }

  async setActive(id: string, isActive: boolean): Promise<PlatformDiscount> {
    try {
      return await this.prisma.platformDiscount.update({ where: { id }, data: { isActive } });
    } catch (error) {
      throw new DatabaseException(error, 'platform discount');
    }
  }

  async setProviderRefs(id: string, refs: Prisma.InputJsonValue): Promise<PlatformDiscount> {
    try {
      return await this.prisma.platformDiscount.update({ where: { id }, data: { providerDiscountRefs: refs } });
    } catch (error) {
      throw new DatabaseException(error, 'platform discount');
    }
  }

  async countRedemptions(discountId: string): Promise<number> {
    const [orders, subs] = await Promise.all([
      this.prisma.platformOrder.count({ where: { discountId } }),
      this.prisma.platformSubscription.count({ where: { discountId } }),
    ]);
    return orders + subs;
  }

  async countRedemptionsForUser(discountId: string, platformUserId: string): Promise<number> {
    const [orders, subs] = await Promise.all([
      this.prisma.platformOrder.count({ where: { discountId, platformUserId } }),
      this.prisma.platformSubscription.count({ where: { discountId, platformUserId } }),
    ]);
    return orders + subs;
  }
}
