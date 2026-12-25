'use client';
import { DiscountsManager, type DiscountRowUI } from '@/components/common/payments/discounts-manager';
import type { ProjectDiscountCreate } from '@/schemas/common/payments/discount.schema';

export function DiscountsCard({ projectId, discounts, priceOptions }: { projectId: string; discounts: DiscountRowUI[]; priceOptions: { id: string; label: string }[] }) {
  return (
    <DiscountsManager<ProjectDiscountCreate>
      url={`/api/project/${projectId}/payments/discounts`}
      description="Codes buyers can apply at your storefront checkout."
      discounts={discounts}
      priceOptions={priceOptions}
      toInput={({ priceIds, ...values }) => ({ ...values, projectOfferingPriceIds: priceIds })}
    />
  );
}
