// Stripe — event → NormalizedEvent, exactly per IMPL-STRIPE §1.6 (payloads verified at 2026-11-18.endive, E6).
import { decodeReference } from '../../reference';
import type { NormalizedEvent } from '../../contracts/events';
import { PaymentValidationError } from '../../errors';

interface StripeSession {
  id?: string;
  mode?: string;
  payment_status?: string;
  payment_intent?: string;
  subscription?: string | null;
  amount_total?: number;
  currency?: string;
  client_reference_id?: string;
  metadata?: Record<string, string>;
}

interface StripeInvoice {
  id?: string;
  amount_paid?: number;
  currency?: string;
  parent?: {
    type?: string;
    subscription_details?: { subscription?: string; metadata?: Record<string, string> };
  };
  lines?: { data?: { period?: { start?: number; end?: number } }[] };
}

interface StripeSubscription {
  id?: string;
  status?: string;
  metadata?: Record<string, string>;
  items?: { data?: { current_period_start?: number; current_period_end?: number }[] };
}

interface StripeRefund {
  id?: string;
  status?: string;
  amount?: number;
  currency?: string;
  payment_intent?: string;
}

interface StripeEvent {
  id?: string;
  type?: string;
  created?: number;
  data?: { object?: unknown };
}

const unix = (s?: number): Date | undefined => (typeof s === 'number' ? new Date(s * 1000) : undefined);
const money = (amountMinor?: number, currency?: string) =>
  amountMinor != null && currency ? { amountMinor, currency: currency.toUpperCase() } : undefined;

/** Maps a verified Stripe webhook envelope to a NormalizedEvent, incl. our reference (§1.6, §1.7). */
export function toNormalizedEvent(payload: unknown, _headers: Record<string, string>): NormalizedEvent {
  const body = payload as StripeEvent;
  if (!body.id) throw new PaymentValidationError('Missing event id');

  const object = body.data?.object ?? {};
  const event: NormalizedEvent = {
    providerEventId: body.id,
    rawType: typeof body.type === 'string' ? body.type : '',
    type: 'ignored',
    occurredAt: unix(body.created) ?? new Date(0),
  };

  if (body.type?.startsWith('checkout.session.')) {
    const session = object as StripeSession;
    event.reference = decodeReference(session.client_reference_id ?? session.metadata?.folio_ref);

    if (session.mode === 'payment') {
      event.orderRef = session.id;
      if (body.type === 'checkout.session.completed' && session.payment_status === 'paid') {
        event.type = 'payment.succeeded';
        event.paymentId = session.payment_intent;
        event.amount = money(session.amount_total, session.currency);
      } else if (body.type === 'checkout.session.async_payment_succeeded') {
        event.type = 'payment.succeeded';
        event.paymentId = session.payment_intent;
        event.amount = money(session.amount_total, session.currency);
      } else if (body.type === 'checkout.session.async_payment_failed') {
        event.type = 'payment.failed';
        event.paymentId = session.payment_intent;
      } else if (body.type === 'checkout.session.expired') {
        event.type = 'payment.failed';
      } // completed + unpaid (delayed method) and anything else → ignored
    } else if (session.mode === 'subscription' && body.type === 'checkout.session.completed') {
      event.type = 'subscription.activated';
      event.subscriptionRef = session.subscription ?? undefined;
    }
    return event;
  }

  if (body.type === 'invoice.paid') {
    const invoice = object as StripeInvoice;
    if (invoice.parent?.type === 'subscription_details') {
      event.type = 'subscription.charged';
      event.subscriptionRef = invoice.parent.subscription_details?.subscription;
      event.reference = decodeReference(invoice.parent.subscription_details?.metadata?.folio_ref);
      event.paymentId = invoice.id; // subscription payments are recorded by invoice id (E6.2)
      event.amount = money(invoice.amount_paid, invoice.currency);
      const period = invoice.lines?.data?.[0]?.period;
      const start = unix(period?.start);
      const end = unix(period?.end);
      if (start && end) event.subscriptionPeriod = { start, end };
    }
    return event;
  }

  if (body.type === 'customer.subscription.updated' || body.type === 'customer.subscription.deleted') {
    const sub = object as StripeSubscription;
    event.subscriptionRef = sub.id;
    event.reference = decodeReference(sub.metadata?.folio_ref);
    const item = sub.items?.data?.[0];
    const start = unix(item?.current_period_start);
    const end = unix(item?.current_period_end);
    if (start && end) event.subscriptionPeriod = { start, end };

    if (body.type === 'customer.subscription.deleted') {
      event.type = 'subscription.cancelled';
    } else if (sub.status === 'active') {
      event.type = 'subscription.activated';
    } else if (sub.status === 'past_due' || sub.status === 'unpaid' || sub.status === 'paused') {
      event.type = 'subscription.halted';
    } else if (sub.status === 'canceled' || sub.status === 'incomplete_expired') {
      event.type = 'subscription.cancelled';
    }
    return event;
  }

  if (body.type === 'refund.created' || body.type === 'refund.updated') {
    const refund = object as StripeRefund;
    if (refund.status === 'succeeded') { // E-S1: both events arrive already succeeded; the refund id dedupes
      event.type = 'payment.refunded';
      event.paymentId = refund.payment_intent;
      event.refundRef = refund.id;
      event.refundAmountMinor = refund.amount;
      event.refundCurrency = refund.currency?.toUpperCase();
    }
    return event;
  }

  return event;
}
