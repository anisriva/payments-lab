'use client';
import { DiscountsManager, type DiscountFormValues, type DiscountRowUI } from '@/components/common/payments/discounts-manager';
import { useCreateProjectDiscount, useSetProjectDiscountActive } from '@/hooks/project/payments/use-project-discounts';

export function DiscountsCard({ projectId, discounts, priceOptions }: { projectId: string; discounts: DiscountRowUI[]; priceOptions: { id: string; label: string }[] }) {
  const create = useCreateProjectDiscount(projectId);
  const toggle = useSetProjectDiscountActive(projectId);
  return (
    <DiscountsManager
      title="Discounts"
      description="Codes buyers can apply at your storefront checkout."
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
          projectOfferingPriceIds: priceIds,
        });
      }}
    />
  );
}
