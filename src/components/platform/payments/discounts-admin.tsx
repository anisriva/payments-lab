'use client';
import { DiscountsManager, type DiscountRowUI } from '@/components/common/payments/discounts-manager';
import type { PlatformDiscountCreate } from '@/schemas/common/payments/discount.schema';

export function DiscountsAdmin({ discounts, priceOptions }: { discounts: DiscountRowUI[]; priceOptions: { id: string; label: string; kind: 'plan' | 'offering' }[] }) {
  const ofKind = (ids: string[], kind: 'plan' | 'offering') => ids.filter((id) => priceOptions.some((p) => p.id === id && p.kind === kind));
  return (
    <DiscountsManager<PlatformDiscountCreate>
      url="/api/platform/payments/discounts"
      description="Codes creators can apply when they buy plans or credits."
      discounts={discounts}
      priceOptions={priceOptions}
      toInput={({ priceIds, ...values }) => ({
        ...values, platformPlanPriceIds: ofKind(priceIds, 'plan'), platformOfferingPriceIds: ofKind(priceIds, 'offering'),
      })}
    />
  );
}
