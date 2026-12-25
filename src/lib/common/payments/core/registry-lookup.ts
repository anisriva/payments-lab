import type { ProviderManifest } from './contracts/manifest';
import type { PaymentFlow, ProviderKey } from './contracts/provider';
import { ProviderNotImplementedError } from './errors';

/** The lookups both registries (server and browser) offer over their own entries. */
export function createRegistryLookup<E extends { manifest: ProviderManifest }>(entries: E[]) {
  return {
    isProviderKey: (value: string): value is ProviderKey => entries.some((e) => e.manifest.key === value),
    listManifests: (audience?: PaymentFlow): ProviderManifest[] =>
      entries.map((e) => e.manifest).filter((m) => !audience || m.audiences.includes(audience)),
    get(key: ProviderKey): E {
      const entry = entries.find((e) => e.manifest.key === key);
      if (!entry) throw new ProviderNotImplementedError(key);
      return entry;
    },
  };
}
