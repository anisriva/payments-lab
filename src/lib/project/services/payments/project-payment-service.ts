import { randomUUID } from 'node:crypto';
import type { PrismaClient, ProjectOffering, ProjectOrder, ProjectSubscription } from '@/generated/prisma';
import type { PrismaTransaction } from '@/lib/common/dao';
import { ProjectDAO } from '@/lib/platform/dao/projects/project-dao';
import { ProjectOfferingDAO } from '@/lib/project/dao/payments/project-offering-dao';
import { ProjectOfferingPriceDAO } from '@/lib/project/dao/payments/project-offering-price-dao';
import { ProjectPaymentDAO } from '@/lib/project/dao/payments/project-payment-dao';
import { ProjectProviderEventDAO } from '@/lib/project/dao/payments/project-provider-event-dao';
import { ProjectOrderDAO } from '@/lib/project/dao/payments/project-order-dao';
import { ProjectSubscriptionDAO } from '@/lib/project/dao/payments/project-subscription-dao';
import { ProjectPaymentConnectionDAO } from '@/lib/project/dao/payments/project-payment-connection-dao';
import { ProjectDiscountDAO, type ProjectDiscountCreateInput } from '@/lib/project/dao/payments/project-discount-dao';
import { assertDiscountUsable, normalizeDiscountCode, providerDiscountMissing } from '@/lib/common/services/payments/discount-rules';
import { UniqueConstraintException } from '@/lib/common/exceptions';
import type { PaymentProvider as ProviderAdapter, BillingInterval } from '@/lib/common/payments/core/contracts/provider';
import { ProjectPaymentConnectionService } from './project-payment-connection-service';
import { ensurePlanRef, readPlanRef } from '@/lib/common/services/payments/provider-plan-service';
import { ProviderRulesService } from '@/lib/common/services/payments/provider-rules-service';
import { CountryService } from '@/lib/common/services/catalog/country-service';
import {
  canMovePayment,
  paymentFromStates,
  subscriptionFromStates,
  LIVE_SUBSCRIPTION_STATUSES,
} from '@/lib/common/services/payments/payment-transitions';
import { SUBSCRIPTION_TOTAL_CYCLES } from '@/lib/common/services/payments/payment-constants';
import { checkoutReturnUrl } from '@/lib/common/services/payments/payment-config';
import { getPaymentEnvironment } from '@/config/payments/env';
import { currencyAllowed } from '@/lib/common/payments/core/coverage';
import { supports } from '@/lib/common/payments/core/contracts/features';
import { getManifest } from '@/lib/common/payments/core/registry.server';
import { InvalidPaymentSignatureError, PaymentCapabilityNotSupportedError, PaymentValidationError } from '@/lib/common/payments/core/errors';
import type { CheckoutInstruction } from '@/lib/common/payments/core/contracts/checkout';
import type { NormalizedEvent } from '@/lib/common/payments/core/contracts/events';
import type { PaginationInput } from '@/types/common/pagination';
import type { PaymentProvider as DbProvider } from '@/generated/prisma';
import { ProjectNotFoundError } from '@/lib/platform/services/projects/errors';
import {
  AmountBelowMinimumError,
  CurrencyNotSupportedError,
  GatewayNotConnectedError,
  InvalidOfferingError,
  OfferingInUseError,
  OfferingNotFoundError,
  OfferingNotPurchasableError,
  ProjectOrderNotFoundError,
  ProjectSubscriptionNotFoundError,
} from './errors';
import { PaymentNotStartedError } from '@/lib/platform/services/payments/errors';
import { log } from '@/lib/common/utils';

export class ProjectPaymentService {
  private projectDAO: ProjectDAO;
  private offeringDAO: ProjectOfferingDAO;
  private offeringPriceDAO: ProjectOfferingPriceDAO;
  private paymentDAO: ProjectPaymentDAO;
  private eventDAO: ProjectProviderEventDAO;
  private orderDAO: ProjectOrderDAO;
  private subscriptionDAO: ProjectSubscriptionDAO;
  private connectionDAO: ProjectPaymentConnectionDAO;
  private discountDAO: ProjectDiscountDAO;
  private connectionService: ProjectPaymentConnectionService;
  private providerRulesService: ProviderRulesService;
  private countryService: CountryService;

  constructor(private readonly prisma: PrismaClient) {
    this.projectDAO = new ProjectDAO(prisma);
    this.offeringDAO = new ProjectOfferingDAO(prisma);
    this.offeringPriceDAO = new ProjectOfferingPriceDAO(prisma);
    this.paymentDAO = new ProjectPaymentDAO(prisma);
    this.eventDAO = new ProjectProviderEventDAO(prisma);
    this.orderDAO = new ProjectOrderDAO(prisma);
    this.subscriptionDAO = new ProjectSubscriptionDAO(prisma);
    this.connectionDAO = new ProjectPaymentConnectionDAO(prisma);
    this.discountDAO = new ProjectDiscountDAO(prisma);
    this.connectionService = new ProjectPaymentConnectionService(prisma);
    this.providerRulesService = new ProviderRulesService(prisma);
    this.countryService = new CountryService(prisma);
  }

  async listOfferings(projectId: string, pagination?: PaginationInput) {
    return this.offeringDAO.listByProject(projectId, { pagination });
  }

