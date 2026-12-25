import { paginate, PrismaTransaction } from '@/lib/common/dao';
import { PaginationResult } from '@/types/common/pagination';
import { DatabaseException } from '@/lib/common/exceptions';
import type { PrismaClient, ProjectOrder, PaymentStatus, Prisma } from '@/generated/prisma';
import type { ProjectOrderCreateInput, ProjectOrderListOptions } from './types';
import type { OrderStore, OrderUpdate } from '@/lib/common/dao/payments/stores';

const projectOrderListInclude = {
  projectOfferingPrice: { include: { offering: true } },
  payments: { select: { kind: true, amount: true, currencyCode: true } },
} satisfies Prisma.ProjectOrderInclude;

export type ProjectOrderWithOffering = Prisma.ProjectOrderGetPayload<{
  include: typeof projectOrderListInclude;
}>;

export class ProjectOrderDAO implements OrderStore<ProjectOrder> {
  constructor(private prisma: PrismaClient | PrismaTransaction) {}

  async findById(id: string): Promise<ProjectOrder | null> {
    return await this.prisma.projectOrder.findUnique({
      where: { id },
    });
  }

  async findByProviderRef(ref: string): Promise<ProjectOrder | null> {
    return this.prisma.projectOrder.findUnique({ where: { providerOrderId: ref } });
  }

  async hasPaidFor(projectUserId: string, offeringId: string): Promise<boolean> {
    const count = await this.prisma.projectOrder.count({
      where: { projectUserId, status: 'paid', projectOfferingPrice: { offeringId } },
    });
    return count > 0;
  }

  async create(data: ProjectOrderCreateInput): Promise<ProjectOrder> {
    try {
      return await this.prisma.projectOrder.create({
        data,
      });
    } catch (error) {
      throw new DatabaseException(error, 'project order');
    }
  }

  async update(id: string, data: OrderUpdate): Promise<ProjectOrder> {
    try {
      return await this.prisma.projectOrder.update({
        where: { id },
        data,
      });
    } catch (error) {
      throw new DatabaseException(error, 'project order');
    }
  }

  async updateIfStatus(id: string, from: PaymentStatus[], data: OrderUpdate): Promise<boolean> {
    try {
      const { count } = await this.prisma.projectOrder.updateMany({
        where: { id, status: { in: from } },
        data,
      });
      return count === 1;
    } catch (error) {
      throw new DatabaseException(error, 'project order');
    }
  }

  async existsForOffering(offeringId: string): Promise<boolean> {
    const count = await this.prisma.projectOrder.count({
      where: { projectOfferingPrice: { offeringId } },
    });
    return count > 0;
  }

  async existsForProject(projectId: string): Promise<boolean> {
    const count = await this.prisma.projectOrder.count({
      where: { projectId },
    });
    return count > 0;
  }

  async list(options: ProjectOrderListOptions): Promise<PaginationResult<ProjectOrderWithOffering>> {
    const { pagination, sort, filters } = options;

    const where: Prisma.ProjectOrderWhereInput = {
      projectId: filters.projectId,
      ...(filters.provider && { provider: filters.provider }),
    };

    const orderBy: Prisma.ProjectOrderOrderByWithRelationInput = sort
      ? { [sort.field]: sort.direction }
      : { createdAt: 'desc' };

    return paginate<
      ProjectOrderWithOffering,
      Prisma.ProjectOrderWhereInput,
      Prisma.ProjectOrderOrderByWithRelationInput
    >(this.prisma.projectOrder, {
      where,
      orderBy,
      pagination,
      include: projectOrderListInclude,
    });
  }
}
