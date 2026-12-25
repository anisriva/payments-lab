import { createHmac, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';

/**
 * In-memory Razorpay, Dodo and Stripe. Every outgoing call the adapters make (fetch,
 * and the Razorpay SDK's axios) lands here, so payment flows run without a network.
 * Uses no test-runner API: works under Jest and Vitest alike.
 */
type Body = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export interface FakeCall { provider: 'razorpay' | 'dodo' | 'stripe'; method: string; path: string; body: Body; headers: Record<string, string> }
interface FakeResponse { status: number; json: unknown }

const HOSTS: Record<string, FakeCall['provider']> = {
  'api.razorpay.com': 'razorpay',
  'test.dodopayments.com': 'dodo',
  'api.stripe.com': 'stripe',
};

const ok = (json: unknown): FakeResponse => ({ status: 200, json });
const id = (prefix: string) => `${prefix}_${randomUUID().replace(/-/g, '').slice(0, 14)}`;

export class FakeProviders {
  calls: FakeCall[] = [];
  /** Objects by provider id — tests edit these to simulate what happened at the provider. */
  objects = new Map<string, Body>();
  private overrides: { match: (c: FakeCall) => boolean; response: FakeResponse }[] = [];
  private originalFetch = globalThis.fetch;

  install(): this {
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = Object.fromEntries(new Headers(init?.headers).entries());
      const res = this.handle(String(input), init?.method ?? 'GET', init?.body as string | undefined, headers);
      return new Response(JSON.stringify(res.json), { status: res.status });
    }) as typeof fetch;

    // The Razorpay SDK owns its axios instance; `axios.create` copies these defaults.
    const axios = createRequire(createRequire(process.cwd() + '/package.json').resolve('razorpay'))('axios').default;
    axios.defaults.adapter = async (config: Body) => {
      const query = config.params ? `?${new URLSearchParams(config.params as Record<string, string>)}` : '';
      const res = this.handle(`${config.baseURL}${config.url}${query}`, String(config.method).toUpperCase(), config.data as string, {});
      const response = { status: res.status, data: res.json, headers: {}, config, statusText: '' };
      if (res.status >= 400) throw Object.assign(new Error(`HTTP ${res.status}`), { response });
      return response;
    };
    return this;
  }

  uninstall(): void { globalThis.fetch = this.originalFetch; }

  /** The next matching call gets this response instead (then normal behaviour resumes). */
  failOnce(match: (c: FakeCall) => boolean, status: number, json: unknown): void {
    this.overrides.push({ match, response: { status, json } });
  }

  find(provider: FakeCall['provider'], method: string, path: string | RegExp): FakeCall[] {
    return this.calls.filter((c) => c.provider === provider && c.method === method
      && (typeof path === 'string' ? c.path === path : path.test(c.path)));
  }

  private handle(url: string, method: string, raw: string | undefined, headers: Record<string, string>): FakeResponse {
    const u = new URL(url);
    const provider = HOSTS[u.hostname];
    if (!provider) throw new Error(`Unexpected outgoing call: ${method} ${url}`);
    const call: FakeCall = { provider, method, path: u.pathname.replace(/^\/\/v1/, '/v1'), body: parseBody(raw), headers };
    this.calls.push(call);
    const i = this.overrides.findIndex((o) => o.match(call));
    if (i >= 0) return this.overrides.splice(i, 1)[0].response;
    if (provider === 'razorpay') return this.razorpay(call, u);
    if (provider === 'dodo') return this.dodo(call);
    return this.stripe(call, u);
  }

  private save(prefix: string, body: Body, key = 'id'): FakeResponse {
    const object: Body = { ...body, [key]: id(prefix) };
    this.objects.set(object[key], object);
    return ok(object);
  }

  private get(ref: string): FakeResponse {
    const object = this.objects.get(ref);
    return object ? ok(object) : { status: 404, json: { error: { code: 'resource_missing', message: `No such object: ${ref}`, description: 'not found' } } };
  }

  private razorpay({ method, path, body }: FakeCall, _u: URL): FakeResponse {
    const [, , resource, ref, action] = path.split('/');
    if (resource === 'webhooks') {
      if (method === 'GET') return ok({ items: [...this.objects.values()].filter((o) => o.kind === 'rzp_webhook') });
      if (method === 'POST') return this.save('wh', { ...body, kind: 'rzp_webhook' });
      Object.assign(this.objects.get(ref)!, body);
      return this.get(ref);
    }
    if (method === 'GET' && !ref) return ok({ items: [] });
    if (method === 'GET' && action === 'payments') return ok({ items: this.objects.get(ref)?.payments ?? [] });
    if (method === 'GET') return this.get(ref);
    if (resource === 'orders') return this.save('order', { ...body, status: 'created', payments: [] });
    if (resource === 'plans') return this.save('plan', body);
    if (action === 'cancel') {
      const sub = this.objects.get(ref)!;
      if (!body.cancel_at_cycle_end) sub.status = 'cancelled';
      return ok(sub);
    }
    return this.save('sub', { ...body, status: 'created' });
  }

  private dodo({ method, path, body }: FakeCall): FakeResponse {
    const [, resource, ref, action] = path.split('/');
    if (resource === 'webhooks') {
      if (action === 'secret') return ok({ secret: 'whsec_' + Buffer.from('dodo-secret').toString('base64') });
      if (method === 'GET') return ok({ data: [...this.objects.values()].filter((o) => o.kind === 'dodo_webhook'), done: true });
      if (method === 'POST') return this.save('ep', { ...body, kind: 'dodo_webhook' });
      Object.assign(this.objects.get(ref)!, body);
      return this.get(ref);
    }
    if (resource === 'products') {
      if (method === 'GET') return ok({ items: [...this.objects.values()].filter((o) => o.kind === 'dodo_product' && o.metadata?.folio_sku) });
      if (method === 'POST' && !ref) return this.save('pdt', { ...body, kind: 'dodo_product', price_detail: body.price }, 'product_id');
      return ok({});
    }
    if (resource === 'discounts') return this.save('dsc', body, 'discount_id');
    if (resource === 'checkouts' && method === 'POST') {
      for (const code of body.discount_codes ?? []) {
        if (![...this.objects.values()].some((o) => o.discount_id && o.code === code)) {
          return { status: 404, json: { code: 'NOT_FOUND', message: `Discount code '${code}' doesn't exist` } };
        }
      }
      const session: Body = { ...body, session_id: id('cks'), checkout_url: 'https://checkout.dodo/x' };
      this.objects.set(session.session_id, session);
      return ok(session);
    }
    if (method === 'PATCH') {
      const sub = this.objects.get(ref) ?? {};
      if (body.status) sub.status = body.status;
      return ok(sub);
    }
    return this.get(ref);
  }

  private stripe({ method, path, body }: FakeCall, u: URL): FakeResponse {
    const [, , resource, a, b] = path.split('/');
    if (resource === 'webhook_endpoints') {
      if (method === 'GET') return ok({ data: [...this.objects.values()].filter((o) => o.kind === 'stripe_webhook'), has_more: false });
      if (method === 'DELETE') { this.objects.delete(a); return ok({ id: a, deleted: true }); }
      if (!a) return this.save('we', { ...body, kind: 'stripe_webhook', status: 'enabled', secret: `whsec_${randomUUID()}` });
      Object.assign(this.objects.get(a)!, body);
      return this.get(a);
    }
    if (resource === 'invoice_payments') {
      const pi = this.objects.get(u.searchParams.get('invoice')!)?.payment_intent;
      return ok({ data: pi ? [{ status: 'paid', payment: { payment_intent: pi } }] : [] });
    }
    if (resource === 'coupons') {
      if (body.percent_off === '0') return { status: 400, json: { error: { code: 'parameter_invalid', message: 'Invalid percent_off' } } };
      return this.save('cpn', body);
    }
    if (resource === 'checkout') {
      if (method === 'GET') return this.get(b);
      const coupon = body['discounts[0][coupon]'];
      if (coupon && !this.objects.has(coupon)) return { status: 400, json: { error: { code: 'resource_missing', message: `No such coupon: '${coupon}'` } } };
      return this.save('cs', { ...body, url: 'https://checkout.stripe/x', status: 'open', payment_status: 'unpaid' });
    }
    if (method === 'GET') return this.get(a);
    if (method === 'DELETE') { const s = this.objects.get(a); if (s) s.status = 'canceled'; return s ? ok(s) : this.get(a); }
    if (a) { Object.assign(this.objects.get(a) ?? {}, body); return this.get(a); }
    return this.save(resource === 'products' ? 'prod' : 'price', body);
  }
}