  async listActiveOfferings(projectId: string, pagination?: PaginationInput) {
    return this.offeringDAO.listActiveByProject(projectId, { pagination });
  }

  async listOfferingsForSetup(projectId: string, pagination?: PaginationInput) {
    const [result, connections] = await Promise.all([
      this.offeringDAO.listByProject(projectId, { pagination }),
      this.connectionDAO.listAllByProject(projectId),
    ]);
    const byId = new Map(connections.map((c) => [c.id, c.provider]));
    const allPrices = await this.offeringPriceDAO.listForOfferings(result.data.map((o) => o.id));
    const pricesByOffering = new Map<string, typeof allPrices>();
    for (const p of allPrices) {
      const list = pricesByOffering.get(p.offeringId) ?? [];
      list.push(p);
      pricesByOffering.set(p.offeringId, list);
    }
    return {
      ...result,
      data: result.data.map((o) => {
        const prices = pricesByOffering.get(o.id) ?? [];
        return {
          ...o,
          prices,
          providerRefs: prices.flatMap((pr) =>
            Object.entries((pr.providerPlanRefs ?? {}) as Record<string, string>).map(
              ([connectionId, providerRef]) => ({ scope: connectionId, provider: byId.get(connectionId) ?? connectionId, providerRef }),
            )),
        };
      }),
    };
  }

  async listOrders(input: { projectId: string; provider?: DbProvider; pagination?: PaginationInput }) {
    return this.orderDAO.list({ pagination: input.pagination, filters: { projectId: input.projectId, provider: input.provider } });
  }

  async listSubscriptions(input: { projectId: string; provider?: DbProvider; buyerEmail?: string; pagination?: PaginationInput }) {
    return this.subscriptionDAO.list({ pagination: input.pagination, filters: { projectId: input.projectId, provider: input.provider, buyerEmail: input.buyerEmail } });
  }

  async createOffering(projectId: string, data: { name: string; priceType: 'fixed' | 'custom' | 'recurring'; amountMinor: number; interval?: 'monthly' | 'yearly' }) {
    const project = await this.projectDAO.findById(projectId);
    if (!project) throw new ProjectNotFoundError(projectId);
    if (!Number.isInteger(data.amountMinor) || data.amountMinor < 100) {
      throw new InvalidOfferingError('amountMinor must be an integer of at least 100');
    }
    if (data.priceType === 'recurring' && !data.interval) {
      throw new InvalidOfferingError('recurring offerings require an interval');
    }
    if (data.priceType !== 'recurring' && data.interval) {
      throw new InvalidOfferingError('only recurring offerings may have an interval');
    }

    const currencyCode = (await this.countryService.getCountry(project.countryCode)).currencyCode;
    const offeringId = randomUUID();
    const priceId = data.priceType === 'recurring' ? randomUUID() : undefined;
    const providerPlanRefs: Record<string, string> = {};

    // Eager plan creation at every enabled connection that supports it
    // (external calls — outside any transaction; any failure aborts the create)
    if (data.priceType === 'recurring') {
      const connections = await this.connectionDAO.listEnabledByProject(projectId);
      for (const connection of connections) {
        const rule = await this.providerRulesService.getRule(connection.provider, 'project');
        if (!rule?.isEnabled || !currencyAllowed(rule.currencies, currencyCode)) continue;
        const { adapter } = await this.connectionService.getAdapter(connection.id, { requireEnabled: true });
        if (!supports(adapter.manifest, 'subscription_plan.create')) continue;
        const { providerRef } = await adapter.createSubscriptionPlan!({
          name: data.name,
          amount: { amountMinor: data.amountMinor, currency: currencyCode },
          interval: data.interval!,
        });
        providerPlanRefs[connection.id] = providerRef;
      }
    }

    const offering = await this.offeringDAO.create({
      id: offeringId, projectId, module: 'shop', moduleItemId: offeringId,
      name: data.name, isActive: true,
    });
    await this.offeringPriceDAO.create({
      id: priceId, offeringId: offering.id, marketId: null, priceType: data.priceType,
      amount: data.amountMinor, currencyCode, billingMode: data.interval ?? null,
      providerPlanRefs, isActive: true,
    });
    return offering;
  }

  async updateOffering(
    projectId: string,
    offeringId: string,
    data: { name?: string; isActive?: boolean },
  ): Promise<ProjectOffering> {
    const offering = await this.offeringDAO.findById(offeringId);
    if (!offering || offering.projectId !== projectId) throw new OfferingNotFoundError(offeringId);
    const updated = await this.offeringDAO.update(offeringId, data);

    // Propagate the same fields to every provider plan object (name → { name }, isActive → { active }).
    // Providers without subscription_plan.update are skipped — their manifest carries the manual step.
    const planUpdate = {
      ...(data.name !== undefined && { name: data.name }),
      ...(data.isActive !== undefined && { active: data.isActive }),
    };
    if (Object.keys(planUpdate).length > 0) {
      for (const price of await this.offeringPriceDAO.listForOffering(offeringId)) {
        const refs = price.providerPlanRefs;
        if (!refs || typeof refs !== 'object') continue;
        for (const [connectionId, ref] of Object.entries(refs as Record<string, unknown>)) {
          if (typeof ref !== 'string' || ref.length === 0) continue;
          const { adapter } = await this.connectionService.getAdapter(connectionId, { requireEnabled: false });
          if (!supports(adapter.manifest, 'subscription_plan.update')) continue;
          await adapter.updateSubscriptionPlan!(ref, planUpdate);
        }
      }
    }
    return updated;
  }

