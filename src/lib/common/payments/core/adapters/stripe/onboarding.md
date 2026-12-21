# Connect your Stripe account

Payments from your buyers go **straight to your Stripe account**. Folio never holds your money and takes no cut. Stripe's own fees apply.

## 1. Create a Stripe account

1. Sign up at [dashboard.stripe.com/register](https://dashboard.stripe.com/register).
2. Stripe accounts can be opened in [these countries](https://stripe.com/global). **India is invite-only** — contact Stripe sales to get access.
3. You can try everything in a **sandbox** before Stripe activates your account for real payments.

## 2. Create a key for Folio

Give Folio a key that can do only what it needs.

1. In the Stripe Dashboard, open **Developers → [API keys](https://dashboard.stripe.com/apikeys)**. Stay in your sandbox while you try things.
2. Click **Create secret key**, choose to set **permissions**, and name it `Folio`.
3. Set these permissions, and leave everything else at **None**:

| Resource | Permission |
|---|---|
| Checkout Sessions | Write |
| Prices | Write |
| Products | Write |
| Subscriptions | Write |
| Invoices | Read |
| Coupons | Write |
| Charges and Refunds | Write |
| Webhook Endpoints, Event Destinations | Write |

   Stripe marks the webhook permission with a ⚠ because it's sensitive. Folio needs it to set up payment notifications for you (see "Good to know").

4. Create the key and copy it. It starts with `rk_test_` (sandbox) or `rk_live_` (live). A live key is shown only once — store it somewhere safe.

## 3. Paste it into Folio

1. Paste the key and click **Connect**.
2. Folio checks the key and **creates a webhook in your Stripe account** pointing at Folio, so payments and subscription changes show up here. You don't need to copy anything else.

To go live, create a live key with the same permissions and connect again in live mode.

## Good to know

- **You are the seller.** Stripe moves the money; taxes, invoices and refunds are yours. If you need sales tax / VAT / GST calculated, turn on **Stripe Tax** in your Stripe Dashboard (a separate, paid Stripe product).
- **Buyers may see their own currency.** Stripe's Adaptive Pricing (on by default) can show and charge a buyer in their local currency, e.g. ₹ for a $ price. Folio records the sale in your price's currency. You can turn it off in Stripe's settings.
- **What you can sell:** coaching, courses, services and physical goods are fine in general, but Stripe [restricts some businesses](https://stripe.com/legal/restricted-businesses) (for example misleading income claims, hidden-price trials, some goods, and some services in certain countries). Check before you sell.
- **Buyers pay on a Stripe-hosted page** and come back to Folio afterwards.
- **Prices can't be deleted in Stripe.** When you remove a recurring price in Folio, it's deactivated in Stripe so nobody new can subscribe; existing subscribers keep it.
- **Webhook:** Folio adds one webhook named "Folio payments" in **Workbench → Webhooks**. Don't delete it — payments would stop updating in Folio. If it goes missing, click **Revalidate** and Folio recreates it. Disconnecting Folio removes it. Stripe allows 16 webhook destinations per account.
- **Disconnecting** stops new checkouts. Existing subscriptions keep billing in Stripe — cancel them there if you want them to stop.
