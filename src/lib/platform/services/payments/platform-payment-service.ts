import type { PlatformOrder, PlatformSubscription, PrismaClient } from '@/generated/prisma';
import { getPaymentEnvironment } from '@/config/payments/env';
import { UniqueConstraintException } from '@/lib/common/exceptions';
import type { NormalizedEvent } from '@/lib/common/payments/core/contracts/events';
import { requireFeature } from '@/lib/common/payments/core/contracts/features';
import type { CheckoutMode, PaymentProvider, ProviderKey } from '@/lib/common/payments/core/contracts/provider';
import { PaymentValidationError, ProviderNotImplementedError } from '@/lib/common/payments/core/errors';
import { isProviderKey } from '@/lib/common/payments/core/registry.server';
import { selectProvider } from '@/lib/common/payments/core/selector';
import { CountryService } from '@/lib/common/services/catalog/country-service';
import { normalizeDiscountCode } from '@/lib/common/services/payments/discount-rules';
import { toDiscountPreview, type AppliedDiscount, type DiscountPreview } from '@/lib/common/services/payments/discount-service';
import { getPlatformProvider, isPlatformProviderAvailable } from '@/lib/common/services/payments/payment-config';
import {
  CREDIT_QUICK_PICKS, MAX_CREDITS, MIN_CREDITS, PLATFORM_MERCHANT_NAME, PLATFORM_RECEIVER_COUNTRY, SUBSCRIPTION_TOTAL_CYCLES,
} from '@/lib/common/services/payments/payment-constants';
import { PaymentEngine, type ClientConfirmationInput, type StartedCheckout } from '@/lib/common/services/payments/payment-engine';
import { platformReturnUrl } from '@/lib/common/services/payments/payment-paths';
import { ensurePlanRef } from '@/lib/common/services/payments/provider-plan-service';
import { ProviderRulesService } from '@/lib/common/services/payments/provider-rules-service';
import { PlatformDiscountDAO, type PlatformDiscountCreateInput } from '@/lib/platform/dao/payments/platform-discount-dao';
import { PlatformOfferingPriceDAO } from '@/lib/platform/dao/payments/platform-offering-dao';
import { PlatformOrderDAO } from '@/lib/platform/dao/payments/platform-order-dao';
import { PlatformPaymentDAO } from '@/lib/platform/dao/payments/platform-payment-dao';
import { PlatformPlanPriceDAO } from '@/lib/platform/dao/payments/platform-plan-price-dao';
import { PlatformProviderEventDAO } from '@/lib/platform/dao/payments/platform-provider-event-dao';
import { PlatformSubscriptionDAO } from '@/lib/platform/dao/payments/platform-subscription-dao';
import type { PaginationInput } from '@/types/common/pagination';
import {
  ActiveSubscriptionExistsError, CreditPurchaseNotFoundError, InvalidCreditAmountError, NoCreditRateForCurrencyError,
  NoPaymentProviderAvailableError, PlanPriceNotFoundError, PlatformSubscriptionNotFoundError,
} from './errors';

interface Payer {
  platformUserId: string;
  /** Decides the market, and with it the price currency and the provider. */
  payerCountry: string;
  /** A provider key, or 'auto' to let the rules choose. */
  gateway: string;
  discountCode?: string;
}
interface ListOptions { provider?: ProviderKey; projectId?: string; pagination?: PaginationInput }

/** Folio gets paid: AI credits (one-time) and plans (recurring), billed to a project's owner. */
export class PlatformPaymentService {
  private readonly planPriceDAO: PlatformPlanPriceDAO;
  private readonly offeringPriceDAO: PlatformOfferingPriceDAO;
  private readonly orderDAO: PlatformOrderDAO;
  private readonly subscriptionDAO: PlatformSubscriptionDAO;
  private readonly paymentDAO: PlatformPaymentDAO;
  private readonly discountDAO: PlatformDiscountDAO;
  private readonly providerRules: ProviderRulesService;
  private readonly countryService: CountryService;
  private readonly engine: PaymentEngine<PlatformOrder, PlatformSubscription>;

