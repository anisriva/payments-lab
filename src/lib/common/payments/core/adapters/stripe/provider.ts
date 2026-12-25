// Stripe, without the SDK: every call goes through request() with form-encoded bodies.
import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import { BasePaymentProvider } from '../../base-provider';
import { contextMetadata, hmacSha256, isFreshTimestamp, readProviderFailure, requestJson, safeEqual } from '../../http';
import { encodeReference } from '../../reference';
import { toNormalizedEvent } from './events';
import { STRIPE_MANIFEST } from './manifest';
import { STRIPE_CREDENTIALS } from './credentials';
import type {
  CredentialCheck,
  DiscountInput,
  OneTimeCheckoutInput,
  PaymentEnvironment,
  PaymentStatusResult,
  ProviderWebhook,
  SubscriptionCheckoutInput,
  SubscriptionPlanInput,
  SubscriptionStatus,
  SubscriptionStatusResult,
  WebhookInput,
} from '../../contracts/provider';
import type { NormalizedEvent } from '../../contracts/events';
import type { CheckoutStart } from '../../contracts/checkout';

const API = 'https://api.stripe.com';
const STRIPE_VERSION = '2026-11-18.endive';

type StripeCredentials = z.infer<typeof STRIPE_CREDENTIALS.runtime>;

interface StripeWebhookEndpoint {
  id?: string;
  url?: string;
  status?: string;
  enabled_events?: string[];
  secret?: string; // returned only by POST /v1/webhook_endpoints
}

function toProviderWebhook(w: StripeWebhookEndpoint): ProviderWebhook {
  return { id: w.id ?? '', url: w.url ?? '', active: w.status === 'enabled', events: w.enabled_events ?? [] };
}

function mapSubscriptionStatus(status?: string): SubscriptionStatus {
  switch (status) {
    case 'trialing':
      return 'trialing';
    case 'active':
      return 'active';
    case 'past_due':
    case 'unpaid':
    case 'paused':
      return 'past_due';
    case 'canceled':
    case 'incomplete_expired':
      return 'canceled';
    default: // 'incomplete' and anything new; Stripe has no 'completed'
      return 'incomplete';
  }
}

/** Stripe takes form-encoded bodies with bracket keys: a[b][c], a[0][b]. */
function formEncode(params: Record<string, unknown>): URLSearchParams {
  const out = new URLSearchParams();
  const walk = (key: string, value: unknown): void => {
    if (value === undefined || value === null) return;
    if (Array.isArray(value)) value.forEach((item, i) => walk(`${key}[${i}]`, item));
    else if (typeof value === 'object') for (const [k, v] of Object.entries(value)) walk(`${key}[${k}]`, v);
    else out.append(key, String(value));
  };
  for (const [k, v] of Object.entries(params)) walk(k, v);
  return out;
}

export class StripeProvider extends BasePaymentProvider {
  readonly manifest = STRIPE_MANIFEST;
  private readonly credentials: StripeCredentials;

  constructor(credentials: unknown, private readonly environment: PaymentEnvironment) {
    super();
    this.credentials = STRIPE_CREDENTIALS.runtime.parse(credentials); // validated, never cast
  }

