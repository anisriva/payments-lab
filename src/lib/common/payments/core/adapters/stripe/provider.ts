// Stripe — from docs/stripe/spec/IMPL-STRIPE.md §1 (pass 2, OpenAPI 2026-11-18.endive).
// No SDK: every call goes through request() with form-encoded bodies (§1.4).
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type { z } from 'zod';
import { BasePaymentProvider } from '../../base-provider';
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
  secret?: string; // returned only by POST /v1/webhook_endpoints (E3.1)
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
    default: // 'incomplete' and anything new; Stripe has no 'completed' (§1.5)
      return 'incomplete';
  }
}

export class StripeProvider extends BasePaymentProvider {
  readonly manifest = STRIPE_MANIFEST;
  private readonly credentials: StripeCredentials;

  constructor(credentials: unknown, private readonly environment: PaymentEnvironment) {
    super();
    this.credentials = STRIPE_CREDENTIALS.runtime.parse(credentials); // validated, never cast
  }

  /** Stripe takes form-encoded bodies with bracket keys: a[b][c], a[0][b] (§1.4 — raw & once split a return URL). */
  private form(params: Record<string, unknown>): URLSearchParams {
    const out = new URLSearchParams();
    const walk = (key: string, value: unknown): void => {
      if (value === undefined || value === null) return;
      if (Array.isArray(value)) {
        value.forEach((item, i) => walk(`${key}[${i}]`, item));
      } else if (typeof value === 'object') {
        for (const [k, v] of Object.entries(value)) walk(`${key}[${k}]`, v);
      } else {
        out.append(key, typeof value === 'boolean' ? (value ? 'true' : 'false') : String(value));
      }
    };
    for (const [k, v] of Object.entries(params)) walk(k, v);
    return out;
  }

