import { BasePaymentProvider } from '../../base-provider';
import { DODO_MANIFEST } from './manifest';
import { DODO_CREDENTIALS, type DodoCredentials } from './credentials';
import { toNormalizedEvent } from './events';
import { contextMetadata, hmacSha256, isFreshTimestamp, requestJson, safeEqual } from '../../http';
import { encodeReference } from '../../reference';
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
import type { CheckoutStart } from '../../contracts/checkout';
import type { NormalizedEvent } from '../../contracts/events';

/** Pay-what-you-want products found or created per (API key, sku, currency). Module-level, so warm lambdas share it. */
const ONE_TIME_PRODUCTS = new Map<string, string>();

interface DodoProduct {
  product_id: string;
  created_at?: string;
  metadata?: Record<string, string>;
  price_detail?: { pay_what_you_want?: boolean };
}

interface DodoWebhook {
  id: string;
  url: string;
  disabled?: boolean;
  filter_types?: string[] | null;
}

export class DodoProvider extends BasePaymentProvider {
  readonly manifest = DODO_MANIFEST;
  private readonly credentials: DodoCredentials;
  private readonly baseUrl: string;

  constructor(credentials: unknown, private readonly environment: PaymentEnvironment) {
    super();
    this.credentials = DODO_CREDENTIALS.runtime.parse(credentials);
    this.baseUrl = environment === 'test'
      ? 'https://test.dodopayments.com'
      : 'https://live.dodopayments.com';
  }

  private request<T>(method: string, path: string, body?: unknown): Promise<T> {
    return requestJson<T>(`${this.baseUrl}${path}`, {
      method,
      headers: { Authorization: `Bearer ${this.credentials.apiKey}`, 'Content-Type': 'application/json' },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    }, (b) => {
      const error = b as { message?: string; error?: string; code?: string } | null;
      return { message: error?.message ?? error?.error, code: error?.code };
    });
  }

  protected doVerifyCredentials(): Promise<CredentialCheck> {
    const prefix = `dodo_${this.environment}_`;
    return this.checkKey({
      matchesMode: this.credentials.apiKey.startsWith(prefix),
      modeHint: `${this.environment} environment requires ${prefix} keys`,
      probe: () => this.request('GET', '/products?page_size=1'),
      saysWrongMode: (detail) => /mode key/i.test(detail),
    });
  }

  protected verifyWebhookSignature(rawBody: string, headers: Record<string, string>): boolean {
    const id = headers['webhook-id'];
    const timestamp = headers['webhook-timestamp'];
    const signature = headers['webhook-signature'];
    if (!id || !timestamp || !signature) return false;

    if (!isFreshTimestamp(Number(timestamp))) return false;

    const key = Buffer.from(this.credentials.webhookSecret.replace(/^whsec_/, ''), 'base64');
    const expected = hmacSha256(key, `${id}.${timestamp}.${rawBody}`, 'base64');
    return signature
      .split(' ')
      .some((entry) => entry.startsWith('v1,') && safeEqual(entry.slice(3), expected));
  }

  protected toNormalizedEvent(payload: unknown, headers: Record<string, string>): NormalizedEvent {
    return toNormalizedEvent(payload, headers);
  }

  // ── One-time payments ──

  private async oneTimeProductId(sku: string, currency: string): Promise<string> {
    const cacheKey = `${this.credentials.apiKey.slice(-6)}:${sku}:${currency}`;
    const cached = ONE_TIME_PRODUCTS.get(cacheKey);
    if (cached) return cached;

    const page = await this.request<{ items?: DodoProduct[] }>('GET', '/products?page_size=100&recurring=false');
    const match = (page.items ?? [])
      .filter((p) =>
        p.metadata?.folio_sku === sku &&
        p.metadata?.folio_currency === currency &&
        p.price_detail?.pay_what_you_want === true)
      .sort((a, b) => (a.created_at ?? '').localeCompare(b.created_at ?? ''))[0];
    let id = match?.product_id;
    if (!id) {
      const created = await this.request<DodoProduct>('POST', '/products', {
        name: `${sku} (${currency})`,
        tax_category: 'saas',
        price: {
          type: 'one_time_price',
          price: 100,
          currency,
          discount_bps: 0,
          purchasing_power_parity: false,
          pay_what_you_want: true,
          tax_inclusive: false,
        },
        metadata: { folio_sku: sku, folio_currency: currency },
      });
      id = created.product_id;
    }
    ONE_TIME_PRODUCTS.set(cacheKey, id);
    return id;
  }

