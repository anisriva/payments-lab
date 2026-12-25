import type { Prisma } from '@/generated/prisma';
import { supports } from '@/lib/common/payments/core/contracts/features';
import type { ProviderManifest } from '@/lib/common/payments/core/contracts/manifest';
import type { BillingInterval, PaymentProvider } from '@/lib/common/payments/core/contracts/provider';
import { PaymentRequestRejectedError, PaymentValidationError } from '@/lib/common/payments/core/errors';
import { assertDiscountUsable, type DiscountRow, type ValidatedDiscount } from './discount-rules';
import type { DiscountStore } from '@/lib/common/dao/payments/stores';

export type StoredDiscount = DiscountRow & { name: string; providerDiscountRefs: Prisma.JsonValue; priceIds: string[] };
export type AppliedDiscount = ValidatedDiscount<StoredDiscount>;

export interface DiscountPreview { code: string; discountAmountMinor: number; finalAmountMinor: number; currency: string }

/** The provider no longer knows an object we sent it: here, the discount we created earlier. */
const isMissingAtProvider = (e: unknown): boolean =>
  e instanceof PaymentRequestRejectedError && (e.statusCode === 404 || e.providerCode === 'resource_missing');

/** Validating a code and applying it at the provider. The same for platform and project. */
export class DiscountService {
  constructor(private readonly store: DiscountStore) {}

  /** Throws a buyer-readable PaymentValidationError when the code can't be used for this purchase. */
  async validate(
    discount: StoredDiscount | null,
    purchase: {
      code: string;
      manifest: ProviderManifest;
      priceId: string;
      kind: 'one_time' | 'recurring';
      currency: string;
      amountMinor: number;
      buyerId?: string;
    },
  ): Promise<AppliedDiscount> {
    if (!discount) throw new PaymentValidationError(`Discount code ${purchase.code} is not valid`);
    const [redemptions, buyerRedemptions] = await Promise.all([
      this.store.countRedemptions(discount.id),
      purchase.buyerId ? this.store.countRedemptions(discount.id, purchase.buyerId) : 0,
    ]);
    return assertDiscountUsable(discount, { ...purchase, restrictedPriceIds: discount.priceIds, redemptions, buyerRedemptions });
  }

  /**
   * Runs a checkout with the discount applied. Where the provider applies discounts, `run` gets the
   * provider's own discount object: created on first use per account, reused after that, and recreated
   * once if someone deleted it there. Otherwise `run` gets nothing and charges the reduced amount.
   */
  async applyAtProvider<T>(
    applied: AppliedDiscount | null,
    account: { scope: string; adapter: PaymentProvider; interval?: BillingInterval },
    run: (discount?: { code: string; ref: string }) => Promise<T>,
  ): Promise<T> {
    if (!applied || !supports(account.adapter.manifest, 'discount.apply')) return run();
    const { discount } = applied;
    const refs = (discount.providerDiscountRefs ?? {}) as Record<string, string>;

    const create = async (replaces?: string) => {
      const { providerRef } = await account.adapter.createDiscount!({
        discountId: discount.id, scope: account.scope, replaces,
        code: discount.code, name: discount.name,
        type: discount.type, value: discount.value, currency: discount.currencyCode ?? undefined,
        duration: discount.duration, durationCycles: discount.durationCycles ?? undefined, interval: account.interval,
      });
      await this.store.setProviderRefs(discount.id, { ...refs, [account.scope]: providerRef });
      return { code: discount.code, ref: providerRef };
    };

    const stored = refs[account.scope];
    try {
      return await run(stored ? { code: discount.code, ref: stored } : await create());
    } catch (e) {
      if (!stored || !isMissingAtProvider(e)) throw e;
      return run(await create(stored));
    }
  }
}

export const toDiscountPreview = (applied: AppliedDiscount, currency: string): DiscountPreview => ({
  code: applied.discount.code,
  discountAmountMinor: applied.discountAmountMinor,
  finalAmountMinor: applied.finalAmountMinor,
  currency,
});
