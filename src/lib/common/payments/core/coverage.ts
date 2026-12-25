import type { CountryMatch, CurrencyMatch, ProviderManifest } from './contracts/manifest';

/** Does a country or currency list (from a coverage lane or a rules row) let this value through? */
export function allows(match: CountryMatch | CurrencyMatch, value: string): boolean {
  if (match === '*') return true;
  if (Array.isArray(match)) return match.includes(value);
  return !match.except.includes(value);
}

export interface CoverageResult {
  covered: boolean;
  laneNote?: string; // the matching lane's note, e.g. 'Needs international activation'
}

/** A payment is covered when any lane contains it. */
export function isCovered(
  manifest: ProviderManifest,
  receiver: string,
  payer: string,
  currency: string,
): CoverageResult {
  for (const lane of manifest.coverage) {
    if (
      allows(lane.receivers, receiver) &&
      allows(lane.payers, payer) &&
      allows(lane.currencies, currency)
    ) {
      return { covered: true, laneNote: lane.note };
    }
  }
  return { covered: false };
}

/** Every country/currency value that appears in at least one coverage lane. */
export function coveredValues(manifest: ProviderManifest): {
  receivers: string[] | '*';
  payers: string[] | '*';
  currencies: string[] | '*';
} {
  const collect = (values: (CountryMatch | CurrencyMatch)[]): string[] | '*' => {
    const out = new Set<string>();
    for (const v of values) {
      if (v === '*') return '*';
      if (Array.isArray(v)) v.forEach((c) => out.add(c));
      else return '*'; // an { except } lane accepts everything except a few — treat as '*'
    }
    return [...out];
  };
  return {
    receivers: collect(manifest.coverage.map((l) => l.receivers)),
    payers: collect(manifest.coverage.map((l) => l.payers)),
    currencies: collect(manifest.coverage.map((l) => l.currencies)),
  };
}