  private request<T>(method: string, path: string, body?: Record<string, unknown>, idempotencyKey?: string): Promise<T> {
    return requestJson<T>(`${API}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.credentials.secretKey}`,
        'Stripe-Version': STRIPE_VERSION,
        ...(body && { 'Content-Type': 'application/x-www-form-urlencoded' }),
        ...(idempotencyKey && { 'Idempotency-Key': idempotencyKey }),
      },
      ...(body && { body: formEncode(body).toString() }),
    }, (b) => (b as { error?: { code?: string; message?: string } } | null)?.error ?? {});
  }

  /** DELETE where "already gone" is a success. */
  private async remove(path: string): Promise<void> {
    try {
      await this.request('DELETE', path);
    } catch (e) {
      const { statusCode, providerCode } = readProviderFailure(e);
      if (statusCode !== 404 || providerCode !== 'resource_missing') throw e;
    }
  }

  protected doVerifyCredentials(): Promise<CredentialCheck> {
    const mode = `_${this.environment}_`;
    return this.checkKey({
      matchesMode: ['rk', 'sk'].some((kind) => this.credentials.secretKey.startsWith(kind + mode)),
      modeHint: `Key doesn't match ${this.environment} mode — use an rk${mode}… or sk${mode}… key`,
      probe: () => this.request('GET', '/v1/webhook_endpoints?limit=1'),
    });
  }

  protected verifyWebhookSignature(rawBody: string, headers: Record<string, string>): boolean {
    const secret = this.credentials.webhookSecret;
    if (!secret) return false;
    const header = headers['stripe-signature'];
    if (!header) return false;

    let t: string | undefined;
    const v1: string[] = [];
    for (const part of header.split(',')) {
      const i = part.indexOf('=');
      if (i <= 0) continue;
      if (part.slice(0, i) === 't') t = part.slice(i + 1);
      else if (part.slice(0, i) === 'v1') v1.push(part.slice(i + 1));
    }
    if (!t || v1.length === 0) return false;
    if (!isFreshTimestamp(Number(t))) return false;

    const expected = hmacSha256(secret, `${t}.${rawBody}`, 'hex');
    return v1.some((sig) => safeEqual(sig, expected));
  }

  protected toNormalizedEvent(payload: unknown, headers: Record<string, string>): NormalizedEvent {
    return toNormalizedEvent(payload, headers);
  }

  protected async doCreateOneTimeCheckout(input: OneTimeCheckoutInput): Promise<CheckoutStart> {
    const session = await this.openSession('payment', input, {
      line_items: [{
        quantity: 1,
        price_data: { // no catalog object for one-time
          currency: input.amount.currency.toLowerCase(),
          unit_amount: input.amount.amountMinor,
          product_data: { name: input.description },
        },
      }],
    });
    return { providerRef: session.id, instruction: { kind: 'redirect', url: session.url ?? '' } };
  }

  /** One-time and recurring checkouts are the same Stripe call in a different mode. */
  private openSession(
    mode: 'payment' | 'subscription',
    input: OneTimeCheckoutInput | SubscriptionCheckoutInput,
    items: Record<string, unknown>,
  ) {
    const ref = encodeReference(input.reference);
    const coupon = input.discount?.ref;
    return this.request<{ id?: string; url?: string }>('POST', '/v1/checkout/sessions', {
      mode,
      ...items,
      // Our reference on the session, and on the object its later events are about
      client_reference_id: ref,
      metadata: { folio_ref: ref, ...contextMetadata(input.context) },
      [mode === 'payment' ? 'payment_intent_data' : 'subscription_data']: { metadata: { folio_ref: ref } },
      customer_email: input.buyer?.email,
      success_url: input.returnUrl,
      cancel_url: input.returnUrl,
      ...(coupon && { discounts: [{ coupon }] }),
    }, `folio:${ref}:checkout${coupon ? `:${coupon}` : ''}`); // a retry with a new coupon is a new request
  }

  protected async doGetPaymentStatus(providerRef: string): Promise<PaymentStatusResult> {
    const session = await this.request<{ payment_status?: string; status?: string; payment_intent?: string }>(
      'GET',
      `/v1/checkout/sessions/${providerRef}`,
    );
    if (session.payment_status === 'paid') return { status: 'paid', paymentId: session.payment_intent };
    if (session.status === 'expired') return { status: 'failed' };
    return { status: 'pending' };
  }

  // ── Subscription plans (a standalone Product + Price) ──

  protected async doCreateSubscriptionPlan(input: SubscriptionPlanInput): Promise<{ providerRef: string }> {
    const run = randomUUID(); // one id per invocation ties the product and price calls together
    const product = await this.request<{ id?: string }>(
      'POST',
      '/v1/products',
      { name: input.name, metadata: { folio_kind: 'subscription_plan' } },
      `folio:plan:${run}:product`,
    );
    const price = await this.request<{ id?: string }>(
      'POST',
      '/v1/prices',
      {
        product: product.id,
        currency: input.amount.currency.toLowerCase(),
        unit_amount: input.amount.amountMinor,
        recurring: { interval: input.interval === 'monthly' ? 'month' : 'year' },
        metadata: { folio_kind: 'subscription_plan' },
      },
      `folio:plan:${run}:price`,
    );
    return { providerRef: price.id ?? '' };
  }

  protected async doUpdateSubscriptionPlan(providerRef: string, input: { name?: string; active?: boolean }): Promise<void> {
    if (input.name !== undefined) {
      // providerRef is the price; the name lives on its product
      const price = await this.request<{ product?: string }>('GET', `/v1/prices/${providerRef}`);
      await this.request('POST', `/v1/products/${price.product}`, { name: input.name });
    }
    if (input.active !== undefined) {
      await this.request('POST', `/v1/prices/${providerRef}`, { active: input.active });
    }
  }

  protected async doCreateSubscription(input: SubscriptionCheckoutInput): Promise<CheckoutStart> {
    const session = await this.openSession('subscription', input, { line_items: [{ price: input.planRef, quantity: 1 }] });
    // No providerRef: the subscription only exists after payment, and is adopted from the first success
    // event that carries our reference. totalCycles is ignored: Checkout has no parameter for it.
    return { instruction: { kind: 'redirect', url: session.url ?? '' } };
  }

  protected async doGetSubscriptionStatus(providerRef: string): Promise<SubscriptionStatusResult> {
    const sub = await this.request<{
      status?: string;
      items?: { data?: { current_period_start?: number; current_period_end?: number }[] };
    }>('GET', `/v1/subscriptions/${providerRef}`);
    const result: SubscriptionStatusResult = { status: mapSubscriptionStatus(sub.status) };
    const item = sub.items?.data?.[0]; // the period is only on items
    if (item?.current_period_start != null) result.currentPeriodStart = new Date(item.current_period_start * 1000);
    if (item?.current_period_end != null) result.currentPeriodEnd = new Date(item.current_period_end * 1000);
    return result;
  }

  protected async doCancelSubscription(providerRef: string, opts: { atPeriodEnd: boolean }): Promise<void> {
    if (opts.atPeriodEnd) {
      await this.request('POST', `/v1/subscriptions/${providerRef}`, { cancel_at_period_end: true });
      return;
    }
    await this.remove(`/v1/subscriptions/${providerRef}`);
  }

  /** invoice id → PaymentIntent, so a refund (which names pi_…) can match a charge row recorded by in_…. */
  async resolveChargeRef(paymentRef: string): Promise<string | null> {
    if (!paymentRef.startsWith('in_')) return null;
    try {
      const page = await this.request<{
        data?: { status?: string; payment?: { payment_intent?: string } }[];
      }>('GET', `/v1/invoice_payments?invoice=${encodeURIComponent(paymentRef)}`);
      const paid = (page.data ?? []).find((p) => p.status === 'paid');
      return paid?.payment?.payment_intent ?? null;
    } catch {
      return null; // best-effort — the charge row is still valid without it
    }
  }

  /** Created lazily on first use and never deleted: deleting a coupon breaks sessions that are still open. */
  protected async doCreateDiscount(input: DiscountInput): Promise<{ providerRef: string; code: string }> {
    const body: Record<string, unknown> = {
      name: input.name ?? input.code,
      duration: input.duration,
      metadata: { folio_discount: input.discountId },
    };
    if (input.type === 'percentage') {
      body.percent_off = input.value;
    } else {
      body.amount_off = input.value;
      body.currency = input.currency!.toLowerCase();
    }
    if (input.duration === 'repeating') {
      body.duration_in_months = (input.durationCycles ?? 1) * (input.interval === 'yearly' ? 12 : 1);
    }
    const coupon = await this.request<{ id?: string }>(
      'POST', '/v1/coupons', body,
      ['folio:discount', input.discountId, input.scope, input.replaces].filter(Boolean).join(':'),
    );
    return { providerRef: coupon.id ?? '', code: input.code };
  }

  /** Posts an invalid coupon: 403 = the key lacks Coupons Write, 400 = it has it. Creates nothing. */
  protected async doCheckDiscountsAllowed(): Promise<{ ok: boolean; detail?: string }> {
    try {
      await this.request('POST', '/v1/coupons', { percent_off: 0, duration: 'once' });
      return { ok: true };
    } catch (e) {
      const { statusCode, message } = readProviderFailure(e);
      if (statusCode === undefined || statusCode >= 500) throw e;
      return statusCode === 403 ? { ok: false, detail: message } : { ok: true };
    }
  }

  protected async doListWebhooks(): Promise<ProviderWebhook[]> {
    const webhooks: ProviderWebhook[] = [];
    let startingAfter: string | undefined;
    for (;;) {
      const page = await this.request<{ data?: StripeWebhookEndpoint[]; has_more?: boolean }>(
        'GET',
        `/v1/webhook_endpoints?limit=100${startingAfter ? `&starting_after=${encodeURIComponent(startingAfter)}` : ''}`,
      );
      const items = page.data ?? [];
      for (const w of items) webhooks.push(toProviderWebhook(w));
      if (!page.has_more || items.length === 0) break;
      startingAfter = items[items.length - 1].id;
    }
    return webhooks;
  }

  protected async doCreateWebhook(input: WebhookInput): Promise<ProviderWebhook & { secret?: string }> {
    const created = await this.request<StripeWebhookEndpoint>('POST', '/v1/webhook_endpoints', {
      url: input.url,
      enabled_events: input.events,
      api_version: STRIPE_VERSION, // events render in this version, not the account default
      description: 'Folio payments',
    });
    return { ...toProviderWebhook(created), secret: created.secret };
  }

  protected async doUpdateWebhook(id: string, input: WebhookInput & { active: boolean }): Promise<ProviderWebhook> {
    // Stripe sets the secret itself — input.secret is ignored
    const res = await this.request<StripeWebhookEndpoint>('POST', `/v1/webhook_endpoints/${id}`, {
      url: input.url,
      enabled_events: input.events,
      disabled: !input.active,
    });
    return toProviderWebhook(res);
  }

  protected async doDeleteWebhook(id: string): Promise<void> {
    await this.remove(`/v1/webhook_endpoints/${id}`);
  }
}
