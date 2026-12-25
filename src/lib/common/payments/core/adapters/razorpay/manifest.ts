import { defineManifest } from '../../contracts/manifest';

const OFF = { supported: false } as const;

export const RAZORPAY_MANIFEST = defineManifest({
  key: 'razorpay',
  brand: { name: 'Razorpay', docsUrl: 'https://razorpay.com/docs' },
  audiences: ['platform', 'project'],
  features: {
    'credentials.verify': { supported: true },
    'webhook.verify': { supported: true },
    'checkout.one_time': { supported: true },
    'checkout.custom_amount': { supported: true },
    'checkout.client_confirmation': { supported: true },
    'payment.read': { supported: true },
    'subscription_plan.create': { supported: true },
    'subscription_plan.update': {
      supported: false,
      manual: {
        title: 'Plans stay in Razorpay',
        steps: ["Razorpay can't rename plans. Folio stops offering the old price; the plan remains in your Razorpay dashboard."],
      },
    },
    'subscription_plan.disable': {
      supported: false,
      manual: {
        title: 'Plans stay in Razorpay',
        steps: ["Razorpay can't disable or delete plans. Folio stops offering it; the plan remains unused in your Razorpay dashboard."],
      },
    },
    'subscription_plan.delete': {
      supported: false,
      manual: {
        title: 'Plans stay in Razorpay',
        steps: ["Razorpay can't delete plans. Folio stops offering it; the plan remains unused in your Razorpay dashboard."],
      },
    },
    'subscription.create': { supported: true },
    'subscription.read': { supported: true },
    'subscription.cancel': { supported: true },
    'subscription.cancel_at_period_end': { supported: true },
    'refund.create': {
      supported: false,
      manual: {
        title: 'Refunds are issued from your Razorpay dashboard',
        steps: ['Refund the payment in Razorpay → Transactions → Payments → Refund; Folio records it automatically.'],
      },
    },
    'refund.read': OFF,
    'discount.create': {
      supported: false,
      manual: {
        title: 'Discounts are applied by Folio',
        steps: ["Razorpay offers are dashboard-only and can't be applied via API. Folio applies one-time discounts itself — it charges the discounted amount; subscriptions can't be discounted."],
      },
    },
    'discount.apply': OFF,
    'webhook.read': { supported: true },
    'webhook.write': { supported: true },
    'webhook.disable': { supported: true },
    'webhook.delete': {
      supported: false,
      manual: {
        title: 'Delete the webhook yourself',
        steps: ['Razorpay dashboard → Account & Settings → Webhooks → delete the webhook with this URL.'],
        shows: ['webhookUrl'],
      },
    },
    'account.subscriptions_check': { supported: true },
    'account.discounts_check': OFF, // keys are not scoped
  },
  facts: { merchantOfRecord: false },
  coverage: [
    { receivers: ['IN'], payers: ['IN'], currencies: ['INR'] },
    {
      receivers: ['IN'],
      payers: { except: ['IN'] },
      currencies: '*',
      note: 'International payments — needs KYC and activation by Razorpay',
    },
  ],
  checkout: { kind: 'modal' },
  webhook: {
    events: [
      'payment.captured',
      'payment.failed',
      'order.paid',
      'subscription.activated',
      'subscription.charged',
      'subscription.cancelled',
      'subscription.halted',
      'subscription.completed',
      'refund.processed',
      'refund.failed',
    ],
  },
});