  async deleteOffering(projectId: string, offeringId: string): Promise<void> {
    const offering = await this.offeringDAO.findById(offeringId);
    if (!offering || offering.projectId !== projectId) throw new OfferingNotFoundError(offeringId);
    if (
      (await this.orderDAO.existsForOffering(offeringId)) ||
      (await this.subscriptionDAO.existsForOffering(offeringId))
    ) {
      throw new OfferingInUseError(offeringId);
    }
    await this.offeringDAO.delete(offeringId);
  }

  private async getActiveConnection(projectId: string, provider: string) {
    const connection = await this.connectionService.getForProject(projectId, provider);
    if (!connection || !connection.isEnabled) throw new GatewayNotConnectedError(provider);
    return this.connectionService.getAdapter(connection.id, { requireEnabled: true });
  }

  private async assertCurrencySupported(provider: DbProvider, currencyCode: string) {
    const rule = await this.providerRulesService.getRule(provider, 'project');
    const covered = rule?.currencies ?? '*';
    if (!currencyAllowed(covered, currencyCode)) {
      throw new CurrencyNotSupportedError(provider, currencyCode);
    }
  }

  // ── Discounts ────────────────────────────────────────────────────────────

  async listDiscounts(projectId: string) {
    return this.discountDAO.listByProject(projectId);
  }

  async createDiscount(projectId: string, input: Omit<ProjectDiscountCreateInput, 'projectId' | 'code'> & { code: string }) {
    const normalized = normalizeDiscountCode(input.code);
    const existing = await this.discountDAO.findByCode(projectId, normalized);
    if (existing) throw new PaymentValidationError(`Discount code ${normalized} already exists`);
    return this.discountDAO.create({ ...input, projectId, code: normalized });
  }

  async setDiscountActive(projectId: string, discountId: string, isActive: boolean) {
    const discount = await this.discountDAO.findById(discountId);
    if (!discount || discount.projectId !== projectId) throw new PaymentValidationError('Discount not found');
    return this.discountDAO.setActive(discountId, isActive);
  }

  /**
   * Validate a discount code against a resolved price + buyer. Throws
   * PaymentValidationError on any rule violation; returns the discounted amounts.
   */
  async validateDiscount(input: {
    projectId: string;
    code: string;
    provider: string;
    priceId: string;
    kind: 'one_time' | 'recurring';
    currency: string;
    amountMinor: number;
    projectUserId?: string;
  }) {
    const discount = await this.discountDAO.findByCode(input.projectId, normalizeDiscountCode(input.code));
    if (!discount) throw new PaymentValidationError(`Discount code ${input.code} is not valid`);
    const { adapter } = await this.getActiveConnection(input.projectId, input.provider);
    const restrictedPriceIds = discount.prices.map((p) => p.projectOfferingPriceId);
    const [redemptions, buyerRedemptions] = await Promise.all([
      this.discountDAO.countRedemptions(discount.id),
      input.projectUserId ? this.discountDAO.countRedemptionsForUser(discount.id, input.projectUserId) : 0,
    ]);
    return assertDiscountUsable(discount, {
      priceId: input.priceId,
      restrictedPriceIds,
      kind: input.kind,
      currency: input.currency,
      amountMinor: input.amountMinor,
      manifest: adapter.manifest,
      redemptions,
      buyerRedemptions,
    });
  }

  /** "Apply" preview — resolves the offering's market price the same way the start methods do. */
  async previewDiscount(projectId: string, input: {
    code: string;
    provider: string;
    offeringId: string;
    buyerEmail: string;
    amountMinor?: number;
  }) {
    const offering = await this.offeringDAO.findById(input.offeringId);
    if (!offering || offering.projectId !== projectId || !offering.isActive) throw new OfferingNotFoundError(input.offeringId);
    const project = await this.projectDAO.findById(projectId);
    const market = project ? await this.countryService.getMarket(project.countryCode) : null;
    const price = await this.offeringPriceDAO.resolveForMarket(offering.id, market?.id ?? null);
    if (!price) throw new OfferingNotPurchasableError(offering.name);
    const kind = price.priceType === 'recurring' ? 'recurring' : 'one_time';
    let amountMinor = price.amount;
    if (price.priceType === 'custom') {
      if (!Number.isInteger(input.amountMinor) || input.amountMinor! < price.amount) {
        throw new AmountBelowMinimumError(price.amount);
      }
      amountMinor = input.amountMinor!;
    }
    const user = await this.prisma.projectUser.findUnique({
      where: { projectId_email: { projectId, email: input.buyerEmail } },
    });
    const v = await this.validateDiscount({
      projectId, code: input.code, provider: input.provider, priceId: price.id,
      kind, currency: price.currencyCode, amountMinor, projectUserId: user?.id,
    });
    return { code: v.discount.code, discountAmountMinor: v.discountAmountMinor, finalAmountMinor: v.finalAmountMinor, currency: price.currencyCode };
  }