function parseBody(raw: unknown): Body {
  if (typeof raw !== 'string' || !raw) return (raw as Body) ?? {};
  try { return JSON.parse(raw) as Body; } catch { return Object.fromEntries(new URLSearchParams(raw)); }
}

// ── Signed webhooks, exactly as each provider sends them ──

export interface SignedWebhook { rawBody: string; headers: Record<string, string> }

export function razorpayWebhook(secret: string, event: string, payload: Body, eventId = id('evt')): SignedWebhook {
  const wrap = Object.fromEntries(Object.entries(payload).map(([k, entity]) => [k, { entity }]));
  const rawBody = JSON.stringify({ event, created_at: Math.floor(Date.now() / 1000), payload: wrap });
  return { rawBody, headers: { 'x-razorpay-event-id': eventId, 'x-razorpay-signature': createHmac('sha256', secret).update(rawBody).digest('hex') } };
}

export function dodoWebhook(secret: string, type: string, data: Body, eventId = id('msg')): SignedWebhook {
  const rawBody = JSON.stringify({ type, timestamp: new Date().toISOString(), data });
  const ts = String(Math.floor(Date.now() / 1000));
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  const sig = createHmac('sha256', key).update(`${eventId}.${ts}.${rawBody}`).digest('base64');
  return { rawBody, headers: { 'webhook-id': eventId, 'webhook-timestamp': ts, 'webhook-signature': `v1,${sig}` } };
}

export function stripeWebhook(secret: string, type: string, object: Body, eventId = id('evt')): SignedWebhook {
  const created = Math.floor(Date.now() / 1000);
  const rawBody = JSON.stringify({ id: eventId, type, created, data: { object } });
  const v1 = createHmac('sha256', secret).update(`${created}.${rawBody}`).digest('hex');
  return { rawBody, headers: { 'stripe-signature': `t=${created},v1=${v1}` } };
}

export const razorpaySignature = (keySecret: string, data: string) => createHmac('sha256', keySecret).update(data).digest('hex');
