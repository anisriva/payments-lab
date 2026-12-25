import type { PaymentProvider as DbProvider, PrismaClient, ProjectOrder, ProjectSubscription } from '@/generated/prisma';
import { getPaymentEnvironment } from '@/config/payments/env';
import { allows } from '@/lib/common/payments/core/coverage';
import type { NormalizedEvent } from '@/lib/common/payments/core/contracts/events';
import { requireFeature } from '@/lib/common/payments/core/contracts/features';
import { PaymentValidationError } from '@/lib/common/payments/core/errors';
import { CountryService } from '@/lib/common/services/catalog/country-service';
import { normalizeDiscountCode } from '@/lib/common/services/payments/discount-rules';
import { toDiscountPreview, type AppliedDiscount, type DiscountPreview } from '@/lib/common/services/payments/discount-service';
import { SUBSCRIPTION_TOTAL_CYCLES } from '@/lib/common/services/payments/payment-constants';
import { PaymentEngine, type ClientConfirmationInput, type StartedCheckout } from '@/lib/common/services/payments/payment-engine';
import { projectReturnUrl } from '@/lib/common/services/payments/payment-paths';
import { ensurePlanRef } from '@/lib/common/services/payments/provider-plan-service';
import { ProviderRulesService } from '@/lib/common/services/payments/provider-rules-service';
import { ProjectDAO } from '@/lib/platform/dao/projects/project-dao';
import { ProjectNotFoundError } from '@/lib/platform/services/projects/errors';
import { ProjectDiscountDAO, type ProjectDiscountCreateInput } from '@/lib/project/dao/payments/project-discount-dao';
import { ProjectOfferingDAO } from '@/lib/project/dao/payments/project-offering-dao';
import { ProjectOfferingPriceDAO } from '@/lib/project/dao/payments/project-offering-price-dao';
import { ProjectOrderDAO } from '@/lib/project/dao/payments/project-order-dao';
import { ProjectPaymentDAO } from '@/lib/project/dao/payments/project-payment-dao';
import { ProjectProviderEventDAO } from '@/lib/project/dao/payments/project-provider-event-dao';
import { ProjectSubscriptionDAO } from '@/lib/project/dao/payments/project-subscription-dao';
import { ProjectUserDAO } from '@/lib/project/dao/payments/project-user-dao';
import type { PaginationInput } from '@/types/common/pagination';
import {
  AmountBelowMinimumError, CurrencyNotSupportedError, GatewayNotConnectedError, OfferingNotFoundError, OfferingNotPurchasableError,
  ProjectOrderNotFoundError, ProjectSubscriptionNotFoundError,
} from './errors';
import { ProjectPaymentConnectionService } from './project-payment-connection-service';

interface Purchase {
  provider: string;
  offeringId: string;
  buyerEmail: string;
  discountCode?: string;
}

/** A buyer pays a creator, straight into the creator's own provider account (BYOP). */
export class ProjectPaymentService {
  private readonly projectDAO: ProjectDAO;
  private readonly projectUserDAO: ProjectUserDAO;
  private readonly offeringDAO: ProjectOfferingDAO;
  private readonly offeringPriceDAO: ProjectOfferingPriceDAO;
  private readonly orderDAO: ProjectOrderDAO;
  private readonly subscriptionDAO: ProjectSubscriptionDAO;
  private readonly discountDAO: ProjectDiscountDAO;
  private readonly connectionService: ProjectPaymentConnectionService;
  private readonly providerRules: ProviderRulesService;
  private readonly countryService: CountryService;
  private readonly engine: PaymentEngine<ProjectOrder, ProjectSubscription>;

  constructor(prisma: PrismaClient) {
    this.projectDAO = new ProjectDAO(prisma);
    this.projectUserDAO = new ProjectUserDAO(prisma);
    this.offeringDAO = new ProjectOfferingDAO(prisma);
    this.offeringPriceDAO = new ProjectOfferingPriceDAO(prisma);
    this.orderDAO = new ProjectOrderDAO(prisma);
    this.subscriptionDAO = new ProjectSubscriptionDAO(prisma);
    this.discountDAO = new ProjectDiscountDAO(prisma);
    this.connectionService = new ProjectPaymentConnectionService(prisma);
    this.providerRules = new ProviderRulesService(prisma);
    this.countryService = new CountryService(prisma);
    this.engine = new PaymentEngine(prisma, {
      flow: 'project',
      stores: (db) => ({
        orders: new ProjectOrderDAO(db),
        subscriptions: new ProjectSubscriptionDAO(db),
        ledger: new ProjectPaymentDAO(db),
      }),
      events: new ProjectProviderEventDAO(prisma),
      discounts: this.discountDAO,
      adapterFor: async (record) => (await this.connectionService.getAdapter(record.connectionId, { requireEnabled: false })).adapter,
      unfinishedLike: (sub) => this.subscriptionDAO.listIncompleteForOfferingPrice(sub.projectId, sub.buyerEmail, sub.projectOfferingPriceId),
      // fulfilOrder: not needed while access is computed (ProjectAccessService). Physical goods would hook in here.
    });
  }