  /**
   * Lazily create the provider-side discount object for this connection and run the
   * checkout with it. If the stored ref is gone (resource_missing at session create),
   * recreate once and retry.
   */
  private async checkoutWithDiscount<T>(
    applied: Awaited<ReturnType<ProjectPaymentService['validateDiscount']>> | null,
    scope: string,
    adapter: ProviderAdapter,
    interval: BillingInterval | undefined,
    run: (discount?: { code: string; ref?: string }) => Promise<T>,
  ): Promise<T> {
    if (!applied || !supports(adapter.manifest, 'discount.apply')) return run();
    const discount = applied.discount;
    const createRef = async () => {
      let created;
      try {
        created = await adapter.createDiscount!({
          discountId: discount.id, scope, code: discount.code, name: discount.name,
          type: discount.type, value: discount.value, currency: discount.currencyCode ?? undefined,
          duration: discount.duration, durationCycles: discount.durationCycles ?? undefined, interval,
        });
      } catch (e) {
        const detail = (e as { error?: { description?: string } } | null)?.error?.description;
        log(`createDiscount failed for ${discount.code} on ${scope}: ${detail ?? String(e)}`, e, 'error');
        throw e;
      }
      const refs = { ...((discount.providerDiscountRefs ?? {}) as Record<string, string>), [scope]: created.providerRef };
      await this.discountDAO.setProviderRefs(discount.id, refs);
      return { code: discount.code, ref: created.providerRef };
    };
    const stored = ((discount.providerDiscountRefs ?? {}) as Record<string, string>)[scope];
    let ref = stored ? { code: discount.code, ref: stored } : await createRef();
    try {
      return await run(ref);
    } catch (e) {
      if (!providerDiscountMissing(e)) throw e;
      ref = await createRef(); // provider object was deleted out-of-band — recreate once
      try {
        return await run(ref);
      } catch (e2) {
        if (providerDiscountMissing(e2)) throw new PaymentValidationError('This code is no longer valid');
        throw e2;
      }
    }
  }

  async startOrder(projectId: string, input: { provider: string; offeringId: string; buyerEmail: string; amountMinor?: number; discountCode?: string }): Promise<{ recordId: string; provider: DbProvider; instruction: CheckoutInstruction }> {
    const offering = await this.offeringDAO.findById(input.offeringId);
    if (!offering || offering.projectId !== projectId || !offering.isActive) throw new OfferingNotFoundError(input.offeringId);
    const market = await this.countryService.getMarket(projectId ? (await this.projectDAO.findById(projectId))!.countryCode : '');
    const price = await this.offeringPriceDAO.resolveForMarket(offering.id, market?.id ?? null);
    if (!price || price.priceType === 'recurring') throw new OfferingNotPurchasableError(offering.name);

    let unitAmount: number;
    if (price.priceType === 'fixed') {
      unitAmount = price.amount;
    } else {
      const clientAmount = input.amountMinor;
      if (!Number.isInteger(clientAmount) || clientAmount! < price.amount) {
        throw new AmountBelowMinimumError(price.amount);
      }
      unitAmount = clientAmount!;
    }

    const { connection, adapter } = await this.getActiveConnection(projectId, input.provider);
    await this.assertCurrencySupported(connection.provider, price.currencyCode);
    if (!supports(adapter.manifest, 'checkout.one_time')) {
      throw new PaymentCapabilityNotSupportedError(adapter.manifest.brand.name, 'one-time checkout');
    }
    if (price.priceType === 'custom' && !supports(adapter.manifest, 'checkout.custom_amount')) {
      throw new PaymentCapabilityNotSupportedError(adapter.manifest.brand.name, 'custom amounts');
    }

    const projectUser = await this.prisma.projectUser.upsert({
      where: { projectId_email: { projectId, email: input.buyerEmail } },
      create: { projectId, email: input.buyerEmail },
      update: {},
    });
    const applied = input.discountCode
      ? await this.validateDiscount({
          projectId, code: input.discountCode, provider: input.provider, priceId: price.id,
          kind: 'one_time', currency: price.currencyCode, amountMinor: unitAmount,
          projectUserId: projectUser.id,
        })
      : null;
    const order = await this.orderDAO.create({
      projectId, projectUserId: projectUser.id, connectionId: connection.id,
      projectOfferingPriceId: price.id, provider: connection.provider,
      environment: getPaymentEnvironment(), buyerEmail: input.buyerEmail,
      quantity: 1, unitAmount,
      discountId: applied?.discount.id, discountAmount: applied?.discountAmountMinor ?? 0,
      amount: applied?.finalAmountMinor ?? unitAmount, currencyCode: price.currencyCode, status: 'pending',
    });

    let checkout;
    try {
      checkout = await this.checkoutWithDiscount(applied, connection.id, adapter, undefined, (d) =>
        adapter.createOneTimeCheckout!({
          reference: { kind: 'project_order', id: order.id },
          amount: { amountMinor: d ? unitAmount : (applied?.finalAmountMinor ?? unitAmount), currency: price.currencyCode },
          ...(d ? { discount: d } : {}),
          description: offering.name,
          returnUrl: checkoutReturnUrl({
            recordUrl: `/api/project/${projectId}/payments/orders/${order.id}`,
            back: `/byop/projects/${projectId}/${connection.provider}/storefront`,
            provider: connection.provider,
          }),
          buyer: { email: input.buyerEmail },
          context: { projectId },
        }));
    } catch (e) {
      await this.orderDAO.update(order.id, { status: 'failed', failureReason: e instanceof Error ? e.message : 'Unknown error' });
      throw e;
    }
    if (checkout.providerRef) {
      await this.orderDAO.update(order.id, { providerOrderId: checkout.providerRef });
    }
    return { recordId: order.id, provider: connection.provider, instruction: checkout.instruction };
  }

