import { paginate, PrismaTransaction } from '@/lib/common/dao';
import { PaginationResult } from '@/types/common/pagination';
import { DatabaseException } from '@/lib/common/exceptions';
import type { PrismaClient, PlatformPayment, Prisma } from '@/generated/prisma';
import type { PlatformPaymentCreateInput, PlatformPaymentListOptions } from './types';

export class PlatformPaymentDAO {
  constructor(private prisma: PrismaClient | PrismaTransaction) {}

  async findByProviderPaymentId(ref: string): Promise<PlatformPayment | null> {
    return this.prisma.platformPayment.findUnique({ where: { providerPaymentId: ref } });
  }

  /** Matches either the recorded payment ref or its charge-level ref (D3: Stripe refunds name pi_…, rows may store in_…). */
  async findByProviderRef(ref: string): Promise<PlatformPayment | null> {
    return this.prisma.platformPayment.findFirst({
      where: { OR: [{ providerPaymentId: ref }, { providerChargeRef: ref }] },
    });
  }

  async setProviderChargeRef(providerPaymentId: string, chargeRef: string): Promise<void> {
    await this.prisma.platformPayment.updateMany({
      where: { providerPaymentId, providerChargeRef: null },
      data: { providerChargeRef: chargeRef },
    });
  }

  async sumForOrder(orderId: string): Promise<number> {
    const result = await this.prisma.platformPayment.aggregate({
      where: { platformOrderId: orderId },
      _sum: { amount: true },
    });
    return result._sum.amount ?? 0;
  }

  async existsForSubscription(subscriptionId: string): Promise<boolean> {
    const count = await this.prisma.platformPayment.count({
      where: { platformSubscriptionId: subscriptionId },
    });
    return count > 0;
  }

  async create(data: PlatformPaymentCreateInput): Promise<PlatformPayment> {
    try {
      return await this.prisma.platformPayment.create({ data });
    } catch (error) {
      throw new DatabaseException(error, 'platform payment');
    }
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
