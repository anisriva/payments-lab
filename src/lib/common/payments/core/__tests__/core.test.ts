/**
 * @jest-environment node
 *
 * The framework-free core: contracts, selection, references, credentials. No database, no network.
 */
import { randomBytes } from 'node:crypto';
import { decryptJson, encryptJson } from '../credentials-cipher';
import { defineCredentials } from '../contracts/credentials';
import { FEATURES, supports, type ProviderFeature } from '../contracts/features';
import { defineManifest, type ProviderManifest } from '../contracts/manifest';
import { allows, isCovered } from '../coverage';
import { decodeReference, encodeReference } from '../reference';
import { createProvider, getCredentials, listManifests } from '../registry.server';
import { explainSelection, selectProvider, type ProviderCandidate, type ProviderRule } from '../selector';
import { RAZORPAY_MANIFEST } from '../adapters/razorpay/manifest';
import { z } from 'zod';

const open: ProviderRule = { isEnabled: true, priority: 100, receiverCountries: '*', payerCountries: '*', currencies: '*' };
const candidate = (key: string, rule: Partial<ProviderRule> | null = {}, available = true): ProviderCandidate =>
  ({ manifest: listManifests().find((m) => m.key === key)!, rule: rule && { ...open, ...rule }, available });

describe('manifests', () => {
  it('must declare every feature', () => {
    const { 'refund.read': _dropped, ...features } = RAZORPAY_MANIFEST.features;
    expect(() => defineManifest({ ...RAZORPAY_MANIFEST, features } as unknown as ProviderManifest)).toThrow('refund.read');
  });

  it('give every action the UI relies on either support or a manual step', () => {
    const shown: ProviderFeature[] = ['subscription_plan.delete', 'refund.create', 'webhook.delete', 'discount.create'];
    for (const m of listManifests()) {
      for (const f of shown) {
        const support = m.features[f];
        if (!support.supported && !support.manual) throw new Error(`${m.key} has no manual step for ${f}`);
      }
    }
  });

  it('subscribe to a refund event, since refunds are only ever seen through webhooks', () => {
    const without = listManifests().filter((m) => !m.webhook.events.some((e) => e.startsWith('refund.')));
    expect(without.map((m) => m.key)).toEqual([]);
  });

  it('never put our brand or the lab’s in provider-facing text', () => {
    expect(JSON.stringify(listManifests())).not.toMatch(/Payments Lab/i);
  });
});

describe('selection', () => {
  const india = { flow: 'platform' as const, mode: 'one_time' as const, receiverCountry: 'IN', payerCountry: 'IN', currency: 'INR' };

  it('sends Indian payers to Razorpay and the rest to Dodo', () => {
    const both = [candidate('dodo'), candidate('razorpay', { payerCountries: ['IN'] })];
    expect(selectProvider(india, both).provider).toBe('razorpay');
    expect(selectProvider({ ...india, payerCountry: 'DE', currency: 'EUR' }, both).provider).toBe('dodo');
  });

  it('prefers the lowest priority number', () => {
    const abroad = { ...india, payerCountry: 'US', currency: 'USD' };
    expect(selectProvider(abroad, [candidate('dodo', { priority: 20 }), candidate('razorpay', { priority: 10 })]).provider).toBe('razorpay');
  });

  it('treats a missing rules row as disabled and says so', () => {
    const { result, traces } = explainSelection(india, [candidate('razorpay', null)]);
    expect(result).toMatchObject({ provider: null, reason: expect.stringContaining('no rules row') });
    expect(traces[0].checks).toHaveLength(8);
  });

  it('needs an account, the audience and the caller’s restriction', () => {
    expect(selectProvider(india, [candidate('razorpay', {}, false)]).provider).toBeNull();
    expect(selectProvider(india, [candidate('stripe')]).provider).toBeNull();
    expect(selectProvider({ ...india, allowed: ['dodo'] }, [candidate('razorpay')]).provider).toBeNull();
  });
});

