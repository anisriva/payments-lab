import { PaymentValidationError } from '@/lib/common/payments/core/errors';
import { supports } from '@/lib/common/payments/core/contracts/features';
import type { ProviderManifest } from '@/lib/common/payments/core/contracts/manifest';

/** Providers won't charge below ~1 major unit; a discount can't take an order under this. */
const MIN_FINAL_MINOR = 100;

export type DiscountRow = {
  id: string;
  code: string;
  type: 'percentage' | 'fixed_amount';
  value: number;
  currencyCode: string | null;
  duration: 'once' | 'repeating' | 'forever';
  durationCycles: number | null;
  maxRedemptions: number | null;
  maxRedemptionsPerCustomer: number | null;
  startsAt: Date;
  endsAt: Date | null;
  isActive: boolean;
};

export type ValidatedDiscount<T extends DiscountRow> = {
  discount: T;
  discountAmountMinor: number;
  finalAmountMinor: number;
};

/** Codes are case-insensitive; stored upper-cased. */
export function normalizeDiscountCode(code: string): string {
  return code.trim().toUpperCase();
}

/**
 * All the rules a discount must pass to be applied at checkout.
 * `restrictedPriceIds` empty = valid for every price.
 */
export function assertDiscountUsable<T extends DiscountRow>(
  discount: T,
  ctx: {
    priceId: string;
    restrictedPriceIds: string[];
    kind: 'one_time' | 'recurring';
    currency: string;
    amountMinor: number;
    manifest: ProviderManifest;
    redemptions: number;
    buyerRedemptions: number;
  },
): ValidatedDiscount<T> {
  if (!discount.isActive) throw new PaymentValidationError(`Discount code ${discount.code} is no longer active`);
  const now = Date.now();
  if (discount.startsAt.getTime() > now) {
    throw new PaymentValidationError(`Discount code ${discount.code} isn't active yet`);
  }
  if (discount.endsAt && discount.endsAt.getTime() <= now) {
    throw new PaymentValidationError(`Discount code ${discount.code} has expired`);
  }
  if (ctx.restrictedPriceIds.length > 0 && !ctx.restrictedPriceIds.includes(ctx.priceId)) {
    throw new PaymentValidationError(`Discount code ${discount.code} is not valid for this item`);
  }
  if (discount.maxRedemptions != null && ctx.redemptions >= discount.maxRedemptions) {
    throw new PaymentValidationError(`Discount code ${discount.code} is fully redeemed`);
  }
  if (discount.maxRedemptionsPerCustomer != null && ctx.buyerRedemptions >= discount.maxRedemptionsPerCustomer) {
    throw new PaymentValidationError(`You've already used discount code ${discount.code}`);
  }

  // The provider applies the discount itself, or we reduce the amount ourselves on a one-time
  // checkout whose amount it controls (checkout.custom_amount).
  const providerApplies = supports(ctx.manifest, 'discount.apply');
  if (ctx.kind === 'recurring' && !providerApplies) {
    throw new PaymentValidationError(`Discounts aren't available for this plan`);
  }
  if (ctx.kind === 'one_time' && !providerApplies && !supports(ctx.manifest, 'checkout.custom_amount')) {
    throw new PaymentValidationError(`Discounts aren't available for this checkout`);
  }

  let discountAmountMinor: number;
  if (discount.type === 'percentage') {
    discountAmountMinor = Math.round((ctx.amountMinor * discount.value) / 100);
  } else {
    if (discount.currencyCode !== ctx.currency) {
      throw new PaymentValidationError(`Discount code ${discount.code} is not valid for this currency`);
    }
    discountAmountMinor = discount.value;
  }
  discountAmountMinor = Math.min(discountAmountMinor, ctx.amountMinor);
  const finalAmountMinor = ctx.amountMinor - discountAmountMinor;
  if (finalAmountMinor < MIN_FINAL_MINOR) {
    throw new PaymentValidationError(`Discount code ${discount.code} can't be applied to this amount`);
  }
  return { discount, discountAmountMinor, finalAmountMinor };
}
