import type { Money } from './provider';

export type PaymentRecordKind =
  | 'platform_subscription'   // base plan or a recurring platform offering (e.g. seats)
  | 'platform_order'          // one-time platform offering (AI credits, storage extension…)
  | 'project_subscription'
  | 'project_order';

export interface PaymentReference { kind: PaymentRecordKind; id: string; }
export interface PaymentContext { projectId?: string; platformUserId?: string; sku?: string; }

export type NormalizedEventType =
  | 'payment.succeeded'
  | 'payment.failed'
  | 'payment.refunded'
  | 'subscription.activated'
  | 'subscription.charged'
  | 'subscription.cancelled'
  | 'subscription.halted'
  | 'subscription.completed'
  | 'ignored';

export interface NormalizedEvent {
  providerEventId: string;
  rawType: string;
  type: NormalizedEventType;
  reference?: PaymentReference;  // our own record reference — matched first
  orderRef?: string;             // provider-side refs — fallback matching only
  subscriptionRef?: string;
  paymentId?: string;
  amount?: Money;
  /** What the buyer was charged in total, tax included, in the charge currency. Merchant-of-record
   *  adapters set it on payment events: partial refunds are derived from it. */
  chargedTotalMinor?: number;
  // payment.refunded only — paymentId carries the refunded payment's provider ref
  refundRef?: string;
  refundAmountMinor?: number;
  refundCurrency?: string;
  isFull?: boolean;
  subscriptionPeriod?: { start: Date; end: Date };
  occurredAt: Date;
}
