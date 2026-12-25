import { z } from 'zod';

export const discountFields = {
  code: z.string().trim().min(3).max(64).regex(/^[A-Za-z0-9_-]+$/, 'letters, numbers, dashes and underscores only'),
  name: z.string().trim().min(1).max(150),
  type: z.enum(['percentage', 'fixed_amount']),
  value: z.number().int().min(1),
  currencyCode: z.string().length(3).optional(),
  duration: z.enum(['once', 'repeating', 'forever']),
  durationCycles: z.number().int().min(1).optional(),
  maxRedemptions: z.number().int().min(1).optional(),
  maxRedemptionsPerCustomer: z.number().int().min(1).optional(),
  startsAt: z.coerce.date().optional(),
  endsAt: z.coerce.date().optional(),
};

export const refineDiscount = (d: { type: string; value: number; currencyCode?: string; duration: string; durationCycles?: number }, ctx: z.RefinementCtx) => {
  if (d.type === 'percentage' && d.value > 100) {
    ctx.addIssue({ code: 'custom', path: ['value'], message: 'Percentage must be ≤ 100' });
  }
  if (d.type === 'fixed_amount' && !d.currencyCode) {
    ctx.addIssue({ code: 'custom', path: ['currencyCode'], message: 'Fixed-amount discounts need a currency' });
  }
  if (d.duration === 'repeating' && !d.durationCycles) {
    ctx.addIssue({ code: 'custom', path: ['durationCycles'], message: 'Repeating discounts need a cycle count' });
  }
};

export const platformDiscountCreateSchema = z.object({
  ...discountFields,
  platformPlanPriceIds: z.array(z.string().uuid()).optional(),
  platformOfferingPriceIds: z.array(z.string().uuid()).optional(),
}).strict().superRefine(refineDiscount);
export type PlatformDiscountCreate = z.infer<typeof platformDiscountCreateSchema>;

export const projectDiscountCreateSchema = z.object({
  ...discountFields,
  projectOfferingPriceIds: z.array(z.string().uuid()).optional(),
}).strict().superRefine(refineDiscount);
export type ProjectDiscountCreate = z.infer<typeof projectDiscountCreateSchema>;

export const discountUpdateSchema = z.object({ isActive: z.boolean() });
export type DiscountUpdate = z.infer<typeof discountUpdateSchema>;

/** Checkout "Apply" preview — platform. */
export const platformDiscountValidateSchema = z.object({
  code: z.string().trim().min(1),
  gateway: z.string().min(1),
  payerCountry: z.string().length(2),
  kind: z.enum(['credits', 'plan']),
  credits: z.number().int().optional(),
  planPriceId: z.string().uuid().optional(),
});
export type PlatformDiscountValidate = z.infer<typeof platformDiscountValidateSchema>;

/** Checkout "Apply" preview — project storefront. */
export const projectDiscountValidateSchema = z.object({
  code: z.string().trim().min(1),
  provider: z.string().min(1),
  offeringId: z.string().uuid(),
  buyerEmail: z.string().email(),
  amountMinor: z.number().int().optional(),
});
export type ProjectDiscountValidate = z.infer<typeof projectDiscountValidateSchema>;
