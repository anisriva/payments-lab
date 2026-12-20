'use client';
import { useEffect, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';

/**
 * router.refresh() inside a transition, with an "Updating…" toast that stays
 * visible until the refreshed tree is committed.
 */
export function useRefreshWithFeedback(id = 'list-refresh') {
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();
  useEffect(() => {
    if (refreshing) toast.loading('Updating…', { id });
    else toast.dismiss(id);
  }, [refreshing, id]);
  return { refreshing, refresh: () => startTransition(() => router.refresh()) };
}
