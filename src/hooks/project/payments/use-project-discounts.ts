'use client';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/common/utils/api-fetch';
import { useRefreshWithFeedback } from '@/hooks/common/use-refresh-with-feedback';
import type { ProjectDiscountCreate, ProjectDiscountValidate } from '@/schemas/common/payments/discount.schema';
import type { DiscountPreview } from '@/hooks/platform/payments/use-platform-discounts';

export function useCreateProjectDiscount(projectId: string) {
  const { refresh, refreshing } = useRefreshWithFeedback();
  const mutation = useMutation<unknown, Error, ProjectDiscountCreate>({
    mutationFn: (data) => apiFetch(`/api/project/${projectId}/payments/discounts`, { method: 'POST', body: JSON.stringify(data) }),
    onSuccess: () => refresh(),
    onError: (e) => toast.error(e.message),
  });
  return { ...mutation, isPending: mutation.isPending || refreshing };
}

export function useSetProjectDiscountActive(projectId: string) {
  const { refresh, refreshing } = useRefreshWithFeedback();
  const mutation = useMutation<unknown, Error, { id: string; isActive: boolean }>({
    mutationFn: ({ id, isActive }) => apiFetch(`/api/project/${projectId}/payments/discounts/${id}`, { method: 'PATCH', body: JSON.stringify({ isActive }) }),
    onSuccess: () => refresh(),
    onError: (e) => toast.error(e.message),
  });
  return { ...mutation, isPending: mutation.isPending || refreshing };
}

export function useValidateProjectDiscount(projectId: string) {
  return useMutation<DiscountPreview, Error, ProjectDiscountValidate>({
    mutationFn: (data) => apiFetch(`/api/project/${projectId}/payments/discounts/validate`, { method: 'POST', body: JSON.stringify(data) }),
  });
}
