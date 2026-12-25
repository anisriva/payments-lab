import { getAppBaseUrl } from '@/config/payments/env';
import type { ProviderKey } from '@/lib/common/payments/core/contracts/provider';

/**
 * Every app URL the payment services hand out. If a route moves, this is the only file to change.
 */
export type WebhookTarget = { kind: 'platform' } | { kind: 'project'; projectId: string };

/** Registered at the provider: changing the shape breaks webhooks that already exist there. */
export function webhookUrlFor(target: WebhookTarget, provider: ProviderKey): string {
  const base = getAppBaseUrl().replace(/\/$/, '');
  return target.kind === 'platform'
    ? `${base}/api/webhooks/platform/${provider}`
    : `${base}/api/webhooks/project/${target.projectId}/${provider}`;
}

/** Providers can't deliver to a local machine, so registration is skipped there. */
export function isPublicBaseUrl(): boolean {
  const { hostname } = new URL(getAppBaseUrl());
  return hostname !== 'localhost' && hostname !== '127.0.0.1' && !hostname.endsWith('.local');
}

/** Where a redirect checkout sends the buyer back: a page that polls `recordUrl` until it settles. */
function returnUrl(recordUrl: string, back: string, provider: ProviderKey): string {
  return `${getAppBaseUrl()}/checkout/return?${new URLSearchParams({ url: recordUrl, back, provider })}`;
}

type RecordPath = 'credit-purchases' | 'subscriptions';
export const platformReturnUrl = (record: RecordPath, id: string, provider: ProviderKey): string =>
  returnUrl(`/api/platform/payments/${record}/${id}`, `/platform/checkout/${provider}`, provider);

export const projectReturnUrl = (projectId: string, record: 'orders' | 'subscriptions', id: string, provider: ProviderKey): string =>
  returnUrl(`/api/project/${projectId}/payments/${record}/${id}`, `/byop/projects/${projectId}/${provider}/storefront`, provider);
