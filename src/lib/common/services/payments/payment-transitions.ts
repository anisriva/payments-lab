import type { PaymentStatus, SubscriptionStatus } from '@/generated/prisma';

/** Which statuses may move to `to`. Anything else is a duplicate or arrived out of order. */
const PAYMENT_FROM: Record<PaymentStatus, PaymentStatus[]> = {
  pending: [],
  paid: ['pending', 'failed'],        // a buyer may retry after a failed attempt
  failed: ['pending'],
  refunded: ['pending', 'paid'],
};

/** Subscriptions still in play. `canceled` and `completed` are final. */
export const LIVE_SUBSCRIPTION_STATUSES: SubscriptionStatus[] = ['incomplete', 'trialing', 'active', 'past_due'];

export const paymentFromStates = (to: PaymentStatus): PaymentStatus[] => PAYMENT_FROM[to];

export const subscriptionFromStates = (to: SubscriptionStatus): SubscriptionStatus[] =>
  LIVE_SUBSCRIPTION_STATUSES.filter((s) => s !== to);
