import type { PrismaClient } from '@/generated/prisma';
import type { PrismaTransaction } from '@/lib/common/dao';
import { UniqueConstraintException } from '@/lib/common/exceptions';
import { log } from '@/lib/common/utils';
import type { CheckoutInstruction } from '@/lib/common/payments/core/contracts/checkout';
import type { NormalizedEvent } from '@/lib/common/payments/core/contracts/events';
import { requireFeature, supports } from '@/lib/common/payments/core/contracts/features';
import type {
  Money, OneTimeCheckoutInput, PaymentFlow, PaymentProvider, ProviderKey, SubscriptionCheckoutInput,
} from '@/lib/common/payments/core/contracts/provider';
import { InvalidPaymentSignatureError } from '@/lib/common/payments/core/errors';
import { DiscountService, type AppliedDiscount } from './discount-service';
import { PaymentNotStartedError } from './errors';
import type {
  DiscountStore, EventStore, LedgerRow, LedgerStore, OrderRecord, OrderStore, SubscriptionRecord, SubscriptionStore, SubscriptionUpdate,
} from '@/lib/common/dao/payments/stores';
import { LIVE_SUBSCRIPTION_STATUSES, paymentFromStates, subscriptionFromStates } from './payment-transitions';

type Db = PrismaClient | PrismaTransaction;

export interface PaymentStores<O extends OrderRecord, S extends SubscriptionRecord> {
  orders: OrderStore<O>;
  subscriptions: SubscriptionStore<S>;
  ledger: LedgerStore;
}

/** Everything that differs between "Folio gets paid" and "a creator gets paid". */
export interface PaymentAudience<O extends OrderRecord, S extends SubscriptionRecord> {
  flow: PaymentFlow;
  stores(db: Db): PaymentStores<O, S>;
  events: EventStore;
  discounts: DiscountStore;
  /** The provider account that owns this record. Must work for disconnected accounts too. */
  adapterFor(record: O | S): Promise<PaymentProvider>;
  /** Other unfinished checkouts for the same thing. At most one of them may end up paid. */
  unfinishedLike(subscription: S): Promise<S[]>;
  /** Deliver what was bought. Runs once per order, inside the transaction that marks it paid. */
  fulfilOrder?(order: O, tx: PrismaTransaction): Promise<void>;
}

export interface StartedCheckout {
  recordId: string;
  provider: ProviderKey;
  selectionReason?: string;
  instruction: CheckoutInstruction;
}

export interface ClientConfirmationInput { paymentId: string; signature: string }

const SUPERSEDED = 'Superseded by a new checkout';

const STATUS_BY_EVENT = {
  'subscription.activated': 'active',
  'subscription.charged': 'active',
  'subscription.cancelled': 'canceled',
  'subscription.halted': 'past_due',
  'subscription.completed': 'completed',
} as const;
type SubscriptionEventType = keyof typeof STATUS_BY_EVENT;

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : 'Unknown error');

/**
 * The payment lifecycle, once, for both audiences: open a checkout, ask the provider, apply its events.
 *
 * Two rules hold everywhere:
 *  1. Money is always recorded. A status only moves when the transition is allowed.
 *  2. Provider calls happen outside database transactions.
 */
export class PaymentEngine<O extends OrderRecord, S extends SubscriptionRecord> {
  private readonly stores: PaymentStores<O, S>;
  readonly discounts: DiscountService;

  constructor(private readonly prisma: PrismaClient, private readonly audience: PaymentAudience<O, S>) {
    this.stores = audience.stores(prisma);
    this.discounts = new DiscountService(audience.discounts);
  }

  // ── Opening a checkout ─────────────────────────────────────────────────────

