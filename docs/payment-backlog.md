# Payments Lab — Backlog

Lab-only work, in order. Each item: labels · why · scope · done when · depends on.
Source of truth for *how*: `docs/skills/be/12.payment-adapters.md`, `docs/skills/be/11.payment-provider-research.md`, `docs/skills/fe/9.payments-ui.md`. Worked examples of a provider: `docs/specs/IMPL-DODO.md`, `docs/specs/IMPL-STRIPE.md`. Refunds + discounts: `docs/specs/IMPL-REFUNDS-DISCOUNTS.md`.

**Status (2026-12-21):** Lab dev work concluded. Razorpay (platform + BYOP), Dodo (platform) and Stripe (BYOP) are built and accepted, with refund awareness (L15) and discounts (L7) on all three. Full test matrix run on the deployed lab — results in `IMPL-REFUNDS-DISCOUNTS.md` §3. PayPal (L11) deferred. Open items: L14 / L16 follow-ups only.

---

### L1 · Add the payment skill files to the repo
**Labels:** `docs` `skills`
**Why:** Windsurf and future providers follow these; they are the contract for every later issue.
**Scope:**
- [ ] `docs/skills/be/12.payment-adapters.md`, `docs/skills/be/11.payment-provider-research.md`, `docs/skills/fe/9.payments-ui.md`
- [ ] Add them to the Claude Project as well
**Done when:** the three files are on `main`.

### L2 · Data model: audience model on Folio conventions
**Labels:** `data-model` `migration`
**Why:** Mirror Folio before porting: two audiences, same shape (catalog → prices → subscriptions / orders → payments), no audience columns.
**Scope:**
- [ ] Folio conventions: `prisma/schema/platform/payments/*`, `prisma/schema/project/payments/*`, camelCase columns, snake_case tables, lowercase enums
- [ ] Adopt Folio's `Country`, `Market`, `CountryMarketMap` (replace the lab's `countries`)
- [ ] Platform: `PlatformPlan`, `PlatformPlanPrice` (+ `providerPlanRefs`), `PlatformOffering`, `PlatformOfferingPrice`, `PlatformSubscription` (`platformUserId`, plan-or-offering price check constraint, `quantity`, one active base plan per project), `PlatformOrder`, `PlatformPayment`, `PlatformProviderRule` (+ `priority`), `PlatformProviderEvent`
- [ ] Project: `ProjectPaymentConnection`, `ProjectOffering` (`module` + `moduleItemId`), `ProjectOfferingPrice` (`marketId?`, `providerPlanRefs`), `ProjectSubscription`, `ProjectOrder`, `ProjectPayment`, `ProjectProviderRule`, `ProjectProviderEvent` (FK → connection)
- [ ] Shared status sets (orders / subscriptions) per skill
- [ ] Seeds rewritten (static: countries, markets, plans, plan prices, `ai_credits` offering + prices per market; transactional: test projects)
- [ ] Production SQL file for Neon
**Done when:** schema matches `12.payment-adapters.md` → Data Model; seeds run twice cleanly.
**Depends on:** L1

### L3 · Adapter architecture: contracts, Zod registries, Razorpay folder
**Labels:** `refactor` `payments-core`
**Scope:**
- [ ] `core/contracts/` — `features.ts` (every feature → methods; `subscription_plan.*`, refunds, discounts), `provider.ts`, `manifest.ts` (`defineManifest`, coverage lanes, `facts`), `credentials.ts` (`defineCredentials`), `checkout.ts`, `events.ts` (`PaymentReference`, `PaymentContext`)
- [ ] `registry.server.ts` / `registry.client.ts` validated by Zod (`superRefine` checks methods on the class)
- [ ] `adapters/razorpay/` — `manifest.ts`, `credentials.ts`, `client.ts` (wraps checkout.js + its typings), `onboarding.md`, `provider.ts`, `events.ts`
- [ ] `next.config` rule: `*.md` as `asset/source`
- [ ] ESLint boundaries for browser-safe adapter files
- [ ] Every checkout/subscription carries our `reference`; Razorpay writes `receipt` + `notes.folio_ref`; events read it back
**Done when:** breaking the Razorpay manifest on purpose fails `next build` with a readable Zod message; Razorpay flows behave as before.
**Depends on:** L2

