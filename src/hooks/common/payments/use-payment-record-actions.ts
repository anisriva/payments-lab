'use client';

import { useMutation } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/common/utils/api-fetch';
import type { SubscriptionCancel } from '@/schemas/common/payments/subscription-cancel.schema';

/** Asks the provider for the current state of one order or subscription. */
export function useRefreshPaymentRecord(recordUrl: string) {
  const router = useRouter();
  return useMutation<unknown, Error, void>({
    mutationFn: () => apiFetch(`${recordUrl}/refresh`, { method: 'POST' }),
    onSuccess: () => { toast('Status refreshed'); router.refresh(); },
    onError: (e) => toast.error(e.message),
  });
}

export function useCancelSubscription(recordUrl: string) {
  const router = useRouter();
  return useMutation<unknown, Error, SubscriptionCancel>({
    mutationFn: (data) => apiFetch(`${recordUrl}/cancel`, { method: 'POST', body: JSON.stringify(data) }),
    onSuccess: (_, { atCycleEnd }) => {
      toast(atCycleEnd ? 'Subscription ends with the current period' : 'Subscription cancelled');
      router.refresh();
    },
    onError: (e) => toast.error(e.message),
  });
}