  /** `order` is the pending row, `input.amount` the list price before any discount. */
  async openOrder(
    order: O,
    adapter: PaymentProvider,
    input: Omit<OneTimeCheckoutInput, 'reference' | 'discount'>,
    applied: AppliedDiscount | null,
  ): Promise<StartedCheckout> {
    const reference = { kind: `${this.audience.flow}_order` as const, id: order.id };
    try {
      const checkout = await this.discounts.applyAtProvider(applied, { scope: scopeOf(order), adapter }, (discount) =>
        adapter.createOneTimeCheckout!({
          ...input,
          reference,
          discount,
          // The provider subtracts its own discount; without one we charge the reduced amount
          amount: discount || !applied ? input.amount : { ...input.amount, amountMinor: applied.finalAmountMinor },
        }));
      if (checkout.providerRef) await this.stores.orders.update(order.id, { providerOrderId: checkout.providerRef });
      return { recordId: order.id, provider: order.provider, instruction: checkout.instruction };
    } catch (e) {
      await this.stores.orders.update(order.id, { status: 'failed', failureReason: messageOf(e) });
      throw e;
    }
  }

  async openSubscription(
    subscription: S,
    adapter: PaymentProvider,
    input: Omit<SubscriptionCheckoutInput, 'reference' | 'discount'> & { interval: 'monthly' | 'yearly' },
    applied: AppliedDiscount | null,
  ): Promise<StartedCheckout> {
    const { interval, ...checkoutInput } = input;
    const reference = { kind: `${this.audience.flow}_subscription` as const, id: subscription.id };
    try {
      const checkout = await this.discounts.applyAtProvider(applied, { scope: scopeOf(subscription), adapter, interval }, (discount) =>
        adapter.createSubscription!({ ...checkoutInput, reference, discount }));
      // Some providers only create the subscription once it is paid: its id then comes with the first success event
      if (checkout.providerRef) await this.stores.subscriptions.update(subscription.id, { providerSubscriptionId: checkout.providerRef });
      return { recordId: subscription.id, provider: subscription.provider, instruction: checkout.instruction };
    } catch (e) {
      await this.stores.subscriptions.update(subscription.id, { status: 'canceled', canceledAt: new Date(), failureReason: messageOf(e) });
      throw e;
    }
  }

  /** Closes unfinished checkouts, here and (best effort) at the provider. */
  async supersede(unfinished: S[]): Promise<void> {
    for (const stale of unfinished) {
      if (stale.providerSubscriptionId) {
        try {
          const adapter = await this.audience.adapterFor(stale);
          if (supports(adapter.manifest, 'subscription.cancel')) {
            await adapter.cancelSubscription!(stale.providerSubscriptionId, { atPeriodEnd: false });
          }
        } catch (e) {
          log(`Could not cancel superseded subscription ${stale.id} at the provider`, messageOf(e), 'warn');
        }
      }
      await this.stores.subscriptions.updateIfStatus(stale.id, ['incomplete'], {
        status: 'canceled', canceledAt: new Date(), failureReason: SUPERSEDED,
      });
    }
  }

  // ── Asking the provider ────────────────────────────────────────────────────

  async refreshOrder(order: O): Promise<O> {
    if (!order.providerOrderId) return order;
    const adapter = await this.audience.adapterFor(order);
    if (!supports(adapter.manifest, 'payment.read')) return order;
    const result = await adapter.getPaymentStatus!(order.providerOrderId);
    return this.settleOrder(order, result.status, result.paymentId);
  }

  async refreshSubscription(subscription: S): Promise<S> {
    if (!subscription.providerSubscriptionId) return subscription;
    const adapter = await this.audience.adapterFor(subscription);
    if (!supports(adapter.manifest, 'subscription.read')) return subscription;
    const { status, currentPeriodStart, currentPeriodEnd } = await adapter.getSubscriptionStatus!(subscription.providerSubscriptionId);

    const { subscriptions } = this.stores;
    const moved = await subscriptions.updateIfStatus(subscription.id, subscriptionFromStates(status), {
      status, currentPeriodStart, currentPeriodEnd, canceledAt: status === 'canceled' ? new Date() : undefined,
    });
    if (!moved && (currentPeriodStart || currentPeriodEnd)) await subscriptions.update(subscription.id, { currentPeriodStart, currentPeriodEnd });
    return (await subscriptions.findById(subscription.id)) ?? subscription;
  }

  /** The return page polls these: they only bother the provider while the outcome is open. */
  syncOrder(order: O): Promise<O> | O {
    return order.status === 'pending' ? this.refreshOrder(order) : order;
  }

  syncSubscription(subscription: S): Promise<S> | S {
    return subscription.status === 'incomplete' ? this.refreshSubscription(subscription) : subscription;
  }

