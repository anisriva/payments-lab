import { z } from 'zod';

/** POST …/subscriptions/{id}/cancel, both audiences. false = now, true = at the end of the paid period. */
export const subscriptionCancelSchema = z.object({
  atCycleEnd: z.boolean(),
});

export type SubscriptionCancel = z.infer<typeof subscriptionCancelSchema>;