  protected async doCreateOneTimeCheckout(input: OneTimeCheckoutInput): Promise<CheckoutStart> {
    const productId = await this.oneTimeProductId(input.context?.sku ?? 'one_time', input.amount.currency);
    const session = await this.openCheckout(input, { product_id: productId, quantity: 1, amount: input.amount.amountMinor });
    return { providerRef: session.session_id, instruction: { kind: 'redirect', url: session.checkout_url } };
  }

  /** One-time and recurring checkouts are the same Dodo call with a different product. */
  private openCheckout(input: OneTimeCheckoutInput | SubscriptionCheckoutInput, item: Record<string, unknown>) {
    return this.request<{ session_id: string; checkout_url: string }>('POST', '/checkouts', {
      product_cart: [item],
      customer: input.buyer?.email ? { email: input.buyer.email, name: input.buyer.name } : undefined,
      return_url: input.returnUrl,
      metadata: { folio_ref: encodeReference(input.reference), ...contextMetadata(input.context) },
      ...(input.discount ? { discount_codes: [input.discount.code] } : {}),
      feature_flags: { allow_discount_code: false }, // codes always go through us, never Dodo's own field
    });
  }

  protected async doGetPaymentStatus(providerRef: string): Promise<PaymentStatusResult> {
    const session = await this.request<{ payment_id?: string | null; payment_status?: string | null }>(
      'GET',
      `/checkouts/${providerRef}`,
    );
    if (session.payment_status === 'succeeded') {
      return { status: 'paid', paymentId: session.payment_id ?? undefined };
    }
    if (session.payment_status === 'failed' || session.payment_status === 'cancelled') {
      return { status: 'failed' };
    }
    return { status: 'pending' };
  }

  // ── Subscription plans and subscriptions ──

  protected async doCreateSubscriptionPlan(input: SubscriptionPlanInput): Promise<{ providerRef: string }> {
    const product = await this.request<DodoProduct>('POST', '/products', {
      name: input.name,
      tax_category: 'saas',
      price: {
        type: 'recurring_price',
        price: input.amount.amountMinor,
        currency: input.amount.currency,
        discount_bps: 0,
        purchasing_power_parity: false,
        payment_frequency_count: 1,
        payment_frequency_interval: input.interval === 'monthly' ? 'Month' : 'Year',
        subscription_period_count: 10,
        subscription_period_interval: 'Year',
        tax_inclusive: false,
      },
      metadata: { folio_kind: 'subscription_plan' },
    });
    return { providerRef: product.product_id };
  }

  protected async doUpdateSubscriptionPlan(
    providerRef: string,
    input: { name?: string; active?: boolean },
  ): Promise<void> {
    if (input.name) {
      await this.request('PATCH', `/products/${providerRef}`, { name: input.name });
    }
    if (input.active === false) {
      await this.request('DELETE', `/products/${providerRef}`); // archive — products can't be deleted
    } else if (input.active === true) {
      await this.request('POST', `/products/${providerRef}/unarchive`);
    }
  }

  protected async doCreateSubscription(input: SubscriptionCheckoutInput): Promise<CheckoutStart> {
    const session = await this.openCheckout(input, { product_id: input.planRef, quantity: 1 });
    // No providerRef: the sub_ id only exists after payment, and is adopted from the first success
    // event that carries our reference. totalCycles is ignored: the term lives on the product.
    return { instruction: { kind: 'redirect', url: session.checkout_url } };
  }

