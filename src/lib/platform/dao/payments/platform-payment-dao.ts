import { paginate, PrismaTransaction } from '@/lib/common/dao';
import { PaginationResult } from '@/types/common/pagination';
import { DatabaseException } from '@/lib/common/exceptions';
import type { PrismaClient, PlatformPayment, Prisma } from '@/generated/prisma';
import type { PlatformPaymentListOptions } from './types';
import type { LedgerEntry, LedgerRow, LedgerStore } from '@/lib/common/dao/payments/stores';

/** Audience columns (platformOrderId, platformSubscriptionId) as the engine's neutral row. */
const toLedgerRow = (row: PlatformPayment): LedgerRow => ({
  id: row.id,
  orderId: row.platformOrderId,
  subscriptionId: row.platformSubscriptionId,
  provider: row.provider,
  providerPaymentId: row.providerPaymentId,
  amount: row.amount,
  currencyCode: row.currencyCode,
});

export class PlatformPaymentDAO implements LedgerStore {
  constructor(private prisma: PrismaClient | PrismaTransaction) {}

  async findByProviderPaymentId(ref: string): Promise<LedgerRow | null> {
    const row = await this.prisma.platformPayment.findUnique({ where: { providerPaymentId: ref } });
    return row && toLedgerRow(row);
  }

  async findByProviderRef(ref: string): Promise<LedgerRow | null> {
    const row = await this.prisma.platformPayment.findFirst({ where: { OR: [{ providerPaymentId: ref }, { providerChargeRef: ref }] } });
    return row && toLedgerRow(row);
  }

  async record({ owner, ...entry }: LedgerEntry): Promise<void> {
    try {
      await this.prisma.platformPayment.create({
        data: {
          ...entry,
          projectId: owner.projectId,
          provider: owner.provider,
          environment: owner.environment,
          platformOrderId: 'orderId' in owner ? owner.orderId : undefined,
          platformSubscriptionId: 'subscriptionId' in owner ? owner.subscriptionId : undefined,
        },
      });
    } catch (error) {
      throw new DatabaseException(error, 'platform payment');
    }
  }

  async setAmount(id: string, amount: number, currencyCode: string): Promise<void> {
    try {
      await this.prisma.platformPayment.update({ where: { id }, data: { amount, currencyCode } });
    } catch (error) {
      throw new DatabaseException(error, 'platform payment');
    }
  }

  async setProviderChargeRef(providerPaymentId: string, chargeRef: string): Promise<void> {
    try {
      await this.prisma.platformPayment.updateMany({ where: { providerPaymentId }, data: { providerChargeRef: chargeRef } });
    } catch (error) {
      throw new DatabaseException(error, 'platform payment');
    }
  }

  async existsForSubscription(subscriptionId: string): Promise<boolean> {
    return (await this.prisma.platformPayment.count({ where: { platformSubscriptionId: subscriptionId } })) > 0;
  }

  async sumForOrder(orderId: string): Promise<number> {
    const { _sum } = await this.prisma.platformPayment.aggregate({ where: { platformOrderId: orderId }, _sum: { amount: true } });
    return _sum.amount ?? 0;
  }

  async list(options: PlatformPaymentListOptions = {}): Promise<PaginationResult<PlatformPayment>> {
    const { pagination, sort, filters = {} } = options;

    const where: Prisma.PlatformPaymentWhereInput = {
      ...(filters.provider && { provider: filters.provider }),
      ...(filters.projectId && { projectId: filters.projectId }),
    };

    const orderBy: Prisma.PlatformPaymentOrderByWithRelationInput = sort
      ? { [sort.field]: sort.direction }
      : { createdAt: 'desc' };

    return paginate<
      PlatformPayment,
      Prisma.PlatformPaymentWhereInput,
      Prisma.PlatformPaymentOrderByWithRelationInput
    >(this.prisma.platformPayment, { where, orderBy, pagination });
  }
}