  /** The browser's signed result is checked, then the provider is asked: a signature alone marks nothing paid. */
  async confirmOrder(order: O, confirmation: ClientConfirmationInput): Promise<O> {
    await this.verifyConfirmation(order, order.providerOrderId, { ...confirmation, kind: 'order' });
    return this.refreshOrder(order);
  }

  async confirmSubscription(subscription: S, confirmation: ClientConfirmationInput): Promise<S> {
    await this.verifyConfirmation(subscription, subscription.providerSubscriptionId, { ...confirmation, kind: 'subscription' });
    return this.refreshSubscription(subscription);
  }

  async cancelSubscription(subscription: S, atPeriodEnd: boolean): Promise<S> {
    if (!subscription.providerSubscriptionId) throw new PaymentNotStartedError(subscription.id);
    const adapter = await this.audience.adapterFor(subscription);
    requireFeature(adapter, atPeriodEnd ? 'subscription.cancel_at_period_end' : 'subscription.cancel', 'subscription cancellation');
    await adapter.cancelSubscription!(subscription.providerSubscriptionId, { atPeriodEnd });
    return this.refreshSubscription(await this.stores.subscriptions.update(subscription.id, { cancelAtPeriodEnd: atPeriodEnd }));
  }

  private async verifyConfirmation(record: O | S, providerRef: string | null, payload: ClientConfirmationInput & { kind: 'order' | 'subscription' }) {
    if (!providerRef) throw new PaymentNotStartedError(record.id);
    const adapter = await this.audience.adapterFor(record);
    requireFeature(adapter, 'checkout.client_confirmation', 'client confirmation');
    const { confirmed } = await adapter.confirmClientPayment!({ providerRef, payload });
    if (!confirmed) throw new InvalidPaymentSignatureError(record.provider);
  }

  // ── Applying events ────────────────────────────────────────────────────────

  /**
   * Applies one verified event and returns a note for the event log. Safe to repeat: a duplicate or
   * out-of-order event changes nothing. `connectionId` limits it to that connection's records (BYOP).
   */
  async applyEvent(event: NormalizedEvent, connectionId?: string): Promise<string> {
    switch (event.type) {
      case 'payment.succeeded':
      case 'payment.failed':
        return this.applyOrderEvent(event, connectionId);
      case 'payment.refunded':
        return this.applyRefund(event, connectionId);
      case 'ignored':
        return 'ignored';
      default:
        return this.applySubscriptionEvent(event, event.type, connectionId);
    }
  }

  /** A charge-level ref the adapter looked up after the payment was recorded, so refunds can match it. */
  async setChargeRef(providerPaymentId: string, chargeRef: string): Promise<void> {
    await this.stores.ledger.setProviderChargeRef(providerPaymentId, chargeRef);
  }

  private async applyOrderEvent(event: NormalizedEvent, connectionId?: string): Promise<string> {
    // Razorpay sends plain payment events next to subscription.charged, which is the one that records the money
    if (event.reference?.kind === `${this.audience.flow}_subscription`) {
      return event.type === 'payment.succeeded'
        ? `payment of subscription ${event.reference.id}; recorded by its own event`
        : `payment attempt for subscription ${event.reference.id} failed`;
    }
    // Our own reference first; the provider's id is the fallback
    const order = event.reference?.kind === `${this.audience.flow}_order`
      ? await this.stores.orders.findById(event.reference.id)
      : event.orderRef ? await this.stores.orders.findByProviderRef(event.orderRef) : null;
    if (!order || !inScope(order, connectionId)) return 'no matching order';
    if (event.orderRef && order.providerOrderId && order.providerOrderId !== event.orderRef) return 'reference/provider ref mismatch';

    const updated = await this.settleOrder(order, event.type === 'payment.succeeded' ? 'paid' : 'failed', event.paymentId, event.amount);
    return `order ${order.id} → ${updated.status}`;
  }