  protected async doGetSubscriptionStatus(providerRef: string): Promise<SubscriptionStatusResult> {
    const sub = await this.request<{
      status?: string;
      previous_billing_date?: string;
      next_billing_date?: string;
    }>('GET', `/subscriptions/${providerRef}`);
    const result: SubscriptionStatusResult = { status: mapSubscriptionStatus(sub.status) };
    if (sub.previous_billing_date) result.currentPeriodStart = new Date(sub.previous_billing_date);
    if (sub.next_billing_date) result.currentPeriodEnd = new Date(sub.next_billing_date);
    return result;
  }

  /** Created lazily on first use and never deleted. */
  protected async doCreateDiscount(input: DiscountInput): Promise<{ providerRef: string; code: string }> {
    const body: Record<string, unknown> = {
      code: input.code.toUpperCase(), // Dodo upper-cases codes anyway
      name: input.name ?? input.code,
      ...(input.duration === 'repeating'
        ? { subscription_cycles: input.durationCycles ?? 1 }
        : input.duration === 'once'
          ? { subscription_cycles: 1 }
          : {}), // forever → omitted
    };
    if (input.type === 'percentage') {
      body.type = 'percentage';
      body.amount = input.value * 100; // basis points
    } else {
      body.type = 'flat';
      body.amount = input.value; // required alongside currency_options
      body.currency_options = [{ // 422 DISCOUNT_CURRENCY_OPTION_INVALID without it
        currency: input.currency?.toUpperCase(), is_default: true, max_amount_possible: input.value,
      }];
    }
    const created = await this.request<{ discount_id: string }>('POST', '/discounts', body);
    return { providerRef: created.discount_id, code: input.code };
  }

  protected async doCancelSubscription(providerRef: string, opts: { atPeriodEnd: boolean }): Promise<void> {
    await this.request('PATCH', `/subscriptions/${providerRef}`,
      opts.atPeriodEnd ? { cancel_at_next_billing_date: true } : { status: 'cancelled' });
  }

  // ── Webhook management ──

  private toProviderWebhook(w: DodoWebhook): ProviderWebhook {
    return { id: w.id, url: w.url, active: !w.disabled, events: w.filter_types ?? [] };
  }

  protected async doListWebhooks(): Promise<ProviderWebhook[]> {
    const webhooks: ProviderWebhook[] = [];
    let iterator: string | undefined;
    for (;;) {
      const page = await this.request<{ data?: DodoWebhook[]; done?: boolean; iterator?: string }>(
        'GET',
        `/webhooks?limit=100${iterator ? `&iterator=${encodeURIComponent(iterator)}` : ''}`,
      );
      for (const w of page.data ?? []) webhooks.push(this.toProviderWebhook(w));
      if (page.done || !page.iterator || !page.data?.length) break;
      iterator = page.iterator;
    }
    return webhooks;
  }

  protected async doCreateWebhook(input: WebhookInput): Promise<ProviderWebhook & { secret?: string }> {
    const created = await this.request<DodoWebhook>('POST', '/webhooks', {
      url: input.url,
      filter_types: input.events,
    });
    const { secret } = await this.request<{ secret?: string }>('GET', `/webhooks/${created.id}/secret`);
    return { ...this.toProviderWebhook(created), secret };
  }

  protected async doUpdateWebhook(id: string, input: WebhookInput & { active: boolean }): Promise<ProviderWebhook> {
    // Dodo has no secret field — input.secret is ignored
    const res = await this.request<DodoWebhook>('PATCH', `/webhooks/${id}`, {
      url: input.url,
      filter_types: input.events,
      disabled: !input.active,
    });
    return this.toProviderWebhook(res);
  }

  protected async doDeleteWebhook(id: string): Promise<void> {
    await this.request('DELETE', `/webhooks/${id}`);
  }
}

function mapSubscriptionStatus(status?: string): SubscriptionStatus {
  switch (status) {
    case 'active':
      return 'active';
    case 'on_hold':
    case 'past_due':
    case 'paused':
      return 'past_due';
    case 'cancelled':
    case 'failed':
      return 'canceled';
    case 'expired':
      return 'completed';
    default: // pending and anything new
      return 'incomplete';
  }
}
