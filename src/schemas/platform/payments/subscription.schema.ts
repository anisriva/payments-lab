import { z } from 'zod';

/**
 * Schema for starting a platform subscription
 * Used by:
 * - API: /api/platform/payments/subscriptions (POST)
 * - Hook: useCheckout
 * - Form: subscription plan cards
 */
export const platformSubscriptionCreateSchema = z.object({
  projectId: z.string().min(1),
  gateway: z.string().min(1),
  payerCountry: z.string().length(2),
  planPriceId: z.string().uuid(),
  discountCode: z.string().min(1).optional(),
});

export type PlatformSubscriptionCreate = z.infer<typeof platformSubscriptionCreateSchema>;
