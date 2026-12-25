# Refund awareness + Discounts — Implementation Spec (lab close-out, Phase 2)

**Audiences:** platform **and** project (BYOP) · **Providers:** Razorpay, Dodo, Stripe · **Researched:** 2026-12-20 (pass 1 + experiments) · **Status:** Section 1 complete — every experiment run on the lab/sandboxes, D1–D3 signed off. All steps built and accepted; Step T run (§3); closed out (§4).

**Scope decided (2026-12-20):**
- **Refunds v1 = awareness only.** Folio never calls a refund API. Refunds are issued in the provider dashboard (Arkimidi for platform, the creator for BYOP); Folio ingests the refund webhook, writes the ledger, and revokes access for a fully refunded one-time purchase. `refund.create` stays `false` in every manifest, with a manual step.
- **Discounts on both audiences** (backlog L7): Folio owns the discount code; each provider applies it natively where it can.

---

## 0. Account and secrets (human)

| # | Step | Where | Result |
|---|---|---|---|
| 1 | Nothing new for refunds — refunds are triggered from each provider's **test** dashboard | Razorpay → Transactions → Payments → Refund · Dodo → Transactions → Payments → Refund · Stripe → Payments → ⋯ → Refund | — |
| 2 | Stripe experiments only: a separate **sandbox** limited key with the 1.1 permissions **plus** Coupons Write | Stripe → Developers → API keys | `STRIPE_EXPERIMENT_KEY` in local `.env` only. The creator key (`STRIPE_RESTRICTED_KEY`) is **not** widened until D2 is signed off |
| 3 | Dodo experiments: the existing test key + one test one-time product and one test subscription product | Dodo test dashboard | `DODO_API_KEY`, `DODO_TEST_ONE_TIME_PRODUCT_ID`, `DODO_TEST_SUB_PRODUCT_ID` in `.env` |

---

## 1. Research

### 1.1 Refunds — what each provider does

| | Razorpay | Dodo | Stripe |
|---|---|---|---|
| Refund refers to | a captured payment (`pay_…`); full or partial, several partials up to the captured amount | a payment (`payment_id`) | a PaymentIntent / charge; several partials up to the charge amount |
| Paid from | merchant balance | Dodo (MoR) — reverses the tax it collected | available Stripe balance; held **pending** if the balance can't cover it |
| Events | `refund.created`, `refund.processed`, `refund.failed`, `refund.speed_changed` | `refund.succeeded`, `refund.failed` | `refund.created`, `refund.updated`, `refund.failed` (for all refunds since `2024-10-28.acacia`; `charge.refunded` is the older event) |
| Event we treat as "money returned" | `refund.processed` | `refund.succeeded` | `refund.created` / `refund.updated` with `status = succeeded` |
| Links back to the payment by | `payload.refund.entity.payment_id` (+ `payload.payment.entity`, incl. `amount_refunded`, `refund_status`) | refund `payment_id` (verify — E-D1) | refund `payment_intent` and `charge` |
| Auto-refunds | Yes — fired for uncaptured payments; identify via `payload.payment.entity.captured = false` | ? | n/a |
| Sources | razorpay.com/docs/webhooks/refunds, /docs/api/refunds | docs.dodopayments.com webhook-events-guide, /api-reference/refunds | docs.stripe.com/refunds, changelog 2024-10-28 refund-webhook-update |

**The one matching problem — Stripe subscription charges.** We record a Stripe subscription charge by **invoice id** (`in_…`, E6.2: `invoice.paid` has no payment id), but a refund names the **PaymentIntent**. A one-time payment is fine (we store `pi_…`). For subscriptions, D3 decides how to bridge it.

### 1.2 Discounts — what each provider does

| | Razorpay | Dodo | Stripe |
|---|---|---|---|
| Create by API | ❌ Offers are created **only in the Dashboard**, can't be edited (disable + recreate) | ✅ `POST /discounts` (`type` percentage/flat, `amount`, `code` ≤ 16 chars, `subscription_cycles`, `usage_limit`, `expires_at`, `restricted_to` products, `customer_eligibility`) | ✅ `POST /v1/coupons` (`percent_off` or `amount_off`+`currency`, `duration` once/repeating/forever, `duration_in_months`, `max_redemptions`, `redeem_by`) |
| Apply at checkout | `offer_id` on an Order (dashboard offer) | Checkout session `discount_codes: [code]` (stacked up to 20); `feature_flags.allow_discount_code=false` hides Dodo's own field | Session `discounts[0][coupon]` — **one** per session; or `allow_promotion_codes` |
| Recurring | Subscription offer link exists, but only for dashboard-created offers | `subscription_cycles` (empty = forever) | `duration=repeating` + `duration_in_months`, or `forever` |
| Delete / disable | Dashboard only | `DELETE /discounts/{id}` / update | `DELETE /v1/coupons/{id}` (existing redemptions keep it) |
| **Folio's approach** | One-time: Folio reduces the order amount itself (no provider object). Recurring: **unsupported** (manual step) | Provider-native: Folio creates a Dodo discount with the same code per platform/connection, passes the code | Provider-native: Folio creates a coupon per discount per connection, passes the coupon id |
| Sources | razorpay.com/docs/payments/offers/create | docs.dodopayments.com/features/discount-codes, /api-reference/discounts/create-discount, changelog v1.99.0 | docs.stripe.com/payments/checkout/discounts |

**Feature verdicts (manifests after the build):**

| Feature | Razorpay | Dodo | Stripe |
|---|---|---|---|
| `refund.create` / `refund.read` | false (manual: "Refund from the Razorpay dashboard") | false (manual) | false (manual) |
| `discount.create` | false (manual: offers are dashboard-only) | true | true |
| `discount.apply` | false → Folio's own reduction for one-time; recurring blocked | true | true |

### 1.3 Proposed design — refunds (awareness)

