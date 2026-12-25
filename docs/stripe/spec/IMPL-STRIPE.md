# Stripe — Implementation Spec

**Audiences:** project only (BYOP — the creator connects their own Stripe account; money goes straight to the creator, never through Arkimidi; Stripe is not used for platform billing) · **Researched:** 2026-12-06 (pass 1), 2026-12-07 (experiments), 2026-12-19 (pass 2) · **OpenAPI:** https://github.com/stripe/openapi — `latest/openapi.spec3.json`, `info.version` **`2026-11-18.endive`** (read 2026-12-06) · **Docs:** https://docs.stripe.com · **Experiment results:** `docs/stripe/RESULTS.md`

Operations are cited as `METHOD /path (operationId)` from that spec. "E*n*" = an experiment in `http/providers/stripe/`, results in `docs/stripe/RESULTS.md`.

**API version pinned by the adapter:** `2026-11-18.endive` — sent as the `Stripe-Version` header on every request **and** as `api_version` when creating the webhook endpoint (events otherwise render in the creator's account default version, which we don't control). E3.1 and E6 confirmed both. [Versioning](https://docs.stripe.com/api/versioning)

**Status:** Section 1 reviewed; 1.11 signed off 2026-12-19 (#1, #2; plan design A). **Built and accepted on the deployed lab 2026-12-20** (Steps 1–4; sandbox, `rk_test_` key without Customers).

---

## 0. Account and secrets (human) — done

Stripe is BYOP-only, so **nothing goes into Vercel for Folio**: each creator's key is stored encrypted in `project_payment_connections`. The values below are only for the experiments and the lab acceptance, acting as "a creator".

| # | Step | Where | Result |
|---|---|---|---|
| 1 | Stripe account + **sandbox** | https://dashboard.stripe.com/register | ✅ Opened from India without activation; the sandbox reports `account_country: "US"` (E2.6) |
| 2 | **Restricted key** (`rk_test_…`) with the permissions in 1.1 | Dashboard → Developers → [API keys](https://dashboard.stripe.com/apikeys) → *Create secret key* → choose permissions | ✅ `STRIPE_RESTRICTED_KEY` in a local `.env` only. The dashboard now calls both kinds "secret keys"; a limited one still starts `rk_` |
| 3 | Webhook secret | **Provider-generated** per endpoint (`whsec_…`), returned only by `POST /v1/webhook_endpoints`. Folio registers the endpoint itself on connect | No human step (1.11 #1) |

---

## 1. Research

### 1.1 Credentials and modes

| Field | Type / format | Input or generated | Test vs live | Source |
|---|---|---|---|---|
| `secretKey` | `rk_test_…` / `rk_live_…` (limited permissions, **recommended**) or `sk_test_…` / `sk_live_…` (full access). Bearer token | Input | Mode is in the key prefix; one base URL `https://api.stripe.com` for both | [API keys](https://docs.stripe.com/keys), dashboard (2026-12-06) |
| `webhookSecret` | `whsec_…` | **Set by the provider** — in the `POST /v1/webhook_endpoints` response only (E2.1, E3.1); absent from list and retrieve (E3.2, E3.3) | Per endpoint, per mode | `PostWebhookEndpoints`, E3 |

- **What the creator pastes:** one key. Stripe recommends limited keys; the form asks for one and accepts a full secret key.
- **Permissions** are per resource (None / Read / Write). A missing one returns **403**, `type: invalid_request_error`, `code: more_permissions_required`, and a message naming it (e.g. "Enabling Subscriptions Read ('subscription_read')…") — E2.5.
- **Creator permission set (final, proven by E2–E9):**

| Dashboard resource (exact name) | Permission | Needed for |
|---|---|---|
| Checkout Sessions | Write | one-time + subscription checkout, `payment.read` |
| Prices | Write | `subscription_plan.create/disable` |
| Products | Write | `subscription_plan.create/update` (design A, 1.5) |
| Subscriptions | Write | `subscription.read/cancel*` |
| Invoices | Read | reading an invoice behind a charge |
| Webhook Endpoints, Event Destinations | Write | `webhook.*` — shown with a ⚠ "sensitive" marker in the dashboard |

  **Customers** is not on the list: nothing Folio calls touches `/v1/customers`; Checkout creates the customer itself. **Proven in Step 2 acceptance (2026-12-20):** a sandbox `rk_test_` key without the Customers permission connected, registered the webhook, and processed payments and subscriptions end to end. Refunds/PaymentIntents and Coupons/Promotion Codes join the list only when those flows exist.

- **Alternative — Stripe Connect OAuth (research only, not proposed):** Folio registers as a Connect platform; the creator authorizes via `GET https://connect.stripe.com/oauth/authorize` (`scope=read_write`); `POST https://connect.stripe.com/oauth/token` returns `stripe_user_id`; calls then use Folio's key + `Stripe-Account` header. Removes key pasting and the per-creator webhook secret, but changes credentials, webhook ingest and the BYOP model — a separate decision. [Connect OAuth reference](https://docs.stripe.com/connect/oauth-reference)

`displayHint`: `rk_test_••••abcd`.

### 1.2 Credential validation

| Operation | Success | Bad credentials | Wrong mode | Outage | Source |
|---|---|---|---|---|---|
| `GET /v1/webhook_endpoints?limit=1` (`GetWebhookEndpoints`) | 200 `{ object: "list", data, has_more, url }` | **401** `invalid_request_error` "Invalid API Key provided: rk_test_***…" → `invalid_credentials`. **403** `more_permissions_required` → `invalid_credentials`, detail = Stripe's message (names the missing permission) | Local, before any call: `*_test_` vs `*_live_` prefix against `PaymentEnvironment` → `wrong_mode` | 5xx / network / timeout → **throw** | E1.1, E1.2, E2.5 |

Any other 4xx → `invalid_credentials` with Stripe's `error.message`. An expired key (E1.3, not run) is also a 401 per docs — same mapping.

### 1.3 Feature matrix

"Build" = what the manifest ends with after section 2. Refunds and discounts are researched ✅ but no flow calls them, so they stay `false` (as Dodo).

| Feature | Verdict | Build | Operation(s) | Notes | Source |
|---|---|---|---|---|---|
| credentials.verify | ✅ | true | `GET /v1/webhook_endpoints?limit=1` | 1.2 | E1 |
| webhook.verify | ✅ | true | `Stripe-Signature` HMAC-SHA256 | 1.6 | [Webhooks](https://docs.stripe.com/webhooks#verify-manually) |
| checkout.one_time | ✅ | true | `POST /v1/checkout/sessions` (`PostCheckoutSessions`) `mode=payment` | | E4.1, E4.2 |
| checkout.custom_amount | ✅ | true | same, `line_items[0][price_data]` | No catalog object (E4.1). Below the minimum → 400 `amount_too_small` (E4.6) | E4 |
| checkout.client_confirmation | ❌ | false | — | Redirect; return page polls | [Custom success page](https://docs.stripe.com/payments/checkout/custom-success-page?payment-ui=stripe-hosted) |
| payment.read | ✅ | true | `GET /v1/checkout/sessions/{session}` → `payment_status`, `status`, `payment_intent` | | E4.2 |
| subscription_plan.create | ✅ | true | **Design A:** `POST /v1/products` (`PostProducts`) then `POST /v1/prices` (`PostPrices`) with `product=<id>` | A price made via `product_data` becomes the product's default price and **can't be deactivated** (E2.7, E8.3); one attached to a standalone product isn't the default (E9.3) | E9 |
| subscription_plan.update | ✅ | true | `GET /v1/prices/{price}` → `product`; `POST /v1/products/{id}` `name` | Amount/interval immutable (E8.5: 400 `parameter_unknown`) | E8.2 |
| subscription_plan.disable | ✅ | true | `POST /v1/prices/{price}` `active=false` / `true` | Checkout then rejects the price: 400 "The price specified is inactive" (E9.5) | E9.4–E9.6 |
| subscription_plan.delete | ❌ | false | — | `DELETE /v1/prices/{id}` → 404 "Unrecognized request URL" (E8.6); product delete blocked while it has prices (E8.7) | E8 |
| subscription.create | ✅ | true | `POST /v1/checkout/sessions` `mode=subscription` | `subscription` is **null until paid** (E5.3) → no `providerRef` | E5 |
| subscription.read | ✅ | true | `GET /v1/subscriptions/{id}` | Period only on `items.data[0].current_period_start/end` (E5.5) | E5.5 |
| subscription.cancel | ✅ | true | `DELETE /v1/subscriptions/{id}` | → `canceled`. A second cancel → **404 `resource_missing`** → treat as done (E7.3) | E7.2, E7.3 |
| subscription.cancel_at_period_end | ✅ | true | `POST /v1/subscriptions/{id}` `cancel_at_period_end=true` | Stays `active`; `canceled_at` is set immediately — never read it as "canceled" (E7.1) | E7.1 |
| refund.create | ✅ | false | `POST /v1/refunds` `payment_intent` | Subscription payments are recorded by invoice id; the PaymentIntent comes from `GET /v1/invoice_payments?invoice=` (E5.7) | spec, E5.7 |
| refund.read | ✅ | false | `GET /v1/refunds/{refund}` | | spec |
| discount.create | ✅ | false | `POST /v1/coupons` + `POST /v1/promotion_codes` | | spec |
| discount.apply | ✅ | false | `discounts[0][promotion_code\|coupon]` on the session | One per session | spec |
| webhook.read | ✅ | true | `GET /v1/webhook_endpoints` | `limit` + `starting_after`, until `has_more=false` | E3.2 |
| webhook.write | ✅ | true | `POST /v1/webhook_endpoints`, `POST /v1/webhook_endpoints/{id}` | Secret only on create; `api_version` immutable (E3.5) | E3 |
| webhook.disable | ✅ | true | `POST /v1/webhook_endpoints/{id}` `disabled=true` | `status: "disabled"` | E3.4 |
| webhook.delete | ✅ | true | `DELETE /v1/webhook_endpoints/{id}` | Again → 404 `resource_missing` → treat as removed (E3.7) | E3.6, E3.7 |
| account.subscriptions_check | ❌ | false | — | No operation | spec |

### 1.4 Checkout

| Kind | Existing launcher covers it? | Confirmation | Custom amount | Catalog object for one-time? | Return URL params | Source |
|---|---|---|---|---|---|---|
| `redirect` to `session.url` | **Yes** (`useCheckoutFlow` → `window.location.assign`) | None — return page polls our record | `price_data.unit_amount` | **No** | Our `returnUrl` as `success_url` **and** `cancel_url`, unchanged | E4 |

- **Form-encode every value.** E4.1 first failed with 400 `parameter_unknown` because a raw `&` inside the return URL split the body. The adapter builds bodies with `URLSearchParams` (1 helper, 2.2).
- **Retries inside one checkout:** a decline then a success in the same session used **one** PaymentIntent (E4.4) and left **one** subscription (E5.8). Test mode can reproduce "decline, then retry in the same checkout" end to end (unlike Dodo).
- **Adaptive Pricing** is on by default in new accounts: an Indian test buyer was charged INR 712.61 for a USD 7.37 session. The session, PaymentIntent and events still report `amount_total: 737`, `currency: "usd"`; the local amount is only under `presentment_details` (E4.2, E6.1). Our ledger therefore stays in the price currency.
- **Idempotency:** `Idempotency-Key` on creates; reusing a key with other parameters → 400 `idempotency_error` (E4.5). Keys: `folio:<ref>:checkout`, `folio:plan:<random>:product` / `:price`.
- Sessions expire after 24 h by default → `checkout.session.expired`. With a webhook on `checkout.session.completed`, Checkout waits up to 10 s for our 200 before redirecting. [Fulfillment](https://docs.stripe.com/checkout/fulfillment?ui=full-page)

### 1.5 Subscription plans and subscriptions

| Object | Create | Update | Disable | Delete | Source |
|---|---|---|---|---|---|
| Product + recurring Price (**design A**) | `POST /v1/products {name, metadata}` → `POST /v1/prices {product, currency, unit_amount, recurring[interval]}`; `providerRef` = price id | Product `name` | Price `active=false` / `true` | ❌ | E9 |

| Stripe status | → our status | Source |
|---|---|---|
| `incomplete` | `incomplete` | spec |
| `incomplete_expired` | `canceled` | spec |
| `trialing` | `trialing` | spec |
| `active` | `active` | E5.5 |
| `past_due`, `unpaid`, `paused` | `past_due` | spec |
| `canceled` | `canceled` | E7.2 |
| — | `completed` | Stripe has none |

| Cancel now | Cancel at period end | Total cycles | Period fields | Source |
|---|---|---|---|---|
| `DELETE` → `customer.subscription.deleted` (`canceled`). 404 `resource_missing` on a repeat = done | `cancel_at_period_end=true` → `customer.subscription.updated` (`active`, `previous_attributes.cancel_at_period_end: false`) | Ignored (no Checkout parameter) | `items.data[0].current_period_*` (subscription); `lines.data[0].period` (invoice — `period_start/end` are equal and useless) | E5.5, E5.6, E6.3, E7 |

**Subscription id before payment:** none (E5.3). Services adopt it from `checkout.session.completed` (→ `subscription.activated`) or `invoice.paid` (→ `subscription.charged`) matched by our reference — existing logic, no change.

### 1.6 Webhooks

| Signature header(s) | Algorithm | Signed content | Timestamp tolerance | Event id | Source |
|---|---|---|---|---|---|
| `stripe-signature`: comma-separated `k=v`; `t=<unix s>`, one or more `v1=<hex>`; ignore everything else | HMAC-SHA256 hex, key = the full `whsec_…` string (UTF-8) | `` `${t}.${rawBody}` `` | 300 s → reprocess uses `normalizeWebhook` | body `id` (`evt_…`) | [Webhooks → verify manually](https://docs.stripe.com/webhooks#verify-manually); key handling confirmed by Step 2's real delivery |

Valid if **any** `v1` matches (constant-time). No ordering guarantee; sandbox retries 3 times over a few hours.

| Registration op | Exists | Credentials | Returns secret? | Source |
|---|---|---|---|---|
| list `GET /v1/webhook_endpoints` | ✅ | Webhook Endpoints | No | E3.2 |
| create `POST /v1/webhook_endpoints` | ✅ | Write | **Yes, only here** | E2.1, E3.1 |
| update `POST /v1/webhook_endpoints/{id}` | ✅ | Write | No | E3.4 |
| disable | ✅ | Write | — | E3.4 |
| delete `DELETE /v1/webhook_endpoints/{id}` | ✅ | Write | — | E3.6 |

Limit 16 event destinations per account. Subscribed events: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`, `invoice.paid`, `customer.subscription.updated`, `customer.subscription.deleted`.

| Provider event | → NormalizedEventType | Our reference at | Payment id / amount at | Source |
|---|---|---|---|---|
| `checkout.session.completed`, `mode=payment`, `payment_status=paid` | `payment.succeeded` (`orderRef` = session `id`) | `client_reference_id` (else `metadata.folio_ref`) | `payment_intent` / `amount_total` + `currency` | E6.1 |
| same, `payment_status=unpaid` | `ignored` (delayed method) | | | [Fulfillment](https://docs.stripe.com/checkout/fulfillment?ui=full-page) |
| `checkout.session.async_payment_succeeded`, `mode=payment` | `payment.succeeded` | as above | as above | same |
| `checkout.session.async_payment_failed`, `mode=payment` | `payment.failed` | as above | `payment_intent` | same |
| `checkout.session.expired`, `mode=payment` | `payment.failed` (`orderRef` = session `id`) | as above | — | spec |
| `checkout.session.completed`, `mode=subscription` | `subscription.activated` (`subscriptionRef` = `subscription`) | `client_reference_id` | — | E6.1 |
| any other `checkout.session.*`, `mode=subscription` | `ignored` | | | |
| `invoice.paid` with `parent.type = "subscription_details"` | `subscription.charged` (`subscriptionRef` = `parent.subscription_details.subscription`; period = `lines.data[0].period`) | `parent.subscription_details.metadata.folio_ref` | **paymentId = invoice `id`**; amount = `amount_paid` + `currency`. No `payments` in the payload (E6.2) | E6.2 |
| `invoice.paid` otherwise | `ignored` | | | |
| `customer.subscription.updated`: `active` → `subscription.activated`; `past_due`/`unpaid`/`paused` → `subscription.halted`; `canceled`/`incomplete_expired` → `subscription.cancelled`; else `ignored` | as listed (`subscriptionRef` = `id`, period = `items.data[0].current_period_*`) | `metadata.folio_ref` | — | E6.3 |
| `customer.subscription.deleted` | `subscription.cancelled` | `metadata.folio_ref` | — | E6.3 |
| everything else | `ignored` | | | |

**Currency:** Stripe sends lower-case (`usd`); events map it to upper-case ISO, requests send lower-case.

**Pagination:** `limit` (1–100), `starting_after`; response `{ data, has_more }`. [Pagination](https://docs.stripe.com/api/pagination)

### 1.7 Our reference

| Field | Limits | Returned in (events / status reads) | Source |
|---|---|---|---|
| `client_reference_id` = `encodeReference(ref)` | ≤ 200 chars | `checkout.session.*`, `GET /v1/checkout/sessions/{id}` | E4.1, E6.1 |
| `metadata.folio_ref` on the session + `payment_intent_data.metadata` (payment) / `subscription_data.metadata` (subscription); `context` keys alongside | ≤ 50 keys, key ≤ 40, value ≤ 500 | PaymentIntent (E4.3); Subscription + `customer.subscription.*` (E5.5, E6.3); invoice `parent.subscription_details.metadata` and line-item metadata (E5.6, E6.2) | [Metadata](https://docs.stripe.com/api/metadata), E4–E6 |

### 1.8 Money and tax

| Merchant of record | Tax on top / inclusive | Charged-amount field | Minor units / limits | Source |
|---|---|---|---|---|
| **No** — the creator is the seller. Stripe Tax is a separate, paid product | None unless the creator enables Stripe Tax (then included in the totals) | One-time `amount_total`; subscription `invoice.amount_paid` — both in the **price** currency even with Adaptive Pricing | Minor units; min e.g. USD 0.50 (E4.6 `amount_too_small`). ISK/UGX use a two-decimal representation — not allowed by any rule yet | E4, E5, [Currencies](https://docs.stripe.com/currencies) |

Fees are per the creator's country and paid by the creator; Folio takes no fee.

### 1.9 Coverage lanes

| Receivers | Payers | Currencies | Note | Source |
|---|---|---|---|---|
| AU AT BE BR BG CA HR CY CZ DK EE FI FR DE GI GR HK HU IE IT JP LV LI LT LU MY MT MX NL NZ NO PL PT RO SG SK SI ES SE CH TH AE GB US (44) | `'*'` | `'*'` | "Available currencies depend on the Stripe account's country" | [stripe.com/global](https://stripe.com/global) |
| IN | `'*'` | `'*'` | "Stripe India is in preview — invite only" | [stripe.com/global](https://stripe.com/global) |

Q8 (per-country presentment currencies) remains open and is **not blocking**: the Providers-tab rule narrows what Folio offers. Proven combination: US account, payer IN, USD (E4, E5).

### 1.10 Constraints, onboarding, manual steps

**Constraints:** prices immutable and undeletable (deactivate only); a price that is its product's default can't be deactivated (avoided by design A); webhook secret returned once; endpoint `api_version` fixed at create; 16 destinations per account; delayed payment methods complete later; Checkout always creates a Customer in subscription mode; Adaptive Pricing (creator's setting) charges buyers in their local currency while our records stay in the price currency.

**Merchant acceptance policy:** Stripe's restricted-businesses list restricts practices (deceptive claims, hidden-price trials, some goods, some services in some countries), not coaching, courses, in-person services or physical goods as categories. → `audiences: ['project']`. [Restricted businesses](https://stripe.com/legal/restricted-businesses)

**Manual steps:** `subscription_plan.delete` only ("Prices stay in Stripe"). Webhook registration and removal are fully automatic.

**UI follow-up (not Stripe):** the Razorpay connect screen shows three near-identical "Plans stay in Razorpay" boxes (one per unsupported plan feature). Merge per provider later.

### 1.11 Changes outside the adapter folder — signed off 2026-12-19

| # | Change | Why | Approved change |
|---|---|---|---|
| 1 | **Store provider-set webhook secrets for project connections** (BYOP Readiness gap 1) | Stripe returns `whsec_…` once, from create. Today the store generates its own secret and `runConnectionChecks` discards `createWebhook().secret` | (a) `defineCredentials` takes an optional `providerSet` list of runtime keys; `generated` = runtime − input − providerSet. (b) `ProjectCredentialStore.buildRuntime` keeps an existing value for a `providerSet` key and never generates one. (c) `WebhookInput.secret` becomes optional. (d) `runConnectionChecks` takes `webhook.secretMissing` and returns the secret `createWebhook` gave back, **outside** the persisted `validationReport`. (e) When `secretMissing` and an endpoint with our URL exists → delete it (`removeWebhook`) and create a new one. (f) `connect` and `revalidate` merge a returned secret into the runtime and save it encrypted. Razorpay and Dodo behaviour unchanged |
| 2 | Storefront `page.tsx:94-95` `gateway as 'razorpay' \| 'dodo'` → `isProviderKey(gateway)`, else `notFound()` | Wrong type for `stripe`; typo URLs fail deep | **Done** (Step 1f) |
| 3 | Ledger note | `invoice.amount_paid` ≠ price only with Stripe Tax or discounts | No change now |
| — | Not needed | Enum, `redirect` launcher, `returnUrl`, "no providerRef until paid" already exist; HMAC verification is sync | — |

**What actually changed (build, 2026-12-20):** #1 (a–f) done as written, plus three changes found during the build, all listed here retroactively:
- `BasePaymentProvider.createWebhook`/`updateWebhook` dropped `secret` from their required-field checks; the "a secret is required" guard moved into `adapters/razorpay/provider.ts` (`doCreateWebhook`/`doUpdateWebhook`). Dodo unchanged — it already ignores `secret`. (Found in Step 0; amended into 1c.)
- `connection-checks.ts` webhook context also takes `knownRef` (the connection's stored `webhookRef`, passed only for `providerSet` providers): a URL match whose id ≠ `knownRef` is deleted and recreated — the stored secret belongs to a different endpoint. `findWithCredentials` selects `webhookRef` so `revalidate` can read it. (Amended into 1d; fix `4647090`.)
- `DisconnectDialogButton` copy is manifest-derived (`webhook.delete` supported → "…deletes the webhook from \<brand\>"; else the feature's `manual` step) and takes a `provider` prop — it was Razorpay-specific hard-coded text. (Fix `4647090`.)
- `ProjectPaymentService.updateOffering` propagates rename/toggle to every `providerPlanRefs` entry via `updateSubscriptionPlan` (`name` → `{ name }`, `isActive` → `{ active }`), for connections whose manifest supports `subscription_plan.update`; others keep their manual step. This was missing for **every** provider, not just Stripe. (Fix `5833536`.)

### 1.12 Open questions — closed 2026-12-20

| # | Question | Result |
|---|---|---|
| Q1 | Credential errors | Bad key 401 `invalid_request_error`; missing permission 403 `more_permissions_required` naming it. Expired key not run (401 per docs) |
| Q2 | Restricted key + webhooks; permission names | ✅ Closed by Step 2 acceptance: key **without Customers** works end to end |
| Q3 | Webhook endpoints | Secret only on create; hidden on list/retrieve; `api_version` immutable (400); disable/delete work; repeat delete 404 `resource_missing` |
| Q4 | One-time | ✅ `client_reference_id` + metadata on session and PaymentIntent; decline + retry → one PaymentIntent; Adaptive Pricing charged INR, records stay USD |
| Q5 | Subscription | `subscription` null until paid; one subscription after decline + success; reference on subscription and invoice; period on items / invoice lines; no `payments` on the invoice |
| Q6 | Event payloads | ✅ At `2026-11-18.endive`, every field 1.6 reads; real `checkout.session.completed` + `invoice.paid` verified on the lab |
| Q7 | Cancel | At period end → `updated` (`active`, flag true, `canceled_at` set); now → `deleted` (`canceled`); repeat → 404. Verified on the lab |
| Q8 | Per-country currencies | Still open, not blocking — carried to follow-ups (`docs/payment-backlog.md` L14) |
| Q9 | Sandbox from India | ✅ Works without activation (account country US) — the whole acceptance ran on a sandbox from India |
| Q10 / E9 | Plans | Default-price trap found; design A proven; inactive price rejected by Checkout. Verified on the lab (Folio rejects first with `OfferingNotFoundError`) |

**Lab verification (Steps 2–4, deployed lab, Stripe sandbox):** connect/revalidate/recover/disconnect of the webhook endpoint incl. `whsec_` storage in `credentialsEnc` only; fake POST → 400; real deliveries verified; one-time fixed and custom amounts (decline→retry in one session; `amount_too_small` → readable rejection); subscription create/charge/cancel-now/cancel-at-period-end; offering rename and activate/deactivate propagating to the Stripe product/price.

**Not verified on the lab:** renewal via Stripe simulation (4.4); supersede on abandoned checkout (4.5); reprocess/idempotency for order and subscription events (3.3, 4.3 — blocked by the BYOP reprocess bug, `payment-backlog.md` L14); declined-then-success inside one subscription checkout (4.2 — proven for one-time payments and in E5.8); Razorpay regression payment + reconnect (Step 1 acceptance). All carried in `docs/payment-backlog.md` L14.

---

## 2. Build steps — Stripe (project / BYOP)

You are adding Stripe to payments-lab for the **project** audience (creators connect their own Stripe account). Read this ENTIRE spec, then do **Step 0 only** and STOP.

### 2.0 Working rules (non-negotiable)

1. **The skill files are contracts:** `docs/skills/be/12.payment-adapters.md`, `3.dao.md`, `4.service.md`, `5.apis.md`, `docs/skills/fe/9.payments-ui.md`. If this spec conflicts with one, STOP and ask.
2. **Do exactly what this spec says.** No extra features, abstractions, libraries or refactors.
3. **If anything is unclear, STOP and ask.** Never guess.
4. **No automated tests.** Every step is verified manually.
5. **Only the files named in each step change.** Step 1 is the only step that touches files outside `adapters/stripe/` and the registries.
6. **No Stripe SDK.** Call the API with `fetch` from `adapters/stripe/provider.ts` only.
7. **Money is an integer in minor units.** Never floats.
8. **Secrets:** never logged, never returned from an API, never in `validationReport`, never committed, never in `.http` files (`{{$dotenv NAME}}` only).
9. **Destructive commands** need the human's go-ahead in this conversation; otherwise STOP and paste the warning. Never against Neon.
10. **Database checks are read-only `SELECT`s.**
11. **A feature flips to `supported: true` only in the step that implements it.**
12. At every STOP: run `npm run lint`, `npx tsc --noEmit`, `npm run build`; report files changed, commands run, and anything that didn't match this spec. Commit `stripe step N: <summary>`.

**Where acceptance runs:** the deployed lab. Webhooks reach the deployed URL, never localhost. The human uses a Stripe **sandbox** limited key with exactly the permissions in 1.1 (**without Customers**).

### Step 0 — Read and report (no code)

Read the skill files above, section 1 of this spec, `docs/stripe/RESULTS.md`, the Razorpay and Dodo adapter folders, `core/contracts/*`, `core/base-provider.ts`, `core/connection-checks.ts`, both registries, `project-credential-store.ts`, `project-payment-connection-service.ts`, `payment-webhook-service.ts`, and the storefront `page.tsx`. Report:
1. The exact signatures of `defineCredentials`, `WebhookInput`, `runConnectionChecks` (input and return), and where `createWebhook` / `removeWebhook` are called.
2. Every reader of `runtime.webhookSecret` and of `credentialModule.generated`.
3. Whether `removeWebhook` treats a provider 404 as "removed".
4. Any conflict between this spec and the skill files.

**STOP.**

### Step 1 — Approved changes outside the adapter (1.11 #1, #2)

**1a. `core/contracts/credentials.ts`** — `defineCredentials` accepts optional `providerSet: readonly (keyof z.infer<R>)[]` (default `[]`), exposes it on the module, and computes `generated` = runtime keys − input keys − `providerSet`. Comment: `// runtime keys the provider sets (e.g. a webhook secret returned by createWebhook) — never generated, never asked from a human`.

**1b. `ProjectCredentialStore.buildRuntime`** — for each `providerSet` key: keep the existing decrypted value if there is one; otherwise leave it out. Never generate it. Generated keys behave as today.

**1c. `core/contracts/provider.ts`** — `WebhookInput.secret` becomes optional (`secret?: string`). Razorpay always passes it (its secret is generated); fix call sites that used `!` only where the compiler requires it.
- **`core/base-provider.ts`** (found in Step 0): `createWebhook` / `updateWebhook` validate `url` and at least one event only — drop `secret` from that check and its message.
- **`adapters/razorpay/provider.ts`**: at the top of its webhook create/update methods, `if (!input.secret) throw new PaymentValidationError(...)` — Razorpay is the provider that needs our secret, so the guard moves there. Dodo already ignores `secret`; no change.

**1d. `core/connection-checks.ts`** — the webhook context gets `secretMissing?: boolean`. In the webhook step, after the exact-URL match:
- `secretMissing` and a match exists → `removeWebhook(adapter, match.id, …)`, then create (fall through to the create branch).
- **Amended 2026-12-20 (found in Step 2 acceptance):** the same applies when the provider sets the secret and the matched endpoint's id ≠ the connection's stored `webhookRef` — the stored secret belongs to a different endpoint. The service passes `knownRef` (the stored `webhookRef`) only for providers with `webhookSecret` in `providerSet`; Razorpay is unaffected.
- On create, if the provider returned `secret`, return it as `providerSecret` on the function's result, **not** inside the report that gets persisted.
Nothing else in the checks changes.

**1e. `ProjectPaymentConnectionService`** — `connect` and `revalidate`:
- `secretMissing` = the provider's credential module has `webhookSecret` in `providerSet` **and** `runtime.webhookSecret` is empty.
- Pass `secret: runtime.webhookSecret` (may be undefined) and `secretMissing` to `runConnectionChecks`.
- If `providerSecret` came back: `runtime = credentialModule.runtime.parse({ ...runtime, webhookSecret: providerSecret })`, then encrypt — `connect` saves it in the same upsert; `revalidate` adds `credentialsEnc` to its update.

**1f. Storefront `page.tsx`** — replace the `gateway as 'razorpay' | 'dodo'` casts with `if (!isProviderKey(gateway)) notFound();`.

**Acceptance (deployed lab, Razorpay regression):** revalidate an existing Razorpay connection → checks pass, webhook updated (not recreated), events still verify (make a test payment → order `paid`). Disconnect + connect again → same. `/byop/projects/<id>/nonsense/storefront` → 404. `npm run build` passes.

**STOP.**

### Step 2 — Register Stripe: credentials, webhooks, events

Files: `adapters/stripe/{manifest.ts, credentials.ts, onboarding.md, client.ts, provider.ts, events.ts}`, `core/registry.server.ts`, `core/registry.client.ts`. Copy `http/providers/stripe/` into the repo if it isn't there.

- `manifest.ts`, `credentials.ts`, `onboarding.md`: from the reviewed drafts. In `manifest.ts` set every feature `false` except `credentials.verify`, `webhook.verify`, `webhook.read`, `webhook.write`, `webhook.disable`, `webhook.delete`. `credentials.ts` has `providerSet: ['webhookSecret']`.
- `client.ts`: `STRIPE_CLIENT: CheckoutLauncher` — `kind: 'redirect'`, `confirmationSchema: z.object({})`, `launch` = `window.location.assign(instruction.url)` for `redirect`, else `handlers.onFailure('Unsupported checkout')` (same as Dodo's).
- `provider.ts`: `class StripeProvider extends BasePaymentProvider`.
  - Constructor: `STRIPE_CREDENTIALS.runtime.parse(credentials)`; keep `environment`.
  - `const API = 'https://api.stripe.com'`, `const STRIPE_VERSION = '2026-11-18.endive'`.
  - `form(params)`: flattens nested objects/arrays to Stripe's bracket keys (`a[b][c]`, `a[0][b]`, `enabled_events[0]`) into a `URLSearchParams`; skips `undefined`; booleans → `'true'`/`'false'`. **All bodies go through it** (1.4).
  - One private `request<T>(method, path, body?, idempotencyKey?)`: headers `Authorization: Bearer <secretKey>`, `Stripe-Version`, `Content-Type: application/x-www-form-urlencoded` when there's a body, `Idempotency-Key` when given. Non-2xx → throw `{ statusCode, code: body.error?.code, error: { description: body.error?.message ?? 'HTTP <status>' } }` (the shape `BasePaymentProvider` maps).
  - `doVerifyCredentials`: prefix `rk_test_`/`sk_test_` must match `environment === 'test'` (and `_live_` for live) else `wrong_mode`; then `GET /v1/webhook_endpoints?limit=1`; 200 → valid; 401/403/other 4xx → `invalid_credentials` with Stripe's message; 5xx/network → throw.
  - `verifyWebhookSignature(rawBody, headers)`: no `webhookSecret` → `false`. Parse `headers['stripe-signature']` into `t` and all `v1` values; missing → `false`; `|now − t| > 300` → `false`; expected = hex HMAC-SHA256 (key = `webhookSecret` as UTF-8) of `` `${t}.${rawBody}` ``; `true` if any `v1` matches with `timingSafeEqual` (equal lengths only).
  - `doListWebhooks`: `GET /v1/webhook_endpoints?limit=100`, follow `starting_after=<last id>` while `has_more`; map `{ id, url, active: status === 'enabled', events: enabled_events }`.
  - `doCreateWebhook(input)`: `POST /v1/webhook_endpoints` `{ url, enabled_events: input.events, api_version: STRIPE_VERSION, description: 'Folio payments' }` → mapped endpoint + `secret`.
  - `doUpdateWebhook(id, input)`: `POST /v1/webhook_endpoints/{id}` `{ url, enabled_events, disabled: !input.active }`; ignore `input.secret`.
  - `doDeleteWebhook(id)`: `DELETE /v1/webhook_endpoints/{id}`; a 404 with `code === 'resource_missing'` → return normally.
- `events.ts`: `toNormalizedEvent` exactly per the 1.6 event table. `providerEventId` = body `id` (missing → `PaymentValidationError`); `occurredAt` = `created` (unix s); reference = `decodeReference(...)` from the field 1.6 names for that object; amounts `{ amountMinor, currency: currency.toUpperCase() }`; periods from unix seconds.
- Registries: one line each.

**Acceptance (deployed lab):**
1. Set `credentials.verify` to `false` → `npm run build` fails with a readable Zod message; restore.
2. Human: enable Stripe in the project Providers tab with receivers including the lab project's country (Stripe has an `IN` lane), payers `*`, currencies `USD`.
3. Connect Stripe on a lab project with a sandbox key **without Customers**. Checklist passes; webhook block shows a `we_…` ref, active. Stripe dashboard → Workbench → Webhooks shows one endpoint at `/api/webhooks/project/<projectId>/stripe`, API version `2026-11-18.endive`, the seven events.
4. Revalidate → the same `we_…` (updated, not recreated).
5. `curl -X POST https://payments-lab-blue.vercel.app/api/webhooks/project/<projectId>/stripe -d '{}'` → **400**, no row in `project_provider_events`.
6. A real delivery verifies: pay any amount through a hand-made test session, or resend an event from Workbench → a row in `project_provider_events`, processed (`ignored` / `no matching …` is fine).
7. Recovery (1.11 #1e): disconnect; in Stripe create an endpoint by hand at the same URL; connect again → the hand-made endpoint is replaced by a new `we_…`, and a delivered event verifies.
8. Disconnect → the endpoint is gone from Stripe.

**STOP.**

### Step 3 — One-time payments

Files: `adapters/stripe/provider.ts`, `adapters/stripe/manifest.ts`.

- `doCreateOneTimeCheckout(input)`: `POST /v1/checkout/sessions` with idempotency key `folio:<encodeReference(input.reference)>:checkout` and body `{ mode: 'payment', line_items: [{ quantity: 1, price_data: { currency: lower(currency), unit_amount: amountMinor, product_data: { name: input.description } } }], client_reference_id: ref, metadata: { folio_ref: ref, ...context }, payment_intent_data: { metadata: { folio_ref: ref } }, customer_email: input.buyer?.email, success_url: input.returnUrl, cancel_url: input.returnUrl }` → `{ providerRef: session.id, instruction: { kind: 'redirect', url: session.url } }`. 400 `amount_too_small` surfaces as `PaymentRequestRejectedError` via the base class.
- `doGetPaymentStatus(sessionId)`: `GET /v1/checkout/sessions/{id}`; `payment_status === 'paid'` → `paid` (+ `paymentId: payment_intent`); `status === 'expired'` → `failed`; else `pending`.
- Manifest: flip `checkout.one_time`, `checkout.custom_amount`, `payment.read`.

**Acceptance (deployed lab):**
1. Storefront `/byop/projects/<id>/stripe/storefront` → a fixed-price offering → Stripe → `4000 0000 0000 0002` (declined), then `4242 4242 4242 4242` on the same page → back on the return page showing **paid**.
2. `project_orders` row `paid`; exactly one `project_payments` row, amount = the order amount (USD even if Stripe showed INR).
3. Events page: `checkout.session.completed` processed. Reprocess → still one payment row.
4. A custom-amount offering with an amount below USD 0.50 → a readable rejection; a valid custom amount → paid.

**STOP.**

### Step 4 — Subscriptions

Files: `adapters/stripe/provider.ts`, `adapters/stripe/manifest.ts`.

- `doCreateSubscriptionPlan(input)` (**design A**): `POST /v1/products { name, metadata: { folio_kind: 'subscription_plan' } }`, then `POST /v1/prices { product, currency: lower, unit_amount, recurring: { interval: monthly → 'month' | yearly → 'year' }, metadata: { folio_kind: 'subscription_plan' } }` → `{ providerRef: price.id }`. Never use `product_data` (1.3). Idempotency key per call: `folio:plan:<one random uuid per invocation>:product` / `:price`.
- `doUpdateSubscriptionPlan(ref, { name, active })`: `name` → `GET /v1/prices/{ref}` then `POST /v1/products/{product} { name }`; `active` defined → `POST /v1/prices/{ref} { active }`.
- `doCreateSubscription(input)`: `POST /v1/checkout/sessions` `{ mode: 'subscription', line_items: [{ price: input.planRef, quantity: 1 }], client_reference_id: ref, metadata: { folio_ref: ref, ...context }, subscription_data: { metadata: { folio_ref: ref } }, customer_email, success_url: returnUrl, cancel_url: returnUrl }` → `{ instruction: { kind: 'redirect', url } }` with **no** `providerRef`. Ignore `totalCycles` (comment: Checkout has no parameter for it).
- `doGetSubscriptionStatus(id)`: `GET /v1/subscriptions/{id}`; status per 1.5; period from `items.data[0].current_period_start/end`; `cancelAtPeriodEnd` from `cancel_at_period_end`.
- `doCancelSubscription(id, { atPeriodEnd })`: `atPeriodEnd` → `POST /v1/subscriptions/{id} { cancel_at_period_end: true }`; else `DELETE /v1/subscriptions/{id}`, where 404 `resource_missing` → return normally.
- Manifest: flip `subscription_plan.create`, `.update`, `.disable`, `subscription.create`, `.read`, `.cancel`, `.cancel_at_period_end`.

**Acceptance (deployed lab):**
1. Create a recurring USD offering price → its `providerPlanRefs` has a `price_…` for the Stripe connection; in Stripe the product's **Default price is empty**.
2. Subscribe → declined card, then `4242…` in the same checkout → `project_subscriptions` `active`, `providerSubscriptionId` `sub_…`, `currentPeriodEnd` set, one `subscription_initial` row (from `invoice.paid`, providerPaymentId `in_…`).
3. Reprocess the `invoice.paid` event → "payment already recorded".
4. Renewal: Stripe → Subscriptions → the subscription → **Run simulation** → advance one month → a second `invoice.paid` → one `subscription_renewal` row, period moved.
5. Abandon a checkout, start again → the old row `canceled` "Superseded by a new checkout".
6. Cancel at period end → still `active`, flag set; the `customer.subscription.updated` event lands without changing status. Then cancel now → `canceled`; `customer.subscription.deleted` lands as "already canceled". Cancel again from the UI (if reachable) → no error.
7. Deactivate the offering price → the Stripe price shows inactive; a new checkout for it is rejected.

**STOP.**

### Step 5 — Close-out

Update 1.11 with what actually changed, record the Customers result from Step 2, list follow-ups (refunds, discounts, Q8, the Razorpay manual-step boxes), and mark the open questions closed.

**STOP.**