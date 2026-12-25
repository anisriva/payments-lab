'use client';

import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/common/utils/api-fetch';

const PENDING_TIMEOUT_MS = 120_000;

/** Still waiting for the provider: orders say `pending`, subscriptions `incomplete`. */
export const isOpenStatus = (status?: string): boolean => status === 'pending' || status === 'incomplete';

export function usePaymentRecordStatus(url: string | null) {
  const [round, setRound] = useState(0);
  const [timedOut, setTimedOut] = useState(false);
  const query = useQuery<{ status: string } & Record<string, unknown>, Error>({
    queryKey: ['payment-record', url],
    queryFn: () => apiFetch(url!),
    enabled: !!url,
    refetchInterval: (q) => (isOpenStatus(q.state.data?.status) && !timedOut ? 2000 : false),
  });

  useEffect(() => {
    if (!isOpenStatus(query.data?.status) || timedOut) return;
    const timer = setTimeout(() => setTimedOut(true), PENDING_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [query.data?.status, round, timedOut]);

  const refresh = () => {
    setTimedOut(false);
    setRound((r) => r + 1);
    void query.refetch();
  };

  return { ...query, timedOut, refresh };
}
