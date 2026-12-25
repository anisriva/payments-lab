# Payments Lab — Razorpay Implementation Spec (v2)

You are implementing a payments test harness in an existing Next.js 15 app (`payments-lab`).
It must follow **Folio's skill files exactly**. Read this ENTIRE file, then do **Step 0 only** and STOP.

Work one step at a time. Every step ends with **STOP**. At a STOP:
1. Run `npm run lint` and `npx tsc --noEmit`. Both must pass.
2. Report: files created/changed, commands run, anything that did not match this spec or the skill files.
3. Wait for the human to say "go" before the next step.

---

## 0. Working rules (non-negotiable)

1. **The skill files are contracts.** `docs/skills/be/3.dao.md`, `4.service.md`, `5.apis.md`, `6.seed.md` and `docs/skills/fe/3.hooks.md`, `5.forms.md`, `6.pagination.md`. Follow them exactly. (`fe/2.pages.md` is empty in Folio too — pages follow §1.4 below instead.) **If this spec conflicts with a skill file, STOP and ask.** Do not resolve it yourself.
2. **Do exactly what this spec says.** No extra features, abstractions, libraries or refactors.
3. **If anything is unclear, STOP and ask.** Never guess.
4. **NO automated tests in this lab.** Do not create test files, test utilities or test runners. This overrides the testing sections of `3.dao.md`, `4.service.md` and `7.testing.md`. Every step is verified manually.
5. **Only Razorpay is implemented.** Dodo, Stripe and PayPal are registered as "not implemented". Write NO adapter code for them.
6. **Money is always an integer in minor units** (paise). Every money field ends in `Minor`. Never floats. Format only in the UI with `Intl.NumberFormat`.
7. **Secrets:** never log them, never return them from an API or service read method (the Razorpay **key ID** is public; the **key secret** and **webhook secret** never leave the server), never commit them.
8. **Next.js 15:** `params` and `searchParams` are Promises. Always `await` them.
9. **Every `route.ts` starts with** `export const runtime = 'nodejs';`
10. **`src/lib/common/payments/core/**` is framework-free.** It may import ONLY files inside `core/` (relative paths), the `razorpay` package and `node:crypto`. No `next`, no Prisma, no `@/` imports, no `zod`.
11. **The `razorpay` package is imported in exactly one file:** `src/lib/common/payments/core/adapters/razorpay.ts`.
12. **Client components import from `core/` only with `import type`.**
13. **Reads are server-first.** Pages (server components) call services directly. There are NO `GET` list API routes. After a mutation, client components call `router.refresh()`.
14. **No authentication in the lab.** All routes are public (`5.apis.md` Pattern 4). Do not add auth guards.
15. **When unsure about a Razorpay SDK method**, open `node_modules/razorpay/dist/types/*.d.ts` and follow the types. Report mismatches.
16. Commit after each step: `step N: <short summary>`.
17. **Database checks use the `postgres-paymentslab` MCP server, read-only.** Use it to verify rows after each manual check (`SELECT` only). Never `INSERT`/`UPDATE`/`DELETE`/`ALTER` through MCP: schema changes go through `prisma db push`, data changes through the app or the seed scripts. Do not point it at Neon.
18. **Every API route gets a REST Client `.http` file for manual testing** (format: VS Code / Windsurf REST Client extension). Rules:
    - Location mirrors the API path: `http/<same path as src/app/api>/<resource>.http`, e.g. `http/platform/payments/credit-purchases.http`.
    - First line of every file: `@baseUrl = http://localhost:3000`.
    - One request per route method, preceded by a `###` separator and a comment stating the expected status and what to check (incl. the MCP query to run).
    - Chain IDs with named requests: `# @name startPurchase` then `{{startPurchase.response.body.$.data.recordId}}`. Never hardcode IDs.
    - Include the failure cases listed in each step's Acceptance (wrong gateway, invalid amount, wrong keys, …).
    - **No secrets in `.http` files.** Read them with `{{$dotenv NAME}}` from `.env` (e.g. `{{$dotenv CREATOR_RAZORPAY_KEY_ID}}`).
    - Webhook files cover only the unsigned/fake-signature case (expect 400). Signed webhooks are tested from the Razorpay dashboard — REST Client cannot compute the HMAC.
19. **UI is shadcn/ui only.** Every visual element is a shadcn component from `src/components/ui/*` (add missing ones with `npx shadcn@latest add`). No hand-rolled styled `div`/`button`/`a` elements, no arbitrary colours (`text-[#...]`, `bg-blue-500`) — only theme tokens (`bg-muted`, `text-muted-foreground`, `border`, …). When a shadcn component must render a `next/link`, use the registry's composition prop (`asChild` or `render`, whichever this registry's components support) or `buttonVariants()` on the `Link`. Layout utilities (`flex`, `grid`, `gap-*`, `space-y-*`) are fine.
20. **One hook per file** (`3.hooks.md` naming): `use-start-credit-purchase.ts`, not a shared `mutations.ts`.
21. **Destructive actions need the human's go-ahead.** If Prisma (or any tool) asks to confirm a destructive action — `--accept-data-loss`, an AI-consent guard such as `PRISMA_USER_CONSENT_FOR_DANGEROUS_AI_ACTION`, `--force` — proceed only if the human has approved it in the current conversation; otherwise STOP and paste the exact warning. Either way, mention in your report that it happened and what the warning said. Never run destructive commands against Neon/production — the human runs production SQL.

---

## 1. Architecture (read; do not change)

### 1.1 Folder layout (mirrors Folio's domain split)

```
src/
  lib/
    common/
      connectors/prisma.ts                      (moved from src/lib/db.ts)
      config/payments-env.ts
      dao/                                      (COPIED FROM FOLIO: paginate.ts, index.ts)
      dao/payments/
        provider-product-dao.ts
        provider-event-dao.ts
        types.ts
      exceptions/                               (COPIED FROM FOLIO: DatabaseException)
      utils/                                    (COPIED FROM FOLIO: api-error-handler.ts, api-fetch.ts, log, getZodErrorMessage)
      helpers/url-parsers.ts
      payments/core/                            ← framework-free
        types.ts  errors.ts  crypto-utils.ts  credentials-cipher.ts
        provider.ts  factory.ts  selector.ts
        adapters/razorpay.ts
      services/payments/
        payment-config.ts
        payment-transitions.ts
        provider-product-service.ts             (composable)
        payment-webhook-service.ts              (orchestrator)
        errors.ts
    platform/
      dao/payments/
        platform-plan-price-dao.ts  subscription-dao.ts
        ai-credit-purchase-dao.ts  payment-dao.ts  types.ts
      dao/projects/project-dao.ts, types.ts     (LAB-ONLY stub)
      services/payments/platform-payment-service.ts, errors.ts   (orchestrator)
      services/projects/project-service.ts, errors.ts            (LAB-ONLY stub, orchestrator)
    project/
      dao/payments/
        payment-connection-dao.ts  project-offering-dao.ts
        project-order-dao.ts  project-subscription-dao.ts  types.ts
      services/payments/
        payment-connection-service.ts           (composable)
        project-payment-service.ts              (orchestrator)
        errors.ts
  schemas/
    common/payments/*.schema.ts
    platform/payments/*.schema.ts
    platform/projects/*.schema.ts
    project/payments/*.schema.ts
  hooks/
    common/payments/*
    platform/payments/*
    platform/projects/*
    project/payments/*
  components/
    common/payments/*
    platform/payments/*
    platform/projects/*
    project/payments/*
  types/
    common/                                     (COPIED FROM FOLIO: ApiResponse, pagination types)
    razorpay-checkout.d.ts
```

### 1.2 Design patterns

| Pattern | Where | Meaning |
|---|---|---|
| Strategy | `core/provider.ts`, `core/adapters/*` | One `PaymentProvider` interface; each provider is an adapter. |
| Template method | `BasePaymentProvider` | Public methods run fixed steps (validate → call → wrap errors; webhook: verify → parse → normalise). Adapters implement only `do*` / hook methods. |
| Factory | `core/factory.ts` | `createProvider(key, credentials, environment)`. **Credentials are always passed in; adapters never read env.** |
| Selector | `core/selector.ts` | Picks a provider from declared capabilities. Used by the Platform "Auto" tab. |
| DAO | `*/dao/payments/*` | One class per table, `{Model}DAO`, constructor `PrismaClient \| PrismaTransaction`, single-table writes, `paginate()` for every `findMany`, `DatabaseException` on write failures (`3.dao.md`). |
| Services | `*/services/payments/*` | Classes. Orchestrators (constructor `PrismaClient`) own `$transaction`. Composables (constructor `PrismaClient \| PrismaTransaction`) never open one. Methods follow the numbered "story" pattern. Services never touch Prisma directly (`4.service.md`). |
| Routes | `src/app/api/**` | Zod `parse` → one service call → `ApiResponse` → `handleRouteError` (`5.apis.md`). Webhook routes are exempt. |
| Hooks / forms | `src/hooks/**`, components | React Query + `apiFetch`, toasts in hooks, RHF + `zodResolver` with the same schema the route parses (`3.hooks.md`, `5.forms.md`). |

### 1.3 Key flows

**One-time payment (credits or BYOP order):**
1. Client calls a start mutation → route → service.
2. Service validates (before any write), inserts the record (`pending`, `providerOrderId = null`).
3. Service calls `adapter.createOneTimeCheckout({ receipt: record.id, ... })` — **outside any transaction** (`4.service.md` rule 5).
4. Service saves `providerOrderId` and returns `{ recordId, instruction }`.
5. Client runs the instruction (Razorpay Checkout).
6. Checkout `handler` → confirm mutation → service verifies the signature, then runs the **status check** (truth from Razorpay) and updates the record.
7. Client navigates to `/checkout/return`, which polls the record's GET route until it is not `pending`.
8. Webhooks update the same records independently. All updates are idempotent.

**Subscription:** same, but before step 3 the service calls `ProviderProductService.ensure` (creates a Razorpay Plan once, stored in `ProviderProduct`), and step 3 is `adapter.createSubscription`.

**Copied Folio files are read-only.** `src/lib/common/dao/*`, `src/lib/common/exceptions/*`, `src/lib/common/utils/*`, `src/types/common/*` and `src/components/common/navigation/pagination/*` must stay byte-identical to Folio. The ONLY allowed changes: adding rows to `ERROR_STATUS_BY_NAME`, and fixing an import path that does not resolve (report each one). Everything else is solved with the `tsconfig` path in Step 1, never by editing these files.

**Webhook** (`5.apis.md` "Webhook Routes Are Exempt"):
1. Verify the signature first. Invalid → **400**, log only, **no DB row**.
   - Documented exception: BYOP webhooks must read the `PaymentConnection` from the DB **before** verifying, because the webhook secret belongs to that connection.
2. Find the `ProviderEvent` by `(provider, scope, providerEventId)`. If found and `processedAt` is set → **200** (duplicate).
3. Create the row if not found.
4. Apply the event. Success or "nothing to do" → mark processed with a note → **200**.
5. Apply failure → store the error on the row → **500** so Razorpay retries. The retry finds the row unprocessed and applies again.

### 1.4 Page contract (stands in for the empty `fe/2.pages.md`)

Taken from `6.pagination.md` "Page Entry Pattern (SSR)" and Folio's existing pages:
1. Pages are **server components**. They `await params` / `await searchParams` and parse every URL value at the top with `src/lib/common/helpers/url-parsers.ts`. Raw `searchParams` are never passed down — pass primitives.
2. Each list is an **async server child component** that owns its service call (`new XService(prisma)`), wrapped in `<Suspense key={...all params affecting it...} fallback={<Skeleton />}>`.
3. Server-only code (services, DAOs, `prisma`, `core/` runtime code) is never imported into a `'use client'` file. `'use client'` is pushed down to the smallest leaf (buttons, forms, selects).
4. URL state for filters, tabs, selected rows and page numbers (`router.push` / `<Link>`), not `useState`.
5. After a mutation, the leaf client component calls `router.refresh()` in its `onSuccess` callback. Never after pagination.
6. Invalid route params → `notFound()`.

### 1.5 Number inputs in forms (not covered by `5.forms.md`)

Schema number fields stay `z.number()`. Forms bind them like this — the form value is always the schema's type:
```tsx
<Input
  type="number"
  value={Number.isNaN(field.value) ? '' : field.value}
  onChange={e => field.onChange(e.target.valueAsNumber)}
/>
```
Default values are real numbers (e.g. `credits: 100`), never `''` or `undefined`. An empty input becomes `NaN`, which the schema rejects with its own message.

**Money fields (`amountMinor`) are edited in rupees but stored in paise** — convert in the binding, so the form value stays `amountMinor` in paise:
```tsx
<Input
  type="number"
  step="0.01"
  value={Number.isNaN(field.value) ? '' : field.value / 100}
  onChange={e => field.onChange(Math.round(e.target.valueAsNumber * 100))}
/>
```

---

## Step 0 — Prerequisites and conventions report (NO code)

**0.1 Check these files exist** (the human copies them from Folio before this step). List each as present/missing:
- `docs/skills/be/3.dao.md`, `4.service.md`, `5.apis.md`, `6.seed.md`
- `docs/skills/fe/2.pages.md`, `3.hooks.md`, `5.forms.md`, `6.pagination.md`
- `src/lib/common/dao/paginate.ts` and `src/lib/common/dao/index.ts` (exports `paginate`, `PrismaTransaction`)
- `src/lib/common/exceptions/*` (exports `DatabaseException`)
- `src/lib/common/utils/api-error-handler.ts` (`handleRouteError`, `ERROR_STATUS_BY_NAME`)
- `src/lib/common/utils/api-fetch.ts` (`apiFetch`, `apiFetchPaginated`)
- `log` and `getZodErrorMessage` (wherever `api-error-handler.ts` imports them from)
- `src/types/common/index.ts` (`ApiResponse`, `ApiErrorResponse`, `PaginatedApiResponse`) and `src/types/common/pagination.ts` (`PaginationResult`, `PaginationMeta`)
- `src/components/common/navigation/pagination/*` (`SSRPagination`)

If anything is missing → report and STOP.

**0.2 Read** all skill files above, plus `package.json`, `eslint.config.mjs`, `prisma/schema.prisma`, `prisma.config.ts`, `src/lib/db.ts`, `tsconfig.json`, and every copied Folio file.

**0.3 Report:**
1. Versions of `next`, `react`, `prisma`, `@prisma/client`, `typescript`.
2. Every import path inside the copied Folio files that does not resolve in this repo (e.g. `@/generated/prisma`, `@/lib/common/connectors/prisma`, `@/lib/common/utils`).
3. How `DatabaseException` exposes the original Prisma error (field name), so a service can detect a unique violation (`P2002`).
4. The `paginate()` signature and the default pagination values.
5. What `2.pages.md` prescribes for: page folder structure, route groups, loading/Suspense, and where page-level components live. Quote the rules that apply to this spec's pages (Steps 5, 7, 8).
6. What `5.forms.md` prescribes for number inputs.
7. Any conflict between this spec and the skill files.

**STOP.**

---

## Step 1 — Dependencies, paths, env, shadcn, lint rules

1. Install:
   ```bash
   npm i razorpay zod @tanstack/react-query react-hook-form @hookform/resolvers
   npm i -D tsx
   ```
2. **Move the Prisma client** `src/lib/db.ts` → `src/lib/common/connectors/prisma.ts` (same content, still exports `prisma`). Update every import. Delete `src/lib/db.ts`.
3. **Make Folio's generated-client import path work.** In `tsconfig.json` `compilerOptions.paths`, add ABOVE `"@/*"`:
   ```json
   "@/generated/prisma": ["./src/generated/prisma/client.ts"],
   ```
   From now on, import Prisma types and `PrismaClient` from `@/generated/prisma`, exactly as the skill files do. Fix any other unresolved import paths reported in Step 0 the same way, or by adjusting the copied files' imports — report what you changed.
4. Create `src/lib/common/config/payments-env.ts`:
   - zod-validate `DATABASE_URL`, `RAZORPAY_KEY_ID` (starts with `rzp_`), `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `CREDENTIALS_ENCRYPTION_KEY`, `APP_BASE_URL` (url), `PAYMENT_ENVIRONMENT` (`test` | `live`).
   - Export `getPaymentsEnv()`: parses `process.env` **lazily on first call** and caches. Never at module load.
   - On failure throw an `Error` listing invalid variable **names** only.
5. Create `.env.example` with those names (empty values). Commit it.
6. shadcn:
   ```bash
   npx shadcn@latest init
   npx shadcn@latest add button card input label select table badge sheet dialog sonner form
   ```
7. Create `src/app/providers.tsx` (`'use client'`): a `QueryClientProvider` with one `QueryClient` created via `useState`. Wrap `{children}` with it in `src/app/layout.tsx`, and add `<Toaster />`.
8. Create `src/lib/common/helpers/url-parsers.ts`:
   - `parsePositivePage(value: string | string[] | undefined): number` → integer ≥ 1, default 1.
   - `parseEnumParam<T extends string>(value: string | string[] | undefined, allowed: readonly T[], fallback: T): T`.
   - `parseOptionalString(value: string | string[] | undefined): string | undefined` → trimmed, `undefined` if empty.
9. ESLint (`eslint.config.mjs`):
   - Change the existing framework-free block's `files` to `['src/lib/common/payments/core/**/*.ts']`.
   - Add a block for `files: ['src/lib/**/services/**/*.ts']` with `no-restricted-imports` patterns `['@/lib/common/connectors/prisma']`, message `'Services receive PrismaClient via the constructor (4.service.md).'`
10. Add scripts to `package.json`: `"seed:static": "tsx prisma/seed/static-seed.ts"`, `"seed:transactional": "tsx prisma/seed/transactional-seed.ts"`.

Acceptance: `npm run build` passes.

**STOP.**

---

## Step 2 — Schema, DAOs, seed

### 2.1 Replace `prisma/schema.prisma` with EXACTLY this

```prisma
generator client {
  provider = "prisma-client"
  output   = "../src/generated/prisma"
}

