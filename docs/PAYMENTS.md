# Payments

The one document about payments: what we decided, how it works, what each provider really does, what is proven, and how to move it into Folio. Coding rules live in the skills (`skills/be/12.payment-adapters.md`, `skills/fe/9.payments-ui.md`); adding a provider starts with `skills/be/11.payment-provider-research.md`.

**Last updated:** 2026-12-25 · **State:** lab complete, ready to port. PayPal deferred.

1. [Decisions](#1-decisions)
2. [How it works](#2-how-it-works)
3. [Flows](#3-flows)
4. [Data model](#4-data-model)
5. [Providers](#5-providers)
6. [What is proven](#6-what-is-proven)
7. [Moving it into Folio](#7-moving-it-into-folio)
8. [Open items](#8-open-items)

---

## 1. Decisions

| Decision | Why |
|---|---|
| **Two audiences, two sets of tables.** *Platform*: a creator pays Folio. *Project*: a buyer pays a creator. | Different credentials, owners and rules. The logic is shared, the data is not |
| **BYOP = the creator's own API keys.** Money goes straight to the creator's provider account. No Stripe Connect, no Razorpay Route | Folio never holds or splits creators' money |
| **No fee on creators' sales** | Growth is priced through plans and add-ons |
| **Provider setup is one-time.** The key a creator creates already covers everything on our roadmap | Nobody should have to edit API keys because we shipped a feature |
| **Platform providers:** Razorpay for Indian payers (INR), Dodo for everyone else (USD, EUR) | Dodo is merchant of record: it handles foreign sales tax |
| **Project providers:** Razorpay (India), Stripe (44 countries; India is invite-only) | Dodo's merchant policy excludes coaching, in-person services and physical goods, so it can't serve creators |
| **Refunds are seen, not issued.** They are made in the provider's dashboard; we record them from webhooks and revoke access | Smallest thing that keeps the books right. A Refund button comes later |
| **We own discount codes.** The provider applies them where it can (Stripe, Dodo); for Razorpay we reduce a one-time amount ourselves. Razorpay subscriptions can't be discounted | One code works the same everywhere; no plan-per-discount workarounds |
| **Access is computed from payments, never stored** | Nothing to keep in sync |

---

## 2. How it works

```mermaid
flowchart TB
  subgraph Browser
    UI[Pages and components] --> CO[useCheckout]
    CO --> RC[registry.client: manifest, credentials form, launcher, setup guide]
  end
  CO --> API[API routes]
  PROV[Razorpay / Dodo / Stripe] -->|webhooks| WH[PaymentWebhookService]
  API --> PLS[PlatformPaymentService]
  API --> PRS[ProjectPaymentService]
  WH --> PLS
  WH --> PRS
  PLS --> ENG[PaymentEngine]
  PRS --> ENG
  ENG --> ST[(Stores: platform DAOs or project DAOs)]
  ENG --> AD[PaymentProvider adapter]
  AD --> PROV
```

**An adapter describes a provider as it is. The engine runs the payment lifecycle. An audience service decides who pays, for what, with whose credentials.**

| Piece | Where | Does |
|---|---|---|
| **Core** | `src/lib/common/payments/core/` | Framework-free: the provider contract, one adapter folder per provider, selection, coverage, connection checks, references, encryption |
| **PaymentEngine** | `common/services/payments/payment-engine.ts` | The lifecycle, once: open a checkout, ask the provider, apply events, refunds, superseding |
| **DiscountService** | `common/services/payments/discount-service.ts` | Validates a code and applies it at the provider |
| **PaymentWebhookService** | `common/services/payments/payment-webhook-service.ts` | Verify → store → apply → mark; replay |
| **Stores** | `common/dao/payments/stores.ts` | What the engine needs from storage. Both audiences' DAOs implement it |
| **Platform services** | `platform/services/payments/` | `PlatformPaymentService` (checkouts, records, discounts), `PlatformCatalogService` (plan prices, credit rates), `PlatformProviderService` (validate our own accounts) |
| **Project services** | `project/services/payments/` | `ProjectPaymentService`, `ProjectOfferingService`, `ProjectPaymentConnectionService` + `ProjectCredentialStore`, `ProjectAccessService` |
| **Paths** | `common/services/payments/payment-paths.ts` | Every URL we hand to a provider |

Three questions decide which provider handles a payment, each with one owner:

| Question | Answer | Lives in |
|---|---|---|
| Can the provider do it? | Coverage lanes | `manifest.coverage` (code) |
| Do we allow it for this audience? | Rules: enabled, priority, countries, currencies. **No row = disabled** | `platform_provider_rules`, `project_provider_rules` |
| Is there an account? | Platform: env credentials. Project: an enabled connection | env / `project_payment_connections` |

The lowest priority number among those that pass wins. On the platform the payer's country picks the market, and the market picks the price and its currency.

---

## 3. Flows

### Checkout

```mermaid
sequenceDiagram
  participant B as Buyer
  participant S as Audience service
  participant E as PaymentEngine
  participant P as Provider
  B->>S: start (item, provider, code?)
  S->>S: price, provider, discount: refuse here or not at all
  S->>S: create pending order / incomplete subscription
  S->>E: openOrder / openSubscription
  E->>P: create checkout, carrying our reference
  P-->>E: modal options or redirect URL
  E-->>B: instruction
  B->>P: pays
  P-->>B: back to /checkout/return (polls our record)
  P->>E: webhook (section below)
```

- Everything that can be refused is checked **before** an already open checkout is touched.
- The provider rejects the checkout → the order is `failed` (a subscription `canceled`) with the provider's message, which the buyer sees.
- Razorpay returns a signed result to the browser. We verify it, then still **ask Razorpay**: a signature alone marks nothing paid.
- Stripe and Dodo create a subscription only once it is paid. Its id is adopted from the first success event that carries our reference.

### Webhook

1. Find whose event it is (platform env, or the project's connection): the signing secret depends on it.
2. Verify the signature. Bad → 400, nothing stored.
3. Store the raw event. Already processed → 200, done.
4. Apply it, and write a note on the event. Failure → 500, the provider retries.
5. After a payment: look up the charge-level ref if refunds will name a different id (Stripe invoices). Best effort.

**Two rules hold everywhere in the engine:**

1. **Money is always recorded.** A status only moves when the transition is allowed. A charge on a canceled subscription still lands in the ledger.
2. **Every status change is conditional on the current status** (`updateIfStatus`), so of two concurrent events exactly one wins and does the follow-up work.

### Special cases

| Case | What happens |
|---|---|
| Buyer starts a new subscription checkout, leaving one open | The old one is canceled here and, where possible, at the provider: `Superseded by a new checkout` |
| …and then pays the **old** one | **The paid one wins:** the newer open checkout is closed and the old one reactivated |
| …after the newer one was already paid (platform) | The charge is recorded, the plan is not activated, and the event note says to cancel and refund it at the provider |
| Polling sees a payment before its webhook | Recorded with the order's amount, corrected when the event brings the real one |
| Refund arrives | A negative ledger row linked to the original. Rows of an order add up to ≤ 0 → order `refunded`, access gone. A subscription's status never changes |
| Refund from a merchant of record (Dodo) | Dodo refunds the tax-inclusive charge, our row is net of tax: the refund is the **same share of our row** (full → all of it; partial → proportional to the charged total in the stored payment event) |
| Refund can't be matched or computed | Event note `refund for unknown payment …` or `partial refund needs manual review`; nothing is guessed |
| Creator disconnects | No new checkouts, and the webhook is removed or disabled. Events that still arrive are stored but not applied (reprocess applies them). Running subscriptions keep billing at the provider |

---

## 4. Data model

```mermaid
erDiagram
  PLATFORM_PLAN ||--o{ PLATFORM_PLAN_PRICE : "per market"
  PLATFORM_OFFERING ||--o{ PLATFORM_OFFERING_PRICE : "per market"
  PLATFORM_PLAN_PRICE ||--o{ PLATFORM_SUBSCRIPTION : ""
  PLATFORM_OFFERING_PRICE ||--o{ PLATFORM_ORDER : ""
  PLATFORM_SUBSCRIPTION ||--o{ PLATFORM_PAYMENT : ""
  PLATFORM_ORDER ||--o{ PLATFORM_PAYMENT : ""
  PLATFORM_PAYMENT ||--o{ PLATFORM_PAYMENT : "refund of"
  PROJECT_PAYMENT_CONNECTION ||--o{ PROJECT_ORDER : ""
  PROJECT_PAYMENT_CONNECTION ||--o{ PROJECT_SUBSCRIPTION : ""
  PROJECT_PAYMENT_CONNECTION ||--o{ PROJECT_PROVIDER_EVENT : ""
  PROJECT_OFFERING ||--o{ PROJECT_OFFERING_PRICE : ""
  PROJECT_OFFERING_PRICE ||--o{ PROJECT_ORDER : ""
  PROJECT_OFFERING_PRICE ||--o{ PROJECT_SUBSCRIPTION : ""
  PROJECT_ORDER ||--o{ PROJECT_PAYMENT : ""
  PROJECT_SUBSCRIPTION ||--o{ PROJECT_PAYMENT : ""
```

The schema is the source: `prisma/schema/{common,platform,project}/payments/`. What it can't say by itself:

- **Ledger** (`*_payments`): one row per payment or refund, `providerPaymentId` unique. `SUM(amount)` of an order or subscription is the net received. Amounts are what the provider charged; for a merchant of record, the settlement without the tax it collected.
- **`providerPlanRefs` / `providerDiscountRefs`**: JSON maps from *account* to that provider's object. Key = provider on the platform, connection id on a project.
- **`providerChargeRef`**: Stripe subscription charges are recorded by invoice (`in_…`), refunds name the PaymentIntent (`pi_…`). This column bridges them.
- **Money** is an integer in minor units.
- **Not expressible in Prisma**, so in `prisma/sql/custom_ddl.sql`: one non-ended base plan per project (partial unique index); a platform subscription has exactly one of plan price or offering price; discount shape checks.
- **Credentials**: AES-256-GCM, bound to the connection id. A row copied to another connection can't be decrypted.

| | Statuses |
|---|---|
| Order | `pending` → `paid` / `failed` / `refunded` · `failed` → `paid` · `paid` → `refunded` |
| Subscription | `incomplete`, `trialing`, `active`, `past_due` move freely · `canceled`, `completed` are final (except a superseded checkout that gets paid) |

---

## 5. Providers

Facts from the documentation and our own experiments (2026-11 and 2026-12). Requests to re-run them: `http/providers/<key>/`.

| | Razorpay | Dodo | Stripe |
|---|---|---|---|
| Serves | platform + project | platform | project |
| Checkout | modal (checkout.js) | redirect | redirect |
| Merchant of record | no | **yes** | no |
| Custom amount | order amount | amount on a pay-what-you-want product | `price_data` |
| Subscription id | before payment | after payment | after payment |
| Webhook secret | we choose it | Dodo generates it, readable later | Stripe generates it, **shown once** at creation |
| Signature | HMAC of the body, no timestamp | Standard Webhooks, 5 min tolerance | `t` + `v1`, 5 min tolerance |
| Event id | `x-razorpay-event-id` | `webhook-id` | `id` in the body |
| Rename / disable a plan | neither (plans are immutable) | yes / archive | product name / `active=false` |
| Webhook delete | no, only disable | yes | yes |
| Discounts | ours, one-time only | Dodo discount code | Stripe coupon |
| Client | `razorpay` SDK + fetch for webhooks | fetch | fetch |

### Razorpay

- `receipt` holds at most 40 characters; our reference is 39. It also goes in `notes.folio_ref`.
- The merchant webhook endpoints (`/v1/webhooks`) work with ordinary keys but are **undocumented**. The SDK's webhook methods are for partners.
- `payment.captured` and `order.paid` arrive within milliseconds for one payment. They also arrive for every **subscription** charge, carrying the subscription's reference; only `subscription.charged` records the money.
- Subscriptions need a fixed number of cycles (`SUBSCRIPTION_TOTAL_CYCLES`: 12 months, 3 years) and end after them. **They do not renew beyond that.**
- Offers exist only in the dashboard, so discounts can't be applied by API.
- International payments need KYC and activation.
- Cancel at period end fails with 422 when the current cycle has lapsed.

### Dodo

- In INR, its checkout refuses non-Indian cards (`PAYMENT_METHOD_UNSUPPORTED`). To test with 4242, switch the page to USD.
- Accepts **digital products only**: no coaching calls, in-person services or physical goods. That is why it serves the platform and not creators.
- Every checkout needs a product, even one-time. The adapter finds or creates one pay-what-you-want product per item and currency (`metadata.folio_sku`).
- Products can't be deleted, only archived. The plan's term is fixed on the product; we use ten years.
- We record `settlement_amount − settlement_tax`. USD, EUR and GBP settle in their own currency, **everything else in USD**.
- Adaptive Currency is on: buyers may pay in local currency with a 2–4% fee on top.
- Each retry inside one checkout creates a **new** subscription with the same metadata. Only the first successful one is adopted.
- The first charge sends both `payment.succeeded` and `subscription.renewed`. Nothing is sent for "cancel at period end" until it ends.
- Discount percentages are in **basis points** (2000 = 20%). A fixed amount needs `amount` *and* `currency_options`. Codes are upper-cased. An unknown code is a 404 when the checkout is created. Buyers can't type a code on Dodo's own page: codes only go through Folio.
- Rate limit 40/s, 240/min. The webhook secret must belong to the endpoint that is really registered; keep one endpoint per URL.

### Stripe

- The creator pastes one restricted key. Permissions: Checkout Sessions, Prices, Products, Subscriptions, Coupons, Charges and Refunds, Webhook Endpoints: **Write**; Invoices: **Read**. A missing one is a 403 `more_permissions_required` that names it. The "discount codes allowed" check posts an invalid coupon: 403 = missing, 400 = present, nothing created.
- Bodies are form-encoded; a raw `&` in the return URL once split one.
- Plans are a standalone Product + Price. A price created through `product_data` becomes the default price and can't be deactivated.
- The billing period is on `items.data[0]` of a subscription and `lines.data[0].period` of an invoice; the invoice's own `period_*` is useless.
- `refund.created` and `refund.updated` both arrive already succeeded, ~0.2 s apart.
- **Never delete a coupon:** a checkout that is still open silently goes back to full price.
- One discount per session. `repeating` counts in months, so a yearly plan needs cycles × 12.
- Adaptive Pricing may show buyers their own currency; events and our ledger stay in the price's currency.
- Idempotency keys answer a repeated request from cache, failures included. A retry with a new coupon therefore uses a new key.
- `api_version` is pinned per webhook endpoint (`2026-11-18.endive`). Sessions expire after 24 h.

---

## 6. What is proven

**On the deployed lab, in test mode with the real providers (2026-12-21, before the restructure of 2026-12-25):**

| | Razorpay platform | Dodo platform | Razorpay project | Stripe project |
|---|---|---|---|---|
| Connect, revalidate, disconnect | – | – | ✅ | ✅ |
| One-time: fixed / custom amount | ✅ / ✅ | ✅ / ✅ | ✅ / not run | ✅ / ✅ |
| Declined, then paid in one checkout | ✅ | can't be tested | not run | ✅ |
| Subscribe, cancel now | ✅ | ✅ | ✅ | ✅ |
| Cancel at period end | test cycle lapsed | ✅ | not run | ✅ |
| Renewal | can't be simulated | can't be simulated | can't be simulated | ✅ |
| Discount one-time / subscription | ✅ / – | ✅ / ✅ | ✅ / – | ✅ / ✅ |
| Refund full / partial | ✅ / ✅ | ✅ / ✅ | ✅ / not run | ✅ / ✅ |

**Repeated on the restructured code, deployed 2026-12-25:**

| | Razorpay platform | Dodo platform | Razorpay project | Stripe project |
|---|---|---|---|---|
| One-time with a discount code | ✅ | discount shown; refused card → order `failed`; success not run | ✅ (custom amount) | ✅ |
| Subscribe (with a repeating code where the provider can) | ✅ | ✅ | ✅ | ✅ |
| Abandoned checkout replaced by a new one | ✅ | ✅ | ✅ | ✅ |
| Cancel at period end / now | ✅ / ✅ | ✅ / ✅ | ✅ / ✅ | ✅ / ✅ |
| Refund full / partial | ✅ / ✅ | ✅ / ✅ | ✅ / not run | ✅ / ✅ |
| Reprocess without new rows | ✅ | ✅ | ✅ | ✅ |

Also checked there: forged signatures (400) and unknown targets (404), refused codes leave the open checkout alone, a record can't be read or cancelled through another project, and the constraints exist in the database.

**By the automated tests (`npm test`, 58 tests, real Postgres, in-memory provider APIs):** all flows in section 3 for both audiences, including races, retries, crash recovery, ownership and webhook status codes.

**Not proven:** live mode; real renewals on Razorpay and Dodo; a successful Dodo one-time payment on the restructured code (Dodo's first subscription payment passed).

### Behaviour changed on 2026-12-25

Merging the two services into one engine meant choosing where they had drifted apart. The first eight have a test that failed on the old code.

| Was | Now |
|---|---|
| Platform: paying a superseded checkout took the money and gave no plan | The paid checkout wins |
| A paid second plan was only visible as "status unchanged" | The event says: cancel and refund |
| A code counted as redeemed when a checkout **opened**, so abandoned ones used it up | Counted when money arrives |
| A rejected code had already cancelled the buyer's open checkout | Refused first, nothing touched |
| Crash between a refund's two writes left the order `paid` forever | The next delivery or a reprocess repairs it |
| Project: an event naming a different provider order was applied | Ignored, as on the platform |
| A discount deleted at Dodo was never recreated | Recreated once, by status code instead of error text |
| Retrying a Stripe checkout reused its idempotency key | A new key per coupon |
| Revalidate wiped the stored webhook ref when registration failed | Kept |
| The return page never polled subscriptions (`incomplete`) | Polls until settled |
| Changing the amount after applying a code kept the old total on screen | The code must be applied again |
| One malformed Razorpay env value broke every payment page | Disables Razorpay only |
| The return page fetched and linked whatever URL it was given | Only our own paths |
| API routes had no authentication | Guards at Folio's module paths, with lab stand-ins behind them |
| Discount check constraints were missing in the deployed database | Part of `custom_ddl.sql` |
| Razorpay's popup said "Payments Lab" to creators' buyers | Shows the project's name |

---

## 7. Moving it into Folio

### Copy as is

| From the lab | Notes |
|---|---|
| `src/lib/common/payments/**` | The core, three adapters, and the fake providers for tests |
| `src/lib/common/services/payments/**`, `src/lib/common/dao/payments/**` | |
| `src/lib/platform/{dao,services}/payments/**` | Except `platform-user-dao.ts` |
| `src/lib/project/{dao,services}/payments/**` | `project-user-dao.ts` is a stand-in |
| `src/config/payments/**`, `src/schemas/**/payments/**`, `src/schemas/platform/catalog/**`, `src/schemas/platform/projects/{payment-connection,project-offering}.schema.ts` | |
| `src/hooks/**/payments/**`, `src/hooks/platform/{catalog,projects}/**` (payment ones) | |
| `src/components/{common,platform,project}/payments/**`, `components/platform/catalog/**`, connection and offering components in `components/platform/projects/` | Restyle freely; the logic is in the hooks |
| `src/app/api/{platform,project,webhooks}/**` | Except `api/platform/projects/route.ts` and `[id]/route.ts` |
| `src/app/checkout/return/page.tsx`, `src/lib/common/utils/payment-webhook-route.ts`, `src/lib/platform/utils/{project-auth,admin-auth}.ts` | |
| `prisma/schema/**/payments/*.prisma`, `prisma/sql/custom_ddl.sql` | As a migration, see below |
| `docs/PAYMENTS.md` and the three payment skills | |

The copied code imports these from outside the list. They came from Folio, so Folio's own versions should fit; compare them before step 1: `common/connectors/prisma`, `common/dao` (base DAO, `UniqueConstraintException`), `common/exceptions`, `common/utils/{api-error-handler,api-fetch,index}`, `common/helpers/{money,url-parsers}`, `types/common`, `hooks/common/use-refresh-with-feedback`, `components/common/navigation/pagination`, the country service and DAO, the project DAO, `platform/services/projects/errors`, and `components/ui`.

### Leave behind

- Pages under `src/app/platform/**` and `src/app/byop/**`: a test bench, not product screens. Useful to read while building Folio's own.
- Stand-ins for things Folio has: `src/lib/platform/utils/auth.ts`, `services/auth/admin-auth-service.ts`, `platform-user-dao.ts`, `prisma/schema/lab/`, `ProjectService`, `components/ui/**`, `common/dao/catalog`, `services/catalog`, the shared DAO/exception/util files (they came from Folio).
- `vercel.json`: it runs `prisma db push` and seeds on every deploy. **Never in Folio; use migrations.**

### Seams: the places Folio must fill

| Seam | Where | What to do |
|---|---|---|
| Who is signed in | `validatePlatformAuthWithResponse`, `AdminAuthService.requireAdmin` | Nothing: Folio's versions have the same path and signature |
| May they manage this project | `platform/utils/project-auth.ts` | Add Folio's membership check, return 403 |
| Who is the buyer | `api/project/[projectId]/payments/{orders,subscriptions}/**`, `discounts/validate` | **Public in the lab** and keyed by an email in the body. Take the buyer from the project session, and check that a record is theirs before returning, confirming or cancelling it |
| Giving credits | `fulfilOrder` in `PlatformPaymentService` | Write the AI credit row with the order id as its unique reference. Runs once, in the transaction that marks the order paid. **Until then paid credits are recorded but not granted** |
| Taking credits back | after a full refund | Decide: reverse unspent credits, or leave them |
| May this project sell | `ProjectOfferingService.createOffering`, checkout start | Plan gate `monetizationEnabled` for the module |
| What is sold | `ProjectOffering.module` + `moduleItemId` | The lab always writes `shop`. Folio's modules create the offering for their own item |
| Names and URLs | `PLATFORM_MERCHANT_NAME`, `payment-paths.ts` | Webhook URLs are registered at providers: settle them before the first connection |
| Countries | country → market map | Every country a payer can choose needs a market, or checkout fails with `CountryNotFoundError` |

### Configuration

- Env: see `.env.example`. New: `APP_BASE_URL`, `PAYMENT_ENVIRONMENT`, `CREDENTIALS_ENCRYPTION_KEY`, the provider keys. Back up the encryption key: without it every creator has to reconnect.
- `next.config`: the `*.md` rule (setup guides are imported as text). With Turbopack it also needs the `raw-loader` package.
- `eslint.config`: the payments blocks (core stays framework-free; browser-safe adapter files; no branching on a provider key).
- `api-error-handler.ts`: merge the payment rows of `ERROR_STATUS_BY_NAME`.
- Tests: written without runner-specific APIs, so they run under Folio's Jest. Copy the values from `vitest.setup.ts`.

### Database

Folio already has plan prices with `stripePriceId` / `razorpayPlanId`, a `Subscription` and an `AiCreditPurchase`. The mapping below is the intent; the exact migration is written once Folio's schema is at hand.

| Folio today | Becomes |
|---|---|
| `PlatformPlanPrice.stripePriceId`, `.razorpayPlanId` | `providerPlanRefs` JSON |
| `Subscription` | `PlatformSubscription` |
| `AiCreditPurchase` | `PlatformOrder` with the `ai_credits` offering |
| – | the other platform and all project payment tables |

Add the `environment` column to `project_payments` while the table is empty (the lab's lacks it; `platform_payments` has it).

### Order of work

1. Core, config, lint and `next.config` rules, tests green. Nothing visible.
2. Schema migration, custom DDL, DAOs, seeds.
3. Services, webhook routes, admin Providers screen. Validate our own accounts.
4. Platform checkout: credits with fulfilment, then plans.
5. Creator side: connect, offerings, storefront checkout, access checks in the first module.
6. Discounts screens, events screen.
7. Live keys, real small payments, a real refund, on both audiences.

Smoke test after each deploy: one payment and one refund per provider; reprocess both events and see no new rows; one subscription, then cancel it; one abandoned checkout, then a new one.

---

## 8. Open items

**Before going live**
- [ ] Razorpay subscriptions end after 12 monthly or 3 yearly cycles. Decide the term, or how a creator is asked to renew.
- [ ] Live mode, end to end, for each provider and audience.
- [ ] Connect a creator Razorpay account that has never touched Arkimidi, on a fresh project.
- [ ] Reconnecting a project with keys of a **different** provider account keeps the old account's plan refs, and its subscriptions can no longer be managed. Refuse it, or clear the refs.
- [ ] Prices created by the seed have no provider plan until first used.
- [ ] Dodo payouts to an Indian LLP: currency and fees. Adaptive Currency: keep or switch off.

**Known limits, accepted**
- A limited code can be over-redeemed by checkouts that are open at the same moment.
- A refund that arrives before its payment is noted as unknown; reprocess it.
- A project buyer who pays two checkouts of the same subscription has two running (the platform prevents this).

**Later**
- [ ] Checkout calls take 2–7 s on the lab: functions run in Mumbai (`bom1`), the database is in Singapore, and one call makes several queries in a row. Put them in the same region
- [ ] Refund button (`refund.create`; Stripe keys already allow it)
- [ ] PayPal: webhook verification needs a network call, so `verifyWebhookSignature` must become async first
- [ ] Paid-customer seats as a recurring platform offering
- [ ] `/platform/plans` keeps an old name after a rename until reload (lab page)
