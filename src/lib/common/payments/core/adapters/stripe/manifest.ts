// Stripe — from docs/specs/IMPL-STRIPE.md §1 (pass 2, OpenAPI 2026-11-18.endive).
// This is the manifest as it stands AFTER build Step 4. Step 2 registers it with every feature false except
// credentials.verify, webhook.verify and the four webhook.* features; each other `true` below flips in the step
// that implements it (the registry refuses a `true` feature without its method).
import { defineManifest } from '../../contracts/manifest';

const STRIPE_RECEIVERS = [
  'AU', 'AT', 'BE', 'BR', 'BG', 'CA', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GI',
  'GR', 'HK', 'HU', 'IE', 'IT', 'JP', 'LV', 'LI', 'LT', 'LU', 'MY', 'MT', 'MX', 'NL', 'NZ',
  'NO', 'PL', 'PT', 'RO', 'SG', 'SK', 'SI', 'ES', 'SE', 'CH', 'TH', 'AE', 'GB', 'US',
] as const; // stripe.com/global, read 2026-12-06 (44 countries)

export const STRIPE_MANIFEST = defineManifest({
  key: 'stripe',
  brand: { name: 'Stripe', docsUrl: 'https://docs.stripe.com' },
  audiences: ['project'], // BYOP only — never platform billing
  features: {
    // ── Required ──
    'credentials.verify': { supported: true },              // Step 2 — GET /v1/webhook_endpoints?limit=1
    'webhook.verify': { supported: true },                  // Step 2 — Stripe-Signature, HMAC-SHA256
    // ── One-time payments ──
    'checkout.one_time': { supported: true },   // Step 3 — Checkout mode=payment
    'checkout.custom_amount': { supported: true },   // Step 3 — line_items[].price_data
    'checkout.client_confirmation': { supported: false },   // redirect; the return page polls
    'payment.read': { supported: true },   // Step 3 — GET /v1/checkout/sessions/{id}
    // ── Subscription plans (Product + Price, design A) ──
    'subscription_plan.create': { supported: true },   // Step 4 — POST /v1/products, then POST /v1/prices
    'subscription_plan.update': { supported: true },   // Step 4 — product name
    'subscription_plan.disable': { supported: true },   // Step 4 — price active=false/true
    'subscription_plan.delete': {
      supported: false,
      manual: {
        title: 'Prices stay in Stripe',
        steps: [
          "Stripe can't delete prices. Folio deactivates the price so nobody new can subscribe; existing subscribers keep it.",
          'To hide it, archive the product in your Stripe Dashboard → Product catalogue.',
        ],
      },
    },
    // ── Subscriptions ──
    'subscription.create': { supported: true },   // Step 4 — Checkout mode=subscription; id only after payment
    'subscription.read': { supported: true },   // Step 4 — GET /v1/subscriptions/{id}
    'subscription.cancel': { supported: true },   // Step 4 — DELETE /v1/subscriptions/{id} (404 = already canceled)
    'subscription.cancel_at_period_end': { supported: true },   // Step 4 — cancel_at_period_end=true
    // ── Refunds / discounts: researched ✅ (§1.3), no flow calls them yet ──
    'refund.create': {
      supported: false,
      manual: {
        title: 'Refunds are issued from your Stripe dashboard',
        steps: ['Refund the payment in Stripe → Payments → ⋯ → Refund; Folio records it automatically.'],
      },
    },
    'refund.read': { supported: false },
    'discount.create': { supported: false },
    'discount.apply': { supported: false },
    // ── Webhook management ──
    'webhook.read': { supported: true },                    // Step 2
    'webhook.write': { supported: true },                   // Step 2 — secret returned only on create (§1.11 #1)
    'webhook.disable': { supported: true },                 // Step 2
    'webhook.delete': { supported: true },                  // Step 2 — 404 = already removed
    // ── Account ──
    'account.subscriptions_check': { supported: false },   // no operation
  },
  facts: { merchantOfRecord: false }, // Stripe Tax is a separate product the creator may enable
  coverage: [
    { receivers: [...STRIPE_RECEIVERS], payers: '*', currencies: '*',
      note: "Available currencies depend on the Stripe account's country" },
    { receivers: ['IN'], payers: '*', currencies: '*',
      note: 'Stripe India is in preview — invite only (contact Stripe sales)' },
  ],
  checkout: { kind: 'redirect' },
  webhook: {
    events: [
      'checkout.session.completed',
      'checkout.session.async_payment_succeeded',
      'checkout.session.async_payment_failed',
      'checkout.session.expired',
      'invoice.paid',
      'customer.subscription.updated',
      'customer.subscription.deleted',
      'refund.created',
      'refund.updated',
      'refund.failed',
    ],
  },
});