1. **New normalized event `payment.refunded`** `{ providerPaymentRef, refundRef, amountMinor, currency, occurredAt }`. Emitted only on the success events in 1.1. `refund.failed` / `refund.created` (Razorpay) → `ignored`.
2. **Ledger:** a new `*_payments.kind = 'refund'` row per refund: amount **negative**, in the **original row's currency**, `providerPaymentId` = refund id (dedupes retries, Stripe's created+updated pair, and reprocess), `refundOfPaymentId` → the original payment row, same `projectOrderId` / `projectSubscriptionId`. Sums stay correct with a plain `SUM(amount)`. Amount rule (**corrected 2026-12-20 after R1 acceptance**): for a provider with `manifest.facts.merchantOfRecord` (Dodo) the refund is **always derived from the original row**, because the provider refunds the tax-inclusive charge while our row is net of tax — full → −original amount; partial → −round(original × refund ÷ charged total incl. tax, both in the refund currency). For non-MoR providers (Razorpay, Stripe) the row holds exactly what the buyer paid → −event amount (same currency). Seen on the lab: a $118 (incl. $18 UK tax) Dodo refund against a $100 row was recorded as −11800 by the first rule. The adapter's normalized event carries `{ refundAmountMinor, refundCurrency, chargedTotalMinor?, isFull? }` so the service can apply this without provider knowledge.
3. **Order status:** add `refunded` (full refund only). Partial refund → stays `paid`; the UI shows "Refunded ₹x of ₹y" from the ledger.
4. **Access:** `hasAccess` excludes orders in `refunded`. Subscriptions: a refund never changes subscription status (cancel is separate).
5. **Unmatched refund** (payment not found): store the event with note `refund for unknown payment <ref>`, no error — e.g. a refund on a payment made outside Folio.
6. **Webhook subscriptions:** add the 1.1 refund events to each manifest's event list. BYOP (Razorpay, Stripe) pick them up on Revalidate (endpoint update). **Platform** Razorpay and Dodo webhooks are edited by hand in their dashboards (human step).
7. UI: order/payment rows show refunded state; the manifest's manual step says where to refund.

### 1.4 Proposed design — discounts (L7)

1. **Data model — follows `12.payment-adapters.md` → Data Model (amended 2026-12-20 after Step 0):** `PlatformDiscount` / `ProjectDiscount` (+ `projectId`): `code` (citext, ≤ 16, unique platform-wide / per project), `name`, `type` (`percentage` | `fixed_amount`), `value` (percent 1–100, or minor units), `currencyCode?` (required for `fixed_amount`), `duration` (`once` | `repeating` | `forever`), `durationCycles?` (repeating only), `maxRedemptions?`, `maxRedemptionsPerCustomer?`, `startsAt`, `endsAt?`, `isActive`, `providerDiscountRefs` jsonb. `PlatformDiscountPrice` / `ProjectDiscountPrice`: `discountId` + the price it applies to (platform: exactly one of plan price / offering price). **No rows = every price.** Orders and subscriptions get `discountId?` + `discountAmount` (minor units). Redemptions are computed (paid orders + activated subscriptions with that `discountId`; per customer by `projectUserId` / `platformUserId`). A one-time purchase uses the discount once regardless of `duration`; `duration` governs recurring charges.
2. **Checkout flow:** buyer types a code in Folio's checkout → Folio validates (active, not expired, under the limit, applies to this kind, provider supports it) → computes the discounted amount → calls the adapter with `discount: { ref, code, percentOff, cycles }`.
   - Stripe: coupon created lazily on first use per connection (`percent_off` or `amount_off`+`currency`; `duration` = ours; `repeating` → `duration_in_months = durationCycles` for monthly prices, `× 12` for yearly) → `discounts[0][coupon]`.
   - Dodo: discount created lazily on first use, same `code`, `subscription_cycles` (= `durationCycles` for repeating, 1 for once, omitted for forever); percentage → `type: percentage, amount: percentOff × 100` (**basis points**); fixed → `type: flat, currency_options: [{ currency, is_default: true, max_amount_possible: amountOffMinor }]`. Checkout: `discount_codes: [code]`, `feature_flags.allow_discount_code: false`. Unknown code at session create → 404, surfaced as "this code is no longer valid".
   - Stripe fixed: coupon `amount_off` + `currency`.
   - Razorpay one-time: order amount = discounted amount (no provider object). Razorpay recurring: the code field says "Discounts aren't available for this plan".
3. **Ledger:** the payment row records the **amount the provider charged** (from the event), not the list price — this also closes L13's "ledger-amount gap" for orders.
4. **Disable/expire** a discount → Folio stops accepting the code at **its own** checkout. Provider objects are **not deleted**: deleting a Stripe coupon makes any still-open session (24 h) silently revert to full price (E-S5). Stripe coupons and Dodo discounts left in place are harmless because only Folio passes them. Existing subscriptions keep their discount for the remaining cycles (Dodo E-P3: confirmed after delete; Stripe: coupon stays). `discount.delete` is therefore not a feature.
5. **Contracts:** `CreateOneTimeCheckoutInput` and `CreateSubscriptionInput` gain optional `discount`; one new adapter method `doCreateDiscount(input) → { providerRef }` behind `discount.create` (no delete — see 4).
6. **UI:** admin (platform) and creator (BYOP) "Discounts" screens — list, create, disable; a code field on checkout when the chosen provider supports it for that kind.

### 1.5 Decisions needed before section 2

| # | Decision | Recommendation |
|---|---|---|
| D1 | Discount types in v1 | ✅ **Signed off 2026-12-20: percentage + fixed amount.** A fixed discount carries one `amountOffMinor` + `currency` and applies only to prices in that currency (BYOP: always the project currency; platform: one code per currency if needed — no per-market discount price table). Folio rejects a fixed discount that would take the price below the provider minimum. Dodo flat semantics → E-P4 |
| D2 | Creator Stripe key permissions | ✅ **Signed off 2026-12-20 — principle: provider setup is one-time.** Whatever the provider can do that Folio supports (now or on the roadmap) must work without the creator touching their key again. Permission set becomes the 1.1 list **+ Coupons Write + Refunds Write** (Refunds for the later Refund button, so no second key change). Connect checks verify every permission in the set (E-S7); a missing one is a readable failing check naming it. Razorpay and Dodo keys are unscoped — nothing to change |
| D3 | Stripe subscription refunds — matching `pi_` to our `in_` row | **(a), confirmed by E-S3/E-S4:** the refund payload has no invoice link, and the creator key can read `GET /v1/invoice_payments?invoice=…`. On `invoice.paid`, the Stripe adapter resolves the invoice's PaymentIntent and the service stores it on the payment row (new nullable `providerChargeRef`); refunds match on `providerPaymentId` **or** `providerChargeRef`. Existing rows: backfill not needed for the lab |

