'use client';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/common/utils/api-fetch';
import { useRefreshWithFeedback } from '@/hooks/common/use-refresh-with-feedback';
import type { PlatformDiscountCreate, PlatformDiscountValidate } from '@/schemas/common/payments/discount.schema';

export type DiscountPreview = { code: string; discountAmountMinor: number; finalAmountMinor: number; currency: string };

export function useCreatePlatformDiscount() {
  const { refresh, refreshing } = useRefreshWithFeedback();
  const mutation = useMutation<unknown, Error, PlatformDiscountCreate>({
    mutationFn: (data) => apiFetch('/api/platform/payments/discounts', { method: 'POST', body: JSON.stringify(data) }),
    onSuccess: () => refresh(),
    onError: (e) => toast.error(e.message),
  });
  return { ...mutation, isPending: mutation.isPending || refreshing };
}

export function useSetPlatformDiscountActive() {
  const { refresh, refreshing } = useRefreshWithFeedback();
  const mutation = useMutation<unknown, Error, { id: string; isActive: boolean }>({
    mutationFn: ({ id, isActive }) => apiFetch(`/api/platform/payments/discounts/${id}`, { method: 'PATCH', body: JSON.stringify({ isActive }) }),
    onSuccess: () => refresh(),
    onError: (e) => toast.error(e.message),
  });
  return { ...mutation, isPending: mutation.isPending || refreshing };
}

export function useValidatePlatformDiscount() {
  return useMutation<DiscountPreview, Error, PlatformDiscountValidate>({
    mutationFn: (data) => apiFetch('/api/platform/payments/discounts/validate', { method: 'POST', body: JSON.stringify(data) }),
  });
}