  // ── Checkout ──

  async startOrder(projectId: string, input: Purchase & { amountMinor?: number }): Promise<StartedCheckout> {
    const { project, offering, price } = await this.getPurchasable(projectId, input.offeringId);
    if (price.priceType === 'recurring') throw new OfferingNotPurchasableError(offering.name);
    const amountMinor = chargeable(price, input.amountMinor);

    const { connection, adapter } = await this.getAccount(projectId, input.provider, price.currencyCode);
    requireFeature(adapter, 'checkout.one_time', 'one-time checkout');
    if (price.priceType === 'custom') requireFeature(adapter, 'checkout.custom_amount', 'custom amounts');

    const buyer = await this.projectUserDAO.ensure(projectId, input.buyerEmail);
    const applied = await this.applyDiscount(projectId, input.discountCode, {
      manifest: adapter.manifest, buyerId: buyer.id,
      priceId: price.id, kind: 'one_time', currency: price.currencyCode, amountMinor,
    });
    const order = await this.orderDAO.create({
      projectId, projectUserId: buyer.id, buyerEmail: input.buyerEmail, projectOfferingPriceId: price.id,
      connectionId: connection.id, provider: connection.provider, environment: getPaymentEnvironment(),
      unitAmount: amountMinor, currencyCode: price.currencyCode,
      amount: applied?.finalAmountMinor ?? amountMinor,
      discountId: applied?.discount.id, discountAmount: applied?.discountAmountMinor,
    });
    return this.engine.openOrder(order, adapter, {
      merchantName: project.name,
      amount: { amountMinor, currency: price.currencyCode },
      description: offering.name,
      returnUrl: projectReturnUrl(projectId, 'orders', order.id, connection.provider),
      buyer: { email: input.buyerEmail },
      context: { projectId },
    }, applied);
  }

  /** One open checkout per buyer and price: an unfinished one is replaced. */
  async startSubscription(projectId: string, input: Purchase): Promise<StartedCheckout> {
    const { project, offering, price } = await this.getPurchasable(projectId, input.offeringId);
    if (price.priceType !== 'recurring' || !price.billingMode) throw new OfferingNotPurchasableError(offering.name);

    const { connection, adapter } = await this.getAccount(projectId, input.provider, price.currencyCode);
    requireFeature(adapter, 'subscription.create', 'subscriptions');

    const buyer = await this.projectUserDAO.ensure(projectId, input.buyerEmail);
    const applied = await this.applyDiscount(projectId, input.discountCode, {
      manifest: adapter.manifest, buyerId: buyer.id,
      priceId: price.id, kind: 'recurring', currency: price.currencyCode, amountMinor: price.amount,
    });
    const planRef = await ensurePlanRef({
      providerPlanRefs: price.providerPlanRefs, scope: connection.id, adapter,
      plan: { name: offering.name, amount: { amountMinor: price.amount, currency: price.currencyCode }, interval: price.billingMode },
      persist: (providerPlanRefs) => this.offeringPriceDAO.update(price.id, { providerPlanRefs }),
    });

    await this.engine.supersede(await this.subscriptionDAO.listIncompleteForOfferingPrice(projectId, input.buyerEmail, price.id));
    const subscription = await this.subscriptionDAO.create({
      projectId, projectUserId: buyer.id, buyerEmail: input.buyerEmail, projectOfferingPriceId: price.id,
      connectionId: connection.id, provider: connection.provider, environment: getPaymentEnvironment(),
      discountId: applied?.discount.id, discountAmount: applied?.discountAmountMinor,
    });
    return this.engine.openSubscription(subscription, adapter, {
      merchantName: project.name,
      planRef,
      interval: price.billingMode,
      totalCycles: SUBSCRIPTION_TOTAL_CYCLES[price.billingMode],
      description: offering.name,
      returnUrl: projectReturnUrl(projectId, 'subscriptions', subscription.id, connection.provider),
      buyer: { email: input.buyerEmail },
      context: { projectId },
    }, applied);
  }

  // ── Records ──

  listOrders({ pagination, ...filters }: { projectId: string; provider?: DbProvider; pagination?: PaginationInput }) {
    return this.orderDAO.list({ pagination, filters });
  }

  listSubscriptions({ pagination, ...filters }: { projectId: string; provider?: DbProvider; buyerEmail?: string; pagination?: PaginationInput }) {
    return this.subscriptionDAO.list({ pagination, filters });
  }

  async syncOrder(projectId: string, id: string) { return this.engine.syncOrder(await this.getOrder(projectId, id)); }
  async refreshOrder(projectId: string, id: string) { return this.engine.refreshOrder(await this.getOrder(projectId, id)); }
  async confirmOrder(projectId: string, id: string, confirmation: ClientConfirmationInput) {
    return this.engine.confirmOrder(await this.getOrder(projectId, id), confirmation);
  }

