import Razorpay from 'razorpay';
import { z } from 'zod';
import { BasePaymentProvider } from '../../base-provider';
import { contextMetadata, hmacSha256, isRejection, readProviderFailure, requestJson, safeEqual } from '../../http';
import { encodeReference } from '../../reference';
import { toNormalizedEvent } from './events';
import { RAZORPAY_MANIFEST } from './manifest';
import { RAZORPAY_CREDENTIALS, type RazorpayCredentials } from './credentials';
import type {
  ClientConfirmation,
  CredentialCheck,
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
import { PaymentValidationError } from '../../errors';

/** What Razorpay's modal hands the browser after a payment (client.ts), plus which kind of record it pays. */
const CLIENT_CONFIRMATION = z.object({
  paymentId: z.string(),
  signature: z.string(),
  kind: z.enum(['order', 'subscription']).default('order'),
});

export class RazorpayProvider extends BasePaymentProvider {
  readonly manifest = RAZORPAY_MANIFEST;
  private readonly credentials: RazorpayCredentials;
  private readonly razorpay: Razorpay;

  constructor(credentials: unknown, private readonly environment: PaymentEnvironment) {
    super();
    this.credentials = RAZORPAY_CREDENTIALS.runtime.parse(credentials); // validated, never cast
    this.razorpay = new Razorpay({ key_id: this.credentials.keyId, key_secret: this.credentials.keySecret });
  }

  protected doVerifyCredentials(): Promise<CredentialCheck> {
    const prefix = `rzp_${this.environment}_`;
    return this.checkKey({
      matchesMode: this.credentials.keyId.startsWith(prefix),
      modeHint: `${this.environment} environment requires ${prefix} keys`,
      probe: () => this.razorpay.orders.all({ count: 1 }),
    });
  }

  protected verifyWebhookSignature(rawBody: string, headers: Record<string, string>): boolean {
    const sig = headers['x-razorpay-signature'];
    return !!sig && safeEqual(hmacSha256(this.credentials.webhookSecret, rawBody, 'hex'), sig);
  }

  protected toNormalizedEvent(payload: unknown, headers: Record<string, string>) {
    return toNormalizedEvent(payload, headers);
  }

  protected async doCreateOneTimeCheckout(input: OneTimeCheckoutInput): Promise<CheckoutStart> {
    const ref = encodeReference(input.reference);
    const notes = { folio_ref: ref, ...contextMetadata(input.context) };
    const order = await this.razorpay.orders.create({
      amount: input.amount.amountMinor,
      currency: input.amount.currency,
      receipt: ref,               // ≤ 40 chars
      notes,
    });
    return {
      providerRef: order.id,
      instruction: {
        kind: 'modal',
        options: {
          key: this.credentials.keyId,
          name: input.merchantName,
          description: input.description,
          order_id: order.id,
          amount: input.amount.amountMinor,
          currency: input.amount.currency,
          prefill: { email: input.buyer?.email, name: input.buyer?.name },
          notes,
        },
      },
    };
  }

  protected async doConfirmClientPayment(input: { providerRef: string; payload: unknown }): Promise<ClientConfirmation> {
    const parsed = CLIENT_CONFIRMATION.safeParse(input.payload);
    if (!parsed.success) return { confirmed: false };
    const { paymentId, signature, kind } = parsed.data;
    const data = kind === 'subscription'
      ? `${paymentId}|${input.providerRef}`
      : `${input.providerRef}|${paymentId}`;
    return safeEqual(hmacSha256(this.credentials.keySecret, data, 'hex'), signature)
      ? { confirmed: true, paymentId }
      : { confirmed: false };
  }

  protected async doGetPaymentStatus(providerRef: string): Promise<PaymentStatusResult> {
    const order = await this.razorpay.orders.fetch(providerRef);
    const payments = await this.razorpay.orders.fetchPayments(providerRef);
    const items = (payments as { items?: Array<{ id: string; status: string }> }).items ?? [];

    const captured = items.find((item) => item.status === 'captured');
    if (captured) return { status: 'paid', paymentId: captured.id };
    if (order.status === 'paid') return { status: 'paid' };
    if (items.length > 0 && items.every((item) => item.status === 'failed')) return { status: 'failed' };
    return { status: 'pending' };
  }

  protected async doCreateSubscriptionPlan(input: SubscriptionPlanInput): Promise<{ providerRef: string }> {
    const plan = await this.razorpay.plans.create({
      period: input.interval,
      interval: 1,
      item: {
        name: input.name,
        amount: input.amount.amountMinor,
        currency: input.amount.currency,
      },
    });
    return { providerRef: plan.id };
  }

  protected async doCreateSubscription(input: SubscriptionCheckoutInput): Promise<CheckoutStart> {
    const ref = encodeReference(input.reference);
    const notes = { folio_ref: ref, ...contextMetadata(input.context) };
    const sub = await this.razorpay.subscriptions.create({
      plan_id: input.planRef,
      total_count: input.totalCycles,
      quantity: 1,
      customer_notify: 1,
      notes,
    });
    return {
      providerRef: sub.id,
      instruction: {
        kind: 'modal',
        options: {
          key: this.credentials.keyId,
          name: input.merchantName,
          description: input.description,
          subscription_id: sub.id,
          prefill: { email: input.buyer?.email, name: input.buyer?.name },
          notes,
        },
      },
    };
  }

  protected async doGetSubscriptionStatus(providerRef: string): Promise<SubscriptionStatusResult> {
    const sub = await this.razorpay.subscriptions.fetch(providerRef);
    const result: SubscriptionStatusResult = { status: mapSubscriptionStatus(sub.status) };
    if (sub.current_start != null) result.currentPeriodStart = new Date(sub.current_start * 1000);
    if (sub.current_end != null) result.currentPeriodEnd = new Date(sub.current_end * 1000);
    return result;
  }

  protected async doCancelSubscription(providerRef: string, opts: { atPeriodEnd: boolean }): Promise<void> {
    await this.razorpay.subscriptions.cancel(providerRef, opts.atPeriodEnd);
  }

  protected async doCheckSubscriptionsAvailable(): Promise<boolean> {
    try {
      await this.razorpay.plans.all({ count: 1 });
      return true;
    } catch (e) {
      if (isRejection(readProviderFailure(e).statusCode)) return false;
      throw e;
    }
  }

  // ── Webhook management (merchant-context endpoints, undocumented — fetch, not the SDK) ──

  private webhookRequest<T>(method: string, path = '', body?: unknown): Promise<T> {
    const { keyId, keySecret } = this.credentials;
    return requestJson<T>(`https://api.razorpay.com/v1/webhooks${path}`, {
      method,
      headers: {
        Authorization: 'Basic ' + Buffer.from(`${keyId}:${keySecret}`).toString('base64'),
        'Content-Type': 'application/json',
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    }, (b) => {
      const error = (b as { error?: { description?: string; code?: string } } | null)?.error;
      return { message: error?.description, code: error?.code };
    });
  }

  /** Razorpay wants events as { name: true } and, unlike the others, a secret we choose. */
  private webhookBody(input: WebhookInput, active: boolean) {
    if (!input.secret) throw new PaymentValidationError('A webhook secret is required');
    return { url: input.url, secret: input.secret, active, events: Object.fromEntries(input.events.map((e) => [e, true])) };
  }

  private toProviderWebhook(item: unknown): ProviderWebhook {
    const w = item as { id: string; url: string; active: boolean; events: Record<string, boolean> };
    return {
      id: w.id,
      url: w.url,
      active: w.active,
      events: Object.entries(w.events ?? {}).filter(([, v]) => v).map(([k]) => k),
    };
  }

  protected async doListWebhooks(): Promise<ProviderWebhook[]> {
    const items: unknown[] = [];
    let skip = 0;
    for (;;) {
      const res = await this.webhookRequest<{ items?: unknown[] }>('GET', `?count=100&skip=${skip}`);
      const page = res.items ?? [];
      items.push(...page);
      if (page.length < 100) break;
      skip += page.length;
    }
    return items.map((i) => this.toProviderWebhook(i));
  }

  protected async doCreateWebhook(input: WebhookInput): Promise<ProviderWebhook> {
    return this.toProviderWebhook(await this.webhookRequest('POST', '', this.webhookBody(input, true)));
  }

  protected async doUpdateWebhook(id: string, input: WebhookInput & { active: boolean }): Promise<ProviderWebhook> {
    return this.toProviderWebhook(await this.webhookRequest('PUT', `/${id}`, this.webhookBody(input, input.active)));
  }
}

function mapSubscriptionStatus(status: string): SubscriptionStatus {
  switch (status) {
    case 'active':
      return 'active';
    case 'trialing':
      return 'trialing';
    case 'halted':
    case 'paused':
      return 'past_due'; // Razorpay halted → past_due
    case 'cancelled':
      return 'canceled';
    case 'completed':
    case 'expired':
      return 'completed';
    default: // created, authenticated, pending
      return 'incomplete';
  }
}