### L4 · Services on the new contracts
**Labels:** `refactor` `services`
**Scope:**
- [ ] `src/config/payments/env.ts` + `platform-credentials.ts` (missing env → named error)
- [ ] `ProjectCredentialStore` (input schema → generated webhook secret → runtime schema → encrypt; decrypt → parse)
- [ ] `runConnectionChecks` — one function for connect, revalidate, platform validate
- [ ] Removal degradation helper: delete → disable → manual step (webhooks, subscription plans)
- [ ] Selector: rules (with `priority`) ∩ coverage lanes ∩ availability; rubric trace shows rules / coverage (with lane note) / availability
- [ ] Webhooks matched by our reference first; idempotent fulfilment (`fulfilledAt`), `ai_credits` fulfiller
- [ ] `hasAccess(projectUserId, module, moduleItemId)` (computed)
**Done when:** platform and BYOP flows pass the Step 8 checks again on the new model.
**Depends on:** L3

### L5 · Bug fixes found in review
**Labels:** `bug`
- [ ] Storefront hard-codes `provider: 'razorpay'` — use the route's gateway
- [ ] Webhook ref overwritten with `null` when registration is skipped/fails (BYOP + platform) — keep the previous ref
- [ ] `verifyCredentials` reports outages as bad keys — only 401/403 mean invalid; 5xx/network throws
- [ ] `PaymentProviderError` message hard-codes "Razorpay" — use the manifest's brand name
- [ ] `gateway as 'razorpay' | 'dodo'` casts on URL input — parse with `isProviderKey`
- [ ] Razorpay leaks outside the adapter: `keyId` display hint, required Razorpay env vars, copy in validation/disconnect, `/razorpay/setup` default links
- [ ] Unknown gateway (`foo`) says "not available yet" — say "unknown provider"
**Depends on:** L4 (fix inside the refactor)

### L6 · UI on `fe/9.payments-ui.md`
**Labels:** `ui`
- [ ] Connect form generated from `credentials.fields` with RHF + `zodResolver(credentials.input)`
- [ ] Setup guide modal rendering `onboarding.md`
- [ ] Capability gaps from `features[*].manual` (`REQUIRED_FEATURES` per audience)
- [ ] Feature-aware actions (cancel at period end, refunds, discounts, plan disable, disconnect copy)
- [ ] `useCheckoutFlow` branches on `instruction.kind`; launchers only via `getClientAdapter`
- [ ] Return page with "Powered by <brand>"
- [ ] Platform Plans & offerings screens on the new catalog (per-market prices); project offerings with default price + per-market overrides
**Done when:** the UI checklist in `fe/9.payments-ui.md` passes; no component names a provider.
**Depends on:** L4

### L7 · Discounts (platform and project) ✅ done 2026-12-21
**Labels:** `feature` `discounts`
- [x] `PlatformDiscount` + `PlatformDiscountPrice`, `ProjectDiscount` + `ProjectDiscountPrice`, `providerDiscountRefs` (D1)
- [x] `discountId` + `discountAmount` on subscriptions and orders; redemptions computed (D1)
- [x] Application rules: provider-native when `discount.apply` (Stripe coupons D2, Dodo discounts D3); Folio's own reduction for Razorpay one-time; Razorpay recurring → "Discounts aren't available for this plan"
- [x] Razorpay offers researched — dashboard-only, `discount.*` stays `false`
- [x] Admin + creator UI, code field at checkout (Apply gating, inline errors — D3b/D3c)
- [x] Percentage + fixed amount; lazy provider objects; never deleted
**Done:** `IMPL-REFUNDS-DISCOUNTS.md` steps D1–D3c, §3.