describe('coverage', () => {
  it('needs one lane to hold the whole combination', () => {
    expect(isCovered(RAZORPAY_MANIFEST, 'IN', 'IN', 'INR').covered).toBe(true);
    expect(isCovered(RAZORPAY_MANIFEST, 'IN', 'IN', 'USD').covered).toBe(false);
    expect(isCovered(RAZORPAY_MANIFEST, 'IN', 'US', 'USD')).toMatchObject({ covered: true, laneNote: expect.stringContaining('KYC') });
    expect(isCovered(RAZORPAY_MANIFEST, 'US', 'US', 'USD').covered).toBe(false);
  });

  it('reads all three list forms', () => {
    expect([allows('*', 'IN'), allows(['IN'], 'US'), allows({ except: ['IN'] }, 'US'), allows({ except: ['IN'] }, 'IN')]).toEqual([true, false, true, false]);
  });
});

describe('references', () => {
  it('survive the round trip and fit Razorpay’s 40-character receipt', () => {
    const id = '3f2b8c1e-5a44-4d0e-9b7a-0c1d2e3f4a5b';
    for (const kind of ['platform_order', 'platform_subscription', 'project_order', 'project_subscription'] as const) {
      const encoded = encodeReference({ kind, id });
      expect(encoded.length).toBeLessThanOrEqual(40);
      expect(decodeReference(encoded)).toEqual({ kind, id });
    }
  });

  it('ignore anything that is not ours', () => {
    for (const value of [undefined, null, '', 'order_123', 'xx:1', 'fo:', ':1']) expect(decodeReference(value)).toBeUndefined();
  });
});

describe('credentials', () => {
  it('derive which fields we generate and which the provider sets', () => {
    expect(getCredentials('razorpay')).toMatchObject({ generated: ['webhookSecret'], providerSet: [] });
    expect(getCredentials('stripe')).toMatchObject({ generated: [], providerSet: ['webhookSecret'] });
  });

  it('refuse a module whose input is missing from its runtime', () => {
    expect(() => defineCredentials({ input: z.object({ a: z.string() }), runtime: z.object({ b: z.string() }), fields: { a: { label: 'A' } }, displayHint: () => '' })).toThrow('"a"');
  });

  it('are validated when a provider is created, and mask themselves', () => {
    expect(() => createProvider('stripe', { secretKey: 'pk_test_public' }, 'test')).toThrow();
    expect(getCredentials('stripe').displayHint({ secretKey: 'rk_live_abcdefgh1234' })).toBe('rk_live_••••1234');
  });

  it('decrypt only for the connection they were stored for', () => {
    const key = randomBytes(32);
    const sealed = encryptJson({ secret: 'x' }, key, 'connection-1');
    expect(decryptJson(sealed, key, 'connection-1')).toEqual({ secret: 'x' });
    expect(() => decryptJson(sealed, key, 'connection-2')).toThrow();
  });

  it('for the wrong mode are caught without calling the provider', async () => {
    const live = createProvider('razorpay', { keyId: 'rzp_test_1', keySecret: 's', webhookSecret: 'x'.repeat(16) }, 'live');
    expect(await live.verifyCredentials()).toMatchObject({ valid: false, reason: 'wrong_mode' });
  });
});

describe('unsupported features', () => {
  it('fail with the provider’s name, not as an outage', async () => {
    const razorpay = createProvider('razorpay', { keyId: 'rzp_test_1', keySecret: 's', webhookSecret: 'x'.repeat(16) }, 'test');
    expect(supports(razorpay.manifest, 'refund.create')).toBe(false);
    await expect(razorpay.createRefund!({ paymentRef: 'pay_1' })).rejects.toThrow('Razorpay does not support refunds');
    expect(Object.keys(FEATURES)).toHaveLength(Object.keys(razorpay.manifest.features).length);
  });
});