### 1.6 Open questions → experiments

Refund payloads are captured the cheapest way: the lab stores every subscribed event's raw body. **Step R0** (build steps) subscribes the refund events and maps them to `ignored`; the human then refunds a test payment from each dashboard and Claude reads the stored payloads with read-only SQL.

| # | Question | How | Result (pass 2) |
|---|---|---|---|
| E-R1 | Razorpay `refund.processed` payload | R0 + platform webhook edited (10 events) + two dashboard refunds, 2026-12-20 | ✅ One `refund.processed` per refund, ~seconds after it's issued (dashboard asks "Are you sure?" first). `payload.refund.entity`: `id` `rfnd_…`, `amount` (minor, refunded part only), `currency` `INR`, `payment_id`, `status: processed`. `payload.payment.entity`: `amount`, `amount_refunded` (cumulative), `refund_status` `partial`/`full`, `status` `captured` → `refunded` on full, and our `notes.folio_ref`. ₹20 of ₹50 → `partial`; ₹50 of ₹50 → `full`. Ledger currency = event currency (INR) → refund row = −`refund.amount` |
| E-D1 | Dodo `refund.succeeded` payload | R0 + platform webhook edited (10 events) + dashboard refund of `pay_0NuU9BbcQw9wgnhgkg0Qj`, 2026-12-20 | ✅ `data`: `refund_id` `ref_…`, `payment_id`, `amount` 45345 + `currency` **INR (what the buyer paid)**, `is_partial`, `status: succeeded`, `metadata: {}`. **The dashboard offered only a full refund** for this payment ("can only be refunded in full"). ⚠ Our Dodo ledger row is in **settlement currency net of tax** (USD 400) — so the refund row must be derived from the original row: full → −original amount; partial → −round(original × refund.amount ÷ payment `total_amount`) |
| E-S1 | Stripe `refund.created` vs `refund.updated` on card refunds | R0 + refund a BYOP one-time payment | ✅ 2026-12-20 (lab): **both** arrive ~0.5 s apart for every dashboard card refund, both already `status: succeeded`, same refund `id`. `data.object` = refund: `id` `re_…`, `amount`, `currency` (lower), `payment_intent`, `charge`, `metadata: {}`. → map both to `payment.refunded` when `status=succeeded`; the refund id dedupes |
| E-S2 | Stripe partial refund: amounts on the refund vs the charge | R0 + partial refund of a second payment | ✅ ₹50 of ₹1,000 → refund `amount: 5000`; the refund carries only its own amount |
| E-S3 | Stripe subscription charge refund: does anything in the refund payload link to the invoice or subscription? | R0 + refund a subscription charge | ✅ **No.** Only `payment_intent`, `charge`, `customer`; `metadata` empty → **D3 must be option (a)** |
| E-S4 | `GET /v1/invoice_payments?invoice=<in_>` returns the PaymentIntent with the current key (Invoices Read) | `http/providers/stripe/refund-matching.http` | ✅ 200 with the creator key: `data[0].payment.payment_intent = pi_…`, `status: paid`, `amount_paid` |
| E-S5 | Coupon create (percent, once/repeating/forever) + one-time and subscription sessions with `discounts[0][coupon]`: amounts on session, invoice, `invoice.paid`, renewal | `http/providers/stripe/discounts.http` | ✅ 2026-12-20 with the creator key (+ Coupons Write). One-time session ₹500 → ₹400 (`total_details.amount_discount`). Subscription with 20% × 3 months: checkout shows "₹80 per month until coupon expires"; first `invoice.paid` `amount_paid: 8000`, `subtotal: 10000`, `total_discount_amounts[0].amount: 2000`; **renewal** (`billing_reason: subscription_cycle`, via simulation) also `amount_paid: 8000` → the existing ledger (records `amount_paid`) needs no change. Two discounts in one session → 400 "maximum 1". **Deleting a coupon breaks open sessions:** after E-S5.6 deleted the coupon, the still-open E-S5.3 checkout showed "This discount is no longer available" and reverted to the full ₹500 — and was still payable. Re-creating a session with a deleted coupon → 400 `resource_missing` |
| E-S6 | Missing Coupons permission → 403 `more_permissions_required` (to word the key check) | same file, with the creator key | ✅ 403 `more_permissions_required`, message names "Coupons Write ('coupon_write')" |
| E-P1 | Dodo `POST /discounts`: `amount` semantics, `code` rules, `subscription_cycles` | `http/providers/dodo/discounts.http` | ✅ **`amount` is basis points** (2000 → 20%: ₹480.34 − ₹96.06; 20 → 0.2%). Response echoes `amount` unchanged. Codes are **upper-cased** by Dodo; a 17-char code was accepted (docs say ≤ 16 — Folio keeps ≤ 16 anyway). `subscription_cycles` accepted |
| E-P2 | Dodo session with `discount_codes`: charged amount, `discounts` on events, renewal price | same file + paid in the test checkout | ✅ One-time: `payment.succeeded` has `discounts[]` (code, `amount` bps, `times_used`, `discount_id`); `settlement_amount − settlement_tax` = 400 USD cents = $5 − 20% → **the existing ledger rule already records the discounted amount**. Discount applied before GST. Subscription: `subscription.active`/`renewed` carry `discount_id` + `discounts[].cycles_remaining` (3 → **2** after the first charge); `recurring_pre_tax_amount` = discounted price. Invalid code at session create → **404** `NOT_FOUND` "Discount code '…' doesn't exist" |
| E-P3 | Dodo `DELETE /discounts/{id}` and behaviour for an existing subscription | same file | ✅ 204; the live subscription keeps its discount (`cycles_remaining: 2`). Payment objects carry `discount_id` |
| E-P4 | Dodo `type: flat`: unit of `amount` (minor units of which currency?) when the product is priced in USD and the buyer pays in INR (Adaptive Currency) | `http/providers/dodo/discounts.http` | ✅ 2026-12-20. `type: flat` **requires** `currency_options: [{ currency, is_default, max_amount_possible }]` — without it 422 `DISCOUNT_CURRENCY_OPTION_INVALID`. `max_amount_possible` is minor units of that currency. With `[{USD, is_default: true, 100}]`: the INR checkout took ₹96.06 at $5 and ₹96.08 at $10 (= $1.00 converted — **fixed, not proportional**); `payment.succeeded` `discounts[0]` = `{type: flat, amount: 100}`; settlement $10.62 − $1.62 tax = **$9.00** = $10 − $1 → existing ledger rule records it correctly. (The first E-P4 run had created a 10% percentage code by mistake) |
| E-S7 | Permission probe without side effects | `http/providers/stripe/permission-probes.http` | ✅ **Works when the probe targets an object that exists** (Stripe checks existence before permissions: an unknown `payment_intent` → 404 regardless). Coupons: `POST /v1/coupons percent_off=0&duration=once` → 403 `coupon_write` missing / 400 validation when present. Charges and Refunds: `POST /v1/refunds payment_intent=<an already fully refunded pi>` → 403 `charge_write` missing / 400 `charge_already_refunded` when present. Nothing is created either way. Dashboard names: **"Coupons"** and **"Charges and Refunds"** (there is no separate "Refunds" permission). For the connect check, Folio needs a fully refunded PaymentIntent on the *creator's* account — not available on a fresh account → use the Coupons probe only for the connect check, and check Charges and Refunds when refunds are first used |