### L8 · Dodo — research ✅ done 2026-11-14
**Labels:** `research` `provider:dodo`
- [x] Follow `11.payment-provider-research.md`: `docs/specs/IMPL-DODO.md` research section, draft `manifest.ts` / `credentials.ts` / `onboarding.md`
- [ ] `.http` collection — every supported feature succeeded in test mode; open questions answered
- [ ] Specifically: one-time catalog requirement, custom amounts, MoR tax behaviour, webhook signing, reference metadata, discounts
**Depends on:** L6

### L9 · Dodo — adapter for the platform ✅ done 2026-12-03
**Labels:** `feature` `provider:dodo`
- [x] Build per the adapter checklist; platform env entry; platform rule `IN · * · USD, EUR` (Razorpay keeps `IN · IN · INR`)
- [x] Credits and plan subscriptions for a non-IN payer end to end (webhooks included) — see `IMPL-DODO.md` section 3
**Depends on:** L8

### L13 · Follow-ups from the Dodo close-out
**Labels:** `follow-up`
From `IMPL-DODO.md` section 3 — decide in the review which happen before Folio:
- [ ] Unmapped countries can't check out (`CountryNotFoundError`) — seed every country, or add a default market
- [ ] Seeded plan prices don't create provider plans
- [ ] `createPlanPrice` bypasses the DAO for `market` / `platformPlan`
- [x] Ledger-amount gap — orders now record the event amount + currency (R1, 2026-12-20)
- [x] Refunds and discounts research (all three providers) — `IMPL-REFUNDS-DISCOUNTS.md` §1
- [ ] Dodo payouts to an Indian LLP — currency and fees (ask Dodo)
- [ ] Adaptive Currency on or off
- [ ] `subscription.updated` not subscribed
**Depends on:** L9

### L10 · Stripe — research + adapter for BYOP ✅ done 2026-12-20
**Labels:** `provider:stripe`
- [x] Built for BYOP (creators abroad; Stripe is invite-only for Indian businesses)
- [x] BYOP gap for provider-generated webhook secrets closed (connect stores the secret `createWebhook` returns)
- [x] Research + `.http`; adapter; creator connect, offerings, orders, subscriptions end to end — `IMPL-STRIPE.md`
- [x] One-time key setup: 8 restricted-key permissions incl. Coupons Write + Charges and Refunds Write; Coupons permission connect check
**Depends on:** L9

### L11 · PayPal — research + adapter for BYOP — ⏸ deferred (onboard later)
**Labels:** `provider:paypal`
- [ ] Decide in the review whether to build it (PayPal in India is cross-border only)
- [ ] First close the BYOP gap for webhook verification that needs a network call (`12.payment-adapters.md` → BYOP Readiness)
- [ ] Research; embedded buttons → `checkout.kind: 'embedded'` (new launcher)
- [ ] Adapter; BYOP end to end
**Depends on:** L10

### L12 · POC: paid-customer seats
**Labels:** `poc` `pricing`
**Why:** Replace GMV fees with a recurring seat add-on that grows with successful creators — no money through Folio.
- [ ] Decide what counts as a seat (paying customer in last 30 days vs active subscriber)
- [ ] `paid_customer_seats` platform offering (recurring, `quantityStep`), subscription `quantity`
- [ ] Computed usage; limit = plan base (`max_paying_customers`) + purchased seats
- [ ] Enforcement: warn at 80%, block **new** paid checkouts at 100%, never block existing access/renewals
- [ ] Write up results for the Folio decision
**Depends on:** L4

### L15 · Refund awareness (all providers, both audiences) ✅ done 2026-12-21
**Labels:** `feature` `refunds`
- [x] Refund webhooks ingested (Razorpay `refund.processed`, Dodo `refund.succeeded`, Stripe `refund.created`/`updated`) → negative `refund` ledger rows, `refundOfPaymentId`, order `refunded` on full refund, access revoked
- [x] Stripe subscription charges matched via `providerChargeRef` (`resolveChargeRef`)
- [x] Merchant-of-record rule: Dodo refunds derived from the original net row (partial verified: −50 of 150)
- [x] Concurrent refund event pairs → "refund already recorded" (T2)
- [x] UI: "Refunded ₹x of ₹y", refunded badge
**Done:** `IMPL-REFUNDS-DISCOUNTS.md` R0–R1b, Step T.

