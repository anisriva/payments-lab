/**
 * @jest-environment node
 *
 * Payment flows end to end: start → provider → signed webhook → ledger, for both audiences.
 * Real services, real database, fake provider APIs (testing/fake-providers.ts).
 * Static catalog (countries, markets, plans, credit prices) comes from the seed and is read-only;
 * every test creates its own project.
 */
import { randomUUID } from 'node:crypto';
import { prisma } from '@/lib/common/connectors/prisma';
import { FakeProviders, dodoWebhook, razorpaySignature, razorpayWebhook, stripeWebhook, type SignedWebhook } from '@/lib/common/payments/testing/fake-providers';
import type { PlatformOrder, PlatformSubscription } from '@/generated/prisma';
import { handlePaymentWebhook } from '@/lib/common/utils/payment-webhook-route';
import { PlatformDiscountDAO } from '@/lib/platform/dao/payments/platform-discount-dao';
import { PlatformOrderDAO } from '@/lib/platform/dao/payments/platform-order-dao';
import { PlatformPaymentDAO } from '@/lib/platform/dao/payments/platform-payment-dao';
import { PlatformProviderEventDAO } from '@/lib/platform/dao/payments/platform-provider-event-dao';
import { PlatformSubscriptionDAO } from '@/lib/platform/dao/payments/platform-subscription-dao';
import { PaymentEngine } from '../payment-engine';
import type { WebhookTarget } from '../payment-paths';
import { PaymentWebhookService } from '../payment-webhook-service';
import { ProviderRulesService } from '../provider-rules-service';
import { PlatformCatalogService } from '@/lib/platform/services/payments/platform-catalog-service';
import { PlatformPaymentService } from '@/lib/platform/services/payments/platform-payment-service';
import { ProjectOfferingService } from '@/lib/project/services/payments/project-offering-service';
import { ProjectPaymentService } from '@/lib/project/services/payments/project-payment-service';
import { ProjectPaymentConnectionService } from '@/lib/project/services/payments/project-payment-connection-service';
import { ProjectAccessService } from '@/lib/project/services/payments/project-access-service';

let platformUserId: string;
const RZP_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET!;
const DODO_SECRET = process.env.DODO_WEBHOOK_SECRET!;

const fake = new FakeProviders();
const platform = new PlatformPaymentService(prisma);
const catalog = new PlatformCatalogService(prisma);
const project = new ProjectPaymentService(prisma);
const offerings = new ProjectOfferingService(prisma);
const connections = new ProjectPaymentConnectionService(prisma);
const webhooks = new PaymentWebhookService(prisma);
const access = new ProjectAccessService(prisma);

const uid = () => randomUUID().slice(0, 8);
const pay = () => `pay_${uid()}`;
const newProject = (countryCode = 'IN') => prisma.project.create({ data: { name: `test-${uid()}`, countryCode } });

const toPlatform = (provider: string, w: SignedWebhook) => webhooks.ingest({ provider, target: { kind: 'platform' }, ...w });
const toProject = (projectId: string, provider: string, w: SignedWebhook) => webhooks.ingest({ provider, target: { kind: 'project', projectId }, ...w });

const platformLedger = (where: { platformOrderId?: string; platformSubscriptionId?: string }) =>
  prisma.platformPayment.findMany({ where, orderBy: { createdAt: 'asc' } });
const projectLedger = (where: { projectOrderId?: string; projectSubscriptionId?: string }) =>
  prisma.projectPayment.findMany({ where, orderBy: { createdAt: 'asc' } });

const rzpPeriod = { current_start: 1_800_000_000, current_end: 1_802_592_000 };

beforeAll(async () => {
  fake.install();
  platformUserId = (await prisma.platformUser.findFirstOrThrow()).id;
  const rules = new ProviderRulesService(prisma);
  await rules.ensureRule('dodo', 'platform');
  await rules.updateRule('dodo', 'platform', { isEnabled: true, currencies: ['USD', 'EUR'] });
  await rules.ensureRule('stripe', 'project');
  await rules.updateRule('stripe', 'project', { isEnabled: true });
});
beforeEach(() => { fake.calls = []; });
afterAll(async () => { fake.uninstall(); await prisma.$disconnect(); });

async function buyCredits(opts: { projectId?: string; payerCountry?: string; credits?: number; discountCode?: string } = {}) {
  const projectId = opts.projectId ?? (await newProject()).id;
  const started = await platform.startCreditPurchase({
    gateway: 'auto', platformUserId, projectId, payerCountry: opts.payerCountry ?? 'IN', credits: opts.credits ?? 100, kind: 'custom', discountCode: opts.discountCode,
  });
  const order = await prisma.platformOrder.findUniqueOrThrow({ where: { id: started.recordId } });
  return { started, order, projectId };
}

const captured = (order: { id: string; providerOrderId: string | null; amount: number }, paymentId = pay()) => ({
  paymentId,
  webhook: razorpayWebhook(RZP_SECRET, 'payment.captured', {
    payment: { id: paymentId, order_id: order.providerOrderId, amount: order.amount, currency: 'INR', notes: { folio_ref: `fo:${order.id}` } },
  }),
});