### 1.7 Changes outside adapter folders (need sign-off with D1–D3)

- Prisma: discount tables (both audiences), `discountId`/`discountAmount` on orders + subscriptions, `refund` payment kind + `refundOfPaymentId` + `providerChargeRef` (D3), `refunded` order status. Production SQL for Neon (human).
- Contracts: `payment.refunded` normalized event; `discount` on checkout inputs; `doCreateDiscount` (no delete).
- Services: refund ingestion (both audiences), discount validation + redemption, `hasAccess` change, ledger records event amount for orders.
- UI: Discounts screens (admin + creator), code field at checkout, refunded state on rows.


---

## 2. Build steps — refund awareness + discounts (platform and BYOP)

You are adding refund awareness and discounts to payments-lab for **both audiences** on Razorpay, Dodo and Stripe. Read this ENTIRE spec, then do **Step 0 only** and STOP.

### 2.0 Working rules (non-negotiable)

1. **The skill files are contracts:** `docs/skills/be/12.payment-adapters.md`, `3.dao.md`, `4.service.md`, `5.apis.md`, `docs/skills/fe/9.payments-ui.md`. If this spec conflicts with one, STOP and ask.
2. **Do exactly what this spec says.** No extra features, abstractions, libraries or refactors. Platform and BYOP get the **same shape**; where a service exists per audience, change both the same way.
3. **If anything is unclear, STOP and ask.** Never guess.
4. **No automated tests.** Every step is verified manually on the deployed lab.
5. **Money is an integer in minor units.** Never floats. Percent maths: `Math.round(amount × percentOff / 100)`.
6. **Secrets** never logged, returned, committed or put in `.http` files.
7. **Destructive commands** (`--accept-data-loss`, `--force`, resets) need the human's go-ahead in this conversation. Never against Neon. Schema changes ship as a migration **plus** a production SQL file the human runs on Neon.
8. **Database checks are read-only `SELECT`s.**
9. **A feature flips to `supported: true` only in the step that implements it.** `refund.create` / `refund.read` stay `false` everywhere, with a manual step.
10. **Never delete a provider discount object** (1.4.4).
11. At every STOP: `npm run lint`, `npx tsc --noEmit`, `npm run build`; report files changed, commands run, anything that didn't match this spec. Commit `phase 2 step N: <summary>`.

### Step 0 — Read and report (no code)

Read section 1 of this spec, `docs/phase2/RESULTS.md`, the three adapters (`manifest.ts`, `events.ts`, `provider.ts`), `core/contracts/*`, `payment-webhook-service.ts` (both ingest paths and `applyEvent`), `platform-payment-service.ts`, `project-payment-service.ts`, the order / subscription / payment DAOs, the Prisma payment schemas, `hasAccess`, the storefront and checkout UI, and the Stripe `onboarding.md` + connection checks. Report:
1. Where each provider's payment-success event writes the ledger row today (file:line), and which field becomes `providerPaymentId`.
2. The current order / subscription / payment Prisma enums and columns you'll extend, and every reader of order status that `refunded` could affect (`hasAccess`, lists, return page).
3. How checkout inputs reach each adapter today (one-time and subscription), and where a `discount` would be threaded through.
4. Where the Stripe `invoice.paid` → `subscription.charged` path records `in_…`, and where the PaymentIntent lookup (D3) fits.
5. Any conflict with the skill files.
**STOP.**

### Step R1 — Refund awareness (both audiences, all three providers)

**Schema (+ production SQL):**
- Payment kind enum: add `refund`. Payments: `refundOfPaymentId String?` (FK → same table, same audience), `providerChargeRef String?` (index). Order status enum: add `refunded`.

**Contracts:**
- `NormalizedEventType` gains `payment.refunded` with `{ providerPaymentRef, refundRef, refundAmountMinor, refundCurrency, isFull?: boolean, chargedTotalMinor?: number }`.

