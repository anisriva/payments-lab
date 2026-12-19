// Stripe — from docs/specs/IMPL-STRIPE.md §1.1 (pass 2). Needs §1.11 #1 (providerSet) — build Step 1.
import { z } from 'zod';
import { defineCredentials } from '../../contracts/credentials';

const input = z.object({
  secretKey: z
    .string()
    .trim()
    .regex(/^(rk|sk)_(test|live)_\S+$/, 'Starts with rk_test_, rk_live_, sk_test_ or sk_live_'),
});

export const STRIPE_CREDENTIALS = defineCredentials({
  input,
  // webhookSecret is SET BY STRIPE: returned once by POST /v1/webhook_endpoints and saved on connect.
  // Optional so the first connect can parse before the endpoint exists; verifyWebhookSignature rejects
  // every event while it's missing.
  runtime: input.extend({
    webhookSecret: z.string().startsWith('whsec_', 'Stripe signing secrets start with whsec_').optional(),
  }),
  providerSet: ['webhookSecret'],
  fields: {
    secretKey: {
      label: 'Stripe secret key (limited permissions)',
      placeholder: 'rk_test_…',
      secret: true,
      help: 'Stripe Dashboard → Developers → API keys → Create secret key → choose permissions (see the setup guide). A full-access sk_ key also works, but gives Folio more access than it needs.',
    },
  },
  displayHint: (c) => {
    const prefix = c.secretKey.split('_').slice(0, 2).join('_'); // rk_test / sk_live
    return `${prefix}_••••${c.secretKey.slice(-4)}`;
  },
});
