export const dynamic = 'force-dynamic';
import { prisma } from '@/lib/common/connectors/prisma';
import { PlatformPaymentService } from '@/lib/platform/services/payments/platform-payment-service';
import { LinkTabs } from '@/components/common/navigation/link-tabs';
import { DiscountsAdmin } from '@/components/platform/payments/discounts-admin';
import { formatMoney } from '@/lib/common/helpers/money';

const PLATFORM_TABS = [
  { href: '/platform/checkout/auto', label: 'Checkout' },
  { href: '/platform/plans', label: 'Plans & credits' },
  { href: '/platform/providers', label: 'Providers' },
  { href: '/platform/rubric', label: 'Rubric' },
  { href: '/platform/events', label: 'Events' },
  { href: '/platform/discounts', label: 'Discounts' },
];

export default async function PlatformDiscountsPage() {
  const service = new PlatformPaymentService(prisma);
  const [discounts, planPrices, creditRates] = await Promise.all([
    service.listDiscounts(),
    service.listPlanPrices(),
    service.listCreditRates(),
  ]);
  const priceOptions = [
    ...planPrices.map((p) => ({ id: p.id, label: `${p.plan.name} — ${formatMoney(p.unitAmount, p.currencyCode)}`, kind: 'plan' as const })),
    ...creditRates.data.map((p) => ({ id: p.id, label: `AI credits — ${formatMoney(p.unitAmount, p.currencyCode)}/credit`, kind: 'offering' as const })),
  ];
  return (
    <main className="space-y-6 p-6">
      <LinkTabs items={PLATFORM_TABS} />
      <DiscountsAdmin discounts={discounts} priceOptions={priceOptions} />
    </main>
  );
}