  constructor(prisma: PrismaClient) {
    this.planPriceDAO = new PlatformPlanPriceDAO(prisma);
    this.offeringPriceDAO = new PlatformOfferingPriceDAO(prisma);
    this.orderDAO = new PlatformOrderDAO(prisma);
    this.subscriptionDAO = new PlatformSubscriptionDAO(prisma);
    this.paymentDAO = new PlatformPaymentDAO(prisma);
    this.discountDAO = new PlatformDiscountDAO(prisma);
    this.providerRules = new ProviderRulesService(prisma);
    this.countryService = new CountryService(prisma);
    this.engine = new PaymentEngine(prisma, {
      flow: 'platform',
      stores: (db) => ({
        orders: new PlatformOrderDAO(db),
        subscriptions: new PlatformSubscriptionDAO(db),
        ledger: new PlatformPaymentDAO(db),
      }),
      events: new PlatformProviderEventDAO(prisma),
      discounts: this.discountDAO,
      adapterFor: async (record) => getPlatformProvider(record.provider),
      unfinishedLike: async (sub) => (sub.platformPlanPriceId ? this.subscriptionDAO.listIncompleteBasePlans(sub.projectId) : []),
      // fulfilOrder: grant the purchased credits here (HOST APP: see the payments guide, "Seams")
    });
  }

  // ── Checkout ──

  async startCreditPurchase(input: Payer & { projectId: string; credits: number; kind: 'fixed' | 'custom' }): Promise<StartedCheckout> {
    if (input.kind === 'fixed' && !(CREDIT_QUICK_PICKS as readonly number[]).includes(input.credits)) {
      throw new InvalidCreditAmountError(input.credits);
    }
    const { price, amountMinor } = await this.priceCredits(input.credits, input.payerCountry);
    const { adapter, reason } = await this.resolveProvider(input, 'one_time', price.currencyCode);
    requireFeature(adapter, 'checkout.one_time', 'one-time checkout');
    const applied = await this.applyDiscount(input, adapter, { priceId: price.id, kind: 'one_time', currency: price.currencyCode, amountMinor });

    const provider = adapter.manifest.key;
    const order = await this.orderDAO.create({
      projectId: input.projectId, platformUserId: input.platformUserId, platformOfferingPriceId: price.id,
      provider, environment: getPaymentEnvironment(),
      quantity: input.credits, unitAmount: price.unitAmount, currencyCode: price.currencyCode,
      amount: applied?.finalAmountMinor ?? amountMinor,
      discountId: applied?.discount.id, discountAmount: applied?.discountAmountMinor,
    });
    const started = await this.engine.openOrder(order, adapter, {
      merchantName: PLATFORM_MERCHANT_NAME,
      amount: { amountMinor, currency: price.currencyCode },
      description: `${input.credits} AI credits`,
      returnUrl: platformReturnUrl('credit-purchases', order.id, provider),
      context: { projectId: input.projectId, sku: 'ai_credits' },
    }, applied);
    return { ...started, selectionReason: reason };
  }

  /** One base plan per project: an unfinished checkout is replaced, a running plan must be cancelled first. */
  async startSubscription(input: Payer & { projectId: string; planPriceId: string }): Promise<StartedCheckout> {
    const price = await this.getPlanPrice(input.planPriceId);
    const { adapter, reason } = await this.resolveProvider(input, 'subscription', price.currencyCode);
    requireFeature(adapter, 'subscription.create', 'subscriptions');
    const applied = await this.applyDiscount(input, adapter, {
      priceId: price.id, kind: 'recurring', currency: price.currencyCode, amountMinor: price.unitAmount,
    });
    const provider = adapter.manifest.key;
    const planRef = await ensurePlanRef({
      providerPlanRefs: price.providerPlanRefs, scope: provider, adapter,
      plan: { name: price.plan.name, amount: { amountMinor: price.unitAmount, currency: price.currencyCode }, interval: price.billingMode },
      persist: (providerPlanRefs) => this.planPriceDAO.update(price.id, { providerPlanRefs }),
    });

    // Everything that can be refused was checked above: only now touch the checkout that is already open
    await this.engine.supersede(await this.subscriptionDAO.listIncompleteBasePlans(input.projectId));
    const subscription = await this.createBasePlan({
      projectId: input.projectId, platformUserId: input.platformUserId, platformPlanPriceId: price.id,
      provider, environment: getPaymentEnvironment(),
      discountId: applied?.discount.id, discountAmount: applied?.discountAmountMinor,
    });
    const started = await this.engine.openSubscription(subscription, adapter, {
      merchantName: PLATFORM_MERCHANT_NAME,
      planRef,
      interval: price.billingMode,
      totalCycles: SUBSCRIPTION_TOTAL_CYCLES[price.billingMode],
      description: price.plan.name,
      returnUrl: platformReturnUrl('subscriptions', subscription.id, provider),
      context: { projectId: input.projectId },
    }, applied);
    return { ...started, selectionReason: reason };
  }