**Adapters (`events.ts` only, plus Stripe `provider.ts` for D3):**
- Razorpay: `refund.processed` → `payment.refunded` (`providerPaymentRef` = `payload.refund.entity.payment_id`, `refundRef` = refund `id`, amount/currency from the refund, `isFull` = payment `refund_status === 'full'`). `refund.failed` → `ignored`.
- Dodo: `refund.succeeded` → `payment.refunded` (`payment_id`, `refund_id`, `amount`, `currency`, `isFull` = `!is_partial`). `refund.failed` → `ignored`. `chargedTotalMinor` is not in the payload — the service reads it from the stored original payment event if needed (see below).
- Stripe: `refund.created` **and** `refund.updated` with `status === 'succeeded'` → `payment.refunded` (`providerPaymentRef` = `payment_intent`, `refundRef` = `id`); other statuses / `refund.failed` → `ignored`.
- Stripe D3 (amended after Step 0 — normalizers stay sync): `BasePaymentProvider.resolveChargeRef(paymentRef): Promise<string | null>` returns `null` by default (no feature — it's an internal hook, not a capability). Stripe overrides it: for an `in_…` ref, `GET /v1/invoice_payments?invoice=<ref>` → first `data[].payment.payment_intent` with `status: paid`. The webhook service calls it **after** the ledger row is committed, outside the transaction, best-effort: a result is saved to `providerChargeRef`; an error is logged and ignored (that charge's future refund lands as `unknown payment` for manual review).