datasource db {
  provider = "postgresql"
}

enum PaymentProvider {
  razorpay
  dodo
  stripe
  paypal
}

enum PaymentEnvironment {
  test
  live
}

enum PaymentStatus {
  pending
  paid
  failed
}

enum SubscriptionStatus {
  pending
  active
  halted
  cancelled
  completed
}

enum BillingInterval {
  monthly
  yearly
}

enum CreditPurchaseKind {
  fixed
  custom
}

enum PaymentKind {
  one_time
  subscription_initial
  subscription_renewal
  refund
}

enum ProviderProductRefType {
  plan_price
  offering
}

enum OfferingPriceType {
  fixed
  custom
  recurring
}

// ───────────── Platform (Folio gets paid) ─────────────

model PlatformPlanPrice {
  id           String          @id @default(uuid())
  planKey      String          @map("plan_key") @db.VarChar(50)
  displayName  String          @map("display_name") @db.VarChar(100)
  interval     BillingInterval
  amountMinor  Int             @map("amount_minor")
  currencyCode String          @map("currency_code") @db.Char(3)
  isActive     Boolean         @default(true) @map("is_active")
  createdAt    DateTime        @default(now()) @map("created_at")
  updatedAt    DateTime        @updatedAt @map("updated_at")

  subscriptions Subscription[]

  @@unique([planKey, interval, currencyCode])
  @@map("platform_plan_prices")
}

model Subscription {
  id                     String             @id @default(uuid())
  platformPlanPriceId    String             @map("platform_plan_price_id")
  provider               PaymentProvider
  environment            PaymentEnvironment
  providerSubscriptionId String?            @unique @map("provider_subscription_id")
  status                 SubscriptionStatus @default(pending)
  currentPeriodStart     DateTime?          @map("current_period_start")
  currentPeriodEnd       DateTime?          @map("current_period_end")
  cancelAtCycleEnd       Boolean            @default(false) @map("cancel_at_cycle_end")
  canceledAt             DateTime?          @map("canceled_at")
  failureReason          String?            @map("failure_reason")
  createdAt              DateTime           @default(now()) @map("created_at")
  updatedAt              DateTime           @updatedAt @map("updated_at")

  platformPlanPrice PlatformPlanPrice @relation(fields: [platformPlanPriceId], references: [id], onDelete: Restrict)
  payments          Payment[]

  @@index([provider, createdAt])
  @@map("subscriptions")
}

model AiCreditPurchase {
  id                String             @id @default(uuid())
  kind              CreditPurchaseKind
  credits           Int
  amountMinor       Int                @map("amount_minor")
  currencyCode      String             @map("currency_code") @db.Char(3)
  provider          PaymentProvider
  environment       PaymentEnvironment
  providerOrderId   String?            @unique @map("provider_order_id")
  providerPaymentId String?            @map("provider_payment_id")
  status            PaymentStatus      @default(pending)
  failureReason     String?            @map("failure_reason")
  paidAt            DateTime?          @map("paid_at")
  createdAt         DateTime           @default(now()) @map("created_at")
  updatedAt         DateTime           @updatedAt @map("updated_at")

  payments Payment[]

  @@index([provider, createdAt])
  @@map("ai_credit_purchases")
}

// Platform revenue record: one row per money movement.
model Payment {
  id                 String             @id @default(uuid())
  kind               PaymentKind
  provider           PaymentProvider
  environment        PaymentEnvironment
  providerPaymentId  String             @unique @map("provider_payment_id")
  amountMinor        Int                @map("amount_minor")
  currencyCode       String             @map("currency_code") @db.Char(3)
  aiCreditPurchaseId String?            @map("ai_credit_purchase_id")
  subscriptionId     String?            @map("subscription_id")
  createdAt          DateTime           @default(now()) @map("created_at")

  aiCreditPurchase AiCreditPurchase? @relation(fields: [aiCreditPurchaseId], references: [id], onDelete: Restrict)
  subscription     Subscription?     @relation(fields: [subscriptionId], references: [id], onDelete: Restrict)

  @@index([provider, createdAt])
  @@map("payments")
}

// Maps our price/offering to the provider's object (Razorpay plan_xxx).
// scope = 'platform' OR a PaymentConnection.id
model ProviderProduct {
  id          String                 @id @default(uuid())
  scope       String                 @db.VarChar(64)
  provider    PaymentProvider
  environment PaymentEnvironment
  refType     ProviderProductRefType @map("ref_type")
  refId       String                 @map("ref_id")
  providerRef String                 @map("provider_ref")
  createdAt   DateTime               @default(now()) @map("created_at")

  @@unique([scope, provider, environment, refType, refId])
  @@map("provider_products")
}

// ───────────── BYOP (creator gets paid) ─────────────

// LAB-ONLY stub of Folio's Project.
model Project {
  id          String   @id @default(uuid())
  name        String   @unique @db.VarChar(150)
  countryCode String   @map("country_code") @db.Char(2)
  createdAt   DateTime @default(now()) @map("created_at")

  connections   PaymentConnection[]
  offerings     ProjectOffering[]
  orders        ProjectOrder[]
  subscriptions ProjectSubscription[]

  @@map("projects")
}

// The service ALWAYS sets `id` explicitly (it is the encryption AAD).
model PaymentConnection {
  id             String             @id @default(uuid())
  projectId      String             @map("project_id")
  provider       PaymentProvider
  environment    PaymentEnvironment
  credentialsEnc String             @map("credentials_enc") @db.Text
  displayHint    String             @map("display_hint") @db.VarChar(64)
  isEnabled      Boolean            @default(true) @map("is_enabled")
  verifiedAt     DateTime?          @map("verified_at")
  createdAt      DateTime           @default(now()) @map("created_at")
  updatedAt      DateTime           @updatedAt @map("updated_at")

  project       Project               @relation(fields: [projectId], references: [id], onDelete: Restrict)
  orders        ProjectOrder[]
  subscriptions ProjectSubscription[]

  @@unique([projectId, provider, environment])
  @@map("payment_connections")
}

// LAB-ONLY stand-in for future module catalogs (Shop, Courses, Appointments).
// amountMinor = fixed price | minimum for custom | recurring price.
model ProjectOffering {
  id           String            @id @default(uuid())
  projectId    String            @map("project_id")
  name         String            @db.VarChar(150)
  priceType    OfferingPriceType @map("price_type")
  amountMinor  Int               @map("amount_minor")
  currencyCode String            @map("currency_code") @db.Char(3)
  interval     BillingInterval?
  isActive     Boolean           @default(true) @map("is_active")
  createdAt    DateTime          @default(now()) @map("created_at")

  project       Project               @relation(fields: [projectId], references: [id], onDelete: Restrict)
  orders        ProjectOrder[]
  subscriptions ProjectSubscription[]

  @@index([projectId])
  @@map("project_offerings")
}

model ProjectOrder {
  id                String             @id @default(uuid())
  projectId         String             @map("project_id")
  connectionId      String             @map("connection_id")
  offeringId        String             @map("offering_id")
  buyerEmail        String             @map("buyer_email") @db.VarChar(255)
  amountMinor       Int                @map("amount_minor")
  currencyCode      String             @map("currency_code") @db.Char(3)
  provider          PaymentProvider
  environment       PaymentEnvironment
  providerOrderId   String?            @unique @map("provider_order_id")
  providerPaymentId String?            @map("provider_payment_id")
  status            PaymentStatus      @default(pending)
  failureReason     String?            @map("failure_reason")
  paidAt            DateTime?          @map("paid_at")
  createdAt         DateTime           @default(now()) @map("created_at")
  updatedAt         DateTime           @updatedAt @map("updated_at")

  project    Project           @relation(fields: [projectId], references: [id], onDelete: Restrict)
  connection PaymentConnection @relation(fields: [connectionId], references: [id], onDelete: Restrict)
  offering   ProjectOffering   @relation(fields: [offeringId], references: [id], onDelete: Restrict)

  @@index([projectId, createdAt])
  @@map("project_orders")
}

model ProjectSubscription {
  id                     String             @id @default(uuid())
  projectId              String             @map("project_id")
  connectionId           String             @map("connection_id")
  offeringId             String             @map("offering_id")
  buyerEmail             String             @map("buyer_email") @db.VarChar(255)
  provider               PaymentProvider
  environment            PaymentEnvironment
  providerSubscriptionId String?            @unique @map("provider_subscription_id")
  status                 SubscriptionStatus @default(pending)
  currentPeriodStart     DateTime?          @map("current_period_start")
  currentPeriodEnd       DateTime?          @map("current_period_end")
  cancelAtCycleEnd       Boolean            @default(false) @map("cancel_at_cycle_end")
  canceledAt             DateTime?          @map("canceled_at")
  failureReason          String?            @map("failure_reason")
  createdAt              DateTime           @default(now()) @map("created_at")
  updatedAt              DateTime           @updatedAt @map("updated_at")

  project    Project           @relation(fields: [projectId], references: [id], onDelete: Restrict)
  connection PaymentConnection @relation(fields: [connectionId], references: [id], onDelete: Restrict)
  offering   ProjectOffering   @relation(fields: [offeringId], references: [id], onDelete: Restrict)

  @@index([projectId, createdAt])
  @@map("project_subscriptions")
}

// ───────────── Shared ─────────────

// Verified webhook events only. scope = 'platform' OR a PaymentConnection.id.
model ProviderEvent {
  id              String          @id @default(uuid())
  provider        PaymentProvider
  scope           String          @db.VarChar(64)
  providerEventId String          @map("provider_event_id")
  eventType       String          @map("event_type") @db.VarChar(100)
  headers         Json
  rawBody         String          @map("raw_body") @db.Text
  processedAt     DateTime?       @map("processed_at")
  note            String?
  error           String?
  receivedAt      DateTime        @default(now()) @map("received_at")

  @@unique([provider, scope, providerEventId])
  @@index([receivedAt])
  @@map("provider_events")
}
```

Push it (lab data is throwaway):
```bash
npx prisma db push --accept-data-loss
```

### 2.2 DAOs — follow `3.dao.md` for EVERY rule

Each DAO: class `{Model}DAO`, file `{model}-dao.ts`, constructor `(private prisma: PrismaClient | PrismaTransaction)`, co-located `types.ts` for input/filter types, `paginate()` for every `findMany`, include/select shapes as module-level constants with `satisfies` and `GetPayload`-derived exported types, single-table writes only, `DatabaseException` around create/update/upsert — constructed exactly the way Folio's existing DAOs do it (Folio maps Prisma `P2002` to `UniqueConstraintException`, `P2003` to `ForeignKeyConstraintException`, `P2025` to `ResourceNotFoundException`).

**Detecting duplicates in services:** catch `UniqueConstraintException` (from `@/lib/common/exceptions`) with `instanceof`. Never inspect Prisma error codes or messages in a service.

**Common** (`src/lib/common/dao/payments/`):

| DAO | Methods |
|---|---|
| `ProviderProductDAO` | `findByRef(scope, provider, environment, refType, refId)`, `create(data)` |
| `ProviderEventDAO` | `findById(id)`, `findByProviderEventId(provider, scope, providerEventId)`, `create(data)`, `markProcessed(id, note)` (sets `processedAt = now`, `note`, `error = null`), `markFailed(id, error)` (sets `error`, leaves `processedAt` null), `list(options)` — filters `{ provider?, scope? }`, ordered `receivedAt desc`, **select WITHOUT `headers` and `rawBody`** (`providerEventListSelect`) |

**Platform** (`src/lib/platform/dao/payments/`):

| DAO | Methods |
|---|---|
| `PlatformPlanPriceDAO` | `findById(id)`, `listActive(options)` (ordered `amountMinor asc`), `upsertByKey(planKey, interval, currencyCode, data)` (for seed) |
| `SubscriptionDAO` | `findById(id)`, `findByIdWithPlanPrice(id)`, `findByProviderSubscriptionId(ref)`, `create(data)`, `update(id, data)`, `list(options)` — filters `{ provider? }`, include `platformPlanPrice`, ordered `createdAt desc` |
| `AiCreditPurchaseDAO` | `findById(id)`, `findByProviderOrderId(ref)`, `create(data)`, `update(id, data)`, `list(options)` — filters `{ provider? }`, ordered `createdAt desc` |
| `PaymentDAO` | `findByProviderPaymentId(ref)`, `existsForSubscription(subscriptionId): Promise<boolean>`, `create(data)`, `list(options)` — filters `{ provider? }`, ordered `createdAt desc` |

**Platform, lab-only** (`src/lib/platform/dao/projects/`):

| DAO | Methods |
|---|---|
| `ProjectDAO` | `findById(id)`, `findByName(name)`, `create(data)`, `list(options)` ordered `createdAt asc` |

**Project** (`src/lib/project/dao/payments/`):

| DAO | Methods |
|---|---|
| `PaymentConnectionDAO` | Define `paymentConnectionSafeSelect` = every column **except `credentialsEnc`** (`satisfies Prisma.PaymentConnectionSelect`) and export `PaymentConnectionSafe`. Methods: `findById(id)` (safe), `findByProjectAndProvider(projectId, provider, environment)` (safe), `findWithCredentials(id)` → `{ id, projectId, provider, environment, isEnabled, credentialsEnc } \| null` — **the ONLY method that returns `credentialsEnc`**, `upsert(data)` keyed on `projectId_provider_environment` (create uses the explicit `id` from `data`; returns safe), `update(id, data)` (returns safe), `listByProject(projectId, options)` (safe) |
| `ProjectOfferingDAO` | `findById(id)`, `create(data)`, `listByProject(projectId, options)` — filters `{ isActive? }`, ordered `createdAt asc` |
| `ProjectOrderDAO` | `findById(id)`, `findByConnectionAndProviderOrderId(connectionId, ref)`, `create(data)`, `update(id, data)`, `list(options)` — filters `{ projectId, provider? }`, include `offering`, ordered `createdAt desc` |
| `ProjectSubscriptionDAO` | `findById(id)`, `findByConnectionAndProviderSubscriptionId(connectionId, ref)`, `create(data)`, `update(id, data)`, `list(options)` — filters `{ projectId, provider?, buyerEmail? }`, include `offering`, ordered `createdAt desc` |

### 2.3 Seed — follow `6.seed.md` (data file + script file, DAOs only, upserts, no hardcoded IDs)

Do NOT create anti-seed scripts or test helpers (no tests in this lab).

```
prisma/seed/
  static-seed.ts                       (entry: builds PrismaClient like connectors/prisma.ts, calls seedPlanPrices, disconnects)
  transactional-seed.ts                (entry: calls seedTestProjects)
  static/data/plan-prices.ts           export const PLAN_PRICES = [...] as const
  static/plan-prices.ts                seedPlanPrices(prisma) via PlatformPlanPriceDAO.upsertByKey
  transactional/data/test-projects.ts  export const TEST_PROJECTS = [...] as const
  transactional/test-projects.ts       seedTestProjects(prisma): findByName → create only if missing
  utils/test-identifiers.ts            export const TEST_PROJECT_NAMES = { ASHA: "Asha's Studio", MIA: 'Mia Designs' } as const
```

Data:
- `PLAN_PRICES`: `{ planKey: 'premium', displayName: 'Premium Monthly', interval: 'monthly', amountMinor: 49900, currencyCode: 'INR' }`, `{ planKey: 'pro', displayName: 'Pro Monthly', interval: 'monthly', amountMinor: 99900, currencyCode: 'INR' }`
- `TEST_PROJECTS`: `{ name: TEST_PROJECT_NAMES.ASHA, countryCode: 'IN' }`, `{ name: TEST_PROJECT_NAMES.MIA, countryCode: 'US' }` (Mia tests that Razorpay refuses non-IN creators)

Run `npm run seed:static && npm run seed:transactional` twice. The second run must not error or duplicate.

Acceptance: `npx prisma studio` shows 11 tables, 2 plan prices, 2 projects.

**STOP.**

---

## Step 3 — Core (framework-free)

All files in `src/lib/common/payments/core/`.

### 3.1 `types.ts` — create EXACTLY this

```ts
export type ProviderKey = 'razorpay' | 'dodo' | 'stripe' | 'paypal';
export type PaymentEnvironment = 'test' | 'live';
export type PaymentFlow = 'platform' | 'project';
export type BillingInterval = 'monthly' | 'yearly';
export type CheckoutMode = 'one_time' | 'subscription';

export interface Money {
  amountMinor: number; // integer, minor units
  currency: string;    // ISO 4217, uppercase
}

export interface ProviderCapabilities {
  key: ProviderKey;
  label: string;
  implemented: boolean;
  flows: PaymentFlow[];
  receiverCountries: string[] | '*';
  payerCountries: string[] | '*';
  supportsSubscriptions: boolean;
  supportsCustomAmount: boolean;
}

export interface RazorpayModalOptions {
  key: string;
  name: string;
  description: string;
  order_id?: string;
  subscription_id?: string;
  amount?: number;
  currency?: string;
  prefill?: { email?: string };
  notes?: Record<string, string>;
}