  async syncSubscription(projectId: string, id: string) { return this.engine.syncSubscription(await this.getSubscription(projectId, id)); }
  async refreshSubscription(projectId: string, id: string) { return this.engine.refreshSubscription(await this.getSubscription(projectId, id)); }
  async confirmSubscription(projectId: string, id: string, confirmation: ClientConfirmationInput) {
    return this.engine.confirmSubscription(await this.getSubscription(projectId, id), confirmation);
  }
  async cancelSubscription(projectId: string, id: string, atPeriodEnd: boolean) {
    return this.engine.cancelSubscription(await this.getSubscription(projectId, id), atPeriodEnd);
  }

  // ── Discounts ──

  listDiscounts(projectId: string) {
    return this.discountDAO.listByProject(projectId);
  }

  async createDiscount(projectId: string, input: Omit<ProjectDiscountCreateInput, 'projectId'>) {
    const code = normalizeDiscountCode(input.code);
    if (await this.discountDAO.findByCode(projectId, code)) throw new PaymentValidationError(`Discount code ${code} already exists`);
    return this.discountDAO.create({ ...input, projectId, code });
  }

  async setDiscountActive(projectId: string, id: string, isActive: boolean) {
    const discount = await this.discountDAO.findById(id);
    if (discount?.projectId !== projectId) throw new PaymentValidationError('Discount not found');
    return this.discountDAO.setActive(id, isActive);
  }

  /** The checkout's "Apply" button: same price, same provider, same rules as starting the checkout. */
  async previewDiscount(projectId: string, input: Omit<Purchase, 'discountCode'> & { code: string; amountMinor?: number }): Promise<DiscountPreview> {
    const { price } = await this.getPurchasable(projectId, input.offeringId);
    const { adapter } = await this.getAccount(projectId, input.provider, price.currencyCode);
    const buyer = await this.projectUserDAO.findByEmail(projectId, input.buyerEmail);
    const applied = await this.applyDiscount(projectId, input.code, {
      manifest: adapter.manifest, buyerId: buyer?.id,
      priceId: price.id, kind: price.priceType === 'recurring' ? 'recurring' : 'one_time',
      currency: price.currencyCode, amountMinor: chargeable(price, input.amountMinor),
    });
    return toDiscountPreview(applied!, price.currencyCode);
  }

  // ── Events (PaymentWebhookService) ──

  applyEvent(event: NormalizedEvent, connectionId?: string) {
    // A project event without a connection could reach another creator's records
    if (!connectionId) throw new PaymentValidationError('A project event needs its connection');
    return this.engine.applyEvent(event, connectionId);
  }
  setChargeRef(providerPaymentId: string, chargeRef: string) { return this.engine.setChargeRef(providerPaymentId, chargeRef); }

  // ── Helpers: every lookup is limited to the project ──

  private async getOrder(projectId: string, id: string): Promise<ProjectOrder> {
    const order = await this.orderDAO.findById(id);
    if (order?.projectId !== projectId) throw new ProjectOrderNotFoundError(id);
    return order;
  }

  private async getSubscription(projectId: string, id: string): Promise<ProjectSubscription> {
    const subscription = await this.subscriptionDAO.findById(id);
    if (subscription?.projectId !== projectId) throw new ProjectSubscriptionNotFoundError(id);
    return subscription;
  }

  /** An active offering and the price that applies in the project's market. */
  private async getPurchasable(projectId: string, offeringId: string) {
    const [project, offering] = await Promise.all([this.projectDAO.findById(projectId), this.offeringDAO.findById(offeringId)]);
    if (!project) throw new ProjectNotFoundError(projectId);
    if (offering?.projectId !== projectId || !offering.isActive) throw new OfferingNotFoundError(offeringId);
    const market = await this.countryService.getMarket(project.countryCode);
    const price = await this.offeringPriceDAO.resolveForMarket(offering.id, market.id);
    if (!price) throw new OfferingNotPurchasableError(offering.name);
    return { project, offering, price };
  }

  /** The creator's enabled account at this provider, if the project rules let it charge this currency. */
  private async getAccount(projectId: string, provider: string, currencyCode: string) {
    const connection = await this.connectionService.getForProject(projectId, provider);
    if (!connection?.isEnabled) throw new GatewayNotConnectedError(provider);
    const rule = await this.providerRules.getRule(connection.provider, 'project');
    if (rule && !allows(rule.currencies, currencyCode)) throw new CurrencyNotSupportedError(provider, currencyCode);
    return this.connectionService.getAdapter(connection.id, { requireEnabled: true });
  }

  private async applyDiscount(
    projectId: string,
    code: string | undefined,
    purchase: Omit<Parameters<PaymentEngine<ProjectOrder, ProjectSubscription>['discounts']['validate']>[1], 'code'>,
  ): Promise<AppliedDiscount | null> {
    if (!code) return null;
    return this.engine.discounts.validate(await this.discountDAO.findByCode(projectId, normalizeDiscountCode(code)), { ...purchase, code });
  }
}

/** The price, or what the buyer typed for "pay what you want" (never below the minimum). */
function chargeable(price: { priceType: string; amount: number }, typed?: number): number {
  if (price.priceType !== 'custom') return price.amount;
  if (typed === undefined || !Number.isInteger(typed) || typed < price.amount) throw new AmountBelowMinimumError(price.amount);
  return typed;
}
