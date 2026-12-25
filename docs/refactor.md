# Payment Adapters — Backend Conventions

**Status:** Active · Enforced for every payment provider and every caller of one
**Last Updated:** 2026-11-02
**Companion docs:** `10.payment-provider-research.md` (research before code), `fe/9.payments-ui.md` (UI side), `3.dao.md`, `4.service.md`, `5.apis.md`

---

## Table of Contents

1. [Core Philosophy](#core-philosophy)
2. [Architecture at a Glance](#architecture-at-a-glance)
3. [Features — the Single Source of What a Provider Can Do](#features--the-single-source-of-what-a-provider-can-do)
4. [The PaymentProvider Interface](#the-paymentprovider-interface)
5. [The Manifest](#the-manifest)
6. [Credentials](#credentials)
7. [The Adapter Files](#the-adapter-files)
8. [Registries — Validated by Zod at Load Time](#registries--validated-by-zod-at-load-time)
9. [Rules — What Each Audience Enables](#rules--what-each-audience-enables)
10. [Using Payments from a Service](#using-payments-from-a-service)
11. [Payment References](#payment-references)
12. [Webhooks](#webhooks)
13. [Data Model](#data-model)
14. [Anti-Patterns](#anti-patterns)
15. [Checklist: Adding a Provider](#checklist-adding-a-provider)

---

## Core Philosophy

**An adapter describes a provider as it is. A service decides how Folio uses it.**

| Layer | Owns | Never does |
|---|---|---|
| **Adapter** (`core/adapters/<key>/`) | What the provider can do (features, coverage), the shape of its credentials, how to call it, how to read its webhooks, how to launch its checkout in the browser | Read env, touch the database, decide which countries *we* enable |
| **Audience service** (`PlatformPaymentService`, `ProjectPaymentService`) | Where credentials come from, which providers are enabled (rules), what gets recorded | Know any provider's API details |
| **Shared helpers** (`core/`) | Pure functions both audiences call: selector, coverage, connection checks, references | Know which audience is calling |

**Hard rules:**

- `PaymentProvider` is the only way services talk to a provider. No service imports an SDK or an adapter class.
- **Every feature maps to at least one interface method.** Facts about a provider that need no method (e.g. merchant of record) live in `manifest.facts`, not in features.
- Every adapter declares **every** feature. A supported feature is a promise; the registry refuses to load an adapter that doesn't implement its methods.
- **Every contract is a Zod schema.** Manifests, credential modules and registry entries are parsed when the registry loads, so a broken adapter fails `next build`.
- Credentials are **sourced by the caller** and **validated by the adapter's schema**. The platform reads env and stores nothing; BYOP stores encrypted credentials.
- A newly added provider is **disabled for every audience** until someone enables it in that audience's Providers tab.
- Every checkout carries **our own record reference**, so every webhook maps back to its record.
- **Removal degrades gracefully:** delete if the provider supports it → otherwise disable (update) → otherwise the feature's manual step.

---

## Architecture at a Glance

```text
src/config/payments/
├── env.ts                       # shared env: APP_BASE_URL, PAYMENT_ENVIRONMENT, CREDENTIALS_ENCRYPTION_KEY
└── platform-credentials.ts      # provider → env var names → runtime credentials (platform only)

src/lib/common/payments/core/    # framework-free: no next, no Prisma, no @/ imports
├── contracts/                   # Zod schemas + inferred types
│   ├── features.ts              # FEATURES (feature → methods), featureSupportSchema
│   ├── provider.ts              # PaymentProvider interface + input/output types
│   ├── manifest.ts              # manifestSchema, defineManifest()
│   ├── credentials.ts           # defineCredentials()
│   ├── checkout.ts              # CheckoutInstruction (modal | redirect | embedded), CheckoutLauncher
│   └── events.ts                # NormalizedEvent, PaymentReference
├── base-provider.ts             # BasePaymentProvider — input checks + error wrapping
├── coverage.ts                  # isCovered(manifest, receiver, payer, currency)
├── selector.ts                  # explainSelection / selectProvider (rules ∩ coverage ∩ availability)
├── connection-checks.ts         # runConnectionChecks(adapter, context) → ValidationReport
├── reference.ts                 # encodeReference / decodeReference
├── credentials-cipher.ts        # encryptJson / decryptJson
├── errors.ts
├── registry.server.ts           # provider classes + createProvider (server only)
├── registry.client.ts           # manifests + credentials + launchers + onboarding docs (browser-safe)
└── adapters/razorpay/
    ├── manifest.ts              # ✅ browser-safe
    ├── credentials.ts           # ✅ browser-safe
    ├── client.ts                # ✅ browser-only — wraps Razorpay's checkout.js
    ├── onboarding.md            # ✅ the creator-facing setup guide (markdown, images, links)
    ├── provider.ts              # ❌ server only — the class
    └── events.ts                # ❌ server only — webhook mapping

src/lib/platform/services/payments/   # PlatformPaymentService, PlatformProviderService
src/lib/project/services/payments/    # ProjectPaymentService, ProjectPaymentConnectionService, ProjectCredentialStore
```

**Import boundaries (ESLint-enforced):**

| File | May import |
|---|---|
| `core/**` | other `core/` files, `zod`, `node:crypto`; an SDK only in that adapter's `provider.ts` |
| `adapters/<key>/manifest.ts`, `credentials.ts`, `client.ts` | `core/contracts/**`, `zod` — **never** `provider.ts`, `events.ts` or a server SDK |
| `registry.client.ts` | only browser-safe adapter files |
| Client components | `registry.client.ts`, and `import type` from `core/` |

---

## Features — the Single Source of What a Provider Can Do

```typescript
// core/contracts/features.ts
export const FEATURES = {
  // ── Required ──
  'credentials.verify':                { methods: ['verifyCredentials'], required: true },
  'webhook.verify':                    { methods: ['parseWebhook'], required: true },
  // ── One-time payments ──
  'checkout.one_time':                 { methods: ['createOneTimeCheckout'] },
  'checkout.custom_amount':            { methods: ['createOneTimeCheckout'] },
  'checkout.client_confirmation':      { methods: ['confirmClientPayment'] },
  'payment.read':                      { methods: ['getPaymentStatus'] },
  // ── Subscription plans (the provider object a subscription bills against) ──
  'subscription_plan.create':          { methods: ['createSubscriptionPlan'] },
  'subscription_plan.update':          { methods: ['updateSubscriptionPlan'] },
  'subscription_plan.disable':         { methods: ['updateSubscriptionPlan'] },
  'subscription_plan.delete':          { methods: ['deleteSubscriptionPlan'] },
  // ── Subscriptions ──
  'subscription.create':               { methods: ['createSubscription'] },
  'subscription.read':                 { methods: ['getSubscriptionStatus'] },
  'subscription.cancel':               { methods: ['cancelSubscription'] },
  'subscription.cancel_at_period_end': { methods: ['cancelSubscription'] },
  // ── Refunds ──
  'refund.create':                     { methods: ['createRefund'] },
  'refund.read':                       { methods: ['getRefundStatus'] },
  // ── Discounts ──
  'discount.create':                   { methods: ['createDiscount'] },
  'discount.apply':                    { methods: ['createOneTimeCheckout', 'createSubscription'] },
  // ── Webhook management ──
  'webhook.read':                      { methods: ['listWebhooks'] },
  'webhook.write':                     { methods: ['createWebhook', 'updateWebhook'] },
  'webhook.disable':                   { methods: ['updateWebhook'] },
  'webhook.delete':                    { methods: ['deleteWebhook'] },
  // ── Account ──
  'account.subscriptions_check':       { methods: ['checkSubscriptionsAvailable'] },
} as const satisfies Record<string, { methods: readonly (keyof PaymentProvider)[]; required?: true }>;

export type ProviderFeature = keyof typeof FEATURES;
```

### What each group means — with examples

| Feature | What it lets Folio do | Example |
|---|---|---|
| `checkout.one_time` | Charge once | A creator buys 500 AI credits |
| `checkout.custom_amount` | Set the amount at checkout time, with no plan or catalog object created first | A buyer types ₹150 for "Buy me a coffee"; a creator types 737 credits |
| `checkout.client_confirmation` | Confirm the payment from what the browser checkout hands back (a signed payload), before the webhook arrives | Razorpay returns payment id + signature; we verify it instantly |
| `payment.read` | Ask the provider "was this order paid?" | The return page and the ↻ button when the webhook is late |
| `subscription_plan.create` | Create the provider object a subscription bills against | Saving "Premium Monthly ₹499" creates Razorpay `plan_xxx` (Stripe: a Price; PayPal: a Billing Plan; Dodo: a subscription Product) |
| `subscription_plan.update` | Rename or change a subscription plan | Renaming a plan in Stripe |
| `subscription_plan.disable` | Stop a subscription plan being used for new subscriptions | Deactivating a Stripe Price (Razorpay can't — manual step) |
| `subscription_plan.delete` | Remove a subscription plan entirely | Rare; most providers only allow disable |
| `subscription.cancel` / `.cancel_at_period_end` | End a subscription now / at the end of the paid period | A creator downgrades from Pro |
| `refund.create` / `.read` | Refund a payment (full or partial) and check its status | Refunding a mistaken credit purchase |
| `discount.create` | Create a coupon/discount code at the provider | "LAUNCH20" for 20% off the first month |
| `discount.apply` | Pass a discount to a checkout or subscription | The buyer enters "LAUNCH20" |
| `webhook.*` | Manage webhooks through the API | Auto-registering the creator's webhook on connect |
| `account.subscriptions_check` | Check subscriptions are enabled on an account | Warning a creator before they create a recurring offering |

**"Subscription plan" means the provider-side object only.** Folio's own pricing stays `platform_plan_prices` / `project_offerings`; `*_provider_subscription_plans` maps them to the provider's object. If a provider needs a catalog object even for one-time payments (e.g. Dodo's products), the adapter creates or reuses it **inside** `createOneTimeCheckout` — that never leaks into the interface.

**Adding a feature:** add its method(s) to `PaymentProvider`, add the entry here, add it to every manifest (Zod reports the ones you missed), implement it per provider in its own step.

### Feature support — with the manual step next to it

```typescript
export const featureSupportSchema = z.discriminatedUnion('supported', [
  z.object({ supported: z.literal(true) }),
  z.object({ supported: z.literal(false), manual: manualStepSchema.optional() }),
]);

export const manualStepSchema = z.object({
  title: z.string().min(1),
  steps: z.array(z.string().min(1)).min(1),
  shows: z.array(z.enum(['webhookUrl', 'webhookEvents', 'webhookSecret'])).optional(), // values the UI shows with copy buttons
});
```

A `false` feature that the UI depends on carries its own `manual` step — the UI reads one place for both "can it?" and "what do I do instead?".

```typescript
export const supports = (m: ProviderManifest, f: ProviderFeature) => m.features[f].supported;
```

---

## The PaymentProvider Interface

```typescript
// core/contracts/provider.ts
export interface PaymentProvider {
  readonly manifest: ProviderManifest;

  // Required
  verifyCredentials(): Promise<CredentialCheck>;
  parseWebhook(rawBody: string, headers: Record<string, string>): NormalizedEvent;

  // One-time payments
  createOneTimeCheckout?(input: OneTimeCheckoutInput): Promise<CheckoutStart>;
  confirmClientPayment?(input: { providerRef: string; payload: unknown }): Promise<ClientConfirmation>;
  getPaymentStatus?(providerRef: string): Promise<PaymentStatusResult>;

  // Subscription plans — the provider object a subscription bills against
  createSubscriptionPlan?(input: SubscriptionPlanInput): Promise<{ providerRef: string }>;
  updateSubscriptionPlan?(providerRef: string, input: { name?: string; active?: boolean }): Promise<void>;
  deleteSubscriptionPlan?(providerRef: string): Promise<void>;

  // Subscriptions
  createSubscription?(input: SubscriptionCheckoutInput): Promise<CheckoutStart>;
  getSubscriptionStatus?(providerRef: string): Promise<SubscriptionStatusResult>;
  cancelSubscription?(providerRef: string, opts: { atPeriodEnd: boolean }): Promise<void>;

  // Refunds
  createRefund?(input: RefundInput): Promise<{ providerRef: string; status: RefundStatus }>;
  getRefundStatus?(providerRef: string): Promise<RefundStatus>;

  // Discounts
  createDiscount?(input: DiscountInput): Promise<{ providerRef: string; code: string }>;

  // Webhook management
  listWebhooks?(): Promise<ProviderWebhook[]>;
  createWebhook?(input: WebhookInput): Promise<ProviderWebhook & { secret?: string }>;
  updateWebhook?(id: string, input: WebhookInput & { active: boolean }): Promise<ProviderWebhook>;
  deleteWebhook?(id: string): Promise<void>;

  // Account
  checkSubscriptionsAvailable?(): Promise<boolean>;
}

export type CredentialCheck =
  | { valid: true }
  | { valid: false; reason: 'invalid_credentials' | 'wrong_mode'; detail: string };
// verifyCredentials THROWS on outages (5xx, network). It never reports an outage as invalid credentials.

export interface OneTimeCheckoutInput {
  reference: PaymentReference;   // required — see Payment References
  amount: Money;                  // the amount; with custom_amount it's whatever the buyer chose
  description: string;
  buyer?: { email?: string; name?: string };
  discount?: { code: string };   // only when discount.apply is supported
}
```

`createWebhook` may return a `secret` — some providers (e.g. Stripe) generate the signing secret themselves. The caller stores it in the runtime credentials.

---

## The Manifest

```typescript
// core/contracts/manifest.ts
export const countryMatchSchema = z.union([z.literal('*'), z.array(iso2), z.object({ except: z.array(iso2) })]);
export const currencyMatchSchema = z.union([z.literal('*'), z.array(iso4217)]);

/** One combination the provider supports. EVERY receiver × payer × currency inside a lane must work. */
export const coverageLaneSchema = z.object({
  receivers: countryMatchSchema,   // where the merchant account is based
  payers: countryMatchSchema,      // where the buyer is
  currencies: currencyMatchSchema,
  note: z.string().optional(),     // shown in the rubric, e.g. 'Needs international activation'
});

export const manifestSchema = z.object({
  key: providerKeySchema,
  brand: z.object({ name: z.string(), logoUrl: z.string().optional(), docsUrl: z.string().url() }),
  audiences: z.array(z.enum(['platform', 'project'])).min(1),          // which audiences it CAN serve
  features: z.object(mapFeatures(featureSupportSchema)).strict(),       // every feature, no omissions, no extras
  facts: z.object({ merchantOfRecord: z.boolean() }),
  coverage: z.array(coverageLaneSchema).min(1),
  checkout: z.object({ kind: z.enum(['modal', 'redirect', 'embedded']) }),
  webhook: z.object({ events: z.array(z.string()).min(1) }),           // provider event names we subscribe to
}).superRefine(requiredFeaturesSupported);

export type ProviderManifest = z.infer<typeof manifestSchema>;
export const defineManifest = (m: z.input<typeof manifestSchema>) => manifestSchema.parse(m);
```

**Coverage lanes:** a lane promises that every combination inside it works; if one doesn't, split the lane. A payment is covered when any lane contains it.

```typescript
coverage: [
  { receivers: ['IN'], payers: ['IN'], currencies: ['INR'] },
  { receivers: ['IN'], payers: { except: ['IN'] }, currencies: '*',
    note: 'International payments — needs KYC and activation by Razorpay' },
],
```

**`facts.merchantOfRecord`:** a merchant of record (Dodo, Paddle, Lemon Squeezy) is the legal seller. It calculates, collects and remits sales tax/VAT/GST, issues the invoice and handles chargebacks. A non-MoR provider (Razorpay, Stripe) only moves money — tax and invoices are ours. It needs no method; services read it to decide whether the charged amount includes tax computed by the provider (record what the webhook says was charged) or tax we must add and invoice ourselves.

**Onboarding docs:** each adapter has `onboarding.md` — the creator-facing guide (sign up, test mode, generate keys, anything to know), with images (`/public/payments/<key>/…`) and links. It is rendered in a modal from the Connect screen. Limitations a creator must know go there, under "Good to know". It's imported as a string — `import RAZORPAY_ONBOARDING_MD from './onboarding.md'` — through one `next.config` rule that loads `*.md` as `asset/source`.

---

## Credentials

```typescript
// core/contracts/credentials.ts
export function defineCredentials<I extends z.ZodObject, R extends z.ZodObject = I>(module: {
  input: I;                                                     // what a human types — the form uses this schema
  runtime?: R;                                                  // what the adapter needs; omit when it equals input
  fields: { [K in keyof z.infer<I>]: FieldMeta };               // label, help, secret, placeholder per input key
  displayHint: (c: z.infer<R>) => string;                       // a safe, masked identifier for the UI
}) { /* parses with credentialModuleSchema; derives generated = runtime keys − input keys */ }
```

- **Any shape works.** One API key, key + secret, client id + secret + region — the schema says what's valid, including lengths and formats.
- **No runtime extras?** Omit `runtime`; it defaults to `input`.
- **Generated keys** (fields the server creates, never asked from a human) are derived automatically: every key in `runtime` that isn't in `input`.

```typescript
// core/adapters/razorpay/credentials.ts
const input = z.object({
  keyId: z.string().regex(/^rzp_(test|live)_/, 'Starts with rzp_test_ or rzp_live_'),
  keySecret: z.string().min(1, 'Required'),
});

export const RAZORPAY_CREDENTIALS = defineCredentials({
  input,
  runtime: input.extend({ webhookSecret: z.string().min(16) }),   // generated by Folio
  fields: {
    keyId: { label: 'Key ID', placeholder: 'rzp_test_…', help: 'Account & Settings → API Keys' },
    keySecret: { label: 'Key secret', secret: true, help: 'Shown only once when you generate the keys' },
  },
  displayHint: (c) => `${c.keyId.slice(0, 9)}••••${c.keyId.slice(-4)}`,
});
```

---

## The Adapter Files

Every provider lives in `core/adapters/<key>/`.

| File | Contents |
|---|---|
| `manifest.ts` | `defineManifest({...})` — written from the research spec |
| `credentials.ts` | `defineCredentials({...})` |
| `client.ts` | `CheckoutLauncher` — **the only place the provider's browser JS is loaded or called** |
| `onboarding.md` | The creator-facing setup guide |
| `provider.ts` | `class <Key>Provider extends BasePaymentProvider implements PaymentProvider` |
| `events.ts` | `toNormalizedEvent(payload, headers)` — webhook mapping incl. our reference |

### `manifest.ts`

```typescript
export const RAZORPAY_MANIFEST = defineManifest({
  key: 'razorpay',
  brand: { name: 'Razorpay', docsUrl: 'https://razorpay.com/docs' },
  audiences: ['platform', 'project'],
  features: {
    'credentials.verify': { supported: true },
    'checkout.custom_amount': { supported: true },
    'subscription_plan.disable':           { supported: false, manual: {
      title: 'Plans stay in Razorpay',
      steps: ['Razorpay can\'t disable or delete plans. Folio stops offering it; the plan remains unused in your Razorpay dashboard.'],
    } },
    'webhook.delete': { supported: false, manual: {
      title: 'Delete the webhook yourself',
      steps: ['Razorpay dashboard → Account & Settings → Webhooks → delete the Payments Lab webhook.'],
    } },
    // …every feature
  },
  facts: { merchantOfRecord: false },
  coverage: [ /* lanes above */ ],
  checkout: { kind: 'modal' },
  webhook: { events: ['payment.captured', 'payment.failed', 'order.paid', 'subscription.activated',
                      'subscription.charged', 'subscription.cancelled', 'subscription.halted', 'subscription.completed'] },
});
```

### `client.ts` — encapsulates the provider's browser JS

```typescript
export const RAZORPAY_CLIENT: CheckoutLauncher = {
  kind: 'modal',
  confirmationSchema: z.object({ paymentId: z.string(), signature: z.string() }),
  async launch(instruction, handlers) {
    await loadScriptOnce('https://checkout.razorpay.com/v1/checkout.js');
    // open the modal, map Razorpay's handler result to confirmationSchema's shape, call handlers
  },
};
```

Global typings for the provider's script (e.g. `window.Razorpay`) live in the adapter folder too. Nothing outside `client.ts` touches them.

### `provider.ts`

```typescript
export class RazorpayProvider extends BasePaymentProvider implements PaymentProvider {
  readonly manifest = RAZORPAY_MANIFEST;
  private readonly credentials: z.infer<typeof RAZORPAY_CREDENTIALS.runtime>;
  constructor(credentials: unknown, private readonly environment: PaymentEnvironment) {
    super();
    this.credentials = RAZORPAY_CREDENTIALS.runtime.parse(credentials); // validated, never cast
  }
  // implement every method of every supported feature — nothing else
}
```

The SDK is imported **only** here. Use `fetch` for endpoints the SDK lacks (record that in the research spec). Every provider call goes through `BasePaymentProvider`'s error wrapping (4xx → `PaymentRequestRejectedError`, everything else → `PaymentProviderError`, both carrying `manifest.brand.name`).

---

## Registries — Validated by Zod at Load Time

```typescript
// core/registry.server.ts
const ADAPTERS = registrySchema.parse([
  { manifest: RAZORPAY_MANIFEST, credentials: RAZORPAY_CREDENTIALS, providerClass: RazorpayProvider },
  // + one line per provider
]);

export function createProvider(key: ProviderKey, credentials: unknown, environment: PaymentEnvironment): PaymentProvider;
export function getManifest(key: ProviderKey): ProviderManifest;
export function listManifests(audience?: PaymentFlow): ProviderManifest[];
```

`registrySchema` is a Zod schema whose `superRefine` checks, per entry:
- every **supported** feature's methods exist on `providerClass.prototype`;
- `manifest.key` is unique and matches the credentials module;
- every required feature is supported.

Manifest-level rules (every feature present, valid ISO codes, manual steps only on unsupported features) are already enforced by `manifestSchema` when `defineManifest` runs. Pages import the registry, so **any violation fails `next build`**. Acceptance for every adapter step includes breaking a manifest on purpose and confirming the build fails with a readable Zod message.

```typescript
// core/registry.client.ts — browser-safe
const CLIENT_ADAPTERS = [
  { manifest: RAZORPAY_MANIFEST, credentials: RAZORPAY_CREDENTIALS, client: RAZORPAY_CLIENT, onboarding: RAZORPAY_ONBOARDING_MD },
];
export function getClientAdapter(key: ProviderKey);
```

---

## Rules — What Each Audience Enables

Three questions decide whether a provider handles a payment. Each has exactly one owner:

| Question | Answered by | Where |
|---|---|---|
| Can the provider do it? | **Coverage** | `manifest.coverage` (code) |
| Does Folio allow it, for this audience? | **Rules** | `platform_provider_rules` / `project_provider_rules` (database, edited in each audience's Providers tab) |
| Is an account available? | **Availability** | Platform: env credentials exist. Project: the project has an enabled connection. |

A rules row: `provider`, `isEnabled`, `priority`, `receiverCountries`, `payerCountries`, `currencies` (`'*'` allowed). **No row = disabled.**

**Selection:**

```text
candidates = providers serving this audience
           → enabled in this audience's rules
           → payment passes the rules' country/currency lists
           → payment is covered by a lane
           → an account is available
pick the candidate with the lowest priority number
```

- **Platform:** the creator's country and currency → e.g. Razorpay (priority 1) for India, Dodo (priority 2) for everyone else.
- **Project:** the buyer's country and the offering's currency, among the creator's connected providers → if a creator connected both Stripe and PayPal, priority decides; the storefront can also offer every candidate as a choice.

`explainSelection` returns the trace (rules check, coverage check with the lane's note, availability) that the Rubric tab shows. Saving a rule rejects any country or currency that appears in no coverage lane.

---

## Using Payments from a Service

| | `PlatformPaymentService` | `ProjectPaymentService` |
|---|---|---|
| Money flow | Creator → Folio | Buyer → creator |
| Credentials | `getPlatformCredentials(key)` from `src/config/payments` — never stored | `ProjectCredentialStore.read(connectionId)` — encrypted in `project_payment_connections` |
| Selection | `platform_provider_rules` + availability | `project_provider_rules` + the project's connections |
| Sells | Base plan subscriptions (main) + platform offerings: AI credits (one-time), storage extension (one-time, later), paid-customer seats (recurring, later) | Project offerings: fixed, custom or recurring prices |
| Records | `platform_subscriptions`, `platform_orders`, `platform_payments` | `project_subscriptions`, `project_orders`, `project_payments` (creator earnings; no GMV fee) |
| Provider setup | `PlatformProviderService.validate` | `ProjectPaymentConnectionService.connect / revalidate / disconnect` |

```typescript
// Getting an adapter
const adapter = createProvider(key, getPlatformCredentials(key), env.PAYMENT_ENVIRONMENT);          // platform
const adapter = createProvider(c.provider, await credentialStore.read(c.id), c.environment);        // project

// Calling an optional method — always behind its feature
if (!supports(adapter.manifest, 'refund.create')) throw new PaymentCapabilityNotSupportedError(adapter.manifest.brand.name, 'refunds');
await adapter.createRefund!({ paymentRef, amount });

// Removing something — degrade, never fail silently
await removeWebhook(adapter, id);   // delete → else disable → else return the manual step for the UI
```

**`ProjectCredentialStore`** — input parsed with the same schema as the form; generated fields (webhook secret) created once and kept on reconnect; `runtime.parse` → `encryptJson` (AAD = connection id); reads `decryptJson` → `runtime.parse`. The webhook secret is never asked from the creator.

**`runConnectionChecks(adapter, { rules, receiverCountry })`** — one function for connect, revalidate and platform validate: rules/coverage → `verifyCredentials` → `checkSubscriptionsAvailable` (if supported) → webhook (if supported, else the manual step). Never re-implement a check in a service.

**`src/config/payments/platform-credentials.ts`** maps each platform provider's runtime fields to env var names and parses them with the adapter's `runtime` schema; missing values raise `PlatformCredentialsMissingError` naming the env vars.

---

## Payment References

Every checkout and subscription carries **our** record reference. Webhooks are matched by it first.

```typescript
// core/contracts/events.ts
export type PaymentRecordKind =
  | 'platform_subscription'   // base plan or a recurring platform offering (e.g. seats)
  | 'platform_order'          // one-time platform offering (AI credits, storage extension…)
  | 'project_subscription'
  | 'project_order';

export interface PaymentReference { kind: PaymentRecordKind; id: string; }
export interface PaymentContext { projectId?: string; platformUserId?: string; sku?: string; }

encodeReference({ kind: 'project_order', id });  // 'po:<uuid>' — short codes respect provider limits
```

- `reference` is **required** on checkout and subscription inputs; the adapter writes it to the provider's metadata field (Razorpay: `receipt` + `notes.folio_ref`) and `events.ts` reads it back into `NormalizedEvent.reference`.
- `context` is **optional** and descriptive only — written as extra metadata where the provider allows, so the provider's dashboard can be searched by project or user during support. It is **never** used for matching.
- Services apply events by `reference`, check the record's provider ref matches, and fall back to the provider ref only when no reference came back.

The same four kinds cover every SKU Folio or a creator will sell — new SKUs are catalog rows, never new reference kinds.

---

## Webhooks

| Route | Audience | Credentials | Events table |
|---|---|---|---|
| `POST /api/webhooks/platform/[provider]` | Platform | env | `platform_provider_events` |
| `POST /api/webhooks/project/[projectId]/[provider]` | Project | the project's connection (read before signature check — documented exception) | `project_provider_events` (FK → connection) |

- Unknown provider, wrong audience, unknown project, no connection → **404**. Bad signature → **400**, nothing stored. Already processed → **200**. Processing failure → **500** (provider retries).
- `webhook.write` supported → list → exact URL match → update, else create (store a provider-generated secret if returned). Disconnect: delete → else disable → else manual step.
- Registration is skipped (reported as a warning) when `APP_BASE_URL` is not public.

---

## Data Model

Anything specific to one audience carries its prefix. Separate tables, never an audience column. Folio conventions: models under `platform/payments/` and `project/payments/`, PascalCase models, snake_case table names, camelCase columns, uuid ids, lowercase payment enums.

### The same shape on both sides

| Concept | Platform (a project pays Folio) | Project (a buyer pays the creator) |
|---|---|---|
| Base subscription catalog | `platform_plans` + `platform_plan_prices` | — *(creator-defined plans: future)* |
| Offerings catalog | `platform_offerings` + `platform_offering_prices` | `project_offerings` + `project_offering_prices` |
| Recurring purchase | `platform_subscriptions` | `project_subscriptions` |
| One-time purchase | `platform_orders` | `project_orders` |
| Money ledger | `platform_payments` | `project_payments` |
| Discounts | `platform_discounts` + `platform_discount_prices` | `project_discounts` + `project_discount_prices` |
| Rules / webhook inbox | `platform_provider_rules`, `platform_provider_events` | `project_provider_rules`, `project_provider_events` |
| Provider accounts | env (nothing stored) | `project_payment_connections` |

### Key fields

| Model | Fields |
|---|---|
| `PlatformPlanPrice` | existing (plan × market × billingMode) — **drops** `stripePriceId` / `razorpayPlanId`, **adds** `providerPlanRefs Json` |
| `PlatformOffering` | `key` (`ai_credits`, `storage_extension`, `paid_customer_seats`), `name`, `unitLabel`, `minQuantity`, `maxQuantity`, `quantityStep`, `quickPicks Int[]`, `isActive` |
| `PlatformOfferingPrice` | `offeringId`, `marketId` (**required**), `priceType` (`one_time` / `recurring`), `billingMode?`, `unitAmount`, `currencyCode`, `providerPlanRefs Json`, `isActive` |
| `PlatformSubscription` | `projectId`, `platformUserId`, exactly one of `platformPlanPriceId` / `platformOfferingPriceId` (check constraint), `quantity` (default 1), `discountId?`, `discountAmount?`, `provider`, `environment`, `providerSubscriptionId?`, `status`, `currentPeriodStart/End`, `cancelAtPeriodEnd`, `canceledAt`, `trialEnd`. Partial unique index: one non-ended base-plan subscription per project |
| `PlatformOrder` | `projectId`, `platformUserId`, `platformOfferingPriceId`, `quantity`, `unitAmount`, `amount`, `currencyCode`, `discountId?`, `discountAmount?`, provider fields, `status`, `paidAt`, `fulfilledAt` |
| `PlatformPayment` | `projectId`, `kind` (`subscription_initial` / `subscription_renewal` / `order` / `refund`), `platformSubscriptionId?`, `platformOrderId?`, `amount`, `currencyCode`, `provider`, `providerPaymentId` (unique) |
| `ProjectOffering` | `projectId`, `module` (`ModuleKey`), `moduleItemId`, `name`, `description`, `isActive`; unique (`module`, `moduleItemId`). No active offering for an item = the item is free |
| `ProjectOfferingPrice` | `offeringId`, `marketId?` (empty = default for every market without its own price), `priceType` (`fixed` / `custom` / `recurring`), `amount` (minimum for custom), `currencyCode`, `billingMode?`, `providerPlanRefs Json` (keyed by connection id), `isActive` |
| `ProjectSubscription` | `projectId`, `projectUserId`, `projectOfferingPriceId`, `connectionId`, `quantity`, `discountId?`, `discountAmount?`, provider fields, `status`, period fields, `cancelAtPeriodEnd` |
| `ProjectOrder` | `projectId`, `projectUserId`, `projectOfferingPriceId`, `connectionId`, `quantity`, `unitAmount`, `amount`, `currencyCode`, `discountId?`, `discountAmount?`, provider fields, `status`, `paidAt`, `fulfilledAt` (single item; order items arrive with the Shop module) |
| `ProjectPayment` | `projectId`, `kind`, `projectSubscriptionId?`, `projectOrderId?`, `amount`, `currencyCode`, `providerPaymentId` (unique) |
| `*Discount` | `code` (citext; unique platform-wide / per project), `name`, `type` (`percentage` / `fixed_amount`), `value`, `currencyCode?`, `duration` (`once` / `repeating` / `forever`), `durationCycles?`, `maxRedemptions?`, `maxRedemptionsPerCustomer`, `startsAt`, `endsAt?`, `isActive`, `providerDiscountRefs Json` (+ `projectId` on the project side) |
| `*DiscountPrice` | `discountId` + the price it applies to (platform: exactly one of plan price / offering price). No rows = every price |

**Shared status set** (both audiences): orders `pending` · `paid` · `failed` · `refunded`; subscriptions `incomplete` · `trialing` · `active` · `past_due` · `canceled` · `completed` (Razorpay `halted` → `past_due`).

**Computed, never stored:**
- **Access** — `hasAccess(projectUserId, module, moduleItemId)`: no active offering → free; else a paid order, or a subscription that is active or canceled-but-inside-its-paid-period.
- **Discount redemptions** — counted from orders and subscriptions carrying that `discountId`.
- **Seats used** (when built) — distinct paying buyers, like AI credits are computed from usage.

**Fulfilment** runs once, on the transition to paid, and sets `fulfilledAt`: platform offerings by `key` (`ai_credits` → an `AiUsage` CREDIT/PURCHASED row with `reference = order id`, idempotent by its unique index), project offerings by `module` (appointments → confirm the booking; others need nothing — access is computed).

**Applying a discount** — the service decides *how*, from the provider's features:

| Purchase | Provider supports `discount.apply` | Provider doesn't |
|---|---|---|
| One-time | Pass the provider's discount ref (`providerDiscountRefs`) with the checkout; the provider shows and invoices it | Charge the discounted amount ourselves (needs `checkout.custom_amount`); record `discountAmount` |
| Recurring | Pass the ref when creating the subscription; the provider applies it for `once` / `repeating` / `forever` | Not offered for that provider (no plan-per-discount workarounds) |
| Merchant-of-record provider | Always provider-native — tax must be computed on the discounted amount and the invoice must show it | Not offered |

**Gates before selling (project):** `ModuleFeaturesByPlan.monetizationEnabled` for the offering's module on the project's plan.

---

## Anti-Patterns

```typescript
// ❌ Provider names or credential keys outside the adapter
const hint = credentials.keyId.slice(0, 9);
// ✅
const hint = getCredentials(provider).displayHint(runtime);

// ❌ Calling an optional method without its feature
await adapter.deleteWebhook!(id);
// ✅
await removeWebhook(adapter, id);   // delete → disable → manual step

// ❌ A feature with no method / a fact posing as a feature
'merchant_of_record': { methods: [] }
// ✅ manifest.facts.merchantOfRecord

// ❌ Casting decrypted or env credentials
const creds = decryptJson(blob, key, id) as RazorpayCredentials;
// ✅
const creds = RAZORPAY_CREDENTIALS.runtime.parse(decryptJson(blob, key, id));

// ❌ Adapter reading env or the database
process.env.RAZORPAY_KEY_ID;          // inside provider.ts

// ❌ Missing rules row treated as enabled
// ✅ No row = disabled; enabling is a deliberate step in the Providers tab

// ❌ Checkout without our reference
adapter.createOneTimeCheckout!({ amount, description });   // won't compile — reference is required

// ❌ One table with an audience column
model ProviderEvent { scope String }  // ✅ platform_provider_events / project_provider_events
```

---

## Checklist: Adding a Provider

**Research first** — follow `10.payment-provider-research.md`; get the research section of `docs/specs/IMPL-<PROVIDER>.md` and its `.http` collection reviewed. Then:

| # | File | Change |
|---|---|---|
| 1 | `core/contracts/provider.ts` | Add the key to `ProviderKey` |
| 2 | `prisma/schema.prisma` | Add the key to the `PaymentProvider` enum (+ production SQL) |
| 3 | `core/adapters/<key>/manifest.ts` | New — from the research spec |
| 4 | `core/adapters/<key>/credentials.ts` | New — from the research spec |
| 5 | `core/adapters/<key>/onboarding.md` | New — creator setup guide |
| 6 | `core/adapters/<key>/client.ts` | New — wraps the provider's browser JS |
| 7 | `core/adapters/<key>/provider.ts` | New — every method of every supported feature |
| 8 | `core/adapters/<key>/events.ts` | New — webhook mapping incl. our reference |
| 9 | `core/registry.server.ts` / `registry.client.ts` | One line each |
| 10 | `src/config/payments/platform-credentials.ts` + `.env.example` | One entry — only if it serves the platform |
| 11 | `http/providers/<key>/*.http` | Already written during research — keep them passing |

**What you do NOT touch:** services, DAOs, routes, schemas, hooks, pages, components (unless a brand-new `checkout.kind`). Then enable the provider in the Providers tab of each audience that should use it.