**Services (`payment-webhook-service.ts`, both audiences):**
- After recording a `subscription.charged` / `payment.succeeded` row: call `adapter.resolveChargeRef(row.providerPaymentId)` as above.
- Ledger-amount gap (Step 0 confirmed): order payment rows record the **event** amount + currency when the event carries one (fall back to `order.amount` / `order.currencyCode`), the same as subscription charges already do. Needed so discounted and MoR orders record what the provider charged.
- On `payment.refunded`:
  1. Find the original payment row by `providerPaymentId = ref` **or** `providerChargeRef = ref`, within the event's audience (and connection for BYOP). None → mark the event processed with note `refund for unknown payment <ref>`; no error.
  2. A row with `providerPaymentId = refundRef` already exists → note `refund already recorded` (dedupes Stripe's pair and reprocess).
  3. Amount (1.3.2, corrected): merchant-of-record provider → full (`isFull`) → `−original.amount`, partial → `−round(original.amount × refundAmountMinor ÷ chargedTotalMinor)`; otherwise → `−refundAmountMinor` (currencies must match, else `manual review`) where `chargedTotalMinor` is the original charge's total in the event currency (for Dodo: `total_amount` from the stored `payment.succeeded` raw body of that payment). If it can't be determined → note `partial refund needs manual review`, no row.
  4. Insert the refund row (kind `refund`, same order/subscription link, `refundOfPaymentId`).
  5. Order linked and the sum of all its payment rows ≤ 0 → order status `refunded`. Subscriptions never change.
- `hasAccess`: an order in `refunded` grants nothing.

**Manifests:** `refund.create` / `refund.read` stay `false`; `manual`: "Refunds are issued from your <brand> dashboard; Folio records them automatically."

**UI:** order and subscription-payment rows show "Refunded" (full) or "Refunded ₹x of ₹y" (partial) from the ledger; the manual step appears where refunds would be.

**Acceptance (deployed lab) — Claude runs it:**
1. Reprocess the stored refund events from Phase 2 (Razorpay ×2 platform, Dodo ×1 platform, Stripe ×6 BYOP): the 3 Stripe one-time/subscription refunds and the 2 Razorpay refunds create exactly one refund row each (Stripe pairs dedupe); orders fully refunded → `refunded`; the ₹50-of-₹1,000 Stripe order stays `paid` with a −5000 row; the Stripe subscription-charge refund matches via `providerChargeRef` only for charges recorded after this step (older one → `unknown payment`, acceptable).
2. Dodo full refund of a lab-recorded order → refund row = −(original USD net), order `refunded`.
3. New BYOP Stripe subscription → charge row has `providerChargeRef = pi_…`; refund that charge in Stripe → refund row linked, subscription still `active`.
4. A refunded one-time order no longer grants access.
**STOP.**

### Step D1 — Discount model, admin/creator UI, Razorpay one-time

**Schema (+ production SQL):** the discount tables exactly as 1.4.1 / `12.payment-adapters.md` (`*Discount` + `*DiscountPrice`). Orders and subscriptions: `discountId?`, `discountAmount Int @default(0)`. Check constraint: `fixed_amount` ⇒ `currencyCode` set; `repeating` ⇒ `durationCycles` set.

**Features:** add `discount.create` and `discount.apply` handling to `FEATURES` if not present (methods: `doCreateDiscount`; `discount.apply` = checkout honours `input.discount`).

**Services (both audiences):**
- `validateDiscount(scope, code, { priceId, kind: one_time | recurring, currency, amountMinor, buyer, provider })` → active, inside `startsAt`/`endsAt`, `*DiscountPrice` rows empty or include this price, `fixed_amount` currency matches the price currency, redemptions < `maxRedemptions` and per-buyer redemptions < `maxRedemptionsPerCustomer`, discounted amount ≥ the provider's minimum, provider supports `discount.apply` for this kind (Razorpay recurring → not supported). Returns `{ discount, discountAmountMinor, finalAmountMinor }` or a readable error.
- Checkout start (orders + subscriptions): optional `discountCode` → validate → store `discountId` + `discountAmount` on the row → pass `discount` to the adapter (shape in 1.4.2).
- Razorpay one-time: the order is created with `finalAmountMinor` (no provider object). `discount.create`/`discount.apply` stay `false` in the Razorpay manifest, with `manual` "Razorpay offers are dashboard-only; Folio applies one-time discounts itself; subscriptions can't be discounted."
- Disable / expire: Folio stops accepting the code. Nothing is deleted at the provider.

**UI:** admin **Discounts** screen (platform) and creator **Discounts** tab (BYOP setup): list, create (type, value, currency for fixed, duration + cycles, limits, start/end, optional "only these prices" picker), activate/deactivate. Checkout: a code field + "Apply" showing the new price, when the chosen provider supports it for that kind; errors inline.

**Acceptance (deployed lab):** Razorpay platform credits with a 20% code → order amount reduced, `discountId`/`discountAmount` set, payment row = amount charged; fixed ₹20 code in INR works; a USD fixed code is refused for an INR price; expired / over-limit / inactive codes refused with readable messages; a Razorpay subscription shows "discounts aren't available".
**STOP.**

### Step D2 — Stripe discounts (BYOP) + one-time key setup

- `adapters/stripe/provider.ts`: `doCreateDiscount` → `POST /v1/coupons` (percentage: `percent_off`; fixed: `amount_off` + lower-case `currency`; `duration`: one-time → `once`; recurring with `cycles` → `repeating` + `duration_in_months` = cycles (monthly) or cycles × 12 (yearly); `cycles` null → `forever`; `metadata[folio_discount]` = discount id; idempotency `folio:discount:<id>:<connectionId>`). Checkout: `discounts[0][coupon]` when `input.discount` is set. Coupons are created lazily the first time a discount is used on a connection and stored in `providerDiscountRefs[connectionId]`; a 400 `resource_missing` on session create (coupon gone) → recreate once.
- Manifest: flip `discount.create`, `discount.apply`.
- Onboarding (`onboarding.md`) permission table → the 8-row set: Checkout Sessions W, Prices W, Products W, Subscriptions W, Invoices R, Webhook Endpoints/Event Destinations W, **Coupons W**, **Charges and Refunds W** (one-time setup, D2).
- Connection check (Stripe only): new non-blocking check "Coupons permission" via the E-S7 probe (`POST /v1/coupons percent_off=0&duration=once`: 403 → fail naming `coupon_write`; 400 → pass). Charges and Refunds is not probed at connect (needs an existing refunded payment).
**Acceptance:** hello-world Stripe: revalidate → Coupons check passes; one-time 20% → Stripe charges 80%, order + payment rows match; fixed ₹50 off a ₹100 offering → ₹50; recurring 20% × 3 → first invoice and a simulated renewal both discounted, payment rows = `amount_paid`; second use of the same discount reuses the coupon (one coupon in Stripe).
**STOP.**

### Step D3 — Dodo discounts (platform)

- `adapters/dodo/provider.ts`: `doCreateDiscount` → `POST /discounts` with `code` = Folio code, `name`, `subscription_cycles` = cycles; percentage → `type: percentage`, `amount: percentOff × 100` (basis points); fixed → `type: flat`, `currency_options: [{ currency, is_default: true, max_amount_possible: amountOffMinor }]`. Lazily created on first use, stored in `providerDiscountRefs.dodo`. Checkout: `discount_codes: [code]`, `feature_flags.allow_discount_code: false`. 404 `NOT_FOUND` on session create → recreate once.
- Manifest: flip `discount.create`, `discount.apply`.
**Acceptance:** platform credits for a non-IN payer with 20% → `payment.succeeded` `discounts[0]` matches, ledger = settlement − tax (discounted); fixed $1 off → net $1 lower; plan subscription with 20% × 3 → `cycles_remaining` on `subscription.active`, order/subscription `discountAmount` set.
**STOP.**

### Step T — Full test matrix and close-out (Claude runs; Windsurf fixes only what fails)

Claude runs every row on the deployed lab, checks the database, and records results in `docs/specs/IMPL-REFUNDS-DISCOUNTS.md` §3:

| Area | Razorpay platform | Dodo platform | Razorpay BYOP | Stripe BYOP |
|---|---|---|---|---|
| Connect / revalidate / disconnect / reconnect | ✓ | — (env) | ✓ | ✓ |
| One-time fixed + custom amount | ✓ | ✓ | ✓ | ✓ |
| Decline → success in one checkout | ✓ | test-mode limit | ✓ | ✓ |
| Subscription: subscribe, renewal, cancel at period end, cancel now | ✓ | ✓ | ✓ | ✓ |
| Abandon → supersede; late payment after supersede | ✓ | ✓ | ✓ | ✓ |
| Reprocess (no duplicate rows) | ✓ | ✓ | ✓ | ✓ |
| Refund full / partial → ledger + access | ✓ | full | ✓ | ✓ |
| Discount % one-time / fixed one-time | ✓ (Folio) | ✓ | ✓ (Folio) | ✓ |
| Discount on subscription (first + renewal) | n/a | ✓ | n/a | ✓ |
| Plan rename / disable propagation | manual step | ✓ | manual step | ✓ |

Close-out: update `docs/payment-backlog.md` (L7 done, refund follow-up = the Refund button), record anything that failed and its fix.
**STOP.**

## 3. Results (deployed lab)

### R1 / R1b — refund awareness ✅
- 9 stored refund events reprocessed → correct rows; Stripe `refund.created`/`refund.updated` pairs deduplicated; full refund → order `refunded`, partial stays `paid`.
- Stripe subscription charge: `providerChargeRef = pi_3UoknlRrtpjlwLuH0SADzBMs` stored on `invoice.paid`; its refund matched (−10000); subscription stays active.
- Dodo (MoR) full refund recorded −10000 against the +10000 row (R1b rule), not the tax-inclusive −11800.
- UI: "Refunded ₹50.00 of ₹1,000.00", refunded badge.

### D1 — discount model, Razorpay one-time (Folio-applied) ✅
- Platform: TEST20 (20%, max 1) → Razorpay credits order 4000, `discountAmount` 1000, payment row 4000 (`pay_UEfosgw6Hctajg`); then "fully redeemed". FIX20 (₹20 INR) ok; USD5 refused on an INR price; OLD10 expired / OFF10 inactive refused with readable messages; Razorpay plan → "Discounts aren't available for this plan".
- BYOP: ONLYFIX10 (10%, fixed offering only) → ₹90 on fixed; custom offering → "not valid for this item".
- Fixes (`beecb6e`): per-customer limit + Starts fields, distinct errors, `.strict()` create schemas (unknown keys → 400).

### D2 — Stripe coupons (BYOP, `05801b7`) ✅ (renewal deferred to T)
- Revalidate hello-world Stripe → "Coupons permission" passes; webhook 10 events.
- OFF50 (fixed ₹50, once) → Stripe Checkout shows coupon "D2 fixed 50 INR −₹50", total ₹50; order paid 5000, `discountAmount` 5000, payment row 5000; `providerDiscountRefs[0919ebf4…] = VbIOSglE`.
- Second use of OFF50 (new buyer) → session ₹50, same coupon `VbIOSglE` (no new coupon).
- ONLYFIX10 (created pre-D2, 10%) → coupon created lazily on first use (`PJbnDvHT`), Stripe total ₹90; order 9000 / discount 1000 / row 9000.
- SUB20X3 (20% × 3, repeating) on monthly v3 → Checkout "₹80 per month until coupon expires, 20% off for 3 months"; subscription `sub_1Up4uRRrtpjlwLuHs0KlGjaq` active, `discountAmount` 2000, `subscription_initial` row 8000, `providerChargeRef = pi_3Up4uQRrtpjlwLuH0eWzvpJH`, coupon `tSrQF8Dz`.
- Pending: discounted renewal (₹80) — run in Step T with the renewal row.
- UX nit (backlog, not a blocker): a code typed but not Applied is silently ignored by Buy (order created at full price).

### D3 — Dodo discounts (platform, `f47e9a8` + fixes `3f3290e`) ✅
- ✅ D3P20 (20%, once), 500 credits, payer US, paid in USD → Dodo checkout "Discount code (D3P20) −$1.00", $4.00 + $0.72 GST = $4.72; order `98d4e9e1…` paid 400 USD, `discountAmount` 100, payment row 400 (`pay_0NuZ7QAk6aWcVNEMqrQng`); `payment.succeeded` `discounts[0]` = D3P20, `amount` 2000 bps, `subscription_cycles` 1; ledger = settlement 472 − tax 72 = 400 ✓; `providerDiscountRefs.dodo = dsc_0NuZ7M6BSfo113EeQNU1A`.
- ✅ D3SUB20X3 (20% × 3) on Pro Monthly $10 → checkout $8.00/mo + GST; subscription `sub_0NuZ82CfI3Paibkt0T5Kd` active, `discountAmount` 200, `subscription_initial` row 800 USD; `subscription.active` `cycles_remaining` 2 of 3, `recurring_pre_tax_amount` 800 ✓.
- ❌ D3USD1 (fixed $1 USD) → checkout start 422 "Dodo Payments rejected the request: A field in the request body has an invalid value"; `providerDiscountRefs` stays null → the lazy `POST /discounts` (flat) is rejected. The UI shows nothing; the page just stays.
- ❌ Platform admin "New code" form → `POST /api/platform/payments/discounts` 400 `Unrecognized key: "priceIds"` (the form sends `priceIds` + `platformPlanPriceIds` + `platformOfferingPriceIds`; `.strict()` from `beecb6e` rejects `priceIds`). The dialog shows no error. D3 codes were created through the API instead.
- D3b (`3f3290e`) re-run: ✅ D3USD1 → Dodo discount created (`dsc_0NuZO8reWpt6se9GtUhHo`), checkout "Discount code (D3USD1) −$1.00", $4.00 + $0.72 GST; order paid 400 USD, `discountAmount` 100, payment row 400 (`pay_0NuZOC30A789W65F2uLoX`); event `discounts[0]` = flat, amount 100; 472 − 72 = 400 ✓. (Root cause: Dodo needs top-level `amount` with `currency_options`.) The two earlier 422 attempts are orders marked `failed`.
- D3b: ✅ platform "New code" form → 201, FORM5 created (5%). Nit: the list doesn't show the new code even after a reload, though `GET /api/platform/payments/discounts` returns it (stale list / caching).
- Nit: Buy stays clickable while Apply is in flight ("…"); clicking it then starts a full-price checkout (Dodo then shows its own "Have a discount code?" field because `allow_discount_code:false` is only sent with a discount).
- D3c (`b1c726f`): ✅ admin Discounts page now dynamic — FORM5 listed. ✅ Buy with a typed, unapplied code does nothing (no order created). Nit: on the Quick purchase card no "Apply the code first" text was visible after the click. ✅ Dodo session without a discount no longer shows Dodo's own "Have a discount code?" field.

### Step T — full test matrix (deployed lab, `b1c726f`, 2026-12-21)

Legend: ✅ run today on this build · ✅ᴾ passed earlier in Phase 2 on this phase's code (R1/D1–D3, cited) · ✅¹ Phase 1 acceptance (`6648399`/`61b6f31`) · ⚠ works with a defect listed below · ⏳ needs a human-completed Razorpay payment (popup/UPI can't be driven) · TM test-mode limit