  /** What "auto" would pick for this payer, and why. */
  async getSelectionPreview(payerCountry: string) {
    const { currencyCode } = await this.countryService.getCountry(payerCountry);
    return {
      oneTime: await this.select(payerCountry, 'one_time', currencyCode),
      subscription: await this.select(payerCountry, 'subscription', currencyCode),
    };
  }

  // ── Records ──

  listCreditPurchases({ pagination, ...filters }: ListOptions) {
    return this.orderDAO.list({ pagination, filters });
  }

  listSubscriptions({ pagination, ...filters }: ListOptions) {
    return this.subscriptionDAO.list({ pagination, filters });
  }

  listPayments({ pagination, ...filters }: ListOptions) {
    return this.paymentDAO.list({ pagination, filters });
  }

  async syncCreditPurchase(platformUserId: string, id: string) { return this.engine.syncOrder(await this.getOrder(platformUserId, id)); }
  async refreshCreditPurchase(platformUserId: string, id: string) { return this.engine.refreshOrder(await this.getOrder(platformUserId, id)); }
  async confirmCreditPurchase(platformUserId: string, id: string, confirmation: ClientConfirmationInput) {
    return this.engine.confirmOrder(await this.getOrder(platformUserId, id), confirmation);
  }

  async syncSubscription(platformUserId: string, id: string) { return this.engine.syncSubscription(await this.getSubscription(platformUserId, id)); }
  async refreshSubscription(platformUserId: string, id: string) { return this.engine.refreshSubscription(await this.getSubscription(platformUserId, id)); }
  async confirmSubscription(platformUserId: string, id: string, confirmation: ClientConfirmationInput) {
    return this.engine.confirmSubscription(await this.getSubscription(platformUserId, id), confirmation);
  }
  async cancelSubscription(platformUserId: string, id: string, atPeriodEnd: boolean) {
    return this.engine.cancelSubscription(await this.getSubscription(platformUserId, id), atPeriodEnd);
  }

  // ── Discounts ──

  listDiscounts() {
    return this.discountDAO.list();
  }

  async createDiscount(input: PlatformDiscountCreateInput) {
    const code = normalizeDiscountCode(input.code);
    if (await this.discountDAO.findByCode(code)) throw new PaymentValidationError(`Discount code ${code} already exists`);
    return this.discountDAO.create({ ...input, code });
  }

  async setDiscountActive(id: string, isActive: boolean) {
    if (!(await this.discountDAO.findById(id))) throw new PaymentValidationError('Discount not found');
    return this.discountDAO.setActive(id, isActive);
  }

  /** The checkout's "Apply" button: same price, same provider, same rules as starting the checkout. */
  async previewDiscount(input: Omit<Payer, 'discountCode'> & { code: string; kind: 'credits' | 'plan'; credits?: number; planPriceId?: string }): Promise<DiscountPreview> {
    let purchase;
    if (input.kind === 'plan') {
      const price = await this.getPlanPrice(input.planPriceId ?? '');
      purchase = { priceId: price.id, kind: 'recurring' as const, currency: price.currencyCode, amountMinor: price.unitAmount };
    } else {
      const { price, amountMinor } = await this.priceCredits(input.credits ?? MIN_CREDITS, input.payerCountry);
      purchase = { priceId: price.id, kind: 'one_time' as const, currency: price.currencyCode, amountMinor };
    }
    const { adapter } = await this.resolveProvider(input, input.kind === 'plan' ? 'subscription' : 'one_time', purchase.currency);
    const applied = await this.applyDiscount({ ...input, discountCode: input.code }, adapter, purchase);
    return toDiscountPreview(applied!, purchase.currency);
  }