export type CheckoutInstruction =
  | { kind: 'razorpay_modal'; options: RazorpayModalOptions }
  | { kind: 'redirect'; url: string };

export interface CheckoutStart {
  providerRef: string;
  instruction: CheckoutInstruction;
}

export type PaymentStatus = 'pending' | 'paid' | 'failed';
export type SubscriptionStatus = 'pending' | 'active' | 'halted' | 'cancelled' | 'completed';

export interface PaymentStatusResult {
  status: PaymentStatus;
  paymentId?: string;
}

export interface SubscriptionStatusResult {
  status: SubscriptionStatus;
  currentPeriodStart?: Date;
  currentPeriodEnd?: Date;
}

export interface ClientConfirmation {
  kind: 'order' | 'subscription';
  providerRef: string;
  paymentId: string;
  signature: string;
}

export interface OneTimeCheckoutInput {
  amount: Money;
  description: string;
  receipt: string;
  buyerEmail?: string;
  notes?: Record<string, string>;
}

export interface EnsureProductInput {
  name: string;
  amount: Money;
  interval: BillingInterval;
}

export interface SubscriptionCheckoutInput {
  productRef: string;
  totalCycles: number;
  description: string;
  buyerEmail?: string;
  notes?: Record<string, string>;
}

export type NormalizedEventType =
  | 'payment.succeeded'
  | 'payment.failed'
  | 'subscription.activated'
  | 'subscription.charged'
  | 'subscription.cancelled'
  | 'subscription.halted'
  | 'subscription.completed'
  | 'ignored';

export interface NormalizedEvent {
  providerEventId: string;
  rawType: string;
  type: NormalizedEventType;
  orderRef?: string;
  subscriptionRef?: string;
  paymentId?: string;
  amount?: Money;
  subscriptionPeriod?: { start: Date; end: Date };
  occurredAt: Date;
}
```

### 3.2 `errors.ts`

Four classes extending `Error`. Each sets `this.name` to **its own class name** (`4.service.md` §6). Messages are user-safe.
- `PaymentValidationError(message)`
- `ProviderNotImplementedError(provider)` → `Payment provider "<provider>" is not available yet`
- `InvalidPaymentSignatureError(provider)` → `Payment signature could not be verified`
- `PaymentProviderError(provider, message, cause?)` → keeps `provider` and `cause` as public fields; message `<Label> request failed: <message>`

### 3.3 `crypto-utils.ts`

```ts
import { createHmac, timingSafeEqual } from 'node:crypto';

export function hmacSha256Hex(secret: string, data: string): string {
  return createHmac('sha256', secret).update(data).digest('hex');
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}
```

### 3.4 `credentials-cipher.ts` — AES-256-GCM, format `v1:<iv>:<tag>:<ciphertext>` (base64 parts)

```ts
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { PaymentValidationError } from './errors';

const VERSION = 'v1';

function assertKey(key: Buffer): void {
  if (key.length !== 32) throw new PaymentValidationError('Encryption key must be 32 bytes');
}

export function encryptJson(value: unknown, key: Buffer, aad: string): string {
  assertKey(key);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(aad, 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString('base64'), tag.toString('base64'), ciphertext.toString('base64')].join(':');
}

