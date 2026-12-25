import type { PrismaClient } from '@/generated/prisma';
import type { PrismaTransaction } from '@/lib/common/dao';
import { ProjectOfferingDAO } from '@/lib/project/dao/payments/project-offering-dao';
import { ProjectOrderDAO } from '@/lib/project/dao/payments/project-order-dao';
import { ProjectSubscriptionDAO } from '@/lib/project/dao/payments/project-subscription-dao';

/** "May this buyer open this item?" Computed from payments on every call, never stored. */
export class ProjectAccessService {
  private readonly offeringDAO: ProjectOfferingDAO;
  private readonly orderDAO: ProjectOrderDAO;
  private readonly subscriptionDAO: ProjectSubscriptionDAO;

  constructor(prisma: PrismaClient | PrismaTransaction) {
    this.offeringDAO = new ProjectOfferingDAO(prisma);
    this.orderDAO = new ProjectOrderDAO(prisma);
    this.subscriptionDAO = new ProjectSubscriptionDAO(prisma);
  }

  /** No active offering for an item means it is free. A fully refunded order no longer counts. */
  async hasAccess(input: { projectId: string; projectUserId: string; module: string; moduleItemId: string }): Promise<boolean> {
    const offering = await this.offeringDAO.findActiveForItem(input.projectId, input.module, input.moduleItemId);
    if (!offering) return true;
    return (await this.orderDAO.hasPaidFor(input.projectUserId, offering.id))
      || (await this.subscriptionDAO.grantsAccessTo(input.projectUserId, offering.id));
  }
}