  async startSubscription(projectId: string, input: { provider: string; offeringId: string; buyerEmail: string; discountCode?: string }): Promise<{ recordId: string; provider: DbProvider; instruction: CheckoutInstruction }> {
    const offering = await this.offeringDAO.findById(input.offeringId);
    if (!offering || offering.projectId !== projectId || !offering.isActive) throw new OfferingNotFoundError(input.offeringId);
    const project = await this.projectDAO.findById(projectId);
    const market = project ? await this.countryService.getMarket(project.countryCode) : null;
    const price = await this.offeringPriceDAO.resolveForMarket(offering.id, market?.id ?? null);
    if (!price || price.priceType !== 'recurring') throw new OfferingNotPurchasableError(offering.name);

    const { connection, adapter } = await this.getActiveConnection(projectId, input.provider);
    await this.assertCurrencySupported(connection.provider, price.currencyCode);
    if (!supports(adapter.manifest, 'subscription.create')) {
      throw new PaymentCapabilityNotSupportedError(adapter.manifest.brand.name, 'subscriptions');
    }

    const planRef = await ensurePlanRef({
      providerPlanRefs: price.providerPlanRefs,
      key: connection.id,
      adapter,
      plan: {
        name: offering.name,
        amount: { amountMinor: price.amount, currency: price.currencyCode },
        interval: price.billingMode!,
      },
      persist: async (refs) => { await this.offeringPriceDAO.update(price.id, { providerPlanRefs: refs }); },
    });

    const projectUser = await this.prisma.projectUser.upsert({
      where: { projectId_email: { projectId, email: input.buyerEmail } },
      create: { projectId, email: input.buyerEmail },
      update: {},
    });
    const applied = input.discountCode
      ? await this.validateDiscount({
          projectId, code: input.discountCode, provider: input.provider, priceId: price.id,
          kind: 'recurring', currency: price.currencyCode, amountMinor: price.amount,
          projectUserId: projectUser.id,
        })
      : null;

    // One open checkout per buyer + offering price: earlier incomplete rows are superseded
    for (const stale of await this.subscriptionDAO.listIncompleteForOfferingPrice(projectId, input.buyerEmail, price.id)) {
      if (stale.providerSubscriptionId) {
        const { adapter: staleAdapter } = await this.connectionService.getAdapter(stale.connectionId, { requireEnabled: false });
        if (supports(staleAdapter.manifest, 'subscription.cancel')) {
          try {
            await staleAdapter.cancelSubscription!(stale.providerSubscriptionId, { atPeriodEnd: false });
          } catch (e) {
            log(`startSubscription: could not cancel superseded subscription ${stale.id}`, e, 'warn');
          }
        }
      }
      // Known edge: if the superseded checkout is paid later (e.g. left open in another
      // tab), its activation/charge events re-activate the row — see applyEvent.
      await this.subscriptionDAO.updateIfStatus(stale.id, ['incomplete'], {
        status: 'canceled',
        canceledAt: new Date(),
        failureReason: 'Superseded by a new checkout',
      });
    }

    const subscription = await this.subscriptionDAO.create({
      projectId, projectUserId: projectUser.id, connectionId: connection.id,
      projectOfferingPriceId: price.id, provider: connection.provider, quantity: 1,
      discountId: applied?.discount.id, discountAmount: applied?.discountAmountMinor ?? 0,
      environment: getPaymentEnvironment(), buyerEmail: input.buyerEmail, status: 'incomplete',
    });

    let checkout;
    try {
      checkout = await this.checkoutWithDiscount(applied, connection.id, adapter, price.billingMode!, (d) =>
        adapter.createSubscription!({
          reference: { kind: 'project_subscription', id: subscription.id },
          planRef,
          totalCycles: SUBSCRIPTION_TOTAL_CYCLES[price.billingMode!],
          description: offering.name,
          returnUrl: checkoutReturnUrl({
            recordUrl: `/api/project/${projectId}/payments/subscriptions/${subscription.id}`,
            back: `/byop/projects/${projectId}/${connection.provider}/storefront`,
            provider: connection.provider,
          }),
          buyer: { email: input.buyerEmail },
          ...(d ? { discount: d } : {}),
          context: { projectId },
        }));
    } catch (e) {
      await this.subscriptionDAO.update(subscription.id, { status: 'canceled', failureReason: e instanceof Error ? e.message : 'Unknown error' });
      throw e;
    }
    if (checkout.providerRef) {
      await this.subscriptionDAO.update(subscription.id, { providerSubscriptionId: checkout.providerRef });
    }
    return { recordId: subscription.id, provider: connection.provider, instruction: checkout.instruction };
  }

