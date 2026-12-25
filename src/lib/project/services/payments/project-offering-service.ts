import { randomUUID } from 'node:crypto';
import type { PrismaClient, ProjectOffering } from '@/generated/prisma';
import { allows } from '@/lib/common/payments/core/coverage';
import { PaymentValidationError } from '@/lib/common/payments/core/errors';
import { CountryService } from '@/lib/common/services/catalog/country-service';
import { createPlanRefs, updatePlanRefs } from '@/lib/common/services/payments/provider-plan-service';
import { ProviderRulesService } from '@/lib/common/services/payments/provider-rules-service';
import { ProjectDAO } from '@/lib/platform/dao/projects/project-dao';
import { ProjectNotFoundError } from '@/lib/platform/services/projects/errors';
import { ProjectOfferingDAO } from '@/lib/project/dao/payments/project-offering-dao';
import { ProjectOfferingPriceDAO } from '@/lib/project/dao/payments/project-offering-price-dao';
import { ProjectOrderDAO } from '@/lib/project/dao/payments/project-order-dao';
import { ProjectPaymentConnectionDAO } from '@/lib/project/dao/payments/project-payment-connection-dao';
import { ProjectSubscriptionDAO } from '@/lib/project/dao/payments/project-subscription-dao';
import type { PaginationInput } from '@/types/common/pagination';
import { InvalidOfferingError, OfferingInUseError, OfferingNotFoundError } from './errors';
import { ProjectPaymentConnectionService } from './project-payment-connection-service';

/** What a creator sells, priced in their own currency. */
export class ProjectOfferingService {
  private readonly projectDAO: ProjectDAO;
  private readonly offeringDAO: ProjectOfferingDAO;
  private readonly offeringPriceDAO: ProjectOfferingPriceDAO;
  private readonly orderDAO: ProjectOrderDAO;
  private readonly subscriptionDAO: ProjectSubscriptionDAO;
  private readonly connectionDAO: ProjectPaymentConnectionDAO;
  private readonly connectionService: ProjectPaymentConnectionService;
  private readonly providerRules: ProviderRulesService;
  private readonly countryService: CountryService;

  constructor(prisma: PrismaClient) {
    this.projectDAO = new ProjectDAO(prisma);
    this.offeringDAO = new ProjectOfferingDAO(prisma);
    this.offeringPriceDAO = new ProjectOfferingPriceDAO(prisma);
    this.orderDAO = new ProjectOrderDAO(prisma);
    this.subscriptionDAO = new ProjectSubscriptionDAO(prisma);
    this.connectionDAO = new ProjectPaymentConnectionDAO(prisma);
    this.connectionService = new ProjectPaymentConnectionService(prisma);
    this.providerRules = new ProviderRulesService(prisma);
    this.countryService = new CountryService(prisma);
  }

  async listOfferings(projectId: string, pagination?: PaginationInput) {
    return this.offeringDAO.listByProject(projectId, { pagination });
  }

  async listActiveOfferings(projectId: string, pagination?: PaginationInput) {
    return this.offeringDAO.listActiveByProject(projectId, { pagination });
  }

  /** For the creator's own screens: each offering with its prices and provider plan refs. */
  async listOfferingsForSetup(projectId: string, pagination?: PaginationInput) {
    const [result, connections] = await Promise.all([
      this.offeringDAO.listByProject(projectId, { pagination }),
      this.connectionDAO.listAllByProject(projectId),
    ]);
    const providerOf = new Map<string, string>(connections.map((c) => [c.id, c.provider]));
    const prices = await this.offeringPriceDAO.listForOfferings(result.data.map((o) => o.id));
    return {
      ...result,
      data: result.data.map((offering) => {
        const own = prices.filter((p) => p.offeringId === offering.id);
        return {
          ...offering,
          prices: own,
          providerRefs: own.flatMap((p) => Object.entries(p.providerPlanRefs as Record<string, string>)
            .map(([scope, providerRef]) => ({ scope, provider: providerOf.get(scope) ?? scope, providerRef }))),
        };
      }),
    };
  }

  async createOffering(
    projectId: string,
    data: { name: string; priceType: 'fixed' | 'custom' | 'recurring'; amountMinor: number; interval?: 'monthly' | 'yearly' },
  ): Promise<ProjectOffering> {
    const project = await this.projectDAO.findById(projectId);
    if (!project) throw new ProjectNotFoundError(projectId);
    if (!Number.isInteger(data.amountMinor) || data.amountMinor < 100) throw new InvalidOfferingError('amountMinor must be an integer of at least 100');
    if (data.priceType === 'recurring' && !data.interval) throw new InvalidOfferingError('recurring offerings require an interval');
    if (data.priceType !== 'recurring' && data.interval) throw new InvalidOfferingError('only recurring offerings may have an interval');

    const { currencyCode } = await this.countryService.getCountry(project.countryCode);
    // External calls before anything is written: a refusal leaves nothing behind
    const providerPlanRefs = data.interval
      ? await createPlanRefs(await this.accountsFor(projectId, currencyCode), {
          name: data.name, amount: { amountMinor: data.amountMinor, currency: currencyCode }, interval: data.interval,
        })
      : {};

    const id = randomUUID();
    const offering = await this.offeringDAO.create({ id, projectId, module: 'shop', moduleItemId: id, name: data.name, isActive: true });
    await this.offeringPriceDAO.create({
      offeringId: id, marketId: null, priceType: data.priceType, amount: data.amountMinor, currencyCode,
      billingMode: data.interval ?? null, providerPlanRefs, isActive: true,
    });
    return offering;
  }

  async updateOffering(projectId: string, offeringId: string, data: { name?: string; isActive?: boolean }): Promise<ProjectOffering> {
    await this.getOffering(projectId, offeringId);
    const updated = await this.offeringDAO.update(offeringId, data);

    const failures: string[] = [];
    for (const { providerPlanRefs } of await this.offeringPriceDAO.listForOffering(offeringId)) {
      failures.push(...await updatePlanRefs(
        providerPlanRefs,
        async (connectionId) => (await this.connectionService.getAdapter(connectionId, { requireEnabled: false })).adapter,
        { name: data.name, active: data.isActive },
      ));
    }
    if (failures.length > 0) throw new PaymentValidationError(`Saved, but ${failures.join('; ')}`);
    return updated;
  }

  async deleteOffering(projectId: string, offeringId: string): Promise<void> {
    await this.getOffering(projectId, offeringId);
    if (await this.orderDAO.existsForOffering(offeringId) || await this.subscriptionDAO.existsForOffering(offeringId)) {
      throw new OfferingInUseError(offeringId);
    }
    await this.offeringDAO.delete(offeringId);
  }

  private async getOffering(projectId: string, offeringId: string): Promise<ProjectOffering> {
    const offering = await this.offeringDAO.findById(offeringId);
    if (offering?.projectId !== projectId) throw new OfferingNotFoundError(offeringId);
    return offering;
  }

  /** The creator's enabled connections that may charge this currency. */
  private async accountsFor(projectId: string, currencyCode: string) {
    const accounts = [];
    for (const { id, provider } of await this.connectionDAO.listEnabledByProject(projectId)) {
      const rule = await this.providerRules.getRule(provider, 'project');
      if (!rule?.isEnabled || !allows(rule.currencies, currencyCode)) continue;
      accounts.push({ scope: id, adapter: (await this.connectionService.getAdapter(id, { requireEnabled: true })).adapter });
    }
    return accounts;
  }
}
