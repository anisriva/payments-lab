'use client';

import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useRefreshWithFeedback } from '@/hooks/common/use-refresh-with-feedback';
import { apiFetch } from '@/lib/common/utils/api-fetch';

export interface DiscountPreview { code: string; discountAmountMinor: number; finalAmountMinor: number; currency: string }

/** Create and switch discounts. `url` is the audience's collection, e.g. `/api/platform/payments/discounts`. */
export function useDiscounts<TCreate>(url: string) {
  const { refresh, refreshing } = useRefreshWithFeedback();
  const create = useMutation<unknown, Error, TCreate>({
    mutationFn: (data) => apiFetch(url, { method: 'POST', body: JSON.stringify(data) }),
    onSuccess: refresh,
    onError: (e) => toast.error(e.message),
  });
  const setActive = useMutation<unknown, Error, { id: string; isActive: boolean }>({
    mutationFn: ({ id, isActive }) => apiFetch(`${url}/${id}`, { method: 'PATCH', body: JSON.stringify({ isActive }) }),
    onSuccess: refresh,
    onError: (e) => toast.error(e.message),
  });
  return { create, setActive, isPending: create.isPending || setActive.isPending || refreshing };
}

/** The "Apply" call of a checkout. Errors belong next to the field, so there is no toast. */
export function useValidateDiscount<TInput>(url: string) {
  return useMutation<DiscountPreview, Error, TInput>({
    mutationFn: (data) => apiFetch(`${url}/validate`, { method: 'POST', body: JSON.stringify(data) }),
  });
}