| Area | Razorpay platform | Dodo platform | Razorpay BYOP | Stripe BYOP |
|---|---|---|---|---|
| Connect / revalidate / disconnect / reconnect | — (env keys) | — (env keys) | ✅ revalidate: 5 checks pass, webhook 10 events; disconnect/reconnect ✅¹ | ✅ᴾ revalidate + Coupons check (D2); disconnect/reconnect ✅¹ |
| One-time fixed + custom | ✅ᴾ fixed (D1 TEST20 order 4000); custom ⏳ | ✅ fixed 500 pack (D3), ✅ custom 150 credits → $1.50, row 150 | ⏳ | ✅ fixed (D2), ✅ custom ₹75 → row 7500 |
| Decline → success in one checkout | ⏳ | TM (Dodo test cards) | ⏳ | ✅ 4000…0002 declined, 4242 paid; one order, one row |
| Subscribe | ✅¹ | ✅ D3SUB20X3 (D3) | ✅¹ | ✅ SUB20X3 (D2) |
| Renewal | TM — Razorpay test mode never ran the 14 Dec charge ("will be auto-charged on 14 Dec, 1 of 12") | TM — no renewal simulation | TM (same) | ✅ simulation → `subscription_renewal` ₹80 (coupon month 2 of 3) with `providerChargeRef` |
| Cancel at period end | TM — Razorpay 422 "current cycle is not available" on a lapsed test cycle; ⚠ error not shown in UI | ✅ `cancelAtPeriodEnd` true; ⚠ no confirm dialog | not run (same lapsed cycle) | ✅ `cancelAtPeriodEnd` true; ⚠ row shows no "cancels on …" |
| Cancel now | ✅ canceled; provider `subscription.cancelled` → "already canceled" | ✅ same | ✅ same | ✅ canceled |
| Abandon → supersede; late payment | ✅¹ | not run | ✅¹ | ✅¹ |
| Reprocess (no duplicate rows) | ✅ refund event → "refund already recorded", rows unchanged | ✅ same | ✅ᴾ (R1) | ✅ errored refund.updated → "refund already recorded", 2 rows |
| Refund full → ledger + `refunded` | ✅ᴾ (R1, ₹50 full) | ✅ $4.72 full → −400, order `refunded` | ⏳ | ✅ ₹75 full → −7500, `refunded` |
| Refund partial | ✅ᴾ (R1, ₹20 of ₹50) | ✅ $0.59 of $1.77 → −50 = round(150×59/177) (MoR rule), stays `paid` | ⏳ | ✅ ₹30 of renewal ₹80 → −3000 linked via `providerChargeRef` |
| Discount % / fixed one-time | ✅ᴾ Folio-applied (D1) | ✅ᴾ D3P20 / D3USD1 | ⏳ (validation ✅ᴾ D1 on hello-world) | ✅ᴾ ONLYFIX10 / OFF50 |
| Discount on subscription (first + renewal) | n/a | ✅ first + `cycles_remaining` 2 (renewal TM) | n/a | ✅ first ₹80 + renewal ₹80 |
| Plan rename propagation | manual step (Razorpay plans immutable) | ❌ rename → 500 (see T1) | manual step | ✅ "monthly v3 (T)" reached the Stripe product; renamed back |