  /** `amount` is what the provider says it charged; without it (polling) the order's own amount stands in. */
  private async settleOrder(order: O, to: O['status'], paymentId?: string, amount?: Money): Promise<O> {
    if (to === 'pending') return order;
    if (to === 'paid') {
      await this.prisma.$transaction(async (tx) => {
        const { orders, ledger } = this.audience.stores(tx);
        const now = new Date();
        const claimed = await orders.updateIfStatus(order.id, paymentFromStates('paid'), {
          status: 'paid', paidAt: now, fulfilledAt: now, providerPaymentId: paymentId,
        });
        if (claimed) await this.audience.fulfilOrder?.(order, tx);
        if (!paymentId) return;

        const recorded = await ledger.findByProviderPaymentId(paymentId);
        if (!recorded) {
          await ledger.record({
            owner: ownerOf(order, { orderId: order.id }), kind: 'order', providerPaymentId: paymentId,
            amount: amount?.amountMinor ?? order.amount, currencyCode: amount?.currency ?? order.currencyCode,
          });
        } else if (amount && (recorded.amount !== amount.amountMinor || recorded.currencyCode !== amount.currency)) {
          await ledger.setAmount(recorded.id, amount.amountMinor, amount.currency); // polling got here before the event
        }
      });
    } else {
      await this.stores.orders.updateIfStatus(order.id, paymentFromStates(to), { status: to });
    }
    return (await this.stores.orders.findById(order.id)) ?? order;
  }

  private async applySubscriptionEvent(event: NormalizedEvent, type: SubscriptionEventType, connectionId?: string): Promise<string> {
    const { subscriptions } = this.stores;
    const sub = event.reference?.kind === `${this.audience.flow}_subscription`
      ? await subscriptions.findById(event.reference.id)
      : event.subscriptionRef ? await subscriptions.findByProviderRef(event.subscriptionRef) : null;
    if (!sub || !inScope(sub, connectionId)) return 'no matching subscription';

    const to = STATUS_BY_EVENT[type];
    if (sub.providerSubscriptionId) {
      if (event.subscriptionRef && event.subscriptionRef !== sub.providerSubscriptionId) {
        return `subscription ${sub.id} ignored: event for another provider subscription (${event.subscriptionRef})`;
      }
    } else if (to !== 'active' || !event.subscriptionRef) {
      return `subscription ${sub.id} ignored: no successful attempt yet`;
    }

    const change: SubscriptionUpdate = {
      status: to,
      currentPeriodStart: event.subscriptionPeriod?.start,
      currentPeriodEnd: event.subscriptionPeriod?.end,
      canceledAt: to === 'canceled' ? new Date() : undefined,
      providerSubscriptionId: sub.providerSubscriptionId ?? event.subscriptionRef,
    };
    let note = `subscription ${sub.id}`;
    let moved: boolean;
    if (type === 'subscription.charged') {
      ({ moved, note } = await this.recordCharge(sub, event, change));
    } else {
      moved = await subscriptions.updateIfStatus(sub.id, subscriptionFromStates(to), change);
    }
    if (moved) return `${note} → ${to}`;
    if (to === 'active' && sub.status === 'canceled' && sub.failureReason === SUPERSEDED) return `${note} ${await this.reopen(sub, change)}`;
    return `${note}; status unchanged (${(await subscriptions.findById(sub.id))?.status})`;
  }

  /** A charge renews the period of a live subscription, and is recorded whatever the status. */
  private async recordCharge(sub: S, event: NormalizedEvent, change: SubscriptionUpdate) {
    return this.prisma.$transaction(async (tx) => {
      const { subscriptions, ledger } = this.audience.stores(tx);
      const moved = await subscriptions.updateIfStatus(sub.id, LIVE_SUBSCRIPTION_STATUSES, change);
      if (!event.paymentId || !event.amount || await ledger.findByProviderPaymentId(event.paymentId)) {
        return { moved, note: `subscription ${sub.id} charged (payment already recorded)` };
      }
      await ledger.record({
        owner: ownerOf(sub, { subscriptionId: sub.id }),
        kind: (await ledger.existsForSubscription(sub.id)) ? 'subscription_renewal' : 'subscription_initial',
        providerPaymentId: event.paymentId, amount: event.amount.amountMinor, currencyCode: event.amount.currency,
      });
      return { moved, note: `subscription ${sub.id} charged (payment recorded)` };
    });
  }

