import { paginate, PrismaTransaction } from '@/lib/common/dao';
import { PaginationResult } from '@/types/common/pagination';
import { DatabaseException } from '@/lib/common/exceptions';
import type { PrismaClient, PlatformOrder, PaymentStatus, Prisma } from '@/generated/prisma';
import type { PlatformOrderCreateInput, PlatformOrderListOptions } from './types';
import type { OrderStore, OrderUpdate } from '@/lib/common/dao/payments/stores';

const platformOrderListInclude = {
  payments: { select: { kind: true, amount: true, currencyCode: true } },
} satisfies Prisma.PlatformOrderInclude;

export type PlatformOrderWithPayments = Prisma.PlatformOrderGetPayload<{
  include: typeof platformOrderListInclude;
}>;

export class PlatformOrderDAO implements OrderStore<PlatformOrder> {
  constructor(private prisma: PrismaClient | PrismaTransaction) {}

  async findById(id: string): Promise<PlatformOrder | null> {
    return this.prisma.platformOrder.findUnique({ where: { id } });
  }

  async findByProviderRef(ref: string): Promise<PlatformOrder | null> {
    return this.prisma.platformOrder.findUnique({ where: { providerOrderId: ref } });
  }

  async create(data: PlatformOrderCreateInput): Promise<PlatformOrder> {
    try {
      return await this.prisma.platformOrder.create({ data });
    } catch (error) {
      throw new DatabaseException(error, 'platform order');
    }
  }

  async update(id: string, data: OrderUpdate): Promise<PlatformOrder> {
    try {
      return await this.prisma.platformOrder.update({ where: { id }, data });
    } catch (error) {
      throw new DatabaseException(error, 'platform order');
    }
  }

  async updateIfStatus(id: string, from: PaymentStatus[], data: OrderUpdate): Promise<boolean> {
    try {
      const { count } = await this.prisma.platformOrder.updateMany({
        where: { id, status: { in: from } },
        data,
      });
      return count === 1;
    } catch (error) {
      throw new DatabaseException(error, 'platform order');
    }
  }

  async list(options: PlatformOrderListOptions = {}): Promise<PaginationResult<PlatformOrderWithPayments>> {
    const { pagination, sort, filters = {} } = options;

    const where: Prisma.PlatformOrderWhereInput = {
      ...(filters.provider && { provider: filters.provider }),
      ...(filters.projectId && { projectId: filters.projectId }),
    };

    const orderBy: Prisma.PlatformOrderOrderByWithRelationInput = sort
      ? { [sort.field]: sort.direction }
      : { createdAt: 'desc' };

    return paginate<
      PlatformOrderWithPayments,
      Prisma.PlatformOrderWhereInput,
      Prisma.PlatformOrderOrderByWithRelationInput
    >(this.prisma.platformOrder, { where, orderBy, pagination, include: platformOrderListInclude });
  }
}