describe('platform · one-time (Razorpay)', () => {
  it('records the payment once, however many events describe it', async () => {
    const { order, started } = await buyCredits({ credits: 200 });
    expect(started.provider).toBe('razorpay');
    expect(started.instruction.kind).toBe('modal');
    expect(order).toMatchObject({ status: 'pending', amount: 10000, currencyCode: 'INR' });

    const { webhook, paymentId } = captured(order);
    expect(await toPlatform('razorpay', webhook)).toBe('processed');
    expect(await toPlatform('razorpay', webhook)).toBe('duplicate');
    await toPlatform('razorpay', razorpayWebhook(RZP_SECRET, 'order.paid', {
      order: { id: order.providerOrderId, receipt: `fo:${order.id}` },
      payment: { id: paymentId, order_id: order.providerOrderId, amount: 10000, currency: 'INR' },
    }));

    const after = await prisma.platformOrder.findUniqueOrThrow({ where: { id: order.id } });
    expect(after).toMatchObject({ status: 'paid', providerPaymentId: paymentId });
    expect(after.fulfilledAt).not.toBeNull();
    expect(await platformLedger({ platformOrderId: order.id })).toMatchObject([{ kind: 'order', amount: 10000, providerPaymentId: paymentId }]);
  });

  it('stores nothing for a bad signature', async () => {
    const { order } = await buyCredits();
    const { webhook } = captured(order);
    const before = await prisma.platformProviderEvent.count();
    await expect(toPlatform('razorpay', { ...webhook, headers: { ...webhook.headers, 'x-razorpay-signature': 'nope' } })).rejects.toThrow('signature');
    expect(await prisma.platformProviderEvent.count()).toBe(before);
  });

  it('lets a buyer retry after a failed attempt', async () => {
    const { order } = await buyCredits();
    await toPlatform('razorpay', razorpayWebhook(RZP_SECRET, 'payment.failed', { payment: { id: pay(), order_id: order.providerOrderId, notes: { folio_ref: `fo:${order.id}` } } }));
    expect((await prisma.platformOrder.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('failed');
    await toPlatform('razorpay', captured(order).webhook);
    expect((await prisma.platformOrder.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('paid');
  });

  it('confirms from the browser only after asking the provider', async () => {
    const { order } = await buyCredits();
    const paymentId = pay();
    fake.objects.get(order.providerOrderId!)!.payments = [{ id: paymentId, status: 'captured' }];
    await expect(platform.confirmCreditPurchase(platformUserId, order.id, { paymentId, signature: 'forged' })).rejects.toThrow('signature');
    const signature = razorpaySignature(process.env.RAZORPAY_KEY_SECRET!, `${order.providerOrderId}|${paymentId}`);
    expect((await platform.confirmCreditPurchase(platformUserId, order.id, { paymentId, signature })).status).toBe('paid');
    await toPlatform('razorpay', captured(order, paymentId).webhook); // the webhook lands later
    expect(await platformLedger({ platformOrderId: order.id })).toHaveLength(1);
  });

  it('marks the order failed when the provider rejects the checkout', async () => {
    const projectId = (await newProject()).id;
    fake.failOnce((c) => c.path === '/v1/orders' && c.method === 'POST', 400, { error: { code: 'BAD_REQUEST_ERROR', description: 'Amount exceeds maximum' } });
    await expect(buyCredits({ projectId })).rejects.toThrow('Razorpay rejected the request: Amount exceeds maximum');
    const [order] = await prisma.platformOrder.findMany({ where: { projectId } });
    expect(order.status).toBe('failed');
    expect(order.failureReason).toContain('Amount exceeds maximum');
  });

  it('refunds in parts, then marks the order refunded', async () => {
    const { order } = await buyCredits({ credits: 100 });
    const { webhook, paymentId } = captured(order);
    await toPlatform('razorpay', webhook);
    const refund = (amount: number, refund_status: string) => razorpayWebhook(RZP_SECRET, 'refund.processed', {
      refund: { id: `rfnd_${uid()}`, payment_id: paymentId, amount, currency: 'INR' }, payment: { id: paymentId, refund_status },
    });
    await toPlatform('razorpay', refund(2000, 'partial'));
    expect((await prisma.platformOrder.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('paid');
    await toPlatform('razorpay', refund(3000, 'full'));
    expect((await prisma.platformOrder.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('refunded');
    expect((await platformLedger({ platformOrderId: order.id })).map((p) => p.amount)).toEqual([5000, -2000, -3000]);
  });

  it('heals an order whose refund row was written but whose status was not', async () => {
    const { order } = await buyCredits({ credits: 100 });
    const { webhook, paymentId } = captured(order);
    await toPlatform('razorpay', webhook);
    const [payment] = await platformLedger({ platformOrderId: order.id });
    const refundId = `rfnd_${uid()}`;
    await prisma.platformPayment.create({ data: { // what a crash between the two writes leaves behind
      kind: 'refund', projectId: order.projectId, provider: 'razorpay', environment: 'test', providerPaymentId: refundId,
      refundOfPaymentId: payment.id, amount: -5000, currencyCode: 'INR', platformOrderId: order.id,
    } });
    await toPlatform('razorpay', razorpayWebhook(RZP_SECRET, 'refund.processed', {
      refund: { id: refundId, payment_id: paymentId, amount: 5000, currency: 'INR' }, payment: { id: paymentId, refund_status: 'full' },
    }));
    expect((await prisma.platformOrder.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('refunded');
    expect(await platformLedger({ platformOrderId: order.id })).toHaveLength(2);
  });
});

describe('platform · merchant of record (Dodo)', () => {
  const settled = (order: { id: string; providerOrderId: string | null }, paymentId: string) => dodoWebhook(DODO_SECRET, 'payment.succeeded', {
    payment_id: paymentId, checkout_session_id: order.providerOrderId, metadata: { folio_ref: `fo:${order.id}` },
    settlement_amount: 590, settlement_tax: 90, settlement_currency: 'USD', total_amount: 56000, currency: 'INR',
  });

  it('records what we receive, net of tax', async () => {
    const { order, started } = await buyCredits({ payerCountry: 'US', credits: 500 });
    expect(started).toMatchObject({ provider: 'dodo', instruction: { kind: 'redirect' } });
    await toPlatform('dodo', settled(order, pay()));
    expect(await platformLedger({ platformOrderId: order.id })).toMatchObject([{ amount: 500, currencyCode: 'USD' }]);
  });

  it('derives refunds from our net row, not from the tax-inclusive event', async () => {
    const { order } = await buyCredits({ payerCountry: 'US', credits: 500 });
    const paymentId = pay();
    await toPlatform('dodo', settled(order, paymentId));
    await toPlatform('dodo', dodoWebhook(DODO_SECRET, 'refund.succeeded', { payment_id: paymentId, refund_id: `ref_${uid()}`, amount: 14000, currency: 'INR', is_partial: true }));
    expect((await platformLedger({ platformOrderId: order.id })).map((p) => p.amount)).toEqual([500, -125]); // a quarter of the charge

    const { order: second } = await buyCredits({ payerCountry: 'US', credits: 500 });
    const secondPayment = pay();
    await toPlatform('dodo', settled(second, secondPayment));
    await toPlatform('dodo', dodoWebhook(DODO_SECRET, 'refund.succeeded', { payment_id: secondPayment, refund_id: `ref_${uid()}`, amount: 56000, currency: 'INR', is_partial: false }));
    expect((await prisma.platformOrder.findUniqueOrThrow({ where: { id: second.id } })).status).toBe('refunded');
    expect((await platformLedger({ platformOrderId: second.id })).map((p) => p.amount)).toEqual([500, -500]);
  });
});

async function planFor(market: 'TIER_1' | 'TIER_3') {
  return catalog.createPlanPrice({ planKey: `plan-${uid()}`, displayName: 'Pro', interval: 'monthly', amountMinor: 50000, marketKey: market });
}
async function subscribe(planPriceId: string, projectId: string, payerCountry = 'IN', discountCode?: string) {
  const started = await platform.startSubscription({ gateway: 'auto', platformUserId, projectId, payerCountry, planPriceId, discountCode });
  return prisma.platformSubscription.findUniqueOrThrow({ where: { id: started.recordId } });
}
const platformSub = (id: string) => prisma.platformSubscription.findUniqueOrThrow({ where: { id } });
const dodoCharge = (subId: string, subscriptionRef: string, paymentId = pay()) => dodoWebhook(DODO_SECRET, 'payment.succeeded', {
  payment_id: paymentId, subscription_id: subscriptionRef, metadata: { folio_ref: `fs:${subId}` },
  settlement_amount: 590, settlement_tax: 90, settlement_currency: 'USD', total_amount: 590, currency: 'USD',
});

describe('platform · subscriptions', () => {
  it('creates the plan at every enabled provider that covers the currency', async () => {
    const inr = await planFor('TIER_3');
    const usd = await planFor('TIER_1');
    expect(Object.keys(inr.providerPlanRefs as object)).toEqual(['razorpay']);
    expect(Object.keys(usd.providerPlanRefs as object)).toEqual(['dodo']);
  });

  it('activates, charges, renews and cancels (Razorpay)', async () => {
    const plan = await planFor('TIER_3');
    const projectId = (await newProject()).id;
    const sub = await subscribe(plan.id, projectId);
    const entity = { id: sub.providerSubscriptionId, ...rzpPeriod, notes: { folio_ref: `fs:${sub.id}` } };
    await toPlatform('razorpay', razorpayWebhook(RZP_SECRET, 'subscription.activated', { subscription: entity }));
    for (const paymentId of [pay(), pay()]) {
      await toPlatform('razorpay', razorpayWebhook(RZP_SECRET, 'subscription.charged', { subscription: entity, payment: { id: paymentId, amount: 50000, currency: 'INR' } }));
    }
    const active = await platformSub(sub.id);
    expect(active.status).toBe('active');
    expect(active.currentPeriodEnd).toEqual(new Date(rzpPeriod.current_end * 1000));
    expect((await platformLedger({ platformSubscriptionId: sub.id })).map((p) => p.kind)).toEqual(['subscription_initial', 'subscription_renewal']);

    // Razorpay also sends a plain payment event for the same charge: no second row, and no "no matching order" to worry about
    const [{ providerPaymentId }] = await platformLedger({ platformSubscriptionId: sub.id });
    const echo = razorpayWebhook(RZP_SECRET, 'payment.captured', { payment: { id: providerPaymentId, order_id: 'order_of_the_subscription', amount: 50000, currency: 'INR', notes: { folio_ref: `fs:${sub.id}` } } });
    await toPlatform('razorpay', echo);
    expect(await platformLedger({ platformSubscriptionId: sub.id })).toHaveLength(2);
    const declined = razorpayWebhook(RZP_SECRET, 'payment.failed', { payment: { id: pay(), order_id: 'order_of_the_subscription', notes: { folio_ref: `fs:${sub.id}` } } });
    await toPlatform('razorpay', declined);
    const noteOf = async (w: SignedWebhook) => (await prisma.platformProviderEvent.findFirstOrThrow({ where: { providerEventId: w.headers['x-razorpay-event-id'] } })).note;
    expect(await noteOf(echo)).toContain('recorded by its own event');
    expect(await noteOf(declined)).toContain('failed');
    expect((await platformSub(sub.id)).status).toBe('active');

    await expect(subscribe(plan.id, projectId)).rejects.toThrow('already has');

    fake.objects.get(sub.providerSubscriptionId!)!.status = 'active';
    expect(await platform.cancelSubscription(platformUserId, sub.id, true)).toMatchObject({ status: 'active', cancelAtPeriodEnd: true });
    await toPlatform('razorpay', razorpayWebhook(RZP_SECRET, 'subscription.cancelled', { subscription: entity }));
    expect((await platformSub(sub.id)).status).toBe('canceled');
    await toPlatform('razorpay', razorpayWebhook(RZP_SECRET, 'subscription.activated', { subscription: entity })); // late, out of order
    expect((await platformSub(sub.id)).status).toBe('canceled');
  });

  it('adopts the provider id from the first success event (Dodo)', async () => {
    const plan = await planFor('TIER_1');
    const sub = await subscribe(plan.id, (await newProject()).id, 'US');
    expect(sub.providerSubscriptionId).toBeNull();
    const ref = `sub_${uid()}`;
    await toPlatform('dodo', dodoWebhook(DODO_SECRET, 'subscription.on_hold', { subscription_id: ref, metadata: { folio_ref: `fs:${sub.id}` } }));
    expect(await platformSub(sub.id)).toMatchObject({ status: 'incomplete', providerSubscriptionId: null });
    await toPlatform('dodo', dodoCharge(sub.id, ref));
    expect(await platformSub(sub.id)).toMatchObject({ status: 'active', providerSubscriptionId: ref });
    await toPlatform('dodo', dodoWebhook(DODO_SECRET, 'subscription.cancelled', { subscription_id: `sub_${uid()}`, metadata: { folio_ref: `fs:${sub.id}` } }));
    expect((await platformSub(sub.id)).status).toBe('active'); // another provider subscription
  });

  it('replaces an unfinished checkout with the new one', async () => {
    const plan = await planFor('TIER_3');
    const projectId = (await newProject()).id;
    const first = await subscribe(plan.id, projectId);
    const second = await subscribe(plan.id, projectId);
    expect(await platformSub(first.id)).toMatchObject({ status: 'canceled', failureReason: 'Superseded by a new checkout' });
    expect((await platformSub(second.id)).status).toBe('incomplete');
    expect(fake.find('razorpay', 'POST', `/v1/subscriptions/${first.providerSubscriptionId}/cancel`)).toHaveLength(1);
  });

  it('the checkout that gets paid wins, even if it was superseded', async () => {
    const plan = await planFor('TIER_1');
    const projectId = (await newProject()).id;
    const first = await subscribe(plan.id, projectId, 'US');
    const second = await subscribe(plan.id, projectId, 'US');
    await toPlatform('dodo', dodoCharge(first.id, `sub_${uid()}`));
    expect((await platformSub(first.id)).status).toBe('active');
    expect((await platformSub(second.id)).status).toBe('canceled');
    expect(await platformLedger({ platformSubscriptionId: first.id })).toHaveLength(1);
  });

  it('a second paid plan is recorded and flagged, never silently active', async () => {
    const plan = await planFor('TIER_1');
    const projectId = (await newProject()).id;
    const first = await subscribe(plan.id, projectId, 'US');
    const second = await subscribe(plan.id, projectId, 'US');
    await toPlatform('dodo', dodoCharge(second.id, `sub_${uid()}`));
    const late = dodoCharge(first.id, `sub_${uid()}`);
    await toPlatform('dodo', late);
    expect((await platformSub(first.id)).status).toBe('canceled');
    expect((await platformSub(second.id)).status).toBe('active');
    expect(await platformLedger({ platformSubscriptionId: first.id })).toHaveLength(1);
    const event = await prisma.platformProviderEvent.findFirstOrThrow({ where: { providerEventId: late.headers['webhook-id'] } });
    expect(event.note).toMatch(/refund/i);
  });
});

describe('platform · discounts', () => {
  const code = async (over: Partial<Parameters<PlatformPaymentService['createDiscount']>[0]> = {}) =>
    platform.createDiscount({ code: `T${uid()}`, name: 'Test', type: 'percentage', value: 20, duration: 'once', ...over });

  it('Folio reduces the amount itself where the provider cannot (Razorpay)', async () => {
    const discount = await code();
    const { order } = await buyCredits({ credits: 200, discountCode: discount.code.toLowerCase() });
    expect(order).toMatchObject({ amount: 8000, discountAmount: 2000, discountId: discount.id });
    expect(fake.find('razorpay', 'POST', '/v1/orders')[0].body.amount).toBe(8000);
  });

  it('a rejected code leaves the open checkout alone', async () => {
    const plan = await planFor('TIER_3');
    const projectId = (await newProject()).id;
    const open = await subscribe(plan.id, projectId);
    const discount = await code();
    await expect(subscribe(plan.id, projectId, 'IN', discount.code)).rejects.toThrow("Discounts aren't available for this plan");
    expect((await platformSub(open.id)).status).toBe('incomplete');
  });

  it('creates the provider discount once and reuses it (Dodo)', async () => {
    const discount = await code({ type: 'fixed_amount', value: 100, currencyCode: 'USD' });
    await buyCredits({ payerCountry: 'US', credits: 500, discountCode: discount.code });
    await buyCredits({ payerCountry: 'US', credits: 500, discountCode: discount.code });
    expect(fake.find('dodo', 'POST', '/discounts')).toHaveLength(1);
    const checkouts = fake.find('dodo', 'POST', '/checkouts');
    expect(checkouts.map((c) => [c.body.product_cart[0].amount, c.body.discount_codes])).toEqual([[500, [discount.code]], [500, [discount.code]]]);
  });

  it('recreates a provider discount deleted behind our back', async () => {
    const discount = await code();
    await buyCredits({ payerCountry: 'US', credits: 500, discountCode: discount.code });
    const ref = (await prisma.platformDiscount.findUniqueOrThrow({ where: { id: discount.id } })).providerDiscountRefs as { dodo: string };
    fake.objects.delete(ref.dodo);
    const { order } = await buyCredits({ payerCountry: 'US', credits: 500, discountCode: discount.code });
    expect(order.status).toBe('pending');
    expect(fake.find('dodo', 'POST', '/discounts')).toHaveLength(2);
  });

  it('counts redemptions when money arrives, not when a checkout opens', async () => {
    const discount = await code({ maxRedemptions: 1 });
    await buyCredits({ discountCode: discount.code }); // abandoned
    const { order } = await buyCredits({ discountCode: discount.code });
    await toPlatform('razorpay', captured(order).webhook);
    await expect(buyCredits({ discountCode: discount.code })).rejects.toThrow('fully redeemed');
  });
});

// ── Project (BYOP) ──

async function razorpayStore() {
  const p = await newProject('IN');
  const keyId = `rzp_test_${uid()}`;
  const { connection } = await connections.connect({ projectId: p.id, provider: 'razorpay', credentials: { keyId, keySecret: 'creator-secret' } });
  const hook = [...fake.objects.values()].find((o) => o.kind === 'rzp_webhook' && String(o.url).includes(p.id))!;
  return { projectId: p.id, connectionId: connection!.id, secret: hook.secret as string };
}
async function stripeStore() {
  const p = await newProject('US');
  const { connection, report } = await connections.connect({ projectId: p.id, provider: 'stripe', credentials: { secretKey: `rk_test_${uid()}` } });
  const hook = [...fake.objects.values()].find((o) => o.kind === 'stripe_webhook' && String(o.url).includes(p.id))!;
  return { projectId: p.id, connectionId: connection!.id, secret: hook.secret as string, report };
}
const buyer = () => `${uid()}@buyer.test`;
const projectOrder = (id: string) => prisma.projectOrder.findUniqueOrThrow({ where: { id } });
const projectSub = (id: string) => prisma.projectSubscription.findUniqueOrThrow({ where: { id } });

describe('project (BYOP)', () => {
  it('connects once: checks the key, registers the webhook, stores secrets encrypted', async () => {
    const store = await stripeStore();
    expect(store.report.checks.filter((c) => c.status === 'fail')).toEqual([]);
    const row = await prisma.projectPaymentConnection.findUniqueOrThrow({ where: { id: store.connectionId } });
    expect(row.credentialsEnc).not.toContain('rk_test');
    expect(row.displayHint).toMatch(/^rk_test_••••/);
  });

  it('sells one-time and custom amounts (Razorpay) and revokes access on a full refund', async () => {
    const store = await razorpayStore();
    const item = await offerings.createOffering(store.projectId, { name: 'Tip', priceType: 'custom', amountMinor: 5000 });
    const email = buyer();
    await expect(project.startOrder(store.projectId, { provider: 'razorpay', offeringId: item.id, buyerEmail: email, amountMinor: 100 })).rejects.toThrow('below the minimum');
    const { recordId } = await project.startOrder(store.projectId, { provider: 'razorpay', offeringId: item.id, buyerEmail: email, amountMinor: 9000 });
    const order = await projectOrder(recordId);
    const paymentId = pay();
    await toProject(store.projectId, 'razorpay', razorpayWebhook(store.secret, 'payment.captured', {
      payment: { id: paymentId, order_id: order.providerOrderId, amount: 9000, currency: 'INR', notes: { folio_ref: `po:${order.id}` } },
    }));
    const who = { projectId: store.projectId, projectUserId: order.projectUserId, module: item.module, moduleItemId: item.moduleItemId };
    expect((await projectOrder(order.id)).status).toBe('paid');
    expect(await access.hasAccess(who)).toBe(true);
    await toProject(store.projectId, 'razorpay', razorpayWebhook(store.secret, 'refund.processed', {
      refund: { id: `rfnd_${uid()}`, payment_id: paymentId, amount: 9000, currency: 'INR' }, payment: { id: paymentId, refund_status: 'full' },
    }));
    expect((await projectOrder(order.id)).status).toBe('refunded');
    expect(await access.hasAccess(who)).toBe(false);
  });

  it('matches a Stripe subscription refund through the charge ref', async () => {
    const store = await stripeStore();
    const item = await offerings.createOffering(store.projectId, { name: 'Club', priceType: 'recurring', amountMinor: 1000, interval: 'monthly' });
    const { recordId } = await project.startSubscription(store.projectId, { provider: 'stripe', offeringId: item.id, buyerEmail: buyer() });
    const [invoice, intent, subRef] = [`in_${uid()}`, `pi_${uid()}`, `sub_${uid()}`];
    fake.objects.set(invoice, { payment_intent: intent });
    await toProject(store.projectId, 'stripe', stripeWebhook(store.secret, 'checkout.session.completed', { id: 'cs_1', mode: 'subscription', subscription: subRef, client_reference_id: `ps:${recordId}` }));
    await toProject(store.projectId, 'stripe', stripeWebhook(store.secret, 'invoice.paid', {
      id: invoice, amount_paid: 1000, currency: 'usd', lines: { data: [{ period: { start: 1_800_000_000, end: 1_802_592_000 } }] },
      parent: { type: 'subscription_details', subscription_details: { subscription: subRef, metadata: { folio_ref: `ps:${recordId}` } } },
    }));
    expect((await projectLedger({ projectSubscriptionId: recordId }))[0]).toMatchObject({ providerPaymentId: invoice, providerChargeRef: intent });
    const refundId = `re_${uid()}`;
    for (const type of ['refund.created', 'refund.updated']) {
      await toProject(store.projectId, 'stripe', stripeWebhook(store.secret, type, { id: refundId, status: 'succeeded', amount: 400, currency: 'usd', payment_intent: intent }));
    }
    expect((await projectLedger({ projectSubscriptionId: recordId })).map((p) => p.amount)).toEqual([1000, -400]);
    expect((await projectSub(recordId)).status).toBe('active');
  });

  it('never lets one connection touch another one’s records', async () => {
    const [mine, theirs] = [await razorpayStore(), await razorpayStore()];
    const item = await offerings.createOffering(mine.projectId, { name: 'Book', priceType: 'fixed', amountMinor: 5000 });
    const { recordId } = await project.startOrder(mine.projectId, { provider: 'razorpay', offeringId: item.id, buyerEmail: buyer() });
    const order = await projectOrder(recordId);
    const paymentId = pay();
    const event = (secret: string) => razorpayWebhook(secret, 'payment.captured', { payment: { id: paymentId, order_id: order.providerOrderId, amount: 5000, currency: 'INR', notes: { folio_ref: `po:${order.id}` } } });
    await toProject(theirs.projectId, 'razorpay', event(theirs.secret));
    expect((await projectOrder(order.id)).status).toBe('pending');
    await toProject(mine.projectId, 'razorpay', event(mine.secret));
    const refund = { refund: { id: `rfnd_${uid()}`, payment_id: paymentId, amount: 5000, currency: 'INR' }, payment: { id: paymentId, refund_status: 'full' } };
    await toProject(theirs.projectId, 'razorpay', razorpayWebhook(theirs.secret, 'refund.processed', refund));
    expect((await projectOrder(order.id)).status).toBe('paid');
  });

  it('ignores an event whose provider order is not the one we opened', async () => {
    const store = await razorpayStore();
    const item = await offerings.createOffering(store.projectId, { name: 'Book', priceType: 'fixed', amountMinor: 5000 });
    const { recordId } = await project.startOrder(store.projectId, { provider: 'razorpay', offeringId: item.id, buyerEmail: buyer() });
    await toProject(store.projectId, 'razorpay', razorpayWebhook(store.secret, 'payment.captured', {
      payment: { id: pay(), order_id: 'order_somebody_else', amount: 100, currency: 'INR', notes: { folio_ref: `po:${recordId}` } },
    }));
    expect((await projectOrder(recordId)).status).toBe('pending');
  });

  it('reactivates a superseded subscription that gets paid, and closes the newer checkout', async () => {
    const store = await stripeStore();
    const item = await offerings.createOffering(store.projectId, { name: 'Club', priceType: 'recurring', amountMinor: 1000, interval: 'monthly' });
    const buyerEmail = buyer();
    const start = async () => (await project.startSubscription(store.projectId, { provider: 'stripe', offeringId: item.id, buyerEmail })).recordId;
    const first = await start();
    await start();
    expect((await projectSub(first)).status).toBe('canceled');
    await toProject(store.projectId, 'stripe', stripeWebhook(store.secret, 'checkout.session.completed', { id: 'cs_1', mode: 'subscription', subscription: `sub_${uid()}`, client_reference_id: `ps:${first}` }));
    expect((await projectSub(first)).status).toBe('active');
  });

  it('applies a Stripe coupon and recreates it when it is gone', async () => {
    const store = await stripeStore();
    const item = await offerings.createOffering(store.projectId, { name: 'Course', priceType: 'fixed', amountMinor: 10000 });
    const discount = await project.createDiscount(store.projectId, { code: `S${uid()}`, name: 'Sale', type: 'percentage', value: 25, duration: 'once' });
    const order = () => project.startOrder(store.projectId, { provider: 'stripe', offeringId: item.id, buyerEmail: buyer(), discountCode: discount.code });
    expect(await projectOrder((await order()).recordId)).toMatchObject({ amount: 7500, discountAmount: 2500 });
    const refs = (await prisma.projectDiscount.findUniqueOrThrow({ where: { id: discount.id } })).providerDiscountRefs as Record<string, string>;
    fake.objects.delete(refs[store.connectionId]);
    await order();
    expect(fake.find('stripe', 'POST', '/v1/coupons').filter((c) => c.body.percent_off === '25')).toHaveLength(2);
    const sessions = fake.find('stripe', 'POST', '/v1/checkout/sessions');
    expect(sessions[0].body['line_items[0][price_data][unit_amount]']).toBe('10000'); // Stripe subtracts the coupon itself
  });

  it('retries at Stripe with a new idempotency key, so the retry is not answered from cache', async () => {
    const store = await stripeStore();
    const item = await offerings.createOffering(store.projectId, { name: 'Course', priceType: 'fixed', amountMinor: 10000 });
    const discount = await project.createDiscount(store.projectId, { code: `I${uid()}`, name: 'Sale', type: 'percentage', value: 25, duration: 'once' });
    const order = () => project.startOrder(store.projectId, { provider: 'stripe', offeringId: item.id, buyerEmail: buyer(), discountCode: discount.code });
    await order();
    const refs = (await prisma.projectDiscount.findUniqueOrThrow({ where: { id: discount.id } })).providerDiscountRefs as Record<string, string>;
    fake.objects.delete(refs[store.connectionId]);
    fake.calls = [];
    await order();
    const keys = fake.calls.filter((c) => c.method === 'POST').map((c) => c.headers['idempotency-key']);
    expect(new Set(keys).size).toBe(keys.length);
    const couponKeys = fake.find('stripe', 'POST', '/v1/coupons').map((c) => c.headers['idempotency-key']);
    expect(couponKeys[0]).not.toBe(`folio:discount:${discount.id}:${store.connectionId}`);
  });

  it('keeps receiving after disconnect without applying anything', async () => {
    const store = await razorpayStore();
    const item = await offerings.createOffering(store.projectId, { name: 'Book', priceType: 'fixed', amountMinor: 5000 });
    const { recordId } = await project.startOrder(store.projectId, { provider: 'razorpay', offeringId: item.id, buyerEmail: buyer() });
    await connections.disconnect(store.projectId, store.connectionId);
    const order = await projectOrder(recordId);
    const w = razorpayWebhook(store.secret, 'payment.captured', { payment: { id: pay(), order_id: order.providerOrderId, amount: 5000, currency: 'INR', notes: { folio_ref: `po:${order.id}` } } });
    expect(await toProject(store.projectId, 'razorpay', w)).toBe('processed');
    expect((await projectOrder(order.id)).status).toBe('pending');
    // Reprocessing is the way back in
    const event = await prisma.projectProviderEvent.findFirstOrThrow({ where: { providerEventId: w.headers['x-razorpay-event-id'] } });
    await webhooks.reprocessProjectEvent(event.id, store.projectId);
    expect((await projectOrder(order.id)).status).toBe('paid');
  });
});

// ── What holds whatever the provider does ──

describe('robustness', () => {
  it('delivers a purchase exactly once when two events race', async () => {
    const { order } = await buyCredits();
    const fulfilled: string[] = [];
    const engine = new PaymentEngine<PlatformOrder, PlatformSubscription>(prisma, {
      flow: 'platform',
      stores: (db) => ({ orders: new PlatformOrderDAO(db), subscriptions: new PlatformSubscriptionDAO(db), ledger: new PlatformPaymentDAO(db) }),
      events: new PlatformProviderEventDAO(prisma),
      discounts: new PlatformDiscountDAO(prisma),
      adapterFor: async () => { throw new Error('not needed'); },
      unfinishedLike: async () => [],
      fulfilOrder: async (o) => { fulfilled.push(o.id); },
    });
    const event = { providerEventId: 'e', rawType: 'x', type: 'payment.succeeded' as const, occurredAt: new Date(),
      reference: { kind: 'platform_order' as const, id: order.id }, paymentId: pay(), amount: { amountMinor: order.amount, currency: 'INR' } };
    await Promise.all([engine.applyEvent(event), engine.applyEvent(event), engine.applyEvent(event)]);
    expect(fulfilled).toEqual([order.id]);
    expect(await platformLedger({ platformOrderId: order.id })).toHaveLength(1);
  });

  it('marks nothing paid when fulfilment fails, and succeeds on the retry', async () => {
    const { order } = await buyCredits();
    let broken = true;
    const engine = new PaymentEngine<PlatformOrder, PlatformSubscription>(prisma, {
      flow: 'platform',
      stores: (db) => ({ orders: new PlatformOrderDAO(db), subscriptions: new PlatformSubscriptionDAO(db), ledger: new PlatformPaymentDAO(db) }),
      events: new PlatformProviderEventDAO(prisma),
      discounts: new PlatformDiscountDAO(prisma),
      adapterFor: async () => { throw new Error('not needed'); },
      unfinishedLike: async () => [],
      fulfilOrder: async () => { if (broken) throw new Error('credits service down'); },
    });
    const event = { providerEventId: 'e', rawType: 'x', type: 'payment.succeeded' as const, occurredAt: new Date(),
      reference: { kind: 'platform_order' as const, id: order.id }, paymentId: pay(), amount: { amountMinor: order.amount, currency: 'INR' } };
    await expect(engine.applyEvent(event)).rejects.toThrow('credits service down');
    expect((await prisma.platformOrder.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('pending');
    broken = false;
    await engine.applyEvent(event);
    expect((await prisma.platformOrder.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('paid');
  });

  it('corrects the ledger when polling saw the payment before its event did', async () => {
    const { order } = await buyCredits({ payerCountry: 'US', credits: 500 });
    const paymentId = pay();
    Object.assign(fake.objects.get(order.providerOrderId!)!, { payment_status: 'succeeded', payment_id: paymentId });
    expect((await platform.syncCreditPurchase(platformUserId, order.id)).status).toBe('paid');
    await toPlatform('dodo', dodoWebhook(DODO_SECRET, 'payment.succeeded', {
      payment_id: paymentId, checkout_session_id: order.providerOrderId, metadata: { folio_ref: `fo:${order.id}` },
      settlement_amount: 560, settlement_tax: 85, settlement_currency: 'USD', total_amount: 560, currency: 'USD',
    }));
    expect(await platformLedger({ platformOrderId: order.id })).toMatchObject([{ amount: 475, currencyCode: 'USD' }]);
  });

  it('keeps a failed event for the provider to retry', async () => {
    const { order } = await buyCredits();
    const { webhook } = captured(order);
    const eventId = webhook.headers['x-razorpay-event-id'];
    const apply = replaceApplyEvent(() => { throw new Error('database unavailable'); });
    await expect(toPlatform('razorpay', webhook)).rejects.toThrow('database unavailable');
    apply.restore();
    expect(await prisma.platformProviderEvent.findFirstOrThrow({ where: { providerEventId: eventId } })).toMatchObject({ processedAt: null, error: 'database unavailable' });
    expect(await toPlatform('razorpay', webhook)).toBe('processed');
    expect(await prisma.platformProviderEvent.findMany({ where: { providerEventId: eventId } })).toMatchObject([{ error: null }]);
  });

  it('never shows one payer another payer’s records', async () => {
    const { order } = await buyCredits();
    await expect(platform.syncCreditPurchase(randomUUID(), order.id)).rejects.toThrow('not found');
    const store = await razorpayStore();
    await expect(project.syncOrder(store.projectId, order.id)).rejects.toThrow('not found');
  });

  it('answers providers with the status that makes them do the right thing', async () => {
    const post = (path: string, provider: string, target: WebhookTarget, w: SignedWebhook) =>
      handlePaymentWebhook(new Request(`https://lab.example.com/${path}`, { method: 'POST', body: w.rawBody, headers: w.headers }), provider, target).then((r) => r.status);
    const { order } = await buyCredits();
    const good = captured(order).webhook;
    expect(await post('p', 'razorpay', { kind: 'platform' }, good)).toBe(200);
    expect(await post('p', 'razorpay', { kind: 'platform' }, { ...good, headers: { ...good.headers, 'x-razorpay-signature': 'x' } })).toBe(400);
    expect(await post('p', 'stripe', { kind: 'platform' }, good)).toBe(404); // Stripe is not a platform provider
    expect(await post('p', 'nope', { kind: 'platform' }, good)).toBe(404);
    expect(await post('p', 'razorpay', { kind: 'project', projectId: randomUUID() }, good)).toBe(404);
  });

  it('rejects a replayed signature', async () => {
    const old = dodoWebhook(DODO_SECRET, 'payment.succeeded', {});
    await expect(toPlatform('dodo', { ...old, headers: { ...old.headers, 'webhook-timestamp': String(Math.floor(Date.now() / 1000) - 900) } })).rejects.toThrow('signature');
  });
});

describe('webhook upkeep (BYOP)', () => {
  const connection = (id: string) => prisma.projectPaymentConnection.findUniqueOrThrow({ where: { id } });

  it('keeps the known webhook when a revalidation cannot reach the provider', async () => {
    const store = await razorpayStore();
    const { webhookRef } = await connection(store.connectionId);
    fake.failOnce((c) => c.path === '/v1/webhooks' && c.method === 'GET', 503, { error: { description: 'try later' } });
    const report = await connections.revalidate(store.projectId, store.connectionId);
    expect(report.checks.find((c) => c.key === 'webhook_registered')?.status).toBe('warn');
    expect(await connection(store.connectionId)).toMatchObject({ webhookRef, webhookError: expect.stringContaining('try later') });
  });

  it('replaces a Stripe endpoint whose signing secret we do not hold', async () => {
    const store = await stripeStore();
    const { webhookRef } = await connection(store.connectionId);
    const url = fake.objects.get(webhookRef!)!.url;
    fake.objects.delete(webhookRef!); // someone recreated it by hand: same URL, a secret we never saw
    fake.objects.set('we_manual', { id: 'we_manual', kind: 'stripe_webhook', url, status: 'enabled', secret: 'whsec_unknown' });
    await connections.revalidate(store.projectId, store.connectionId);
    expect(fake.objects.has('we_manual')).toBe(false);
    const fresh = fake.objects.get((await connection(store.connectionId)).webhookRef!)!;
    await expect(toProject(store.projectId, 'stripe', stripeWebhook(fresh.secret, 'charge.updated', {}))).resolves.toBe('processed');
  });

  it('refuses bad keys and saves nothing, but does not blame the keys for an outage', async () => {
    const p = await newProject('US');
    const connect = () => connections.connect({ projectId: p.id, provider: 'stripe', credentials: { secretKey: 'rk_test_bad' } });
    const isProbe = (c: { path: string; method: string }) => c.path === '/v1/webhook_endpoints' && c.method === 'GET';
    fake.failOnce(isProbe, 401, { error: { message: 'Invalid API Key' } });
    const rejected = await connect();
    expect(rejected).toMatchObject({ saved: false });
    expect(rejected.report.checks.find((c) => c.status === 'fail')).toMatchObject({ key: 'keys_valid', detail: 'Invalid API Key' });
    fake.failOnce(isProbe, 503, { error: { message: 'Stripe is down' } });
    expect((await connect()).report.checks.find((c) => c.status === 'fail')).toMatchObject({ key: 'key_mode', detail: 'Stripe is down' });
    expect(await prisma.projectPaymentConnection.count({ where: { projectId: p.id } })).toBe(0);
  });

  it('gives a yearly repeating discount its length in months (Stripe)', async () => {
    const store = await stripeStore();
    const item = await offerings.createOffering(store.projectId, { name: 'Club', priceType: 'recurring', amountMinor: 12000, interval: 'yearly' });
    const discount = await project.createDiscount(store.projectId, { code: `Y${uid()}`, name: 'Two years off', type: 'percentage', value: 50, duration: 'repeating', durationCycles: 2 });
    await project.startSubscription(store.projectId, { provider: 'stripe', offeringId: item.id, buyerEmail: buyer(), discountCode: discount.code });
    expect(fake.find('stripe', 'POST', '/v1/coupons').at(-1)!.body).toMatchObject({ duration: 'repeating', duration_in_months: '24', percent_off: '50' });
  });
});

/** Swaps PlatformPaymentService.applyEvent without a runner-specific mock API. */
function replaceApplyEvent(replacement: () => never) {
  const original = PlatformPaymentService.prototype.applyEvent;
  PlatformPaymentService.prototype.applyEvent = replacement;
  return { restore: () => { PlatformPaymentService.prototype.applyEvent = original; } };
}
