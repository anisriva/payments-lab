import { paginate, PrismaTransaction } from '@/lib/common/dao';
import { PaginationResult } from '@/types/common/pagination';
import { DatabaseException } from '@/lib/common/exceptions';
import type { PrismaClient, ProjectSubscription, SubscriptionStatus, Prisma } from '@/generated/prisma';
import type { ProjectSubscriptionCreateInput, ProjectSubscriptionListOptions } from './types';
import type { SubscriptionStore, SubscriptionUpdate } from '@/lib/common/dao/payments/stores';

const projectSubscriptionListInclude = {
  projectOfferingPrice: { include: { offering: true } },
} satisfies Prisma.ProjectSubscriptionInclude;

export type ProjectSubscriptionWithOffering = Prisma.ProjectSubscriptionGetPayload<{
  include: typeof projectSubscriptionListInclude;
}>;

export class ProjectSubscriptionDAO implements SubscriptionStore<ProjectSubscription> {
  constructor(private prisma: PrismaClient | PrismaTransaction) {}

  async findById(id: string): Promise<ProjectSubscription | null> {
    return await this.prisma.projectSubscription.findUnique({
      where: { id },
    });
  }

  async findByProviderRef(ref: string): Promise<ProjectSubscription | null> {
    return this.prisma.projectSubscription.findUnique({ where: { providerSubscriptionId: ref } });
  }

  /** Active, or canceled but still inside the period that was paid for. */
  async grantsAccessTo(projectUserId: string, offeringId: string): Promise<boolean> {
    const count = await this.prisma.projectSubscription.count({
      where: {
        projectUserId,
        projectOfferingPrice: { offeringId },
        OR: [
          { status: { in: ['active', 'trialing'] } },
          { status: 'canceled', currentPeriodEnd: { gt: new Date() } },
        ],
      },
    });
    return count > 0;
  }

  async create(data: ProjectSubscriptionCreateInput): Promise<ProjectSubscription> {
    try {
      return await this.prisma.projectSubscription.create({
        data,
      });
    } catch (error) {
      throw new DatabaseException(error, 'project subscription');
    }
  }

  async update(id: string, data: SubscriptionUpdate): Promise<ProjectSubscription> {
    try {
      return await this.prisma.projectSubscription.update({
        where: { id },
        data,
      });
    } catch (error) {
      throw new DatabaseException(error, 'project subscription');
    }
  }

  async updateIfStatus(id: string, from: SubscriptionStatus[], data: SubscriptionUpdate): Promise<boolean> {
    try {
      const { count } = await this.prisma.projectSubscription.updateMany({
        where: { id, status: { in: from } },
        data,
      });
      return count === 1;
    } catch (error) {
      throw new DatabaseException(error, 'project subscription');
    }
  }

  async listIncompleteForOfferingPrice(projectId: string, buyerEmail: string, offeringPriceId: string): Promise<ProjectSubscription[]> {
    return await this.prisma.projectSubscription.findMany({
      where: { projectId, buyerEmail, projectOfferingPriceId: offeringPriceId, status: 'incomplete' },
    });
  }

  async existsForOffering(offeringId: string): Promise<boolean> {
    const count = await this.prisma.projectSubscription.count({
      where: { projectOfferingPrice: { offeringId } },
    });
    return count > 0;
  }

  async existsForProject(projectId: string): Promise<boolean> {
    const count = await this.prisma.projectSubscription.count({
      where: { projectId },
    });
    return count > 0;
  }

  async list(options: ProjectSubscriptionListOptions): Promise<PaginationResult<ProjectSubscriptionWithOffering>> {
    const { pagination, sort, filters } = options;

    const where: Prisma.ProjectSubscriptionWhereInput = {
      projectId: filters.projectId,
      ...(filters.provider && { provider: filters.provider }),
      ...(filters.buyerEmail && { buyerEmail: filters.buyerEmail }),
    };

    const orderBy: Prisma.ProjectSubscriptionOrderByWithRelationInput = sort
      ? { [sort.field]: sort.direction }
      : { createdAt: 'desc' };

    return paginate<
      ProjectSubscriptionWithOffering,
      Prisma.ProjectSubscriptionWhereInput,
      Prisma.ProjectSubscriptionOrderByWithRelationInput
    >(this.prisma.projectSubscription, {
      where,
      orderBy,
      pagination,
      include: projectSubscriptionListInclude,
    });
  }
}
