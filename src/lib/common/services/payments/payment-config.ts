import { createProvider } from '@/lib/common/payments/core/registry.server';
import { getPaymentEnvironment } from '@/config/payments/env';
import { getPlatformCredentials } from '@/config/payments/platform-credentials';
import type { PaymentProvider, ProviderKey } from '@/lib/common/payments/core/contracts/provider';

/** Platform audience: credentials come from env and are never stored. */
export function getPlatformProvider(provider: ProviderKey): PaymentProvider {
  return createProvider(provider, getPlatformCredentials(provider), getPaymentEnvironment());
}

/** "Is an account available?" for the platform: are its env credentials present and well formed? */
export function isPlatformProviderAvailable(provider: ProviderKey): boolean {
  try {
    getPlatformCredentials(provider);
    return true;
  } catch {
    return false;
  }
}
