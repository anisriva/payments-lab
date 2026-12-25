import { randomUUID } from 'node:crypto';
import type { MarketKey, PlatformPlanPrice, PrismaClient } from '@/generated/prisma';
import { CountryDAO } from '@/lib/common/dao/catalog/country-dao';
import { UniqueConstraintException } from '@/lib/common/exceptions';
import { allows } from '@/lib/common/payments/core/coverage';
import { PaymentValidationError } from '@/lib/common/payments/core/errors';
import { isProviderKey } from '@/lib/common/payments/core/registry.server';
import { CountryService } from '@/lib/common/services/catalog/country-service';
import { getPlatformProvider, isPlatformProviderAvailable } from '@/lib/common/services/payments/payment-config';
import { createPlanRefs, updatePlanRefs } from '@/lib/common/services/payments/provider-plan-service';
import { ProviderRulesService } from '@/lib/common/services/payments/provider-rules-service';
import { PlatformOfferingDAO, PlatformOfferingPriceDAO } from '@/lib/platform/dao/payments/platform-offering-dao';
import { PlatformPlanDAO, PlatformPlanPriceDAO } from '@/lib/platform/dao/payments/platform-plan-price-dao';
import { PlatformSubscriptionDAO } from '@/lib/platform/dao/payments/platform-subscription-dao';
import type { PaginationInput } from '@/types/common/pagination';
import {
  CreditRateExistsError, CreditRateNotFoundError, InvalidPlanPriceError, PlanPriceExistsError, PlanPriceInUseError, PlanPriceNotFoundError,
} from './errors';

/** What the platform sells: plan prices and credit rates, one row per market. */
export class PlatformCatalogService {
  private readonly planDAO: PlatformPlanDAO;
  private readonly planPriceDAO: PlatformPlanPriceDAO;
  private readonly offeringDAO: PlatformOfferingDAO;
  private readonly offeringPriceDAO: PlatformOfferingPriceDAO;
  private readonly subscriptionDAO: PlatformSubscriptionDAO;
  private readonly countryDAO: CountryDAO;
  private readonly countryService: CountryService;
  private readonly providerRules: ProviderRulesService;

  constructor(prisma: PrismaClient) {
    this.planDAO = new PlatformPlanDAO(prisma);
    this.planPriceDAO = new PlatformPlanPriceDAO(prisma);
    this.offeringDAO = new PlatformOfferingDAO(prisma);
    this.offeringPriceDAO = new PlatformOfferingPriceDAO(prisma);
    this.subscriptionDAO = new PlatformSubscriptionDAO(prisma);
    this.countryDAO = new CountryDAO(prisma);
    this.countryService = new CountryService(prisma);
    this.providerRules = new ProviderRulesService(prisma);
  }

  // ── Plan prices ──

  async listPlanPrices() {
    return (await this.planPriceDAO.listActive()).data;
  }

  /** The payer's country decides the market, and the market decides the price. */
  async listPlanPricesForPayer(payerCountry: string) {
    const market = await this.countryService.getMarket(payerCountry);
    return (await this.planPriceDAO.listActiveByMarket(market.id)).data;
  }

  async listPlanPricesForCatalog(options: { pagination?: PaginationInput } = {}) {
    const result = await this.planPriceDAO.list({ pagination: options.pagination });
    return {
      ...result,
      data: result.data.map((price) => ({
        ...price,
        providerRefs: Object.entries(price.providerPlanRefs as Record<string, string>).map(([provider, providerRef]) => ({ provider, providerRef })),
      })),
    };
  }

  async createPlanPrice(input: {
    planKey: string;
    displayName: string;
    interval: 'monthly' | 'yearly';
    amountMinor: number;
    marketKey: MarketKey;
  }): Promise<PlatformPlanPrice> {
    if (!/^[a-z0-9-]+$/.test(input.planKey)) throw new InvalidPlanPriceError('planKey must be lowercase alphanumeric with dashes');
    if (!Number.isInteger(input.amountMinor) || input.amountMinor < 100) {
      throw new InvalidPlanPriceError('amountMinor must be an integer of at least 100');
    }
    const market = await this.countryDAO.findActiveMarket({ key: input.marketKey });
    if (!market) throw new InvalidPlanPriceError(`Unknown or inactive market: ${input.marketKey}`);
    const currencyCode = market.defaultCurrencyCode;
    const plan = await this.planDAO.ensure(input.planKey, input.displayName);

    // Create the plan at every enabled provider that covers the currency (external calls: no transaction)
    const candidates = await this.providerRules.getCandidates('platform', isPlatformProviderAvailable);
    const accounts = candidates
      .filter(({ rule, available }) => rule?.isEnabled && available && allows(rule.currencies, currencyCode))
      .map(({ manifest }) => ({ scope: manifest.key, adapter: getPlatformProvider(manifest.key) }));
    const providerPlanRefs = await createPlanRefs(accounts, {
      name: input.displayName, amount: { amountMinor: input.amountMinor, currency: currencyCode }, interval: input.interval,
    });

    try {
      return await this.planPriceDAO.create({
        id: randomUUID(), planId: plan.id, marketId: market.id, billingMode: input.interval,
        unitAmount: input.amountMinor, currencyCode, providerPlanRefs, isActive: true,
      });
    } catch (e) {
      if (e instanceof UniqueConstraintException) throw new PlanPriceExistsError(input.planKey, input.interval, input.marketKey);
      throw e;
    }
  }

