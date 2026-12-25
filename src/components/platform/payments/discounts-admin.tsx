'use client';
import { DiscountsManager, type DiscountFormValues, type DiscountRowUI } from '@/components/common/payments/discounts-manager';
import { useCreatePlatformDiscount, useSetPlatformDiscountActive } from '@/hooks/platform/payments/use-platform-discounts';

export function DiscountsAdmin({ discounts, priceOptions }: { discounts: DiscountRowUI[]; priceOptions: { id: string; label: string; kind: 'plan' | 'offering' }[] }) {
  const create = useCreatePlatformDiscount();
  const toggle = useSetPlatformDiscountActive();
  return (
    <DiscountsManager
      discounts={discounts}
      pending={create.isPending || toggle.isPending}
      createError={create.error?.message}
      priceOptions={priceOptions}
      onToggle={(id, isActive) => toggle.mutate({ id, isActive })}
      onCreate={async ({ priceIds, ...values }: DiscountFormValues & { priceIds: string[] }) => {
        await create.mutateAsync({
          ...values,
          startsAt: values.startsAt ? new Date(values.startsAt) : undefined,
          endsAt: values.endsAt ? new Date(values.endsAt) : undefined,
          platformPlanPriceIds: priceIds.filter((id) => priceOptions.find((p) => p.id === id)?.kind === 'plan'),
          platformOfferingPriceIds: priceIds.filter((id) => priceOptions.find((p) => p.id === id)?.kind === 'offering'),
        });
      }}
    />
  );
}
