export const dynamic = 'force-dynamic';
import { prisma } from '@/lib/common/connectors/prisma';
import { PlatformCatalogService } from '@/lib/platform/services/payments/platform-catalog-service';
import { PlatformPaymentService } from '@/lib/platform/services/payments/platform-payment-service';
import { PLATFORM_TABS } from '@/components/common/navigation/lab-tabs';
import { LinkTabs } from '@/components/common/navigation/link-tabs';
import { DiscountsAdmin } from '@/components/platform/payments/discounts-admin';
import { formatMoney } from '@/lib/common/helpers/money';

export default async function PlatformDiscountsPage() {
  const catalog = new PlatformCatalogService(prisma);
  const [discounts, planPrices, creditRates] = await Promise.all([
    new PlatformPaymentService(prisma).listDiscounts(),
    catalog.listPlanPrices(),
    catalog.listCreditRates(),
  ]);
  const priceOptions = [
    ...planPrices.map((p) => ({ id: p.id, label: `${p.plan.name} — ${formatMoney(p.unitAmount, p.currencyCode)}`, kind: 'plan' as const })),
    ...creditRates.map((p) => ({ id: p.id, label: `AI credits — ${formatMoney(p.unitAmount, p.currencyCode)}/credit`, kind: 'offering' as const })),
  ];
  return (
    <main className="space-y-6 p-6">
      <LinkTabs items={PLATFORM_TABS} />
      <DiscountsAdmin discounts={discounts} priceOptions={priceOptions} />
    </main>
  );
}