  /** The name belongs to the plan, so renaming reaches every price of it; isActive only this price. */
  async updatePlanPrice(id: string, data: { displayName?: string; isActive?: boolean }): Promise<PlatformPlanPrice> {
    const price = await this.planPriceDAO.findById(id);
    if (!price) throw new PlanPriceNotFoundError(id);

    if (data.displayName !== undefined) await this.planDAO.rename(price.planId, data.displayName);
    const updated = data.isActive !== undefined ? await this.planPriceDAO.update(id, { isActive: data.isActive }) : price;

    const affected = data.displayName !== undefined ? await this.planPriceDAO.listForPlan(price.planId) : [price];
    const failures: string[] = [];
    for (const { id: priceId, providerPlanRefs } of affected) {
      failures.push(...await updatePlanRefs(
        providerPlanRefs,
        (provider) => {
          if (!isProviderKey(provider)) throw new PaymentValidationError(`Unknown provider ${provider}`);
          return getPlatformProvider(provider);
        },
        { name: data.displayName, active: priceId === id ? data.isActive : undefined },
      ));
    }
    if (failures.length > 0) throw new PaymentValidationError(`Saved, but ${failures.join('; ')}`);
    return updated;
  }

  async deletePlanPrice(id: string): Promise<void> {
    if (!(await this.planPriceDAO.findById(id))) throw new PlanPriceNotFoundError(id);
    if (await this.subscriptionDAO.existsForPlanPrice(id)) throw new PlanPriceInUseError(id);
    await this.planPriceDAO.delete(id);
  }

  // ── Credit rates (the price of one credit, per market) ──

  async getCreditRateForPayer(payerCountry: string) {
    const market = await this.countryService.getMarket(payerCountry);
    return this.offeringPriceDAO.findActive('ai_credits', market.id, 'one_time');
  }

  async listCreditRates() {
    const offering = await this.offeringDAO.findByKey('ai_credits');
    return offering ? this.offeringPriceDAO.listForOffering(offering.id) : [];
  }

  async createCreditRate(input: { currencyCode: string; rateMinor: number }) {
    assertRate(input.rateMinor);
    const market = await this.countryDAO.findActiveMarket({ defaultCurrencyCode: input.currencyCode });
    if (!market) throw new CreditRateNotFoundError(input.currencyCode);
    const offering = await this.offeringDAO.findByKey('ai_credits');
    if (!offering) throw new CreditRateNotFoundError('ai_credits');
    if (await this.offeringPriceDAO.findActive('ai_credits', market.id, 'one_time')) throw new CreditRateExistsError(input.currencyCode);
    return this.offeringPriceDAO.create({
      offeringId: offering.id, marketId: market.id, priceType: 'one_time', unitAmount: input.rateMinor, currencyCode: input.currencyCode, isActive: true,
    });
  }

  async updateCreditRate(id: string, data: { rateMinor?: number; isActive?: boolean }) {
    if (data.rateMinor !== undefined) assertRate(data.rateMinor);
    if (!(await this.offeringPriceDAO.findById(id))) throw new CreditRateNotFoundError(id);
    return this.offeringPriceDAO.update(id, { unitAmount: data.rateMinor, isActive: data.isActive });
  }

  /** Orders point at the rate they were bought at, so it is only switched off. */
  async deleteCreditRate(id: string): Promise<void> {
    await this.updateCreditRate(id, { isActive: false });
  }
}

function assertRate(rateMinor: number): void {
  if (!Number.isInteger(rateMinor) || rateMinor < 1) throw new PaymentValidationError('rateMinor must be an integer of at least 1');
}