  // ── Events (PaymentWebhookService) ──

  applyEvent(event: NormalizedEvent) { return this.engine.applyEvent(event); }
  setChargeRef(providerPaymentId: string, chargeRef: string) { return this.engine.setChargeRef(providerPaymentId, chargeRef); }

  // ── Helpers: a payer only reaches their own records ──

  private async getOrder(platformUserId: string, id: string): Promise<PlatformOrder> {
    const order = await this.orderDAO.findById(id);
    if (order?.platformUserId !== platformUserId) throw new CreditPurchaseNotFoundError(id);
    return order;
  }

  private async getSubscription(platformUserId: string, id: string): Promise<PlatformSubscription> {
    const subscription = await this.subscriptionDAO.findById(id);
    if (subscription?.platformUserId !== platformUserId) throw new PlatformSubscriptionNotFoundError(id);
    return subscription;
  }

  private async getPlanPrice(id: string) {
    const price = await this.planPriceDAO.findById(id);
    if (!price?.isActive) throw new PlanPriceNotFoundError(id);
    return price;
  }

  private async priceCredits(credits: number, payerCountry: string) {
    if (!Number.isInteger(credits) || credits < MIN_CREDITS || credits > MAX_CREDITS) throw new InvalidCreditAmountError(credits);
    const market = await this.countryService.getMarket(payerCountry);
    const price = await this.offeringPriceDAO.findActive('ai_credits', market.id, 'one_time');
    if (!price) throw new NoCreditRateForCurrencyError(market.defaultCurrencyCode);
    return { price, amountMinor: credits * price.unitAmount };
  }

  private async applyDiscount(
    payer: Payer,
    adapter: PaymentProvider,
    purchase: { priceId: string; kind: 'one_time' | 'recurring'; currency: string; amountMinor: number },
  ): Promise<AppliedDiscount | null> {
    const { discountCode, platformUserId } = payer;
    if (!discountCode) return null;
    const discount = await this.discountDAO.findByCode(normalizeDiscountCode(discountCode));
    return this.engine.discounts.validate(discount, { ...purchase, code: discountCode, manifest: adapter.manifest, buyerId: platformUserId });
  }

  private async select(payerCountry: string, mode: CheckoutMode, currency: string, allowed?: ProviderKey[]) {
    const candidates = await this.providerRules.getCandidates('platform', isPlatformProviderAvailable);
    return selectProvider({ flow: 'platform', mode, payerCountry, receiverCountry: PLATFORM_RECEIVER_COUNTRY, currency, allowed }, candidates);
  }

  private async resolveProvider(
    { gateway, payerCountry }: Pick<Payer, 'gateway' | 'payerCountry'>, mode: CheckoutMode, currency: string,
  ): Promise<{ adapter: PaymentProvider; reason: string }> {
    if (gateway !== 'auto' && !isProviderKey(gateway)) throw new ProviderNotImplementedError(gateway);
    const { provider, reason } = await this.select(payerCountry, mode, currency, gateway === 'auto' ? undefined : [gateway]);
    if (!provider) throw new NoPaymentProviderAvailableError(reason);
    return { adapter: getPlatformProvider(provider), reason };
  }

  private async createBasePlan(data: Parameters<PlatformSubscriptionDAO['create']>[0]): Promise<PlatformSubscription> {
    if (await this.subscriptionDAO.findLiveBasePlan(data.projectId)) throw new ActiveSubscriptionExistsError(data.projectId);
    try {
      return await this.subscriptionDAO.create(data);
    } catch (e) {
      // Two checkouts started at once: the partial unique index lets one through
      if (e instanceof UniqueConstraintException) throw new ActiveSubscriptionExistsError(data.projectId);
      throw e;
    }
  }
}