export function decryptJson<T>(payload: string, key: Buffer, aad: string): T {
  assertKey(key);
  const [version, ivB64, tagB64, ctB64] = payload.split(':');
  if (version !== VERSION || !ivB64 || !tagB64 || !ctB64) {
    throw new PaymentValidationError('Unsupported credentials format');
  }
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'));
  decipher.setAAD(Buffer.from(aad, 'utf8'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  const plain = Buffer.concat([decipher.update(Buffer.from(ctB64, 'base64')), decipher.final()]);
  return JSON.parse(plain.toString('utf8')) as T;
}
```

### 3.5 `provider.ts` — interface + template-method base class

```ts
export interface PaymentProvider {
  readonly capabilities: ProviderCapabilities;
  createOneTimeCheckout(input: OneTimeCheckoutInput): Promise<CheckoutStart>;
  ensureProduct(input: EnsureProductInput): Promise<{ providerRef: string }>;
  createSubscription(input: SubscriptionCheckoutInput): Promise<CheckoutStart>;
  cancelSubscription(subscriptionRef: string, opts: { atCycleEnd: boolean }): Promise<void>;
  getPaymentStatus(orderRef: string): Promise<PaymentStatusResult>;
  getSubscriptionStatus(subscriptionRef: string): Promise<SubscriptionStatusResult>;
  verifyClientConfirmation(c: ClientConfirmation): boolean;
  parseWebhook(rawBody: string, headers: Record<string, string>): NormalizedEvent;
  verifyCredentials(): Promise<boolean>;
}
```

`abstract class BasePaymentProvider implements PaymentProvider`:
- `abstract readonly capabilities`.
- Public async methods (except `verifyCredentials`): validate → `return this.wrap(() => this.doX(...))`.
  - `createOneTimeCheckout`, `ensureProduct`: `assertMoney(input.amount)` first.
  - `createSubscription`: `totalCycles` integer ≥ 1, else `PaymentValidationError`.
  - `cancelSubscription`, `getPaymentStatus`, `getSubscriptionStatus`: non-empty ref, else `PaymentValidationError`.
- `verifyClientConfirmation(c)` → `this.doVerifyClientConfirmation(c)` (sync, no wrap).
- `parseWebhook(rawBody, headers)` (template):
  1. `if (!this.verifyWebhookSignature(rawBody, headers)) throw new InvalidPaymentSignatureError(this.capabilities.key);`
  2. `const payload: unknown = JSON.parse(rawBody);`
  3. `return this.toNormalizedEvent(payload, headers);`
- `verifyCredentials()` → `try { await this.doVerifyCredentials(); return true; } catch { return false; }`
- `private async wrap<T>(fn)` → rethrow `PaymentValidationError` / `PaymentProviderError` as-is; wrap everything else in `PaymentProviderError(this.capabilities.key, describeError(e), e)`.
- `assertMoney(m)`: `Number.isInteger(m.amountMinor) && m.amountMinor > 0` and `/^[A-Z]{3}$/.test(m.currency)`.
- `describeError(e)`: Razorpay SDK errors carry `error.description` → return it; else `Error.message`; else `'Unknown provider error'`.
- Protected abstract: `doCreateOneTimeCheckout`, `doEnsureProduct`, `doCreateSubscription`, `doCancelSubscription`, `doGetPaymentStatus`, `doGetSubscriptionStatus`, `doVerifyClientConfirmation`, `doVerifyCredentials` (`Promise<void>`, throws if invalid), `verifyWebhookSignature`, `toNormalizedEvent`.

Headers passed to adapters always have **lowercase** keys.

### 3.6 `adapters/razorpay.ts`

Exports:
- `RAZORPAY_CAPABILITIES` = `{ key: 'razorpay', label: 'Razorpay', implemented: true, flows: ['platform', 'project'], receiverCountries: ['IN'], payerCountries: ['IN'], supportsSubscriptions: true, supportsCustomAmount: true }`
- `interface RazorpayCredentials { keyId: string; keySecret: string; webhookSecret: string }`
- `parseRazorpayCredentials(value: unknown): RazorpayCredentials` — object with three non-empty strings, else `PaymentValidationError('Invalid Razorpay credentials')`.
- `class RazorpayProvider extends BasePaymentProvider`, constructor `(credentials, environment)`:
  - `test` requires `keyId` starting `rzp_test_`; `live` requires `rzp_live_`; else `PaymentValidationError('<env> environment requires <prefix> keys')`.
  - `new Razorpay({ key_id, key_secret })` kept private.

| Method | Implementation |
|---|---|
| `doCreateOneTimeCheckout` | `orders.create({ amount: amountMinor, currency, receipt, notes })` → `{ providerRef: order.id, instruction: { kind: 'razorpay_modal', options: { key: keyId, name: 'Payments Lab', description, order_id: order.id, amount: amountMinor, currency, prefill: { email: buyerEmail }, notes } } }` |
| `doEnsureProduct` | `plans.create({ period: interval, interval: 1, item: { name, amount: amountMinor, currency } })` → `{ providerRef: plan.id }` |
| `doCreateSubscription` | `subscriptions.create({ plan_id: productRef, total_count: totalCycles, quantity: 1, customer_notify: 1, notes })` → `{ providerRef: sub.id, instruction: { kind: 'razorpay_modal', options: { key: keyId, name: 'Payments Lab', description, subscription_id: sub.id, prefill: { email: buyerEmail }, notes } } }` |
| `doCancelSubscription` | `subscriptions.cancel(ref, atCycleEnd)` |
| `doGetPaymentStatus` | `orders.fetch(ref)` and `orders.fetchPayments(ref)`. Any item `status === 'captured'` → `{ status: 'paid', paymentId: item.id }`. Else `order.status === 'paid'` → `{ status: 'paid' }`. Else items non-empty and ALL `status === 'failed'` → `{ status: 'failed' }`. Else `{ status: 'pending' }`. |
| `doGetSubscriptionStatus` | `subscriptions.fetch(ref)` → map status (table below); periods from `current_start`/`current_end` (unix seconds → `new Date(s * 1000)`, only when not null). |
| `doVerifyClientConfirmation` | order: `safeEqual(hmacSha256Hex(keySecret, providerRef + '\|' + paymentId), signature)`. subscription: `safeEqual(hmacSha256Hex(keySecret, paymentId + '\|' + providerRef), signature)`. **Reversed order for subscriptions.** |
| `doVerifyCredentials` | `orders.all({ count: 1 })` |
| `verifyWebhookSignature` | `const sig = headers['x-razorpay-signature']; return !!sig && safeEqual(hmacSha256Hex(webhookSecret, rawBody), sig);` |
| `toNormalizedEvent` | Mapping below. `providerEventId` = `headers['x-razorpay-event-id']` (missing → `PaymentValidationError('Missing x-razorpay-event-id')`). `occurredAt` = `new Date(payload.created_at * 1000)`. |

Razorpay subscription status → ours: `created`/`authenticated`/`pending` → `pending`; `active` → `active`; `halted`/`paused` → `halted`; `cancelled` → `cancelled`; `completed`/`expired` → `completed`.

Webhook mapping (entities at `payload.payload.payment.entity`, `.order.entity`, `.subscription.entity`):

| Razorpay `event` | `type` | Fields |
|---|---|---|
| `payment.captured` | `payment.succeeded` | `orderRef` = payment.order_id, `paymentId` = payment.id, `amount` = { payment.amount, payment.currency } |
| `order.paid` | `payment.succeeded` | `orderRef` = order.id, `paymentId` = payment.id, `amount` from payment |
| `payment.failed` | `payment.failed` | `orderRef` = payment.order_id, `paymentId` = payment.id |
| `subscription.activated` | `subscription.activated` | `subscriptionRef`, `subscriptionPeriod` (if both present) |
| `subscription.charged` | `subscription.charged` | `subscriptionRef`, `paymentId`, `amount`, `subscriptionPeriod` |
| `subscription.cancelled` / `.halted` / `.completed` | same name | `subscriptionRef` |
| anything else | `ignored` | — |

Read the payload with optional chaining and small local type guards. No zod in core.

### 3.7 `factory.ts`

`REGISTRY` (array order = selection priority):
1. razorpay — `RAZORPAY_CAPABILITIES`, `create: (c, env) => new RazorpayProvider(parseRazorpayCredentials(c), env)`
2. dodo — `{ label: 'Dodo Payments', implemented: false, flows: ['platform'], receiverCountries: '*', payerCountries: '*', supportsSubscriptions: true, supportsCustomAmount: true }`
3. stripe — `{ label: 'Stripe', implemented: false, flows: ['project'], ... '*' ... }`
4. paypal — `{ label: 'PayPal', implemented: false, flows: ['project'], ... '*' ... }`

Exports: `isProviderKey(value)`, `listProviders(flow?)`, `getCapabilities(key)`, `createProvider(key, credentials, environment)` (no `create` → `ProviderNotImplementedError`), `countryAllowed(list, country)`.

### 3.8 `selector.ts`

```ts
export interface SelectionInput {
  flow: PaymentFlow;
  mode: CheckoutMode;
  payerCountry: string;
  receiverCountry: string;
  allowed?: ProviderKey[];
}
export type SelectionResult =
  | { provider: ProviderKey; reason: string }
  | { provider: null; reason: string };
export function selectProvider(input: SelectionInput): SelectionResult;
```

Iterate `listProviders(flow)`. Record the FIRST failing check per provider:
1. `allowed` given and key not in it → `"<key>: not connected"`
2. not implemented → `"<key>: not implemented yet"`
3. receiver country not allowed → `"<key>: cannot receive payments in <country>"`
4. payer country not allowed → `"<key>: does not accept payers from <country>"`
5. subscription mode and `!supportsSubscriptions` → `"<key>: no subscriptions"`

First passing → `{ provider, reason: "<label> selected for payer <payer>, receiver <receiver>" }`. None → `{ provider: null, reason: reasons.join('; ') }`.

Acceptance: lint passes (no restricted imports in core); `npx tsc --noEmit` passes.

**STOP.**

---

## Step 4 — Platform services, common services, platform routes, platform webhook

### 4.1 Domain errors — `4.service.md` §6 + `5.apis.md`

Create the classes below (own `this.name`, user-safe messages, context in constructors) and **add every one to `ERROR_STATUS_BY_NAME`** in the copied `api-error-handler.ts`:

| File | Class | Status |
|---|---|---|
| `core/errors.ts` | `PaymentValidationError` | 400 |
| | `ProviderNotImplementedError` | 400 |
| | `InvalidPaymentSignatureError` | 400 |
| | `PaymentProviderError` | 502 |
| `common/services/payments/errors.ts` | `ProviderEventNotFoundError(id)` | 404 |
| `platform/services/payments/errors.ts` | `PlanPriceNotFoundError(id)` | 404 |
| | `CreditPurchaseNotFoundError(id)` | 404 |
| | `PlatformSubscriptionNotFoundError(id)` | 404 |
| | `InvalidCreditAmountError(credits)` | 400 |
| | `NoPaymentProviderAvailableError(reason)` | 400 |
| | `PaymentNotStartedError(recordId)` | 409 |

(Project-side errors are added in Step 6.)

### 4.2 `common/services/payments/payment-config.ts` (helper, no class)

```ts
export const PLATFORM_RECEIVER_COUNTRY = 'IN';
export const PLATFORM_CURRENCY = 'INR';
export const CREDIT_RATE_MINOR = 50;             // 50 paise per credit
export const CREDIT_QUICK_PICKS = [100, 250, 500, 1000] as const;
export const MIN_CREDITS = 100;
export const MAX_CREDITS = 100000;
export const SUBSCRIPTION_TOTAL_CYCLES = { monthly: 12, yearly: 3 } as const;
export const PAYER_COUNTRIES = ['IN', 'US', 'GB', 'DE', 'AE', 'SG'] as const;
```
Functions: `getPaymentEnvironment()`, `getPlatformCredentials(provider)` (razorpay → `{ keyId, keySecret, webhookSecret }` from env; else `ProviderNotImplementedError`), `getEncryptionKey()` (`Buffer.from(env.CREDENTIALS_ENCRYPTION_KEY, 'base64')`, must be 32 bytes), `getPlatformProvider(provider)` → `createProvider(provider, getPlatformCredentials(provider), getPaymentEnvironment())`, `getAppBaseUrl()`.

### 4.3 `common/services/payments/payment-transitions.ts` (helper)

- `canMovePayment(from, to)`: allowed `pending→paid`, `pending→failed`, `failed→paid`. Same status → false. `paid` is terminal.
- `canMoveSubscription(from, to)`: same → false; from `cancelled`/`completed` → false; else true.

### 4.4 `common/services/payments/provider-product-service.ts` — COMPOSABLE

Constructor `(prisma: PrismaClient | PrismaTransaction)`, holds `ProviderProductDAO`. Never calls `$transaction`.

`ensure({ scope, provider, environment, refType, refId, adapter, product }): Promise<string>`
1. `findByRef` → return `providerRef` if found.
2. `adapter.ensureProduct(product)` (external call — this method must never be called inside a transaction).
3. `create` the row → return `providerRef`.
4. If create throws `UniqueConstraintException` (another request created the same row first) → `findByRef` again and return it.

### 4.5 `platform/services/payments/platform-payment-service.ts` — ORCHESTRATOR

Constructor `(prisma: PrismaClient)`; constructs `PlatformPlanPriceDAO`, `SubscriptionDAO`, `AiCreditPurchaseDAO`, `PaymentDAO`, `ProviderProductService`. Every method uses the numbered story pattern.

**Read methods (called by pages):**
- `listPlanPrices()` → `listActive()` data.
- `getSelectionPreview(payerCountry)` → `{ oneTime: SelectionResult, subscription: SelectionResult }` (receiver = `PLATFORM_RECEIVER_COUNTRY`).
- `listCreditPurchases({ provider?, pagination })`, `listSubscriptions({ provider?, pagination })`, `listPayments({ provider?, pagination })` → `PaginationResult` from the DAOs.

**Write methods:**
- `resolveProvider(gateway: ProviderKey | 'auto', payerCountry, mode)` (private):
  - `auto` → `selectProvider(...)`; `null` → `NoPaymentProviderAvailableError(reason)`.
  - explicit → must be implemented with `flows.includes('platform')`, else `ProviderNotImplementedError`.
  - returns `{ provider, selectionReason? }`.
- `startCreditPurchase({ gateway, payerCountry, credits, kind })`:
  1. `credits` integer in `[MIN_CREDITS, MAX_CREDITS]`; `kind === 'fixed'` requires a value in `CREDIT_QUICK_PICKS`. Else `InvalidCreditAmountError`.
  2. Resolve provider (`one_time`).
  3. `amountMinor = credits * CREDIT_RATE_MINOR`.
  4. Create `AiCreditPurchase` (`pending`).
  5. `adapter.createOneTimeCheckout({ amount: { amountMinor, currency: PLATFORM_CURRENCY }, description: `${credits} AI credits`, receipt: purchase.id, notes: { flow: 'platform', recordId: purchase.id } })`. On error → update `status: 'failed', failureReason: message`, rethrow.
  6. Update `providerOrderId`. Return `{ recordId, provider, selectionReason, instruction }`.
- `startSubscription({ gateway, payerCountry, planPriceId })`:
  1. Plan price exists and active, else `PlanPriceNotFoundError`.
  2. Resolve provider (`subscription`).
  3. `productRef = providerProductService.ensure({ scope: 'platform', refType: 'plan_price', refId: planPrice.id, product: { name: displayName, amount, interval }, adapter, ... })`.
  4. Create `Subscription` (`pending`).
  5. `adapter.createSubscription({ productRef, totalCycles: SUBSCRIPTION_TOTAL_CYCLES[interval], description: displayName, notes: { flow: 'platform', recordId } })`. On error → mark failed, rethrow.
  6. Update `providerSubscriptionId`. Return `{ recordId, provider, selectionReason, instruction }`.
- `cancelSubscription(id, atCycleEnd)`: load (404), requires `providerSubscriptionId` (else `PaymentNotStartedError`), `adapter.cancelSubscription`, update `cancelAtCycleEnd`, then `refreshSubscription(id)`.
- `refreshCreditPurchase(id)`: load (404); no `providerOrderId` → return as-is; `adapter.getPaymentStatus` → `applyPurchaseStatus`. Return updated row.
- `syncCreditPurchase(id)`: load (404); if `pending` → `refreshCreditPurchase(id)`; else return as-is. (Used by the return page's GET; safe to repeat.)
- `refreshSubscription(id)` / `syncSubscription(id)`: same pattern with `getSubscriptionStatus`; status changes only if `canMoveSubscription`; set `canceledAt = now` when moving to `cancelled`; always update periods when provided.
- `confirmCreditPurchase(id, { paymentId, signature })` / `confirmSubscription(id, { paymentId, signature })`:
  1. Load (404); provider ref must exist (`PaymentNotStartedError`).
  2. `adapter.verifyClientConfirmation(...)` false → `InvalidPaymentSignatureError`.
  3. Return `refresh*` result. **Never mark paid from the client signature alone.**
- `applyEvent(event: NormalizedEvent): Promise<string>` — returns a short note:
  - `payment.succeeded` / `payment.failed` → find purchase by `orderRef`; none → `'no matching purchase'`; else `applyPurchaseStatus(purchase, succeeded ? 'paid' : 'failed', event.paymentId)`.
  - `subscription.*` → find by `subscriptionRef`; none → `'no matching subscription'`. Apply (check `canMoveSubscription` first):
    - `activated` → `active` + periods.
    - `charged` → `active` + periods, and record a `Payment` (see transaction below) with kind `subscription_initial` if `existsForSubscription` is false, else `subscription_renewal`.
    - `cancelled` → `cancelled` + `canceledAt`; `halted` → `halted`; `completed` → `completed`.
  - `ignored` → `'ignored'`.
- `applyPurchaseStatus(purchase, to, paymentId?)` (private):
  1. `!canMovePayment(purchase.status, to)` → return unchanged.
  2. `to !== 'paid'` → `update(status)` and return.
  3. `to === 'paid'` → `$transaction(async tx => { ... })` with DAOs **re-instantiated from `tx`**, sequential awaits:
     1. `purchaseDAO.update(id, { status: 'paid', paidAt: now, providerPaymentId })`
     2. if `paymentId` and `paymentDAO.findByProviderPaymentId(paymentId)` is null → `paymentDAO.create({ kind: 'one_time', aiCreditPurchaseId, ... })`
- The subscription `charged` path uses the same transaction shape (`subscriptionDAO.update` then check-then-create `Payment`).

Note: a rare race on the `Payment` unique index fails the transaction; the webhook returns 500 and Razorpay's retry resolves it. Do not catch it inside the transaction.

### 4.6 `common/services/payments/payment-webhook-service.ts` — ORCHESTRATOR

Constructor `(prisma: PrismaClient)`; constructs `ProviderEventDAO`, `PlatformPaymentService`. (The project part is added in Step 6.)

`ingest({ provider, connectionId?, rawBody, headers }): Promise<'processed' | 'duplicate'>`
1. Build the adapter: platform → `getPlatformProvider(provider)`. (`connectionId` → Step 6; until then throw `PaymentValidationError('BYOP webhooks not enabled yet')`.)
2. `event = adapter.parseWebhook(rawBody, headers)` — throws `InvalidPaymentSignatureError` on a bad signature. **No DB access before this line** for the platform scope.
3. `scope = connectionId ?? 'platform'`.
4. `existing = providerEventDAO.findByProviderEventId(provider, scope, event.providerEventId)`. If `existing?.processedAt` → return `'duplicate'`.
5. `row = existing ?? providerEventDAO.create({ provider, scope, providerEventId, eventType: event.rawType, headers, rawBody })`. If create throws `UniqueConstraintException` (a concurrent delivery created it first) → re-find and continue with that row.
6. `try { note = await platformPaymentService.applyEvent(event); await providerEventDAO.markProcessed(row.id, note); return 'processed'; } catch (e) { await providerEventDAO.markFailed(row.id, message); throw e; }`

`reprocess(eventId)`: load (`ProviderEventNotFoundError`); rebuild the adapter the same way; `parseWebhook(row.rawBody, row.headers)` (Razorpay signatures have no timestamp, so stored events re-verify); apply; `markProcessed` or `markFailed` + rethrow.

`listEvents({ provider?, scope?, pagination })`, `getEvent(id)` (404) → read methods for the Events page.

### 4.7 Schemas — `5.apis.md` (location, plain body schemas, JSDoc "Used by", export schema + type)

- `src/schemas/platform/payments/credit-purchase.schema.ts` → `creditPurchaseCreateSchema = z.object({ gateway: z.string().min(1), payerCountry: z.string().length(2), credits: z.number().int(), kind: z.enum(['fixed', 'custom']) })`. (Range rules live in the service.)
- `src/schemas/platform/payments/subscription.schema.ts` → `platformSubscriptionCreateSchema = z.object({ gateway, payerCountry, planPriceId: z.string().uuid() })`, `subscriptionCancelSchema = z.object({ atCycleEnd: z.boolean() })`.
- `src/schemas/common/payments/payment-confirmation.schema.ts` → `paymentConfirmationSchema = z.object({ paymentId: z.string().min(1), signature: z.string().min(1) })`.

### 4.8 Routes — `5.apis.md` standard structure, `ApiResponse<T>`, `handleRouteError(error, '<METHOD> <path>')`

Every route constructs the service with `new XService(prisma)` (prisma from `@/lib/common/connectors/prisma`).

| Method & path | Body | Service call | Response data |
|---|---|---|---|
| `POST /api/platform/payments/credit-purchases` | `creditPurchaseCreateSchema` | `startCreditPurchase` | `{ recordId, provider, selectionReason, instruction }` (201) |
| `GET /api/platform/payments/credit-purchases/[id]` | — | `syncCreditPurchase` | the purchase |
| `POST /api/platform/payments/credit-purchases/[id]/confirm` | `paymentConfirmationSchema` | `confirmCreditPurchase` | the purchase |
| `POST /api/platform/payments/credit-purchases/[id]/refresh` | — | `refreshCreditPurchase` | the purchase |
| `POST /api/platform/payments/subscriptions` | `platformSubscriptionCreateSchema` | `startSubscription` | same shape as credits (201) |
| `GET /api/platform/payments/subscriptions/[id]` | — | `syncSubscription` | the subscription |
| `POST /api/platform/payments/subscriptions/[id]/confirm` | `paymentConfirmationSchema` | `confirmSubscription` | the subscription |
| `POST /api/platform/payments/subscriptions/[id]/refresh` | — | `refreshSubscription` | the subscription |
| `POST /api/platform/payments/subscriptions/[id]/cancel` | `subscriptionCancelSchema` | `cancelSubscription` | the subscription |
| `POST /api/platform/payments/events/[id]/reprocess` | — | `reprocess` | `null` |

`gateway` must be `'auto'` or `isProviderKey`, checked in the service (`resolveProvider`), not in the route.

**Webhook route** `src/app/api/webhooks/razorpay/route.ts` — exempt from `ApiResponse` and `handleRouteError`:
```ts
export async function POST(request: NextRequest): Promise<NextResponse> {
  const rawBody = await request.text();
  const headers = Object.fromEntries([...request.headers.entries()].map(([k, v]) => [k.toLowerCase(), v]));
  try {
    const service = new PaymentWebhookService(prisma);
    await service.ingest({ provider: 'razorpay', rawBody, headers });
    return NextResponse.json({ received: true }, { status: 200 });
  } catch (error: unknown) {
    log('POST /api/webhooks/razorpay error', error, 'error');
    if (error instanceof Error && error.name === 'InvalidPaymentSignatureError') {
      return NextResponse.json({ error: 'Invalid signature' }, { status: 400 });
    }
    if (error instanceof Error && error.name === 'PaymentValidationError') {
      return NextResponse.json({ received: true }, { status: 200 }); // retrying will never succeed
    }
    return NextResponse.json({ error: 'Processing failed' }, { status: 500 }); // provider retries
  }
}
```
Read the body with `request.text()` exactly once. Never `JSON.parse` in the route.

Delete the old `src/app/api/webhooks/[provider]/route.ts` (if still present).

**Manual testing files (rule 18):** `http/platform/payments/credit-purchases.http`, `http/platform/payments/subscriptions.http`, `http/platform/payments/events.http` (reprocess), `http/webhooks/razorpay.http` (fake signature → 400).

Acceptance (curl, real test keys in `.env`):
- `POST /api/platform/payments/credit-purchases` with `{"gateway":"razorpay","payerCountry":"IN","credits":500,"kind":"fixed"}` → `{ success: true, data: { instruction: { options: { order_id: "order_..." } } } }`.
- Same with `"gateway":"auto","payerCountry":"US"` → 400 with the selector reason.
- `"credits":123,"kind":"fixed"` → 400 `InvalidCreditAmountError` message.
- `POST /api/webhooks/razorpay -d '{}'` → 400, and **no** `provider_events` row.

**STOP.**

---

## Step 5 — Shell, Platform UI, checkout runner, return page

Follow §1.4 for pages, `3.hooks.md` for hooks, `5.forms.md` + §1.5 for forms, `6.pagination.md` (SSR variant) for lists.

### 5.1 Common client pieces

- `src/components/common/navigation/link-tabs.tsx` (client): props `items: { href; label; disabled? }[]`, `matchPrefix?`. `next/link` styled as tabs; active via `usePathname()`. Disabled items render greyed with "· soon", not links.
- `src/components/common/payments/status-badge.tsx`: paid/active → default; pending → secondary; failed/halted → destructive; cancelled/completed → outline.
- `src/lib/common/helpers/money.ts`: `formatMoney(amountMinor, currency)` → `Intl.NumberFormat('en-IN', { style: 'currency', currency }).format(amountMinor / 100)`.
- `src/types/razorpay-checkout.d.ts`: `declare global { interface Window { Razorpay: new (options: Record<string, unknown>) => { open(): void; on(event: string, cb: (resp: any) => void): void } } } export {};`
- `src/lib/common/payments/client/run-checkout.ts` (client-only module, NOT in `core/`):
  `runCheckout(instruction, { onSuccess({ paymentId, signature }), onDismiss(), onFailure(message) })`
  - `redirect` → `window.location.assign(url)`.
  - `razorpay_modal` → load `https://checkout.razorpay.com/v1/checkout.js` once (append `<script>`, await `onload`, reuse if `window.Razorpay` exists) → `new window.Razorpay({ ...options, handler: r => onSuccess({ paymentId: r.razorpay_payment_id, signature: r.razorpay_signature }), modal: { ondismiss: onDismiss } })` → `rzp.on('payment.failed', r => onFailure(r.error.description))` → `rzp.open()`.

### 5.2 Hooks (`3.hooks.md`: `apiFetch`, `z.infer` input types, toasts in hooks, naming)

`src/hooks/platform/payments/`:
- `use-start-credit-purchase.ts` → `useStartCreditPurchase()` (POST; `onError` toast)
- `use-start-platform-subscription.ts` → `useStartPlatformSubscription()`
- `use-confirm-credit-purchase.ts`, `use-confirm-platform-subscription.ts` (mutation input `{ id, paymentId, signature }`)
- `use-refresh-credit-purchase.ts`, `use-refresh-platform-subscription.ts` (success toast "Status refreshed")
- `use-cancel-platform-subscription.ts` (success toast "Subscription cancelled")
- `use-reprocess-provider-event.ts`

`src/hooks/common/payments/`:
- `use-payment-record-status.ts` → `usePaymentRecordStatus(url: string | null)`: `useQuery` on `apiFetch(url)` with key `['payment-record', url]`, `enabled: !!url`, `refetchInterval: (query) => query.state.data?.status === 'pending' && query.state.dataUpdateCount < 15 ? 2000 : false`.
- `use-checkout-flow.ts` → `useCheckoutFlow()` returns `run({ start, confirm, returnKind, recordUrl })`:
  1. `const started = await start()` (a start mutation's `mutateAsync`; it already toasts errors — just return on failure);
  2. `runCheckout(started.instruction, …)`;
  3. success → `await confirm({ id: started.recordId, paymentId, signature })`, then `router.push('/checkout/return?url=' + encodeURIComponent(recordUrl(started.recordId)) + '&back=' + encodeURIComponent(pathname))`;
  4. dismiss → `toast('Checkout closed — the payment stays pending')`; failure → `toast.error(message)`.

Components call `router.refresh()` in mutation `onSuccess` callbacks (UI concern) so server-rendered lists update.

### 5.3 Shell

- `src/app/layout.tsx`: header "Payments Lab" + badge `test mode`; `<LinkTabs matchPrefix items={[Platform → /platform, BYOP → /byop, Events → /events]} />`; children in `max-w-5xl` container.
- `src/app/page.tsx` and the platform index page → `redirect('/platform/auto')`.

### 5.4 Platform page — `/platform/[gateway]` (server component)

Search params (parse at the entry with `url-parsers.ts`, per `6.pagination.md`): `payer` (one of `PAYER_COUNTRIES`, default `IN`), `ppage` (purchases), `spage` (subscriptions), `paypage` (payments).

- `gateway` must be `'auto'` or a key in `listProviders('platform')`, else `notFound()`.
- Gateway tabs: `Auto` + `listProviders('platform')` (disabled when not implemented). Tab links keep the `payer` param.
- Not implemented → Card "Not implemented yet".
- Otherwise render (server-side data via `new PlatformPaymentService(prisma)`):
  1. **Payer country** select (client component) that updates `?payer=` via `router.push` (URL state, not client state).
  2. **Auto only:** a muted line with `getSelectionPreview(payer)`: "One-time: <reason> · Subscription: <reason>".
  3. **Subscription card**: plans from `listPlanPrices()`; each row: name, `formatMoney`/month, Subscribe button (client) → `useCheckoutFlow().run({ start: () => startSub.mutateAsync({ gateway, payerCountry: payer, planPriceId }), confirm: confirmSub.mutateAsync, recordUrl: id => `/api/platform/payments/subscriptions/${id}` })`.
  4. **One-time (fixed) card** (client): quick-pick buttons with a selected state, computed price, Buy → same flow with `kind: 'fixed'`.
  5. **Custom amount card**: `CustomCreditsForm` per `5.forms.md` — RHF + `zodResolver(creditPurchaseCreateSchema)`, form values type imported from the schema file, only `credits` rendered (gateway, payerCountry, kind set via defaults; `credits` bound per §1.5), live computed price, submit → same flow with `kind: 'custom'`. (Range errors come back from the service as a toast.)
  6. **Activity** (server components, each with `SSRPagination` using its own `pageParam`):
     - Purchases: Kind, Credits, Amount, Status, Order ref, Created, ↻ (client button → refresh hook → `router.refresh()`).
     - Subscriptions: Plan, Status, Period end, Sub ref, ↻, Cancel (`{ atCycleEnd: false }`).
     - Payments: Kind, Amount, Payment ref, Created.
     - Filter by `provider = gateway` unless `auto`.

### 5.5 Return page — `/checkout/return` (client)

Reads `url` and `back` from search params. `usePaymentRecordStatus(url)`. Shows "Confirming payment…" while `pending`, then the `StatusBadge` and a "Back" link to `back`. After 15 polls still pending → "Still pending — the webhook or the ↻ button will update it later".

Acceptance (manual):
1. `/platform/razorpay` → Buy 500 credits → test checkout → return page shows **paid** → Activity shows the purchase paid and a `one_time` payment.
2. Custom 737 credits → ₹368.50 → paid.
3. Close the modal without paying → toast; row stays pending.
4. Subscribe Premium → return page shows **active** (or note if it stays pending until the webhook).
5. `/platform/auto?payer=US` → preview explains why nothing is available; Buy shows the 400 message as a toast.
6. `/platform/dodo` → "Not implemented yet".

**STOP.**

---

## Step 5b — UI revamp (shadcn only)

Restyle everything built in Step 5 to rule 19. Behaviour must not change. Add components as needed: `npx shadcn@latest add tabs separator skeleton alert tooltip toggle-group`.

1. **Page header** on every page: title (`h1`, `text-2xl font-semibold tracking-tight`) + one-line description (`text-muted-foreground`) + `Separator`.
2. **Navigation:** top tabs and gateway tabs use shadcn `Tabs` / `TabsList` / `TabsTrigger` visuals, rendering `Link`s via the composition prop (rule 19). Active tab from the pathname. Disabled providers render a disabled trigger with a `Tooltip` "Not implemented yet".
3. **Cards:** always `CardHeader` (`CardTitle` + `CardDescription`), `CardContent`, `CardFooter` for actions. Checkout cards in a responsive grid (`grid gap-6 md:grid-cols-2`); Subscription card spans full width.
4. **Quick picks:** `ToggleGroup` (single) instead of buttons. Price shown as a large `formatMoney` value with "≈ N credits" muted underneath.
5. **Payer country:** `Select` in the page header's right side, labelled "Simulate payer country".
6. **Auto tab selection preview:** an `Alert` (default variant) with title "Selector" and the two reasons as lines.
7. **"Not implemented yet":** an `Alert` with an explanatory description, not a bare card.
8. **Activity:** one `Card` with `Tabs` (Purchases / Subscriptions / Payments), each tab a `Table` + `SSRPagination`. Provider refs in `font-mono text-xs`, truncated, full value in a `Tooltip`. Status always `StatusBadge`. Row actions (↻, Cancel) as `Button size="icon" variant="ghost"` with a `Tooltip`. Empty table → a single muted row "No records yet".
9. **Suspense fallbacks:** `Skeleton` rows matching the table shape.
10. **Return page:** centred `Card` (`max-w-md mx-auto`), a spinner-free status line while pending ("Confirming payment…" + `Skeleton`), then `StatusBadge` + amount + `Button` "Back".
11. Split `mutations.ts` into one hook per file (rule 20). Update imports.

Acceptance: lint, tsc, build pass; every Step 5 manual check still passes; `git grep -nE "\[#|bg-(red|blue|green|yellow|gray|slate)-"` in `src/app` and `src/components` (excluding `src/components/ui`) returns nothing.

**STOP.**

---

## Step 6 — BYOP services, routes, per-connection webhook

### 6.1 Domain errors (add to `ERROR_STATUS_BY_NAME`)

| File | Class | Status |
|---|---|---|
| `platform/services/projects/errors.ts` | `ProjectNotFoundError(id)` | 404 |
| | `ProjectNameTakenError(name)` | 409 |
| `project/services/payments/errors.ts` | `PaymentConnectionNotFoundError(id)` | 404 |
| | `GatewayNotConnectedError(label)` | 409 |
| | `GatewayCredentialsRejectedError(label)` | 400 |
| | `GatewayCountryNotSupportedError(label, country)` | 400 |
| | `PaymentConnectionDisabledError(id)` | 409 |
| | `OfferingNotFoundError(id)` | 404 |
| | `InvalidOfferingError(message)` | 400 |
| | `OfferingNotPurchasableError(name)` | 400 |
| | `AmountBelowMinimumError(minimumMinor)` | 400 |
| | `ProjectOrderNotFoundError(id)` | 404 |
| | `ProjectSubscriptionNotFoundError(id)` | 404 |

(If Folio's copied handler already maps `ProjectNotFoundError` / `ProjectNameTakenError`, reuse those rows.)

### 6.2 `platform/services/projects/project-service.ts` — LAB-ONLY ORCHESTRATOR
`listProjects(pagination)`, `getProject(id)` (404), `createProject({ name, countryCode })` (name taken → `ProjectNameTakenError`, checked before the write).

### 6.3 `project/services/payments/payment-connection-service.ts` — COMPOSABLE
Constructor `(prisma: PrismaClient | PrismaTransaction)`; holds `PaymentConnectionDAO`, `ProjectDAO`.
- `listForProject(projectId, pagination)` → safe rows + `webhookUrl = `${getAppBaseUrl()}/api/webhooks/${provider}/${id}``.
- `getForProject(projectId, provider)` → safe row or `null`.
- `connect({ projectId, provider, keyId, keySecret, webhookSecret })`:
  1. Project exists (`ProjectNotFoundError`).
  2. Capabilities implemented + `flows.includes('project')` (`ProviderNotImplementedError`).
  3. `countryAllowed(receiverCountries, project.countryCode)` else `GatewayCountryNotSupportedError`.
  4. `adapter = createProvider(provider, { keyId, keySecret, webhookSecret }, getPaymentEnvironment())`.
  5. `await adapter.verifyCredentials()` false → `GatewayCredentialsRejectedError`.
  6. `id = existing?.id ?? randomUUID()` (`node:crypto`).
  7. `credentialsEnc = encryptJson({ keyId, keySecret, webhookSecret }, getEncryptionKey(), id)`; `displayHint = keyId.slice(0, 9) + '••••' + keyId.slice(-4)`.
  8. `upsert({ id, projectId, provider, environment, credentialsEnc, displayHint, isEnabled: true, verifiedAt: now })` → safe row.
- `disconnect(projectId, connectionId)` → must belong to the project (`PaymentConnectionNotFoundError`) → `update(id, { isEnabled: false })`.
- `getAdapter(connectionId, { requireEnabled })`:
  1. `findWithCredentials(id)` (`PaymentConnectionNotFoundError`).
  2. `requireEnabled && !isEnabled` → `PaymentConnectionDisabledError`.
  3. `decryptJson(credentialsEnc, getEncryptionKey(), id)` → `createProvider(provider, creds, environment)`.
  4. Return `{ connection: { id, projectId, provider, environment, isEnabled }, adapter }`. Credentials never leave this method.

### 6.4 `project/services/payments/project-payment-service.ts` — ORCHESTRATOR
Constructor `(prisma: PrismaClient)`; holds `ProjectDAO`, `ProjectOfferingDAO`, `ProjectOrderDAO`, `ProjectSubscriptionDAO`, `PaymentConnectionService`, `ProviderProductService`.

**Reads (pages):** `listOfferings(projectId, pagination)`, `listOrders({ projectId, provider?, pagination })`, `listSubscriptions({ projectId, provider?, buyerEmail?, pagination })`.

**Writes:**
- `createOffering(projectId, { name, priceType, amountMinor, interval? })`: project exists; `amountMinor` integer ≥ 100; `recurring` requires `interval`, `fixed`/`custom` must not have one (`InvalidOfferingError`); currency `'INR'`.
- `startOrder(projectId, { provider, offeringId, buyerEmail, amountMinor? })`:
  1. Offering belongs to project and is active (`OfferingNotFoundError`); `recurring` → `OfferingNotPurchasableError`.
  2. Amount: `fixed` → `offering.amountMinor` (ignore client); `custom` → client value integer ≥ `offering.amountMinor` else `AmountBelowMinimumError`.
  3. `connection = paymentConnectionService.getForProject(projectId, provider)`; missing or disabled → `GatewayNotConnectedError`.
  4. `{ adapter } = paymentConnectionService.getAdapter(connection.id, { requireEnabled: true })`.
  5. Create `ProjectOrder` (`pending`) → `adapter.createOneTimeCheckout({ amount, description: offering.name, receipt: order.id, buyerEmail, notes: { flow: 'project', recordId: order.id } })` (on error mark failed + rethrow) → update `providerOrderId` → return `{ recordId, instruction }`.
- `startSubscription(projectId, { provider, offeringId, buyerEmail })`:
  1. Offering must be `recurring` (`OfferingNotPurchasableError`).
  2. Connection + adapter as above.
  3. `productRef = providerProductService.ensure({ scope: connection.id, refType: 'offering', refId: offering.id, ... })` — **the plan is created in the creator's Razorpay account.**
  4. Create `ProjectSubscription` (`pending`) → `adapter.createSubscription(...)` → update ref → return `{ recordId, instruction }`.
- `cancelSubscription(projectId, id, atCycleEnd)`, `refreshOrder(projectId, id)`, `syncOrder(projectId, id)`, `refreshSubscription(projectId, id)`, `syncSubscription(projectId, id)`, `confirmOrder(projectId, id, { paymentId, signature })`, `confirmSubscription(projectId, id, { paymentId, signature })`: same logic as the platform versions; the record must belong to `projectId` (else the matching NotFound error); adapter via `getAdapter(record.connectionId, { requireEnabled: false })`. **No `Payment` rows for BYOP** — set `providerPaymentId` and `paidAt` on the order.
- `applyEvent(event, connectionId): Promise<string>`: same mapping as the platform service, against `findByConnectionAndProviderOrderId` / `findByConnectionAndProviderSubscriptionId`. Single-table updates, no transaction needed.

### 6.5 Webhook service — project part
In `PaymentWebhookService` add `ProjectPaymentService` and `PaymentConnectionService` to the constructor. When `connectionId` is given:
1. `getAdapter(connectionId, { requireEnabled: false })` — **the documented exception: this DB read happens before signature verification.** `PaymentConnectionNotFoundError` → rethrow (route returns 400).
2. The connection's `provider` must equal the route's provider, else `PaymentConnectionNotFoundError`.
3. `scope = connectionId`; apply with `projectPaymentService.applyEvent(event, connectionId)`.
Same for `reprocess` (use `row.scope` to decide platform vs connection).

### 6.6 Schemas
- `src/schemas/platform/projects/project.schema.ts` → `projectCreateSchema = z.object({ name: z.string().min(1).max(150), countryCode: z.string().length(2) })`
- `src/schemas/platform/projects/payment-connection.schema.ts` → `paymentConnectionCreateSchema = z.object({ provider: z.string().min(1), keyId: z.string().min(1), keySecret: z.string().min(1), webhookSecret: z.string().min(1) })`
- `src/schemas/platform/projects/project-offering.schema.ts` → `projectOfferingCreateSchema = z.object({ name: z.string().min(1).max(150), priceType: z.enum(['fixed', 'custom', 'recurring']), amountMinor: z.number().int(), interval: z.enum(['monthly', 'yearly']).optional() })`
- `src/schemas/project/payments/project-order.schema.ts` → `projectOrderCreateSchema = z.object({ provider: z.string().min(1), offeringId: z.string().uuid(), buyerEmail: z.string().email(), amountMinor: z.number().int().optional() })`
- `src/schemas/project/payments/project-subscription.schema.ts` → `projectSubscriptionCreateSchema = z.object({ provider: z.string().min(1), offeringId: z.string().uuid(), buyerEmail: z.string().email() })`; reuse `subscriptionCancelSchema` and `paymentConfirmationSchema` from Step 4.

### 6.7 Routes

Creator side (platform):

| Method & path | Body | Service call |
|---|---|---|
| `POST /api/platform/projects` | `projectCreateSchema` | `ProjectService.createProject` (201) |
| `POST /api/platform/projects/[id]/payments/connections` | `paymentConnectionCreateSchema` | `PaymentConnectionService.connect` |
| `DELETE /api/platform/projects/[id]/payments/connections/[connectionId]` | — | `disconnect` → `data: null` |
| `POST /api/platform/projects/[id]/payments/offerings` | `projectOfferingCreateSchema` | `ProjectPaymentService.createOffering` (201) |

Buyer side (tenant routes, `/api/project/...`):

| Method & path | Body | Service call |
|---|---|---|
| `POST /api/project/[projectId]/payments/orders` | `projectOrderCreateSchema` | `startOrder` (201) |
| `GET /api/project/[projectId]/payments/orders/[orderId]` | — | `syncOrder` |
| `POST .../orders/[orderId]/confirm` | `paymentConfirmationSchema` | `confirmOrder` |
| `POST .../orders/[orderId]/refresh` | — | `refreshOrder` |
| `POST /api/project/[projectId]/payments/subscriptions` | `projectSubscriptionCreateSchema` | `startSubscription` (201) |
| `GET .../subscriptions/[subscriptionId]` | — | `syncSubscription` |
| `POST .../subscriptions/[subscriptionId]/confirm` | `paymentConfirmationSchema` | `confirmSubscription` |
| `POST .../subscriptions/[subscriptionId]/refresh` | — | `refreshSubscription` |
| `POST .../subscriptions/[subscriptionId]/cancel` | `subscriptionCancelSchema` | `cancelSubscription` |

Webhook: `src/app/api/webhooks/razorpay/[connectionId]/route.ts` — same as the platform webhook route, passing `connectionId`; additionally map `PaymentConnectionNotFoundError` → 400 `{ error: 'Unknown connection' }`.

**Manual testing files (rule 18):** `http/platform/projects/projects.http`, `http/platform/projects/payment-connections.http` (creator keys via `{{$dotenv CREATOR_RAZORPAY_KEY_ID}}`, `CREATOR_RAZORPAY_KEY_SECRET`, `CREATOR_RAZORPAY_WEBHOOK_SECRET`), `http/platform/projects/offerings.http`, `http/project/payments/orders.http`, `http/project/payments/subscriptions.http`, `http/webhooks/razorpay-connection.http` (unknown connection and fake signature → 400).

Acceptance (curl):
- Connect Asha's Studio with **wrong** keys → 400 "rejected".
- With the **creator** test keys → 200; `credentials_enc` starts with `v1:`; the response has no secret.
- Connect Mia Designs (US) → 400 country message.

**STOP.**

---

## Step 7 — BYOP UI

Same skill files as Step 5, and the Step 5b look and feel (rules 19–20).

- `/byop` (server): list projects (links to `/byop/<id>/razorpay/setup`) + `CreateProjectForm` (`5.forms.md`; `projectCreateSchema`; country `Select` from `PAYER_COUNTRIES`, controlled with `value`; hook `useCreateProject` → `router.refresh()`).
- `/byop/[projectId]/[gateway]/[view]` (server). Search params: `buyer` (email, default `buyer@test.com`), `opage`, `spage`.
  - Project must exist (`notFound()`); `gateway` must be in `listProviders('project')`; `view` ∈ `setup | storefront | activity`.
  - Header: project `Select` (client; `router.push` keeps gateway and view), "+ New project" link to `/byop`, project country.
  - Gateway tabs from `listProviders('project')` (disabled when not implemented). View tabs: Setup / Storefront / Activity.
  - Not implemented → "Not implemented yet". Country not in `receiverCountries` → "<label> cannot receive payments for projects in <country>".
- **Setup view:**
  - Connection card: status (Not connected / Verified / Disabled), `displayHint`, `webhookUrl` + copy button, and `ConnectGatewayForm` (`paymentConnectionCreateSchema`; secrets as `type="password"`; never pre-filled; hook `useConnectPaymentGateway`). "Disconnect" button → `useDisconnectPaymentGateway`.
  - Offerings card: table (Name, Type, Price — "min ₹X" for custom, "₹X / month" for recurring) + `CreateOfferingForm` in a `Dialog` (`projectOfferingCreateSchema`). The amount is entered in rupees using the §1.5 money binding (the form value stays `amountMinor` in paise). Interval `Select` shown only for recurring.
- **Storefront view:**
  - Buyer email input (client) updating `?buyer=` (URL state).
  - No enabled connection → "Creator hasn't connected <label> yet — go to Setup".
  - One card per active offering: fixed → price + Buy; custom → a small form on `projectOrderCreateSchema` with the §1.5 money binding (min shown) + Pay; recurring → price/interval + Subscribe. All use `useCheckoutFlow` with the project hooks below and `recordUrl` pointing at the matching tenant GET route.
  - "Your subscriptions" (server, `listSubscriptions({ projectId, buyerEmail: buyer })`) with Cancel.
- **Activity view** (server, `SSRPagination` per table): Orders (Offering, Buyer, Amount, Status, Order ref, Created, ↻) and Subscriptions (Offering, Buyer, Status, Period end, Sub ref, ↻, Cancel).

Hooks:
- `src/hooks/platform/projects/`: `useCreateProject`, `useConnectPaymentGateway(projectId)`, `useDisconnectPaymentGateway(projectId)`, `useCreateProjectOffering(projectId)`
- `src/hooks/project/payments/`: `useStartProjectOrder(projectId)`, `useConfirmProjectOrder(projectId)`, `useRefreshProjectOrder(projectId)`, `useStartProjectSubscription(projectId)`, `useConfirmProjectSubscription(projectId)`, `useRefreshProjectSubscription(projectId)`, `useCancelProjectSubscription(projectId)`

Acceptance (manual):
1. Asha's Studio → Setup → connect the creator test keys → Verified + webhook URL.
2. Add "Logo design" fixed ₹1,999; "Buy me a coffee" custom min ₹50; "Blog membership" recurring ₹99 monthly.
3. Storefront → buy each → return page shows paid/active; Activity shows them.
4. The orders, plan and subscription appear in the **creator's** Razorpay dashboard, not the platform account.
5. Mia Designs → Razorpay tab shows the country message.

**STOP.**

---

## Step 7a — Catalog data model, core changes, DAOs, seed

Goal: move business rules (which countries and currencies a provider serves, credit rates) out of code into the database, editable in a Catalog UI (Steps 7b–7c). Technical capabilities (implemented, flows, subscriptions, custom amount) stay in code.

**Lab rule: only two-decimal currencies** (INR, USD, GBP, EUR, AED, SGD, MYR). `formatMoney` and every `amountMinor` assume 1 unit = 100 minor units.

### 7a.1 Schema — ADD these models (keep everything else)

```prisma
// LAB-ONLY stand-in for Folio's Country catalog (static seed).
model Country {
  code         String @id @db.Char(2)
  name         String @db.VarChar(100)
  currencyCode String @map("currency_code") @db.Char(3)

  @@map("countries")
}

// Business rules per provider, editable in Catalog.
// '*' as the only array element means "any".
model PaymentProviderSetting {
  provider          PaymentProvider @id
  isEnabled         Boolean         @default(true) @map("is_enabled")
  receiverCountries String[]        @map("receiver_countries")
  payerCountries    String[]        @map("payer_countries")
  currencies        String[]
  updatedAt         DateTime        @updatedAt @map("updated_at")

  @@map("payment_provider_settings")
}

// Price of one AI credit per currency (Folio: credit prices per market).
model AiCreditRate {
  id           String   @id @default(uuid())
  currencyCode String   @unique @map("currency_code") @db.Char(3)
  rateMinor    Int      @map("rate_minor")
  isActive     Boolean  @default(true) @map("is_active")
  createdAt    DateTime @default(now()) @map("created_at")
  updatedAt    DateTime @updatedAt @map("updated_at")

  @@map("ai_credit_rates")
}
```

Push: `npx prisma db push` (additive — no data loss expected; if Prisma asks for `--accept-data-loss`, STOP and report).

### 7a.2 Core changes (`src/lib/common/payments/core/`)

1. `types.ts` — `ProviderCapabilities` gains two fields:
   ```ts
   currencies: string[] | '*';
   enabled?: boolean; // undefined = enabled; set from Catalog by the service
   ```
   Code defaults: Razorpay `currencies: ['INR']`; Dodo, Stripe, PayPal `'*'`.
2. `factory.ts` — add `currencyAllowed(list, currency)` (same logic as `countryAllowed`).
3. `selector.ts` — new signature, the caller passes the effective capabilities:
   ```ts
   export interface SelectionInput {
     flow: PaymentFlow;
     mode: CheckoutMode;
     payerCountry: string;
     receiverCountry: string;
     currency: string;
     allowed?: ProviderKey[];
   }
   export function selectProvider(input: SelectionInput, providers: ProviderCapabilities[]): SelectionResult;
   ```
   Iterate `providers` (already in priority order, already filtered by flow). First failing check per provider, in this order:
   1. `allowed` given and key not in it → `"<key>: not connected"`
   2. not implemented → `"<key>: not implemented yet"`
   3. `enabled === false` → `"<key>: disabled in Catalog"`
   4. receiver → `"<key>: cannot receive payments in <country>"`
   5. payer → `"<key>: does not accept payers from <country>"`
   6. currency → `"<key>: does not support <currency>"`
   7. subscription mode and `!supportsSubscriptions` → `"<key>: no subscriptions"`
4. `errors.ts` — add `PaymentRequestRejectedError(provider, message)`, message `<Label> rejected the request: <message>`.
5. `provider.ts` — in `wrap()`: if the caught error has a numeric `statusCode` between 400 and 499 (Razorpay SDK shape) → throw `PaymentRequestRejectedError(key, describeError(e))`; everything else unchanged (`PaymentProviderError`).

### 7a.3 DAOs — add (follow `3.dao.md`)

| DAO | New methods |
|---|---|
| `common/dao/catalog/country-dao.ts` → `CountryDAO` | `findByCode(code)`, `listAll(options)` (ordered `name asc`, default limit 100), `upsert(code, data)` |
| `common/dao/payments/payment-provider-setting-dao.ts` → `PaymentProviderSettingDAO` | `findByProvider(provider)`, `listAll(options)`, `upsert(provider, data)` |
| `platform/dao/payments/ai-credit-rate-dao.ts` → `AiCreditRateDAO` | `findById`, `findActiveByCurrency(currency)`, `list(options)`, `create`, `update(id, data)`, `delete(id)`, `upsertByCurrency(currency, data)` |
| `PlatformPlanPriceDAO` | `create`, `update(id, data)`, `delete(id)`, `list(options)` (all, incl. inactive), `listActiveByCurrency(currency, options)` |
| `SubscriptionDAO` | `existsForPlanPrice(planPriceId)` |
| `ProviderProductDAO` | `listByRefs(refType, refIds)`, `deleteByRef(refType, refId)` |
| `ProjectDAO` | `update(id, data)`, `delete(id)` |
| `ProjectOfferingDAO` | `update(id, data)`, `delete(id)`, `existsForProject(projectId)`, `listActiveByProject(projectId, options)` |
| `ProjectOrderDAO` / `ProjectSubscriptionDAO` | `existsForOffering(offeringId)`, `existsForProject(projectId)` |
| `PaymentConnectionDAO` | `existsForProject(projectId)`, `listEnabledByProject(projectId)` (safe select) |

### 7a.4 Static seed — add (data file + script, `6.seed.md`)

- `static/data/countries.ts`: IN India INR · US United States USD · GB United Kingdom GBP · DE Germany EUR · AE United Arab Emirates AED · SG Singapore SGD · MY Malaysia MYR
- `static/data/provider-settings.ts`: razorpay → `isEnabled: true`, `receiverCountries: ['IN']`, `payerCountries: ['IN']`, `currencies: ['INR']`
- `static/data/credit-rates.ts`: INR `50`, USD `1`
- Scripts use the DAOs' `upsert*` methods. **Seeding must not overwrite Catalog edits:** for provider settings and credit rates, create only when the row is missing.

Run both seeds twice locally (idempotent). Then the same on Neon (human does it — see Appendix B).

Acceptance: lint, tsc, build pass; MCP: `select * from countries;` (7 rows), `select * from payment_provider_settings;` (1 row), `select * from ai_credit_rates;` (2 rows).

**STOP.**

---

## Step 7b — Catalog & CRUD services, routes, `.http`

### 7b.1 New errors (add to `ERROR_STATUS_BY_NAME`)

| File | Class | Status |
|---|---|---|
| `core/errors.ts` | `PaymentRequestRejectedError` | 422 |
| `common/services/catalog/errors.ts` | `CountryNotFoundError(code)` | 404 |
| `common/services/payments/errors.ts` | `ProviderSettingInvalidError(message)` | 400 |
| `platform/services/payments/errors.ts` | `NoCreditRateForCurrencyError(currency)` | 400 |
| | `CreditRateNotFoundError(id)` | 404 |
| | `CreditRateExistsError(currency)` | 409 |
| | `InvalidPlanPriceError(message)` | 400 |
| | `PlanPriceExistsError(planKey, interval, currency)` | 409 |
| | `PlanPriceInUseError(id)` | 409 |
| `platform/services/projects/errors.ts` | `ProjectInUseError(message)` | 409 |
| `project/services/payments/errors.ts` | `OfferingInUseError(id)` | 409 |
| | `CurrencyNotSupportedError(label, currency)` | 400 |

### 7b.2 New services

- `common/services/catalog/country-service.ts` — COMPOSABLE: `listCountries()`, `getCountry(code)` (`CountryNotFoundError`), `listCurrencies()` (distinct, sorted).
- `common/services/payments/provider-settings-service.ts` — COMPOSABLE:
  - `getEffectiveCapabilities(flow?: PaymentFlow): Promise<ProviderCapabilities[]>` — `listProviders(flow)` merged with `PaymentProviderSetting` rows: when a row exists, it replaces `receiverCountries`, `payerCountries`, `currencies` (`['*']` → `'*'`) and sets `enabled = isEnabled`. No row → code defaults.
  - `getEffectiveCapability(provider)`.
  - `listSettingsForCatalog()` → per provider: code capabilities + effective values + whether a row exists.
  - `updateSetting(provider, { isEnabled?, receiverCountries?, payerCountries?, currencies? })`: provider must be implemented (`ProviderNotImplementedError`); every country code must exist (`CountryNotFoundError`) unless the list is exactly `['*']`; currencies must match `/^[A-Z]{3}$/` and be in `listCurrencies()` unless the list is exactly `['*']` (else `ProviderSettingInvalidError`); `'*'` mixed with other values in any list → `ProviderSettingInvalidError`; upsert.

### 7b.3 Changes to existing services

**`PlatformPaymentService`** (replace the old behaviour):
- `resolveProvider(gateway, payerCountry, mode, currency)` — ALWAYS uses `selectProvider` with `getEffectiveCapabilities('platform')`, receiver `PLATFORM_RECEIVER_COUNTRY`. Explicit gateway → pass `allowed: [gateway]`. `null` → `NoPaymentProviderAvailableError(reason)`. (Catalog is the single switch for business rules; explicit tabs no longer bypass them.)
- `startCreditPurchase`: currency = payer country's `currencyCode` (`CountryService.getCountry`); rate = `AiCreditRateDAO.findActiveByCurrency` (none → `NoCreditRateForCurrencyError`); `amountMinor = credits * rate.rateMinor`. Remove `PLATFORM_CURRENCY` and `CREDIT_RATE_MINOR` constants and every use of them.
- `startSubscription`: currency for the selector = `planPrice.currencyCode`.
- `getSelectionPreview(payerCountry)` → uses the payer's currency.
- New read methods: `listPlanPricesForPayer(payerCountry)` (active, payer's currency), `getCreditRateForPayer(payerCountry)` (or `null`), `listPlanPricesForCatalog(pagination)` (all, each with `providerRefs: { provider, providerRef }[]` from `ProviderProductDAO.listByRefs`), `listCreditRates(pagination)`.
- **Plan price CRUD:**
  - `createPlanPrice({ planKey, displayName, interval, amountMinor, currencyCode })`:
    1. `amountMinor` integer ≥ 100; `currencyCode` in `listCurrencies()`; `planKey` matches `/^[a-z0-9-]+$/` (else `InvalidPlanPriceError`).
    2. `id = randomUUID()`.
    3. **Eager plan creation:** for every effective platform capability that is implemented, enabled, `supportsSubscriptions`, and allows `currencyCode` → `providerProductService.ensure({ scope: 'platform', refType: 'plan_price', refId: id, adapter: getPlatformProvider(key), product: { name: displayName, amount, interval } })`. Any failure aborts the create (rethrow — the provider's message reaches the user).
    4. Create the row with the explicit `id`. `UniqueConstraintException` → `PlanPriceExistsError`.
  - `updatePlanPrice(id, { displayName?, isActive? })` — **amount, currency, interval and planKey are immutable.**
  - `deletePlanPrice(id)`: `existsForPlanPrice` → `PlanPriceInUseError`; then `$transaction`: `providerProductDAO.deleteByRef('plan_price', id)` → `planPriceDAO.delete(id)`.
- **Credit rate CRUD:** `createCreditRate({ currencyCode, rateMinor })` (currency in `listCurrencies()`, `rateMinor` integer ≥ 1; `UniqueConstraintException` → `CreditRateExistsError`), `updateCreditRate(id, { rateMinor?, isActive? })`, `deleteCreditRate(id)`.

**`ProjectService`** (lab-only):
- `updateProject(id, { name?, countryCode? })`: country must exist; changing `countryCode` when `ProjectOfferingDAO.existsForProject` → `ProjectInUseError("Country can't change once the project has offerings")`; name clash → `ProjectNameTakenError`.
- `deleteProject(id)`: any connection, offering, order or subscription for the project → `ProjectInUseError("Project has payment data and can't be deleted")`; else delete.

**`PaymentConnectionService.connect`:** the receiver-country check uses `getEffectiveCapability(provider)` (Catalog), not the code constant.

**`ProjectPaymentService`:**
- `createOffering`: `currencyCode` = the project country's currency (ignore any client value). For `recurring`: `id = randomUUID()`, then **eager plan creation** for every enabled connection of the project whose effective capability supports subscriptions and the currency → `getAdapter(connection.id, { requireEnabled: true })` → `providerProductService.ensure({ scope: connection.id, refType: 'offering', refId: id, ... })`. Any failure aborts the create. Insert with the explicit `id`.
- `updateOffering(projectId, offeringId, { name?, isActive? })` — **price, type, interval and currency are immutable.**
- `deleteOffering(projectId, offeringId)`: `existsForOffering` on orders or subscriptions → `OfferingInUseError`; else `$transaction`: `providerProductDAO.deleteByRef('offering', id)` → `offeringDAO.delete(id)`.
- `startOrder` / `startSubscription`: after loading the connection, the effective capability must allow the offering's currency, else `CurrencyNotSupportedError`.
- `listOfferingsForSetup(projectId, pagination)` → each offering with `providerRefs` (scope = each connection id).
- The Storefront lists only active offerings (`listActiveByProject`).

### 7b.4 Schemas

- `src/schemas/platform/catalog/plan-price.schema.ts` → `planPriceCreateSchema = z.object({ planKey: z.string().min(1).max(50), displayName: z.string().min(1).max(100), interval: z.enum(['monthly', 'yearly']), amountMinor: z.number().int(), currencyCode: z.string().length(3) })`, `planPriceUpdateSchema = z.object({ displayName: z.string().min(1).max(100).optional(), isActive: z.boolean().optional() })`
- `src/schemas/platform/catalog/credit-rate.schema.ts` → `creditRateCreateSchema = z.object({ currencyCode: z.string().length(3), rateMinor: z.number().int() })`, `creditRateUpdateSchema = z.object({ rateMinor: z.number().int().optional(), isActive: z.boolean().optional() })`
- `src/schemas/platform/catalog/provider-setting.schema.ts` → `providerSettingUpdateSchema = z.object({ isEnabled: z.boolean().optional(), receiverCountries: z.array(z.string().min(1).max(2)).optional(), payerCountries: z.array(z.string().min(1).max(2)).optional(), currencies: z.array(z.union([z.literal('*'), z.string().length(3)])).optional() })`
- `projectUpdateSchema` (name?, countryCode?) in `project.schema.ts`; `projectOfferingUpdateSchema` (name?, isActive?) in `project-offering.schema.ts`. Remove `currencyCode` from any offering create input if present.

### 7b.5 Routes

| Method & path | Body | Service call |
|---|---|---|
| `POST /api/platform/catalog/plan-prices` | `planPriceCreateSchema` | `createPlanPrice` (201) |
| `PATCH /api/platform/catalog/plan-prices/[id]` | `planPriceUpdateSchema` | `updatePlanPrice` |
| `DELETE /api/platform/catalog/plan-prices/[id]` | — | `deletePlanPrice` |
| `POST /api/platform/catalog/credit-rates` | `creditRateCreateSchema` | `createCreditRate` (201) |
| `PATCH /api/platform/catalog/credit-rates/[id]` | `creditRateUpdateSchema` | `updateCreditRate` |
| `DELETE /api/platform/catalog/credit-rates/[id]` | — | `deleteCreditRate` |
| `PATCH /api/platform/catalog/provider-settings/[provider]` | `providerSettingUpdateSchema` | `updateSetting` |
| `PATCH /api/platform/projects/[id]` | `projectUpdateSchema` | `updateProject` |
| `DELETE /api/platform/projects/[id]` | — | `deleteProject` |
| `PATCH /api/platform/projects/[id]/payments/offerings/[offeringId]` | `projectOfferingUpdateSchema` | `updateOffering` |
| `DELETE /api/platform/projects/[id]/payments/offerings/[offeringId]` | — | `deleteOffering` |

DELETE responses follow `5.apis.md`.

### 7b.6 `.http` files (rule 18)

New: `http/platform/catalog/plan-prices.http`, `credit-rates.http`, `provider-settings.http`. Update: `http/platform/projects/projects.http`, `offerings.http`, `http/platform/payments/credit-purchases.http`. Cover every acceptance case below.

Acceptance (`.http` + MCP):
1. Create plan price `premium` / Premium Yearly / yearly / `499900` / INR → 201; `provider_products` gains a `plan_price` row immediately; the plan exists in the platform Razorpay dashboard.
2. Create the same again → 409 `PlanPriceExistsError`.
3. Create `premium` monthly `999` USD (Razorpay currencies = INR only) → 201 with **no** `provider_products` row.
4. PATCH that USD price `{ isActive: false }` → 200. PATCH with `amountMinor` → 400 (unknown key) or ignored — report which.
5. DELETE Premium Monthly INR (has subscriptions) → 409. DELETE the USD one → 200.
6. Credit purchase with payer `US` → 400 `razorpay: does not accept payers from US` (the payer check runs before the currency check). Then PATCH Razorpay `{ payerCountries: ['IN','US'] }` only and retry → 400 `razorpay: does not support USD`.
7. PATCH Razorpay settings `{ currencies: ['INR','USD'] }` (payer countries already include US from item 6) → 200. Credit purchase payer `US`, 500 credits → Razorpay's **real** answer: either 201 (USD order created) or 422 `PaymentRequestRejectedError` with Razorpay's message, and the purchase row `failed` with that `failure_reason`. Report which — that is the experiment.
8. PATCH Razorpay settings with country `XX` → 404; with currency `JPY` → 400.
9. Recurring offering created while Asha's Studio is connected → 201 and an `offering` row in `provider_products` immediately; the plan is in the **creator's** dashboard.
10. DELETE an offering with orders → 409; a fresh unused offering → 200 and its `provider_products` rows gone.
11. PATCH Asha's Studio country → 409. DELETE Asha's Studio → 409. Create + delete a throwaway project → 201, 200.
12. PATCH Razorpay `receiverCountries: ['IN','US']` → connecting Mia Designs (US) now passes the country check.

**STOP.**

---

## Step 7c — Catalog & CRUD UI

Follow §1.4, §1.5, rules 19–20. Add components: `npx shadcn@latest add switch alert-dialog`.

1. **Top tabs:** Platform · BYOP · Events · **Catalog**.
2. **`/catalog/[section]`** (server), `section` ∈ `plan-prices | credit-rates | providers | countries` as URL tabs (`buttonVariants` links). Default redirect `/catalog` → `/catalog/plan-prices`.
   - **Plan prices:** table (Plan key, Name, Interval, Price, Currency, Provider plan refs via `RefCell`, Active `Switch`, actions) + `SSRPagination`. "Add plan price" `Dialog` with a form on `planPriceCreateSchema` (interval `Select`; currency `Select` from `listCurrencies()`; amount with the §1.5 money binding). Row actions: "Rename" `Dialog` (`planPriceUpdateSchema`), "Delete" `AlertDialog`. A muted note under the table: "Prices can't change after creation — deactivate and create a new one."
   - **Credit rates:** table (Currency, Rate per credit via `formatMoney`, Active `Switch`, actions) + "Add rate" `Dialog` (`creditRateCreateSchema`, money binding on `rateMinor`) + "Edit rate" `Dialog` + "Delete" `AlertDialog`.
   - **Providers:** one `Card` per provider from `listSettingsForCatalog()`. Read-only `Badge`s for code capabilities (implemented, flows, subscriptions, custom amount). For implemented providers, a form on `providerSettingUpdateSchema`: Enabled `Switch`; Receiver countries, Payer countries and Currencies as multi-select `ToggleGroup`s (options from `listCountries()` / `listCurrencies()`); Save. Unimplemented providers: read-only, `Alert` "Not implemented yet".
   - **Countries:** read-only table (Code, Name, Currency).
3. **Platform page:**
   - Payer country `Select` lists countries from the DB (remove `PAYER_COUNTRIES`).
   - Subscription card shows `listPlanPricesForPayer(payer)`; none → `Alert` "No plan prices in <currency> — add one in Catalog" with a link.
   - Credit cards use `getCreditRateForPayer(payer)`; `null` → `Alert` "No credit rate for <currency> — add one in Catalog" instead of the cards. Prices shown in the payer's currency.
4. **BYOP Setup:**
   - New "Project" `Card`: edit form (`projectUpdateSchema`: name, country `Select`) and "Delete project" `AlertDialog`. 409s surface as toasts.
   - Offerings table: add Currency, **Plan** (each connection's provider ref via `RefCell`, or "—"), Active `Switch`, "Rename" `Dialog`, "Delete" `AlertDialog`. The create form shows the currency read-only (project currency) and no longer sends one.
5. **Storefront:** shows only active offerings, prices in the offering's currency.

Acceptance (manual, browser): repeat 7b acceptance items 1, 3, 5, 7, 9, 10, 11, 12 through the UI. Plus: deactivate the INR credit rate → the Platform page shows the "No credit rate" alert; reactivate → cards return.

**STOP.**

---

## Step 7d — Rubric: explainable selection + simulator + maps

Goal: make the rubric (provider capabilities + ordered checks → chosen provider → factory call) visible in the UI, using **the exact same code path** as real checkouts.

### 7d.1 Core — `selector.ts` (single source of truth)

Add, and rewrite `selectProvider` on top of it:

```ts
export type SelectionCheck =
  | 'allowed' | 'implemented' | 'enabled' | 'receiver' | 'payer' | 'currency' | 'subscriptions';

export interface CheckResult {
  check: SelectionCheck;
  status: 'pass' | 'fail' | 'skipped';
  detail: string;
}

export interface ProviderTrace {
  provider: ProviderKey;
  label: string;
  checks: CheckResult[]; // always 7 entries, in the order above
  passed: boolean;
}

export interface SelectionExplanation {
  traces: ProviderTrace[];   // every provider passed in, in priority order
  result: SelectionResult;   // first provider with passed === true, else null + joined fail details
}

export function explainSelection(input: SelectionInput, providers: ProviderCapabilities[]): SelectionExplanation;

export function selectProvider(input: SelectionInput, providers: ProviderCapabilities[]): SelectionResult {
  return explainSelection(input, providers).result;
}
```

Rules for `explainSelection`:
- Evaluate **every** provider (do not stop at the winner) so the trace is complete.
- Per provider, run the 7 checks in order. The first failing check gets `status: 'fail'` and `detail` = **exactly the reason string `selectProvider` produced before** (Step 7a.2); every later check is `'skipped'` with `detail: ''`.
- Pass details: `allowed` → `'no restriction'` when `allowed` is undefined, else `'connected'`; `implemented` → `'adapter available'`; `enabled` → `'enabled in Catalog'`; `receiver` / `payer` → `'<CC> allowed'`; `currency` → `'<CUR> allowed'`; `subscriptions` → `'not needed'` for `one_time`, else `'supported'`.
- `result`: winner → `{ provider, reason: '<Label> selected for payer <payer>, receiver <receiver>' }`; none → `{ provider: null, reason: <fail details joined with '; '> }`. Output must be identical to the old `selectProvider` for the same input.

### 7d.2 Service — `common/services/payments/rubric-service.ts` (COMPOSABLE)

Constructor `(prisma: PrismaClient | PrismaTransaction)`; holds `ProviderSettingsService`, `CountryService`.

- `simulate({ flow, mode, payerCountry, receiverCountry, currency?, allowed? })`:
  1. For `platform`, `receiverCountry` is forced to `PLATFORM_RECEIVER_COUNTRY`.
  2. `currency` default: platform → payer country's currency; project → receiver (project) country's currency (offerings are priced in the creator's currency).
  3. `explainSelection(input, await getEffectiveCapabilities(flow))`.
  4. Return `{ input: <resolved input>, explanation, factoryCall }` where `factoryCall` is `null` when nothing was selected, else `{ provider, credentialsSource: flow === 'platform' ? 'platform env credentials' : 'decrypted PaymentConnection credentials', environment: getPaymentEnvironment() }`.
- `platformMap()` → for every country (payer) × `one_time` / `subscription`: `{ countryCode, countryName, currency, oneTime: SelectionResult, subscription: SelectionResult }[]` (receiver = `PLATFORM_RECEIVER_COUNTRY`, currency = payer's currency).
- `projectMap()` → for every country as the **creator's** country (payer assumed in the same country, currency = that country's currency, mode `one_time`, no `allowed`): `{ countryCode, countryName, currency, eligible: { provider, label, supportsSubscriptions }[] }[]` = providers whose trace `passed`.

No new routes: the page calls this service directly (server-first, §1.4).

### 7d.3 UI — `/catalog/rubric`

Add `rubric` to the Catalog sections (tab label "Rubric").

1. **Simulator** — a client leaf form that only updates URL params (`flow`, `mode`, `payer`, `receiver`, `currency`, `allowed` as comma-separated keys); the server page parses them (`parseEnumParam` / `parseOptionalString`) and calls `simulate`.
   - Controls: Flow `Select` (platform/project), Mode `Select` (one-time/subscription), Payer country `Select`, Receiver country `Select` (disabled and fixed to `IN` for platform, with a `Tooltip` "Folio receives in India"), Currency `Select` (defaults to the resolved currency; overriding it lets you test the currency check), Allowed providers multi-select `ToggleGroup` (shown for `project` only; empty = "not connected" for all).
   - **Trace table:** one row per provider (priority order). Columns: Provider, Allowed, Implemented, Enabled, Receiver, Payer, Currency, Subscriptions, Result. Cells are `Badge`s — pass `✓` (default), fail `✗` (destructive), skipped `—` (outline) — each with a `Tooltip` showing `detail`. Result column: "Selected" on the winner, "Passed" on later passing providers, "Failed" otherwise.
   - **Verdict** `Alert`: selected → "Razorpay selected" + a mono line `createProvider('razorpay', <credentialsSource>, '<environment>')`; none → "No provider" + the joined reason.
2. **Platform map** (`Card`): table — Country (code · name · currency), One-time, Subscription. Cells: provider `Badge` or "—", each with a `Tooltip` showing the reason.
3. **BYOP map** (`Card`): table — Creator country (code · name · currency), Eligible providers (`Badge`s; append "· no subscriptions" when `supportsSubscriptions` is false). Empty → "—". Caption: "Assumes the buyer pays from the creator's country."

Acceptance (browser):
1. Defaults (platform, one-time, IN) → Razorpay ✓ on all checks, verdict shows `createProvider('razorpay', platform env credentials, 'test')`. Dodo row ✗ at Implemented.
2. Payer US → Razorpay ✗ at Payer; the verdict reason is **word-for-word** the Auto tab's "Selector" text on `/platform/auto?payer=US`.
3. In Catalog → Providers, allow US + USD for Razorpay → the Platform map's US row shows Razorpay; the simulator with payer US is all ✓. Revert afterwards if you like.
4. Disable Razorpay → every Platform map cell is "—"; trace ✗ at Enabled.
5. Flow project, receiver IN, no allowed providers → Razorpay ✗ at Allowed ("not connected"); select Razorpay as allowed → ✓.
6. Currency override to EUR (platform, payer IN) → Razorpay ✗ at Currency.
7. BYOP map: IN lists Razorpay; US lists nothing until `US` is added to Razorpay's receiver countries.

**STOP.**

---

## Step 8 — Events page

`/events` (server). Search params: `provider`, `scope`, `event` (selected event id), `page`.
- Filters: provider `Select` and scope `Input` (client components updating URL params).
- Table from `PaymentWebhookService.listEvents` with `SSRPagination`: Received, Provider, Scope (`platform` or first 8 chars of the connection id), Event type, Processed (time or —), Note / Error.
- Clicking a row sets `?event=<id>`. When `event` is present, the server renders a `Sheet` (open) with `getEvent(id)`: headers (pretty JSON), raw body (pretty JSON if parseable), note, error, and a "Reprocess" button (`useReprocessProviderEvent` → `router.refresh()`). Closing the sheet removes `event` from the URL.

Acceptance (after Appendix B webhooks are configured):
1. A test payment produces `payment.captured` and `order.paid` rows, both processed; the second note shows the purchase was already paid and there is only one `Payment`.
2. Resending the same webhook from the Razorpay dashboard → the route returns 200 and nothing is reprocessed.
3. A curl with a fake signature → 400 and no row.

**STOP.**

---

## Step 9 — Provider profiles, validation, webhook routes and registration (backend)

Run Step 8's acceptance only after Step 10 (webhook URLs and pages move).

### 9.1 Core — provider profile (`core/types.ts`, `core/adapters/razorpay.ts`, `core/factory.ts`)

Add to `types.ts`:
```ts
export interface CredentialField {
  key: string;          // property name inside the credentials object, e.g. 'keyId'
  label: string;
  secret: boolean;      // render as password, never echo back
  placeholder?: string;
  help?: string;
}

export interface OnboardingStep {
  title: string;
  body: string;
  docsUrl?: string;
}

export type ValidationCheckKey =
  | 'receiver_country' | 'key_mode' | 'keys_valid' | 'subscriptions_available' | 'webhook_registered';

export interface ValidationCheckDef {
  key: ValidationCheckKey;
  label: string;
  blocking: boolean; // true → a failure prevents saving
}

export interface ProviderProfile {
  key: ProviderKey;
  credentialFields: CredentialField[];
  webhook: {
    autoRegister: boolean;
    canUpdate: boolean;
    canDeactivate: boolean;
    canDelete: boolean;
    events: string[];                     // single source for the events we subscribe to
    secretSource: 'generated' | 'manual'; // generated → server creates it, creator never sees it
  };
  catalog: { plansEditable: boolean; plansDeletable: boolean };
  constraints: string[];
  onboarding: OnboardingStep[];
  validationChecks: ValidationCheckDef[]; // in execution order
}

export interface ProviderWebhook {
  id: string;
  url: string;
  active: boolean;
  events: string[];
}

export type CheckStatus = 'pass' | 'fail' | 'warn' | 'skipped';

export interface ValidationCheckResult {
  key: ValidationCheckKey;
  label: string;
  blocking: boolean;
  status: CheckStatus;
  detail: string;
}

export interface ValidationReport {
  checks: ValidationCheckResult[];
  canSave: boolean; // false when any blocking check failed
}
```

In `adapters/razorpay.ts` export `RAZORPAY_PROFILE: ProviderProfile`:
- `credentialFields`: `{ key: 'keyId', label: 'Key ID', secret: false, placeholder: 'rzp_test_…', help: 'Account & Settings → API Keys' }`, `{ key: 'keySecret', label: 'Key secret', secret: true, help: 'Shown only once when you generate the keys' }`.
- `webhook`: `autoRegister: true, canUpdate: true, canDeactivate: true, canDelete: false, secretSource: 'generated'`, `events`: `payment.captured`, `payment.failed`, `order.paid`, `subscription.activated`, `subscription.charged`, `subscription.cancelled`, `subscription.halted`, `subscription.completed`.
- `catalog`: `plansEditable: false, plansDeletable: false`.
- `constraints`: "International payments need completed KYC and activation by Razorpay." · "Test and live modes use separate keys." · "Plans can't be edited or deleted once created." · "Webhooks can't be deleted through the API — they can be disabled, or deleted in the Razorpay dashboard."
- `onboarding`: (1) "Create a Razorpay account" — sign up, docs `https://razorpay.com/signup`; (2) "Switch to Test Mode" — use the toggle at the top of the dashboard; (3) "Generate test API keys" — Account & Settings → API Keys → Generate Test Key; the secret is shown once; (4) "Paste your keys" — we validate them and register the webhook for you.
- `validationChecks`: `receiver_country` (blocking), `key_mode` (blocking), `keys_valid` (blocking), `subscriptions_available` (not blocking), `webhook_registered` (not blocking). Labels: "Country supported", "Key matches test/live mode", "Keys accepted by Razorpay", "Subscriptions available on this account", "Webhook registered".

`factory.ts`: registry entries gain `profile?: ProviderProfile` (Razorpay only). Export `getProfile(key): ProviderProfile | null`. **Delete `webhookEvents` from capabilities if it was added anywhere — events live only in the profile.**

### 9.2 Core — adapter methods

Add to `PaymentProvider` and `BasePaymentProvider` (template: validate → wrap):
```ts
listWebhooks(): Promise<ProviderWebhook[]>;
createWebhook(input: { url: string; secret: string; events: string[] }): Promise<ProviderWebhook>;
updateWebhook(id: string, input: { url: string; secret: string; events: string[]; active: boolean }): Promise<ProviderWebhook>;
checkSubscriptionsAvailable(): Promise<boolean>;
```
Base defaults for the three webhook methods throw `PaymentCapabilityNotSupportedError(provider, 'webhook registration')` (new core error, 400). Adapters override.

`RazorpayProvider` — use `fetch` directly (these merchant-context endpoints are undocumented; the SDK's webhook methods target the Partner API):
- Base URL `https://api.razorpay.com/v1/webhooks`; header `Authorization: Basic base64(keyId:keySecret)`; JSON body.
- `listWebhooks` → `GET`; map items to `ProviderWebhook` (Razorpay returns `events` as an object of `event: boolean` — keep keys whose value is `true`). **Before coding the mapping, call it once via `.http` and paste the real response shape in your report.**
- `createWebhook` → `POST` `{ url, secret, active: true, events: { [e]: true } }`.
- `updateWebhook` → `PUT /:id` `{ url, secret, active, events: { [e]: true } }` (verified: PUT works, can set `secret` and `active`; PATCH and DELETE are not routed).
- Non-2xx → throw an object shaped like the SDK error (`{ statusCode, error: { description } }`) so `wrap()` maps 4xx → `PaymentRequestRejectedError`.
- `checkSubscriptionsAvailable` → `plans.all({ count: 1 })`; success → `true`; 4xx → `false`; anything else rethrows.

### 9.3 Schema changes

```prisma
enum PaymentFlow {
  platform
  project
}
```

`PaymentProviderSetting` — settings are now per provider **and audience**:
```prisma
model PaymentProviderSetting {
  provider            PaymentProvider
  flow                PaymentFlow     @default(platform)
  isEnabled           Boolean         @default(true) @map("is_enabled")
  receiverCountries   String[]        @map("receiver_countries")
  payerCountries      String[]        @map("payer_countries")
  currencies          String[]
  // platform flow only:
  webhookRef          String?         @map("webhook_ref")
  webhookRegisteredAt DateTime?       @map("webhook_registered_at")
  webhookError        String?         @map("webhook_error")
  validationReport    Json?           @map("validation_report")
  validatedAt         DateTime?       @map("validated_at")
  updatedAt           DateTime        @updatedAt @map("updated_at")

  @@id([provider, flow])
  @@map("payment_provider_settings")
}
```

`PaymentConnection` — add:
```prisma
  webhookRef          String?   @map("webhook_ref")
  webhookActive       Boolean?  @map("webhook_active")
  webhookRegisteredAt DateTime? @map("webhook_registered_at")
  webhookError        String?   @map("webhook_error")
  validationReport    Json?     @map("validation_report")
  validatedAt         DateTime? @map("validated_at")
```

Local: `npx prisma db push`. If Prisma asks for `--accept-data-loss`, STOP and report.
After the push, copy the existing Razorpay row for the project audience (MCP is read-only, so do it in the seed script — see 9.10).

**Production SQL** — `prisma/sql/step-9-production.sql`: DDL from `prisma migrate diff` (from the schema at the last commit before Step 9 to the current schema, `--script`, no Neon connection), then:
```sql
INSERT INTO "payment_provider_settings"
  ("provider", "flow", "is_enabled", "receiver_countries", "payer_countries", "currencies", "updated_at")
SELECT "provider", 'project', "is_enabled", "receiver_countries", "payer_countries", "currencies", NOW()
FROM "payment_provider_settings" WHERE "flow" = 'platform'
ON CONFLICT DO NOTHING;
```
Header comment with the commit range. Paste it in your report.

### 9.4 Settings per audience

`ProviderSettingsService` — every method takes `flow`:
- `getEffectiveCapabilities(flow)` reads only rows for that flow.
- `getEffectiveCapability(provider, flow)`, `listSettingsForCatalog(flow)` (each entry also returns `profile` from `getProfile`), `updateSetting(provider, flow, data)`.
- Update every caller: platform services pass `'platform'`; BYOP services, connection checks and the rubric's project mode pass `'project'`.

### 9.5 Webhook routes (replace the old ones)

- `src/app/api/webhooks/platform/[provider]/route.ts`
- `src/app/api/webhooks/project/[projectId]/[provider]/route.ts`
- Delete `src/app/api/webhooks/razorpay/route.ts` and `src/app/api/webhooks/razorpay/[connectionId]/route.ts`.

`PaymentWebhookService.ingest({ provider: string, target: { kind: 'platform' } | { kind: 'project'; projectId: string }, rawBody, headers })`:
1. `!isProviderKey(provider)`, not implemented, or the target's flow not in `capabilities.flows` → `UnsupportedWebhookProviderError(provider)` (new, 404, `common/services/payments/errors.ts`).
2. Platform → `getPlatformProvider(provider)`, `scope = 'platform'`.
3. Project → project exists (`ProjectNotFoundError`) → connection = `findByProjectAndProvider(projectId, provider, environment)` (none → `PaymentConnectionNotFoundError`) → `getAdapter(connection.id, { requireEnabled: false })`, `scope = connection.id`. (Documented exception: DB reads before signature verification.)
4. Everything from signature verification onward is unchanged.

Both routes: same body handling as before. Error → status: `InvalidPaymentSignatureError` 400; `UnsupportedWebhookProviderError`, `ProjectNotFoundError`, `PaymentConnectionNotFoundError` 404 (`{ error: <message> }`); `PaymentValidationError` 200; anything else 500.

### 9.6 `common/services/payments/webhook-registration-service.ts` — COMPOSABLE

- `urlFor(target, provider)`: platform → `${APP_BASE_URL}/api/webhooks/platform/${provider}`; project → `${APP_BASE_URL}/api/webhooks/project/${projectId}/${provider}`.
- `isPublicBaseUrl()`: false when `APP_BASE_URL` host is `localhost`, `127.0.0.1` or ends with `.local`.
- `ensure({ adapter, profile, url, secret })` → `{ status: 'registered'; webhookRef; events } | { status: 'manual'; reason }`:
  1. `!profile.webhook.autoRegister` → `{ status: 'manual', reason: 'Provider does not support automatic registration' }`.
  2. `!isPublicBaseUrl()` → `{ status: 'manual', reason: 'Webhooks can only be registered from the deployed app (APP_BASE_URL is not public)' }`.
  3. `listWebhooks()` → exact `url` match → `updateWebhook(match.id, { url, secret, events: profile.webhook.events, active: true })`; no match → `createWebhook({ url, secret, events })`.
  4. Return `{ status: 'registered', webhookRef, events }`. Provider errors propagate (the caller records them).
- `deactivate({ adapter, profile, webhookRef, url, secret })`: only when `profile.webhook.canDeactivate` → `updateWebhook(webhookRef, { url, secret, events: profile.webhook.events, active: false })`.

### 9.7 BYOP — connect = validate, then save (`PaymentConnectionService`)

Credentials input is now `{ projectId, provider, credentials: Record<string, string> }`. Every `profile.credentialFields` key must be present and non-empty (else `InvalidCredentialsInputError`, 400, project errors file); unknown keys are dropped. **No webhook secret is accepted from the user.**

`connect(...)` → `{ saved: boolean; connection: PaymentConnectionSafe | null; report: ValidationReport }`:
1. Project exists; provider implemented with `flows.includes('project')`.
2. Run the profile's checks in order, building the report (a failed blocking check marks every later check `skipped`):
   - `receiver_country` — `countryAllowed(getEffectiveCapability(provider, 'project').receiverCountries, project.countryCode)`.
   - `key_mode` — `createProvider(...)`; a `PaymentValidationError` from the constructor → `fail` with its message.
   - `keys_valid` — `verifyCredentials()`.
3. Any blocking failure → return `{ saved: false, connection: null, report }` (HTTP 200). Nothing is written.
4. Webhook secret: existing connection → reuse the stored `webhookSecret`; new → `randomBytes(32).toString('hex')`. Encrypt `{ ...credentials, webhookSecret }` with AAD = connection id, upsert (`isEnabled: true`, `verifiedAt: now`).
5. `subscriptions_available` — `checkSubscriptionsAvailable()`: `true` → pass; `false` → `warn` "Subscriptions are not enabled on this Razorpay account — recurring offerings won't work".
6. `webhook_registered` — `webhookRegistrationService.ensure(...)`: registered → pass ("Registered · 8 events"); manual → `warn` with the reason; error → `warn` with the provider's message.
7. Update the connection: `webhookRef`, `webhookActive: true` (when registered), `webhookRegisteredAt`, `webhookError` (null on success), `validationReport`, `validatedAt`.
8. Return `{ saved: true, connection, report }`.

`revalidate(projectId, connectionId)` — same checks using the stored credentials (no keys in the request), steps 5–8 included; blocking failures are reported but do not delete anything.

`disconnect(...)` — `isEnabled: false`; then, if `webhookRef` and `canDeactivate`, `deactivate(...)` → `webhookActive: false`; a deactivation error is stored in `webhookError` and does not fail the disconnect. Reconnecting runs `connect`, whose `ensure` reactivates the same webhook.

`listForProject` additionally returns `webhookUrl`, `webhookActive`, `webhookRegisteredAt`, `webhookError`, `validationReport`, `validatedAt`, and `lastEvent` (`ProviderEventDAO.findLatest(provider, connection.id)` → `{ eventType, receivedAt } | null`, new DAO method).

### 9.8 Platform — validate & register (`platform/services/payments/platform-provider-service.ts`, ORCHESTRATOR)

- `validate(provider)` — checks from the profile with platform credentials: `receiver_country` → `skipped` ("Folio receives in India"); `key_mode`, `keys_valid`, `subscriptions_available`, `webhook_registered` (secret = env `RAZORPAY_WEBHOOK_SECRET`, URL = platform URL). Upsert the `(provider, 'platform')` settings row (create with code-default rules if missing) with `webhookRef`, `webhookRegisteredAt`, `webhookError`, `validationReport`, `validatedAt`. Returns the report.
- `getStatus(provider)` → settings-row webhook/validation fields + `webhookUrl` + `lastEvent` (`findLatest(provider, 'platform')`).

### 9.9 Routes, schemas, errors

| Method & path | Body | Service call |
|---|---|---|
| `PATCH /api/platform/payments/provider-settings/[flow]/[provider]` | `providerSettingUpdateSchema` | `updateSetting(provider, flow, data)` — replaces `/api/platform/catalog/provider-settings/[provider]` (delete it) |
| `POST /api/platform/payments/providers/[provider]/validate` | — | `PlatformProviderService.validate` |
| `POST /api/platform/projects/[id]/payments/connections` | `paymentConnectionCreateSchema = z.object({ provider: z.string().min(1), credentials: z.record(z.string(), z.string()) })` | `connect` → `{ saved, connection, report }` |
| `POST /api/platform/projects/[id]/payments/connections/[connectionId]/revalidate` | — | `revalidate` |
| `DELETE /api/platform/projects/[id]/payments/connections/[connectionId]` | — | `disconnect` (unchanged path) |

`[flow]` must be `platform` or `project`, else `InvalidPaymentFlowError` (new, 400). New errors to `ERROR_STATUS_BY_NAME`: `PaymentCapabilityNotSupportedError` 400, `UnsupportedWebhookProviderError` 404, `InvalidCredentialsInputError` 400, `InvalidPaymentFlowError` 400.

### 9.10 Seed

`static/data/provider-settings.ts` now holds one entry per `(provider, flow)`: razorpay/platform and razorpay/project, both `IN` / `IN` / `INR`, enabled. Create only when missing (existing rows keep their Catalog edits).

### 9.11 `.http` files (rule 18)

- `http/webhooks/platform.http`: `foo` → 404; `dodo` → 404; `stripe` (not a platform provider) → 404; `razorpay` with a fake signature → 400.
- `http/webhooks/project.http`: unknown project → 404; a project with no Razorpay connection → 404; `stripe` → 404; Asha's Studio + fake signature → 400.
- `http/platform/projects/payment-connections.http`: wrong keys → `saved: false`, `keys_valid` fail; a `rzp_live_` key → `key_mode` fail; creator keys → `saved: true`, `webhook_registered` warn (localhost); revalidate; disconnect.
- `http/platform/payments/providers.http`: validate razorpay.
- Delete the old `http/webhooks/razorpay*.http` files.

Acceptance:
- Local (`.http` + MCP): every case above; `select provider, flow from payment_provider_settings;` → two Razorpay rows.
- Deployed (after running the step-9 SQL on Neon and deploying):
  1. `POST …/providers/razorpay/validate` → all pass; the **platform** Razorpay dashboard shows `/api/webhooks/platform/razorpay`, enabled, 8 events.
  2. Validate again → still exactly one webhook for that URL.
  3. Connect Asha's Studio → `saved: true`, all pass; the **creator** dashboard shows `/api/webhooks/project/<projectId>/razorpay`, enabled, 8 events.
  4. Disconnect → that webhook shows **Disabled**; connect again → Enabled, still one.
  5. Remove some events from it in the creator dashboard → revalidate → back to 8.
  6. Disable the two old `/api/webhooks/razorpay/...` webhooks by hand in both dashboards.

**STOP.**

---

## Step 10 — UI restructure: Platform and BYOP only

Follow §1.4, §1.5, rules 19–20.

### 10.1 Navigation

- Top tabs: **Platform** · **BYOP** only. Remove Catalog and Events from the top.
- Platform sub-tabs (URL links): **Checkout** `/platform/checkout/[gateway]` · **Plans & credits** `/platform/plans` (`?section=plan-prices|credit-rates`) · **Providers** `/platform/providers` · **Rubric** `/platform/rubric` · **Events** `/platform/events`.
- BYOP sub-tabs: **Projects** `/byop/projects` (→ `/byop/projects/[projectId]/[gateway]/[view]`) · **Providers** `/byop/providers` · **Rubric** `/byop/rubric` · **Events** `/byop/events`.
- Redirects: `/platform` → `/platform/checkout/auto`; `/platform/[gateway]` → `/platform/checkout/[gateway]`; `/catalog`, `/catalog/plan-prices`, `/catalog/credit-rates` → `/platform/plans` (matching section); `/catalog/providers` → `/platform/providers`; `/catalog/rubric` → `/platform/rubric`; `/events` → `/platform/events`; `/byop` → `/byop/projects`; `/byop/[projectId]/...` → `/byop/projects/[projectId]/...`. Delete the Countries section.

### 10.2 Platform pages

- **Checkout** — today's gateway page, moved.
- **Plans & credits** — today's Plan prices and Credit rates sections, moved. Page title "Plans & credits", description "What Folio charges creators".
- **Providers** — one `Card` per `listSettingsForCatalog('platform')` provider:
  - **Capabilities checklist** from the profile (✓/✗ rows: Subscriptions, Custom amounts, Automatic webhook registration, Webhook disable, Webhook delete, Plan edit, Plan delete) + **Constraints** as a muted list.
  - **Rules** form (flow `platform`) — today's form, moved.
  - **Webhook** block: URL + copy; status ("Registered · 8 events · <time>" / "Not registered" + `webhookError`); **Last event received**; **Validate & register webhook** button.
  - **Last validation** checklist (`ValidationChecklist` component, below).
  - Unimplemented providers: read-only with "Not implemented yet".
- **Rubric** — simulator locked to flow `platform` + the platform map.
- **Events** — today's Events page with scope fixed to `platform` (provider filter only).

### 10.3 BYOP pages

- **Projects** — today's project list + create form, and the per-project Setup / Storefront / Activity views (moved under `/byop/projects/...`).
- **Providers** — one `Card` per `listSettingsForCatalog('project')` provider: capabilities checklist, constraints, **onboarding steps preview** (numbered list from the profile, docs links), and the Rules form (flow `project`).
- **Rubric** — simulator locked to flow `project` (allowed-providers selector) + the creator-country map.
- **Events** — scope ≠ `platform`; filters: project `Select` (→ that project's connection ids) and provider. Table shows the project name instead of the scope prefix.

### 10.4 Setup → Connection wizard (per project and gateway)

- **Not connected:** a stepper rendered from `profile.onboarding`. The last step is the credentials form built from `profile.credentialFields` (secret fields `type="password"`, never pre-filled; no webhook secret field). Submit → show the returned report in a `ValidationChecklist`:
  - `saved: false` → `Alert` (destructive) "Not saved — fix the failed checks" + checklist.
  - `saved: true` → success toast, switch to the connected state.
  - If `profile.webhook.autoRegister` is false (future providers): an extra manual step with the webhook URL, the events list, and copy buttons.
- **Connected:** summary `Card` — status, `displayHint`, Webhook block (URL, status, `webhookActive`, error, Last event received), last `ValidationChecklist` with its time, **Revalidate** button, **Disconnect** (`AlertDialog`: "Payments stop and the webhook is disabled. Razorpay doesn't allow deleting webhooks — delete it in your Razorpay dashboard if you won't reconnect.").
- `ValidationChecklist` (shared, `src/components/common/payments/`): rows with `Badge` pass ✓ / fail ✗ (destructive) / warn ! (secondary) / skipped — (outline), label, detail, and "blocking" marker on blocking checks.

Acceptance (browser, then deployed):
1. Only Platform and BYOP at the top; every old URL redirects correctly.
2. Platform → Plans & credits → add a plan price: it's obvious this is Folio's pricing.
3. Platform → Providers: Validate & register → checklist all ✓ (deployed) / webhook warning (localhost); Last event updates after a test purchase.
4. BYOP → Providers: Razorpay card shows the onboarding steps and constraints.
5. BYOP → Projects → a new project → Setup wizard: wrong keys → "Not saved" with `keys_valid` ✗; creator keys → saved, checklist shown, webhook registered (deployed).
6. Revalidate and Disconnect behave as in Step 9's acceptance, now from the UI.
7. Platform → Events shows only platform events; BYOP → Events shows only creator events, filterable by project.
8. Then run **Step 8's acceptance** against the new webhook URLs.

**STOP.**

---

## Appendix A — Razorpay facts used in this spec

- Amounts are integers in paise. ₹1 = 100.
- Checkout `handler` receives `razorpay_payment_id`, `razorpay_signature`, and `razorpay_order_id` (orders) or `razorpay_subscription_id` (subscriptions).
- Client signature: orders → HMAC-SHA256(`order_id|payment_id`, key_secret); subscriptions → HMAC-SHA256(`payment_id|subscription_id`, key_secret). Hex.
- Webhook signature: HMAC-SHA256(raw body, webhook secret), hex, header `X-Razorpay-Signature`. Event id header `X-Razorpay-Event-Id`. No timestamp, so stored events re-verify on reprocess.
- Test and live keys are separate (`rzp_test_` / `rzp_live_`).

## Appendix B — Manual setup (done by the human, not Windsurf)

Before Step 0:
1. Copy into the lab repo: the skill files listed in Step 0.1 (under `docs/skills/be/` and `docs/skills/fe/`), and Folio's shared source files listed in Step 0.1 at the same paths.

Before Step 4:
2. `.env` (local) and Vercel env vars: `DATABASE_URL`, `DIRECT_URL`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `CREDENTIALS_ENCRYPTION_KEY`, `APP_BASE_URL`, `PAYMENT_ENVIRONMENT=test`. Local `.env` only (used by the `.http` files, never by the app): `CREATOR_RAZORPAY_KEY_ID`, `CREATOR_RAZORPAY_KEY_SECRET`, `CREATOR_RAZORPAY_WEBHOOK_SECRET`.
3. `CREDENTIALS_ENCRYPTION_KEY`: generate once with `openssl rand -base64 32`; mark it **Sensitive** in Vercel. Changing it later makes existing connections undecryptable.
4. `RAZORPAY_WEBHOOK_SECRET`: any long random string; enter the same value in the Razorpay dashboard.

Before Step 5's checks:
5. **Platform** Razorpay account (test mode) → Webhooks → `https://<lab>.vercel.app/api/webhooks/razorpay` with that secret and events: `payment.captured`, `payment.failed`, `order.paid`, `subscription.activated`, `subscription.charged`, `subscription.cancelled`, `subscription.halted`, `subscription.completed`.

After Step 7a:
6a. Neon: `DIRECT_URL=<neon unpooled> npx prisma db push`, then both seeds against Neon. Redeploy.

Before Step 7's checks:
6. **Creator** Razorpay account (second test account): generate test keys, connect them in Setup, then add the per-connection webhook URL shown there with the same webhook secret you entered in Setup and the same events.
7. Subscription test payments need a test method that supports recurring payments — use the ones Razorpay's test-mode docs list for subscriptions.