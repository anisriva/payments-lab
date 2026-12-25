import { paginate, PrismaTransaction } from '@/lib/common/dao';
import { PaginationResult } from '@/types/common/pagination';
import { DatabaseException } from '@/lib/common/exceptions';
import type { PrismaClient, ProjectPayment, Prisma } from '@/generated/prisma';
import type { LedgerEntry, LedgerRow, LedgerStore } from '@/lib/common/dao/payments/stores';

/** Audience columns (projectOrderId, projectSubscriptionId) as the engine's neutral row. */
const toLedgerRow = (row: ProjectPayment): LedgerRow => ({
  id: row.id,
  orderId: row.projectOrderId,
  subscriptionId: row.projectSubscriptionId,
  provider: row.provider,
  providerPaymentId: row.providerPaymentId,
  amount: row.amount,
  currencyCode: row.currencyCode,
});

export class ProjectPaymentDAO implements LedgerStore {
  constructor(private prisma: PrismaClient | PrismaTransaction) {}

  async findByProviderPaymentId(ref: string): Promise<LedgerRow | null> {
    const row = await this.prisma.projectPayment.findUnique({ where: { providerPaymentId: ref } });
    return row && toLedgerRow(row);
  }

  async findByProviderRef(ref: string): Promise<LedgerRow | null> {
    const row = await this.prisma.projectPayment.findFirst({ where: { OR: [{ providerPaymentId: ref }, { providerChargeRef: ref }] } });
    return row && toLedgerRow(row);
  }

  async record({ owner, ...entry }: LedgerEntry): Promise<void> {
    try {
      await this.prisma.projectPayment.create({
        data: {
          ...entry,
          projectId: owner.projectId,
          provider: owner.provider,
          projectOrderId: 'orderId' in owner ? owner.orderId : undefined,
          projectSubscriptionId: 'subscriptionId' in owner ? owner.subscriptionId : undefined,
        },
      });
    } catch (error) {
      throw new DatabaseException(error, 'project payment');
    }
  }

  async setAmount(id: string, amount: number, currencyCode: string): Promise<void> {
    try {
      await this.prisma.projectPayment.update({ where: { id }, data: { amount, currencyCode } });
    } catch (error) {
      throw new DatabaseException(error, 'project payment');
    }
  }

  async setProviderChargeRef(providerPaymentId: string, chargeRef: string): Promise<void> {
    try {
      await this.prisma.projectPayment.updateMany({ where: { providerPaymentId }, data: { providerChargeRef: chargeRef } });
    } catch (error) {
      throw new DatabaseException(error, 'project payment');
    }
  }

  async existsForSubscription(subscriptionId: string): Promise<boolean> {
    return (await this.prisma.projectPayment.count({ where: { projectSubscriptionId: subscriptionId } })) > 0;
  }

  async sumForOrder(orderId: string): Promise<number> {
    const { _sum } = await this.prisma.projectPayment.aggregate({ where: { projectOrderId: orderId }, _sum: { amount: true } });
    return _sum.amount ?? 0;
  }

  async list(options: { projectId: string; pagination?: { page: number; limit: number } }): Promise<PaginationResult<ProjectPayment>> {
    const where: Prisma.ProjectPaymentWhereInput = { projectId: options.projectId };
    const orderBy: Prisma.ProjectPaymentOrderByWithRelationInput = { createdAt: 'desc' };
    return paginate<ProjectPayment, Prisma.ProjectPaymentWhereInput, Prisma.ProjectPaymentOrderByWithRelationInput>(
      this.prisma.projectPayment, { where, orderBy, pagination: options.pagination },
    );
  }
}