  async cancelSubscription(projectId: string, id: string, atPeriodEnd: boolean): Promise<ProjectSubscription> {
    const sub = await this.subscriptionDAO.findById(id);
    if (!sub || sub.projectId !== projectId) throw new ProjectSubscriptionNotFoundError(id);
    if (!sub.providerSubscriptionId) throw new PaymentNotStartedError(id);
    const { adapter } = await this.connectionService.getAdapter(sub.connectionId, { requireEnabled: false });
    const feature = atPeriodEnd ? 'subscription.cancel_at_period_end' : 'subscription.cancel';
    if (!supports(adapter.manifest, feature)) {
      throw new PaymentCapabilityNotSupportedError(adapter.manifest.brand.name, 'subscription cancellation');
    }
    await adapter.cancelSubscription!(sub.providerSubscriptionId, { atPeriodEnd });
    await this.subscriptionDAO.update(id, { cancelAtPeriodEnd: atPeriodEnd });
    return this.refreshSubscription(projectId, id);
  }

  async refreshOrder(projectId: string, id: string): Promise<ProjectOrder> {
    const order = await this.orderDAO.findById(id);
    if (!order || order.projectId !== projectId) throw new ProjectOrderNotFoundError(id);
    if (!order.providerOrderId) return order;
    const { adapter } = await this.connectionService.getAdapter(order.connectionId, { requireEnabled: false });
    if (!supports(adapter.manifest, 'payment.read')) return order;
    const result = await adapter.getPaymentStatus!(order.providerOrderId);
    return this.applyOrderStatus(order, result.status === 'refunded' ? 'refunded' : result.status, result.paymentId);
  }

  async syncOrder(projectId: string, id: string): Promise<ProjectOrder> {
    const order = await this.orderDAO.findById(id);
    if (!order || order.projectId !== projectId) throw new ProjectOrderNotFoundError(id);
    return order.status === 'pending' ? this.refreshOrder(projectId, id) : order;
  }

  async refreshSubscription(projectId: string, id: string): Promise<ProjectSubscription> {
    const sub = await this.subscriptionDAO.findById(id);
    if (!sub || sub.projectId !== projectId) throw new ProjectSubscriptionNotFoundError(id);
    if (!sub.providerSubscriptionId) return sub;
    const { adapter } = await this.connectionService.getAdapter(sub.connectionId, { requireEnabled: false });
    if (!supports(adapter.manifest, 'subscription.read')) return sub;
    const result = await adapter.getSubscriptionStatus!(sub.providerSubscriptionId);
    const moved = await this.subscriptionDAO.updateIfStatus(id, subscriptionFromStates(result.status), {
      status: result.status,
      currentPeriodStart: result.currentPeriodStart ?? undefined,
      currentPeriodEnd: result.currentPeriodEnd ?? undefined,
      canceledAt: result.status === 'canceled' ? new Date() : undefined,
    });
    if (!moved && (result.currentPeriodStart || result.currentPeriodEnd)) {
      await this.subscriptionDAO.update(id, {
        currentPeriodStart: result.currentPeriodStart ?? undefined,
        currentPeriodEnd: result.currentPeriodEnd ?? undefined,
      });
    }
    return (await this.subscriptionDAO.findById(id)) ?? sub;
  }

  async syncSubscription(projectId: string, id: string): Promise<ProjectSubscription> {
    const sub = await this.subscriptionDAO.findById(id);
    if (!sub || sub.projectId !== projectId) throw new ProjectSubscriptionNotFoundError(id);
    return sub.status === 'incomplete' ? this.refreshSubscription(projectId, id) : sub;
  }

  async confirmOrder(projectId: string, id: string, confirmation: { paymentId: string; signature: string }): Promise<ProjectOrder> {
    const order = await this.orderDAO.findById(id);
    if (!order || order.projectId !== projectId) throw new ProjectOrderNotFoundError(id);
    if (!order.providerOrderId) throw new PaymentNotStartedError(id);
    const { adapter } = await this.connectionService.getAdapter(order.connectionId, { requireEnabled: false });
    if (!supports(adapter.manifest, 'checkout.client_confirmation')) {
      throw new PaymentCapabilityNotSupportedError(adapter.manifest.brand.name, 'client confirmation');
    }
    const result = await adapter.confirmClientPayment!({
      providerRef: order.providerOrderId,
      payload: { paymentId: confirmation.paymentId, signature: confirmation.signature, kind: 'order' },
    });
    if (!result.confirmed) throw new InvalidPaymentSignatureError(order.provider);
    return this.refreshOrder(projectId, id);
  }

  async confirmSubscription(projectId: string, id: string, confirmation: { paymentId: string; signature: string }): Promise<ProjectSubscription> {
    const sub = await this.subscriptionDAO.findById(id);
    if (!sub || sub.projectId !== projectId) throw new ProjectSubscriptionNotFoundError(id);
    if (!sub.providerSubscriptionId) throw new PaymentNotStartedError(id);
    const { adapter } = await this.connectionService.getAdapter(sub.connectionId, { requireEnabled: false });
    if (!supports(adapter.manifest, 'checkout.client_confirmation')) {
      throw new PaymentCapabilityNotSupportedError(adapter.manifest.brand.name, 'client confirmation');
    }
    const result = await adapter.confirmClientPayment!({
      providerRef: sub.providerSubscriptionId,
      payload: { paymentId: confirmation.paymentId, signature: confirmation.signature, kind: 'subscription' },
    });
    if (!result.confirmed) throw new InvalidPaymentSignatureError(sub.provider);
    return this.refreshSubscription(projectId, id);
  }

