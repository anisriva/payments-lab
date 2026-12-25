import { paginate, PrismaTransaction } from '@/lib/common/dao';
import { PaginationResult } from '@/types/common/pagination';
import { DatabaseException } from '@/lib/common/exceptions';
import type { PrismaClient, ProjectPayment, PaymentKind, PaymentProvider, Prisma } from '@/generated/prisma';

export class ProjectPaymentDAO {
  constructor(private prisma: PrismaClient | PrismaTransaction) {}

  async findByProviderPaymentId(ref: string): Promise<ProjectPayment | null> {
    return this.prisma.projectPayment.findUnique({ where: { providerPaymentId: ref } });
  }

  /** Matches either the recorded payment ref or its charge-level ref (D3: Stripe refunds name pi_…, rows may store in_…). */
  async findByProviderRef(ref: string): Promise<ProjectPayment | null> {
    return this.prisma.projectPayment.findFirst({
      where: { OR: [{ providerPaymentId: ref }, { providerChargeRef: ref }] },
    });
  }

  async setProviderChargeRef(providerPaymentId: string, chargeRef: string): Promise<void> {
    await this.prisma.projectPayment.updateMany({
      where: { providerPaymentId, providerChargeRef: null },
      data: { providerChargeRef: chargeRef },
    });
  }

  async sumForOrder(orderId: string): Promise<number> {
    const result = await this.prisma.projectPayment.aggregate({
      where: { projectOrderId: orderId },
      _sum: { amount: true },
    });
    return result._sum.amount ?? 0;
  }

  async existsForSubscription(subscriptionId: string): Promise<boolean> {
    return (await this.prisma.projectPayment.count({ where: { projectSubscriptionId: subscriptionId } })) > 0;
  }

  async create(data: {
    projectId: string;
    kind: PaymentKind;
    provider: PaymentProvider;
    providerPaymentId: string;
    providerChargeRef?: string | null;
    refundOfPaymentId?: string | null;
    amount: number;
    currencyCode: string;
    projectOrderId?: string | null;
    projectSubscriptionId?: string | null;
  }): Promise<ProjectPayment> {
    try {
      return await this.prisma.projectPayment.create({ data });
    } catch (error) {
      throw new DatabaseException(error, 'project payment');
    }
  }

  async list(options: { projectId: string; pagination?: { page: number; limit: number } }): Promise<PaginationResult<ProjectPayment>> {
    const where: Prisma.ProjectPaymentWhereInput = { projectId: options.projectId };
    const orderBy: Prisma.ProjectPaymentOrderByWithRelationInput = { createdAt: 'desc' };
    return paginate<ProjectPayment, Prisma.ProjectPaymentWhereInput, Prisma.ProjectPaymentOrderByWithRelationInput>(
      this.prisma.projectPayment, { where, orderBy, pagination: options.pagination },
    );
  }
}