**DB sweep:** no unresolved webhook errors in the last 2 days on either audience; no order whose status disagrees with `SUM(payments)`.

**Defects found in Step T (for Windsurf):**
- T1 ❌ Platform plan-price rename: form sends `PATCH /api/platform/catalog/plan-prices/:id {displayName}` → 500; Vercel log `PrismaClientValidationError` on "platform plan price". Plan rename never reaches Dodo.
- T2 ⚠ Stripe `refund.created` + `refund.updated` arrive ~0.2 s apart; when processed concurrently the second insert hits the unique key → event error "A project payment with the same unknown field already exists" (Stripe's retry / reprocess then cleans it up). Fix: on unique violation of the refund row's `providerPaymentId`, treat as "refund already recorded"; also the P2002 message prints "unknown field".
- T3 ⚠ Platform subscriptions table: no confirm dialog for cancel; cancel icons still on canceled rows; a cancel 422 (provider message) isn't shown.
- T4 ⚠ BYOP subscriptions: after cancel-at-period-end the row shows no "Cancels on <date>" (only the clock icon disappears).
- T5 nit: Quick purchase card — "Apply the code first or clear it" not visible after a blocked Buy.
- Note: Vercel functions now run in `bom1`.

**Step T fixes (`03f1903`) re-check:**
- T1 ✅ rename → 200; `platform_plans.name` = "Pro Monthly (T)"; Dodo product `pdt_0NtI2AHVr7Ny01tFJmSv5` renamed. Renamed back. ⚠ Follow-up: the name lives on the plan, which has 3 prices ($ Dodo, € Dodo, ₹ Razorpay) — only the edited price's provider object is renamed (€ product stayed "Pro Monthly"). Also the plans list didn't show the new name after save (refresh/static, same as D3c).
- T2 ✅ new Stripe ₹10 refund: `refund.created` recorded (−1000), `refund.updated` 0.13 s later → "refund already recorded", no error.
- T3 ✅ platform table: canceled rows show only refresh; "Cancel at period end?" confirm dialog with Back (checked, nothing changed).
- T4 ✅ BYOP row shows "Cancels on 1/20/…" under the status.
- T5 ✅ "Apply the code first or clear it" shown next to Buy on Quick purchase.
- T1b (`4503d4d`) ✅ "Rename plan" dialog (notes the name is shared). Rename → `platform_plans.name` updated; after reload all three price rows show it; both Dodo products ($ `pdt_0NtI2AHV…`, € `pdt_0NtI2FHC…`) renamed. Renamed back to "Pro Monthly". Nit: the list still shows the old name until a manual reload (the `router.refresh()` on save isn't taking effect).

**Razorpay rows completed with the human (2026-12-21):**
- ✅ Razorpay BYOP (project-2): code RZP10 (10%) → Folio-applied, order paid 9000, `discountAmount` 1000, row 9000 (`pay_UEl4lx1NDPTNXI`); only project-2's webhook received it (project-2's key is a **separate** Razorpay account). Full refund issued in that account → `refund.processed` → −9000 (`rfnd_UElaHj1W1L7d5K`), order `refunded`.
- ✅ Razorpay platform custom amount 150 credits → ₹75: two `payment.failed` (simulator Failure) then `payment.captured`/`order.paid` → one order, `paid`, one row 7500 (`pay_UElVp2t3d52FpR`). Decline → success ✅.
- Matrix updates: Razorpay platform custom ✅, decline→success ✅; Razorpay BYOP one-time ✅, Folio discount ✅, full refund ✅.

## 4. Close-out (2026-12-21)
Phase 2 done. Skill doc `12.payment-adapters.md` updated (order `paid → refunded`, `payment.refunded` rule, MoR refund rule, discounts built, never delete provider discounts, `providerChargeRef`/`refundOfPaymentId`, plan rename across prices). Backlog: L7, L10, L15 done; follow-ups in L16 (Refund button, fresh separate-account BYOP check, "no matching" events, plans list refresh, test-mode limits, Vercel region).