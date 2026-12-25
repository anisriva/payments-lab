import { createHmac, timingSafeEqual } from 'node:crypto';
import type { PaymentContext } from './contracts/events';

/** What the server-side adapter files share: HTTP errors, signature comparison, metadata. */

/** A non-2xx answer from a provider. BasePaymentProvider turns it into our own error classes. */
export class ProviderHttpError extends Error {
  constructor(public readonly statusCode: number, message: string, public readonly providerCode?: string) {
    super(message);
    this.name = 'ProviderHttpError';
  }
}

/**
 * fetch + JSON + one error shape. `readError` picks the message and code out of
 * the provider's own error body.
 */
export async function requestJson<T>(
  url: string,
  init: RequestInit,
  readError: (body: unknown) => { message?: string; code?: string },
): Promise<T> {
  const res = await fetch(url, init);
  const json: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const { message, code } = readError(json);
    throw new ProviderHttpError(res.status, message ?? `HTTP ${res.status}`, code);
  }
  return json as T;
}

/**
 * Reads any thrown provider failure: ours, or an SDK's plain `{ statusCode, error: { code, description } }`.
 * No statusCode = it never got an answer (network, timeout).
 */
export function readProviderFailure(e: unknown): { statusCode?: number; message: string; providerCode?: string } {
  if (e instanceof ProviderHttpError) return e;
  const sdk = e as { statusCode?: unknown; error?: { code?: string; description?: string } } | null;
  return {
    statusCode: typeof sdk?.statusCode === 'number' ? sdk.statusCode : undefined,
    message: sdk?.error?.description ?? (e instanceof Error ? e.message : 'Unknown provider error'),
    providerCode: sdk?.error?.code,
  };
}

/** The provider understood the request and said no (4xx), as opposed to being down. */
export const isRejection = (statusCode?: number): boolean =>
  statusCode !== undefined && statusCode >= 400 && statusCode < 500;

export function hmacSha256(key: string | Buffer, data: string, encoding: 'hex' | 'base64'): string {
  return createHmac('sha256', key).update(data).digest(encoding);
}

/** Constant-time string comparison for signatures. */
export function safeEqual(a: string, b: string): boolean {
  const [ab, bb] = [Buffer.from(a), Buffer.from(b)];
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/** Signed timestamps older (or newer) than five minutes are replays. */
export function isFreshTimestamp(unixSeconds: number): boolean {
  return Number.isFinite(unixSeconds) && Math.abs(Date.now() / 1000 - unixSeconds) <= 300;
}

/** Descriptive metadata for the provider's dashboard. Never used for matching; `folio_ref` is. */
export function contextMetadata(context?: PaymentContext): Record<string, string> {
  return {
    ...(context?.projectId && { project_id: context.projectId }),
    ...(context?.platformUserId && { platform_user_id: context.platformUserId }),
    ...(context?.sku && { sku: context.sku }),
  };
}