  async applyEvent(event: NormalizedEvent, connectionId: string): Promise<string> {
    switch (event.type) {
      case 'payment.succeeded':
      case 'payment.failed': {
        const order = event.reference?.kind === 'project_order'
          ? await this.orderDAO.findById(event.reference.id)
          : event.orderRef
            ? await this.orderDAO.findByConnectionAndProviderOrderId(connectionId, event.orderRef)
            : null;
        if (!order || order.connectionId !== connectionId) return 'no matching order';
        const to = event.type === 'payment.succeeded' ? 'paid' : 'failed';
        const updated = await this.applyOrderStatus(order, to, event.paymentId, event.amount);
        return `order ${order.id} → ${updated.status}`;
      }
      case 'payment.refunded': {
        return this.applyRefund(event, connectionId);
      }
      case 'subscription.activated':
      case 'subscription.charged':
      case 'subscription.cancelled':
      case 'subscription.halted':
      case 'subscription.completed': {
        const sub = event.reference?.kind === 'project_subscription'
          ? await this.subscriptionDAO.findById(event.reference.id)
          : event.subscriptionRef
            ? await this.subscriptionDAO.findByConnectionAndProviderSubscriptionId(connectionId, event.subscriptionRef)
            : null;
        if (!sub || sub.connectionId !== connectionId) return 'no matching subscription';

        if (event.subscriptionRef && sub.providerSubscriptionId && sub.providerSubscriptionId !== event.subscriptionRef) {
          return `subscription ${sub.id} ignored: event for another provider subscription (${event.subscriptionRef})`;
        }
        const adoptRef = sub.providerSubscriptionId == null;
        if (adoptRef && !(event.subscriptionRef && (event.type === 'subscription.activated' || event.type === 'subscription.charged'))) {
          return `subscription ${sub.id} ignored: no successful attempt yet`;
        }
        const adoptedRef = adoptRef ? { providerSubscriptionId: event.subscriptionRef } : {};

        if (event.type === 'subscription.charged') {
          return this.prisma.$transaction(async (tx) => {
            const txSubscriptionDAO = new ProjectSubscriptionDAO(tx);
            const txPaymentDAO = new ProjectPaymentDAO(tx);
            const moved = await txSubscriptionDAO.updateIfStatus(sub.id, LIVE_SUBSCRIPTION_STATUSES, {
              status: 'active',
              currentPeriodStart: event.subscriptionPeriod?.start,
              currentPeriodEnd: event.subscriptionPeriod?.end,
              ...adoptedRef,
            });
            let note = `subscription ${sub.id} charged`;
            if (event.paymentId && event.amount && !(await txPaymentDAO.findByProviderPaymentId(event.paymentId))) {
              const hasPayments = await txPaymentDAO.existsForSubscription(sub.id);
              await txPaymentDAO.create({
                projectId: sub.projectId,
                kind: hasPayments ? 'subscription_renewal' : 'subscription_initial',
                provider: sub.provider,
                providerPaymentId: event.paymentId,
                amount: event.amount.amountMinor,
                currencyCode: event.amount.currency,
                projectSubscriptionId: sub.id,
              });
              note += ' (payment recorded)';
            } else {
              note += ' (payment already recorded)';
            }
            if (!moved) {
              if (sub.status === 'canceled' && sub.failureReason === 'Superseded by a new checkout') {
                await txSubscriptionDAO.updateIfStatus(sub.id, ['canceled'], {
                  status: 'active',
                  currentPeriodStart: event.subscriptionPeriod?.start,
                  currentPeriodEnd: event.subscriptionPeriod?.end,
                  canceledAt: null,
                  cancelAtPeriodEnd: false,
                  failureReason: `${sub.failureReason}; activated after supersede`,
                  ...adoptedRef,
                });
                note += '; activated after supersede';
              } else {
                const current = await txSubscriptionDAO.findById(sub.id);
                note += `; status unchanged (${current?.status})`;
              }
            }
            return note;
          });
        }

        const map: Record<string, ProjectSubscription['status']> = {
          'subscription.activated': 'active',
          'subscription.cancelled': 'canceled',
          'subscription.halted': 'past_due',
          'subscription.completed': 'completed',
        };
        const to = map[event.type];
        const moved = await this.subscriptionDAO.updateIfStatus(sub.id, subscriptionFromStates(to), {
          status: to,
          currentPeriodStart: event.subscriptionPeriod?.start,
          currentPeriodEnd: event.subscriptionPeriod?.end,
          canceledAt: to === 'canceled' ? new Date() : undefined,
          ...adoptedRef,
        });
        if (!moved) {
          if (to === 'active' && sub.status === 'canceled' && sub.failureReason === 'Superseded by a new checkout') {
            await this.subscriptionDAO.updateIfStatus(sub.id, ['canceled'], {
              status: 'active',
              currentPeriodStart: event.subscriptionPeriod?.start,
              currentPeriodEnd: event.subscriptionPeriod?.end,
              canceledAt: null,
              cancelAtPeriodEnd: false,
              failureReason: `${sub.failureReason}; activated after supersede`,
              ...adoptedRef,
            });
            return `subscription ${sub.id} → active (activated after supersede)`;
          }
          const current = await this.subscriptionDAO.findById(sub.id);
          return `subscription ${sub.id} already ${current?.status}`;
        }
        return `subscription ${sub.id} → ${to}`;
      }
      default:
        return 'nothing to do';
    }
  }

