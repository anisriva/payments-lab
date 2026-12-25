import type { ProviderManifest } from './contracts/manifest';
import type { CredentialModule } from './contracts/credentials';
import { REDIRECT_LAUNCHER, type CheckoutLauncher } from './contracts/checkout';
import type { ProviderKey } from './contracts/provider';
import { createRegistryLookup } from './registry-lookup';
import { RAZORPAY_MANIFEST } from './adapters/razorpay/manifest';
import { RAZORPAY_CREDENTIALS } from './adapters/razorpay/credentials';
import { RAZORPAY_CLIENT } from './adapters/razorpay/client';
import RAZORPAY_ONBOARDING_MD from './adapters/razorpay/onboarding.md';
import { DODO_MANIFEST } from './adapters/dodo/manifest';
import { DODO_CREDENTIALS } from './adapters/dodo/credentials';
import DODO_ONBOARDING_MD from './adapters/dodo/onboarding.md';
import { STRIPE_MANIFEST } from './adapters/stripe/manifest';
import { STRIPE_CREDENTIALS } from './adapters/stripe/credentials';
import STRIPE_ONBOARDING_MD from './adapters/stripe/onboarding.md';

export interface ClientAdapter {
  manifest: ProviderManifest;
  credentials: CredentialModule;
  client: CheckoutLauncher;
  onboarding: string; // markdown — the creator-facing setup guide
}

const CLIENT_ADAPTERS: ClientAdapter[] = [
  { manifest: RAZORPAY_MANIFEST, credentials: RAZORPAY_CREDENTIALS, client: RAZORPAY_CLIENT, onboarding: RAZORPAY_ONBOARDING_MD },
  { manifest: DODO_MANIFEST, credentials: DODO_CREDENTIALS, client: REDIRECT_LAUNCHER, onboarding: DODO_ONBOARDING_MD },
  { manifest: STRIPE_MANIFEST, credentials: STRIPE_CREDENTIALS, client: REDIRECT_LAUNCHER, onboarding: STRIPE_ONBOARDING_MD },
];

const lookup = createRegistryLookup(CLIENT_ADAPTERS);

export const isProviderKey: (value: string) => value is ProviderKey = lookup.isProviderKey;
export const getClientAdapter = lookup.get;