### L16 · Follow-ups from the Phase 2 close-out
**Labels:** `follow-up`
- [ ] **Refund button** (`refund.create`) — issue refunds from Folio. Creator Stripe keys already carry Charges and Refunds Write; probe it on first use
- [ ] **Separate-account BYOP check before launch** — connect a creator Razorpay account that has nothing to do with Arkimidi on a fresh project; run connect checks + one payment + one refund (project-2 already uses a separate account; repeat once on a brand-new one)
- [ ] Investigate the 41 platform Razorpay events noted "no matching order/subscription" (11 Nov – 19 Dec) — likely abandoned/earlier-setup orders; confirm none is a missed payment
- [ ] `/platform/plans`: list keeps the old name after a rename until a manual reload (`router.refresh()` not taking effect)
- [ ] Test-mode limits to re-check in live/sandbox with simulation where possible: Razorpay and Dodo renewals (no simulation), Razorpay cancel-at-period-end on a lapsed cycle
- [ ] Vercel functions now run in `bom1` — confirm against Neon's region (ap-southeast-1)

---

## Appendix — Folio reference models to copy (for L2)

Copy these as-is (drop relations to models the lab doesn't have, e.g. `PlatformUser`, `Project` fields beyond the lab's). They are Folio's existing catalog for countries and pricing markets.

```prisma
enum MarketKey {
  TIER_1  // USA, Canada, UK, Australia, NZ
  TIER_2  // Europe (EU + Norway, Switzerland)
  TIER_3  // India, SEA, LATAM, Middle East
  TIER_4  // Africa, Pakistan, Bangladesh, rest of Asia
}

model Market {
  id                  String    @id @default(uuid())
  key                 MarketKey @unique
  name                String    @db.VarChar(50)
  defaultCurrencyCode String    @db.Char(3) // ISO-4217
  isActive            Boolean   @default(true)
  createdAt           DateTime  @default(now())
  updatedAt           DateTime  @updatedAt

  countryMarketMaps   CountryMarketMap[]
  platformPlanPrices  PlatformPlanPrice[]

  @@map("markets")
}

model Country {
  id                    String   @id @default(uuid())
  name                  String   @db.VarChar(100)
  countryCode           String   @unique @db.Char(2)  // ISO-3166-1 alpha-2
  currencyCode          String   @db.Char(3)          // ISO-4217
  currencySymbol        String   @db.VarChar(5)
  countryFlagEmoji      String   @db.VarChar(10)
  countryPhoneExtension String   @db.VarChar(6)
  nationalLanguage      String   @db.Char(2)          // ISO-639-1
  timezone              String   @db.VarChar(100)     // IANA
  isActive              Boolean  @default(true)
  createdAt             DateTime @default(now())
  updatedAt             DateTime @updatedAt

  countryMarketMaps     CountryMarketMap[]

  @@map("countries")
}

model CountryMarketMap {
  id        String   @id @default(uuid())
  countryId String   @unique
  marketId  String
  isActive  Boolean  @default(true)
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  country Country @relation(fields: [countryId], references: [id], onDelete: Cascade)
  market  Market  @relation(fields: [marketId], references: [id], onDelete: Cascade)

  @@map("country_market_maps")
}

enum BillingMode {
  monthly
  yearly
}
```

**Note on Folio's conventions:** columns are camelCase in the database (no column `@map`), table names are snake_case via `@@map`, ids are uuid. A project's market = its country's `CountryMarketMap`.

**Lab markets since 2026-12-03** (seed `prisma/seed/static/data/countries.ts`): TIER_1 "Global" (USD) — US, GB, AE, SG, MY; TIER_2 "Europe" (EUR) — the 21 eurozone countries; TIER_3 "India" (INR) — IN only; TIER_4 inactive. This replaces the original Folio tiering above for the lab; whether Folio adopts it is a review decision.