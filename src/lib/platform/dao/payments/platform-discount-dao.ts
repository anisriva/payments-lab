import { PrismaTransaction } from '@/lib/common/dao';
import { DatabaseException } from '@/lib/common/exceptions';
import type { DiscountStore } from '@/lib/common/dao/payments/stores';
import type { PrismaClient, PlatformDiscount, Prisma } from '@/generated/prisma';

export type PlatformDiscountWithPriceIds = PlatformDiscount & { priceIds: string[] };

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

const withPriceIds = ({ prices, ...discount }: Prisma.PlatformDiscountGetPayload<{ include: { prices: true } }>): PlatformDiscountWithPriceIds => ({
  ...discount,
  priceIds: prices.flatMap((p) => p.platformPlanPriceId ?? p.platformOfferingPriceId ?? []),
});

export class PlatformDiscountDAO implements DiscountStore {
  constructor(private prisma: PrismaClient | PrismaTransaction) {}

  async findById(id: string): Promise<PlatformDiscountWithPriceIds | null> {
    const row = await this.prisma.platformDiscount.findUnique({ where: { id }, include: { prices: true } });
    return row && withPriceIds(row);
  }

  async findByCode(code: string): Promise<PlatformDiscountWithPriceIds | null> {
    const row = await this.prisma.platformDiscount.findUnique({ where: { code }, include: { prices: true } });
    return row && withPriceIds(row);
  }

  async list(): Promise<PlatformDiscountWithPriceIds[]> {
    const rows = await this.prisma.platformDiscount.findMany({ include: { prices: true }, orderBy: { createdAt: 'desc' } });
    return rows.map(withPriceIds);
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

  /** A code is redeemed when money arrived with it: abandoned and failed checkouts don't count. */
  async countRedemptions(discountId: string, platformUserId?: string): Promise<number> {
    const where = { discountId, platformUserId, payments: { some: {} } };
    const [orders, subscriptions] = await Promise.all([
      this.prisma.platformOrder.count({ where }),
      this.prisma.platformSubscription.count({ where }),
    ]);
    return orders + subscriptions;
  }
}