  /** Saves the adapter-resolved charge ref on a recorded payment (D3). Called by the webhook service. */
  async setChargeRef(providerPaymentId: string, chargeRef: string): Promise<void> {
    await this.paymentDAO.setProviderChargeRef(providerPaymentId, chargeRef);
  }

  /** payment.refunded — ledger row + order status (spec 1.3.2-5). */
  private async applyRefund(event: NormalizedEvent, connectionId: string): Promise<string> {
    const ref = event.paymentId;
    if (!ref || !event.refundRef) return 'refund event without refs';

    const original = await this.paymentDAO.findByProviderRef(ref);
    if (!original) return `refund for unknown payment ${ref}`;

    // BYOP scope: the refunded payment must belong to this connection
    const owner = original.projectOrderId
      ? (await this.orderDAO.findById(original.projectOrderId))?.connectionId
      : original.projectSubscriptionId
        ? (await this.subscriptionDAO.findById(original.projectSubscriptionId))?.connectionId
        : undefined;
    if (owner !== connectionId) return `refund for unknown payment ${ref}`;

    if (await this.paymentDAO.findByProviderPaymentId(event.refundRef)) {
      return 'refund already recorded';
    }

    // Amount (spec 1.3.2, corrected): a merchant-of-record refunds the tax-inclusive
    // charge while our row is net of tax — always derive from the original row.
    // Non-MoR rows hold what the buyer paid → −event amount (currency must match).
    let amount: number | null = null;
    if (getManifest(original.provider).facts.merchantOfRecord) {
      if (event.isFull) {
        amount = -original.amount;
      } else if (event.refundAmountMinor != null) {
        const chargedTotal = event.chargedTotalMinor ?? await this.chargedTotalFor(original.provider, original.providerPaymentId, connectionId);
        if (chargedTotal && chargedTotal > 0) {
          amount = -Math.round(original.amount * event.refundAmountMinor / chargedTotal);
        }
      }
    } else if (event.refundCurrency === original.currencyCode && event.refundAmountMinor != null) {
      amount = -event.refundAmountMinor;
    }
    if (amount === null) return `partial refund needs manual review (payment ${original.providerPaymentId})`;

    try {
      await this.paymentDAO.create({
        projectId: original.projectId,
        kind: 'refund',
        provider: original.provider,
        providerPaymentId: event.refundRef,
        refundOfPaymentId: original.id,
        amount,
        currencyCode: original.currencyCode,
        projectOrderId: original.projectOrderId,
        projectSubscriptionId: original.projectSubscriptionId,
      });
    } catch (e) {
      // refund.created + refund.updated arriving together can race past the dedupe check (T2)
      if (e instanceof UniqueConstraintException) return 'refund already recorded';
      throw e;
    }

    if (original.projectOrderId && (await this.paymentDAO.sumForOrder(original.projectOrderId)) <= 0) {
      await this.orderDAO.updateIfStatus(original.projectOrderId, paymentFromStates('refunded'), { status: 'refunded' });
    }
    return `refund ${event.refundRef} recorded (${amount})`;
  }

  /** For a currency-mismatched partial refund (MoR): the charged total in the refund's
   * currency is read from the stored payment.succeeded event that recorded this payment. */
  private async chargedTotalFor(provider: DbProvider, paymentRef: string, connectionId: string): Promise<number | null> {
    for (const row of await this.eventDAO.rawBodiesForType(provider, 'payment.succeeded', connectionId)) {
      try {
        const data = (JSON.parse(row.rawBody) as { data?: { payment_id?: string; total_amount?: number } }).data;
        if (data?.payment_id === paymentRef && typeof data.total_amount === 'number') {
          return data.total_amount;
        }
      } catch { /* malformed stored body — skip */ }
    }
    return null;
  }

  private async applyOrderStatus(order: ProjectOrder, to: 'pending' | 'paid' | 'failed' | 'refunded', paymentId?: string, amount?: { amountMinor: number; currency: string }): Promise<ProjectOrder> {
    if (!canMovePayment(order.status, to)) return order;
    if (to === 'paid') {
      return this.prisma.$transaction(async (tx) => {
        const txOrderDAO = new ProjectOrderDAO(tx);
        const txPaymentDAO = new ProjectPaymentDAO(tx);
        const claimed = await txOrderDAO.updateIfStatus(order.id, paymentFromStates('paid'), {
          status: 'paid', paidAt: new Date(), fulfilledAt: new Date(), providerPaymentId: paymentId ?? undefined,
        });
        if (!claimed) return (await txOrderDAO.findById(order.id)) ?? order;
        if (paymentId && !(await txPaymentDAO.findByProviderPaymentId(paymentId))) {
          await txPaymentDAO.create({
            projectId: order.projectId, kind: 'order', provider: order.provider,
            providerPaymentId: paymentId, amount: amount?.amountMinor ?? order.amount,
            currencyCode: amount?.currency ?? order.currencyCode,
            projectOrderId: order.id,
          });
        }
        return (await txOrderDAO.findById(order.id)) ?? order;
      });
    }
    await this.orderDAO.updateIfStatus(order.id, paymentFromStates(to), { status: to });
    return (await this.orderDAO.findById(order.id)) ?? order;
  }
}