  private async request<T>(method: string, path: string, body?: Record<string, unknown>, idempotencyKey?: string): Promise<T> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.credentials.secretKey}`,
      'Stripe-Version': STRIPE_VERSION,
    };
    if (body) headers['Content-Type'] = 'application/x-www-form-urlencoded';
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;

    const res = await fetch(`${API}${path}`, {
      method,
      headers,
      ...(body && { body: this.form(body).toString() }),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) {
      const b = json as { error?: { code?: string; message?: string } } | null;
      throw { statusCode: res.status, code: b?.error?.code, error: { description: b?.error?.message ?? `HTTP ${res.status}` } };
    }
    return json as T;
  }

  protected async doVerifyCredentials(): Promise<CredentialCheck> {
    const prefix = this.environment === 'test' ? '_test_' : '_live_';
    if (!this.credentials.secretKey.startsWith(`rk${prefix}`) && !this.credentials.secretKey.startsWith(`sk${prefix}`)) {
      return {
        valid: false,
        reason: 'wrong_mode',
        detail: `Key doesn't match ${this.environment} mode — use an rk${prefix}… or sk${prefix}… key`,
      };
    }
    try {
      await this.request('GET', '/v1/webhook_endpoints?limit=1');
      return { valid: true };
    } catch (e) {
      const statusCode = (e as { statusCode?: unknown })?.statusCode;
      if (typeof statusCode === 'number' && statusCode >= 400 && statusCode < 500) {
        const detail = (e as { error?: { description?: string } }).error?.description ?? `HTTP ${statusCode}`;
        return { valid: false, reason: 'invalid_credentials', detail };
      }
      throw e; // 5xx / network / timeout → outage, not bad credentials
    }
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
    if (Math.abs(Math.floor(Date.now() / 1000) - Number(t)) > 300) return false;

    const expected = Buffer.from(createHmac('sha256', secret).update(`${t}.${rawBody}`, 'utf8').digest('hex'));
    return v1.some((sig) => {
      const actual = Buffer.from(sig);
      return actual.length === expected.length && timingSafeEqual(actual, expected);
    });
  }

  protected toNormalizedEvent(payload: unknown, headers: Record<string, string>): NormalizedEvent {
    return toNormalizedEvent(payload, headers);
  }

  protected async doCreateOneTimeCheckout(input: OneTimeCheckoutInput): Promise<CheckoutStart> {
    const ref = encodeReference(input.reference); // client_reference_id + metadata.folio_ref (§1.7)
    const session = await this.request<{ id?: string; url?: string }>(
      'POST',
      '/v1/checkout/sessions',
      {
        mode: 'payment',
        line_items: [{
          quantity: 1,
          price_data: { // no catalog object for one-time (E4.1)
            currency: input.amount.currency.toLowerCase(),
            unit_amount: input.amount.amountMinor,
            product_data: { name: input.description },
          },
        }],
        client_reference_id: ref,
        metadata: { folio_ref: ref, ...input.context },
        payment_intent_data: { metadata: { folio_ref: ref } },
        customer_email: input.buyer?.email,
        success_url: input.returnUrl,
        cancel_url: input.returnUrl,
        ...(input.discount ? { discounts: [{ coupon: input.discount.ref ?? input.discount.code }] } : {}),
      },
      `folio:${ref}:checkout`,
    );
    return { providerRef: session.id, instruction: { kind: 'redirect', url: session.url ?? '' } };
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

  // ── Subscription plans (design A: standalone Product + Price — never product_data, §1.3/E9) ──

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
      // providerRef is the price; the name lives on its product (amount/interval are immutable, E8.5)
      const price = await this.request<{ product?: string }>('GET', `/v1/prices/${providerRef}`);
      await this.request('POST', `/v1/products/${price.product}`, { name: input.name });
    }
    if (input.active !== undefined) {
      await this.request('POST', `/v1/prices/${providerRef}`, { active: input.active });
    }
  }

  protected async doCreateSubscription(input: SubscriptionCheckoutInput): Promise<CheckoutStart> {
    const ref = encodeReference(input.reference);
    const session = await this.request<{ url?: string }>('POST', '/v1/checkout/sessions', {
      mode: 'subscription',
      line_items: [{ price: input.planRef, quantity: 1 }],
      client_reference_id: ref,
      metadata: { folio_ref: ref, ...input.context },
      subscription_data: { metadata: { folio_ref: ref } },
      customer_email: input.buyer?.email,
      success_url: input.returnUrl,
      cancel_url: input.returnUrl,
      ...(input.discount ? { discounts: [{ coupon: input.discount.ref ?? input.discount.code }] } : {}),
    });
    // No providerRef — session.subscription is null until paid (E5.3); services adopt it from the
    // first success event matched by our reference. totalCycles is ignored: Checkout has no parameter for it.
    return { instruction: { kind: 'redirect', url: session.url ?? '' } };
  }

  protected async doGetSubscriptionStatus(providerRef: string): Promise<SubscriptionStatusResult> {
    const sub = await this.request<{
      status?: string;
      items?: { data?: { current_period_start?: number; current_period_end?: number }[] };
    }>('GET', `/v1/subscriptions/${providerRef}`);
    const result: SubscriptionStatusResult = { status: mapSubscriptionStatus(sub.status) };
    const item = sub.items?.data?.[0]; // period only on items (E5.5)
    if (item?.current_period_start != null) result.currentPeriodStart = new Date(item.current_period_start * 1000);
    if (item?.current_period_end != null) result.currentPeriodEnd = new Date(item.current_period_end * 1000);
    return result;
  }

  protected async doCancelSubscription(providerRef: string, opts: { atPeriodEnd: boolean }): Promise<void> {
    if (opts.atPeriodEnd) {
      await this.request('POST', `/v1/subscriptions/${providerRef}`, { cancel_at_period_end: true });
      return;
    }
    try {
      await this.request('DELETE', `/v1/subscriptions/${providerRef}`);
    } catch (e) {
      const err = e as { statusCode?: number; code?: string };
      if (err.statusCode === 404 && err.code === 'resource_missing') return; // already canceled (E7.3)
      throw e;
    }
  }

  /** invoice id → PaymentIntent, so a refund (which names pi_…) can match a charge row recorded by in_… (D3). */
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

  /** Coupons are created lazily on first use and never deleted (E-S5 — deleting breaks open sessions). */
  protected async doCreateDiscount(input: DiscountInput): Promise<{ providerRef: string; code: string }> {
    const body: Record<string, unknown> = {
      name: input.name ?? input.code,
      duration: input.duration === 'repeating' ? 'repeating' : input.duration, // once | forever pass through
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
      `folio:discount:${input.discountId}:${input.scope}`,
    );
    return { providerRef: coupon.id ?? '', code: input.code };
  }

  /** E-S7 probe: POST an invalid coupon — 4O3 means the key lacks Coupons Write, 4OO means it has it. */
  async checkCouponsPermission(): Promise<{ ok: boolean; detail?: string }> {
    try {
      await this.request('POST', '/v1/coupons', { percent_off: 0, duration: 'once' });
      return { ok: true };
    } catch (e) {
      const err = e as { statusCode?: number; code?: string; error?: { description?: string } };
      if (err.statusCode === 403 && err.code === 'more_permissions_required') {
        return { ok: false, detail: err.error?.description ?? "Missing 'Coupons' Write (coupon_write)" };
      }
      return { ok: true }; // validation failure — permission present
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
      api_version: STRIPE_VERSION, // events render in this version, not the account default (E3.1)
      description: 'Folio payments',
    });
    return { ...toProviderWebhook(created), secret: created.secret };
  }

  protected async doUpdateWebhook(id: string, input: WebhookInput & { active: boolean }): Promise<ProviderWebhook> {
    // Stripe sets the secret itself — input.secret is ignored (same as Dodo)
    const res = await this.request<StripeWebhookEndpoint>('POST', `/v1/webhook_endpoints/${id}`, {
      url: input.url,
      enabled_events: input.events,
      disabled: !input.active,
    });
    return toProviderWebhook(res);
  }

  protected async doDeleteWebhook(id: string): Promise<void> {
    try {
      await this.request('DELETE', `/v1/webhook_endpoints/${id}`);
    } catch (e) {
      const err = e as { statusCode?: number; code?: string };
      if (err.statusCode === 404 && err.code === 'resource_missing') return; // already gone (E3.7)
      throw e;
    }
  }
}