  /**
   * The buyer finished a checkout we had replaced with a newer one. The paid one wins: close the
   * others and bring this one back. If another one is already paid for, a person has to decide.
   */
  private async reopen(sub: S, change: SubscriptionUpdate): Promise<string> {
    await this.supersede(await this.audience.unfinishedLike(sub));
    try {
      await this.stores.subscriptions.updateIfStatus(sub.id, ['canceled'], {
        ...change, canceledAt: null, cancelAtPeriodEnd: false, failureReason: `${SUPERSEDED}; paid afterwards`,
      });
      return '→ active (paid after it was superseded)';
    } catch (e) {
      if (!(e instanceof UniqueConstraintException)) throw e;
      await this.stores.subscriptions.update(sub.id, {
        providerSubscriptionId: change.providerSubscriptionId,
        failureReason: 'Paid after another plan was already active: cancel and refund at the provider',
      });
      return 'paid, but another plan is already active: cancel and refund it at the provider';
    }
  }

  /** Refunds are issued in the provider's dashboard; here they become a negative ledger row. */
  private async applyRefund(event: NormalizedEvent, connectionId?: string): Promise<string> {
    const { orders, subscriptions, ledger } = this.stores;
    if (!event.paymentId || !event.refundRef) return 'refund event without refs';

    const original = await ledger.findByProviderRef(event.paymentId);
    const owner = original?.orderId ? await orders.findById(original.orderId)
      : original?.subscriptionId ? await subscriptions.findById(original.subscriptionId) : null;
    if (!original || !owner || !inScope(owner, connectionId)) return `refund for unknown payment ${event.paymentId}`;

    let note = 'refund already recorded';
    if (!(await ledger.findByProviderPaymentId(event.refundRef))) {
      const amount = await this.refundAmount(event, original, owner);
      if (amount === null) return `partial refund needs manual review (payment ${original.providerPaymentId})`;
      try {
        await ledger.record({
          owner: ownerOf(owner, original.orderId ? { orderId: original.orderId } : { subscriptionId: original.subscriptionId! }),
          kind: 'refund', refundOfPaymentId: original.id, providerPaymentId: event.refundRef,
          amount: -amount, currencyCode: original.currencyCode,
        });
        note = `refund ${event.refundRef} recorded (${-amount})`;
      } catch (e) {
        if (!(e instanceof UniqueConstraintException)) throw e; // the same refund, reported by two events at once
      }
    }

    // Checked on every delivery, so a retry repairs an order that missed its status change
    if (original.orderId && (await ledger.sumForOrder(original.orderId)) <= 0) {
      await orders.updateIfStatus(original.orderId, paymentFromStates('refunded'), { status: 'refunded' });
    }
    return note;
  }

  /**
   * How much of our ledger row went back. Usually the event's amount. A merchant of record refunds the
   * tax-inclusive charge while our row is net of tax, so there it is the same share of our own row.
   */
  private async refundAmount(event: NormalizedEvent, original: LedgerRow, owner: O | S): Promise<number | null> {
    const { refundAmountMinor, refundCurrency } = event;
    const adapter = await this.audience.adapterFor(owner);
    if (!adapter.manifest.facts.merchantOfRecord) {
      return refundCurrency === original.currencyCode ? refundAmountMinor ?? null : null;
    }
    if (event.isFull) return original.amount;
    if (refundAmountMinor === undefined) return null;
    for (const stored of await this.audience.events.listMentioning(original.provider, original.providerPaymentId)) {
      const payment = adapter.normalizeWebhook(stored.rawBody, stored.headers as Record<string, string>);
      if (payment.paymentId === original.providerPaymentId && payment.chargedTotalMinor) {
        return Math.round((original.amount * refundAmountMinor) / payment.chargedTotalMinor);
      }
    }
    return null;
  }
}

/** The provider account a record belongs to: a creator's connection, or the platform's own per provider. */
const scopeOf = (record: OrderRecord | SubscriptionRecord): string => record.connectionId ?? record.provider;

const inScope = (record: OrderRecord | SubscriptionRecord, connectionId?: string): boolean =>
  connectionId === undefined || record.connectionId === connectionId;

const ownerOf = <I extends { orderId: string } | { subscriptionId: string }>(record: OrderRecord | SubscriptionRecord, id: I) =>
  ({ projectId: record.projectId, provider: record.provider, environment: record.environment, ...id });
