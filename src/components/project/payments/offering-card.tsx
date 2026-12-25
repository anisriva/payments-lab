'use client';
import { useState } from 'react';
import { DiscountCodeField } from '@/components/common/payments/discount-code-field';
import { PayButton } from '@/components/common/payments/pay-button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import type { ProjectOffering, ProjectOfferingPrice } from '@/generated/prisma';
import { useCheckout } from '@/hooks/common/payments/use-checkout';
import { useDiscountCode } from '@/hooks/common/payments/use-discount-code';
import { useValidateDiscount } from '@/hooks/common/payments/use-discounts';
import { formatMoney } from '@/lib/common/helpers/money';
import type { ProjectDiscountValidate } from '@/schemas/common/payments/discount.schema';
import type { ProjectOrderCreate } from '@/schemas/project/payments/project-order.schema';

const KIND = {
  fixed: { description: 'One-time', action: 'Buy', records: 'orders' },
  custom: { description: 'Pay what you want', action: 'Pay', records: 'orders' },
  recurring: { description: 'Subscription', action: 'Subscribe', records: 'subscriptions' },
} as const;

/** One thing a creator sells, on their storefront. */
export function OfferingCard({ projectId, offering, buyer, provider }: {
  projectId: string; offering: ProjectOffering & { prices?: ProjectOfferingPrice[] }; buyer: string; provider: string;
}) {
  const price = offering.prices?.[0];
  return price ? <PricedOffering {...{ projectId, offering, price, buyer, provider }} /> : null;
}

function PricedOffering({ projectId, offering, price, buyer, provider }: {
  projectId: string; offering: ProjectOffering; price: ProjectOfferingPrice; buyer: string; provider: string;
}) {
  const { description, action, records } = KIND[price.priceType];
  const isCustom = price.priceType === 'custom';
  const [typedMinor, setTypedMinor] = useState(price.amount);
  const amountMinor = isCustom ? typedMinor : undefined;
  const item = { provider, offeringId: offering.id, buyerEmail: buyer };

  const payments = `/api/project/${projectId}/payments`;
  const checkout = useCheckout<ProjectOrderCreate>(`${payments}/${records}`);
  const validate = useValidateDiscount<ProjectDiscountValidate>(`${payments}/discounts`);
  const discount = useDiscountCode(`${provider}:${buyer}:${amountMinor}`, (code) => validate.mutateAsync({ ...item, code, amountMinor }));
  const belowMinimum = isCustom && !(typedMinor >= price.amount);

  return (
    <Card>
      <CardHeader><CardTitle>{offering.name}</CardTitle><CardDescription>{description}</CardDescription></CardHeader>
      <CardContent className="space-y-3">
        {isCustom && (
          <div>
            <Input type="number" step="0.01" min={price.amount / 100} aria-label="Amount" aria-invalid={belowMinimum}
              defaultValue={price.amount / 100} onChange={(e) => setTypedMinor(Math.round(e.target.valueAsNumber * 100))} />
            <p className={belowMinimum ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}>min {formatMoney(price.amount, price.currencyCode)}</p>
          </div>
        )}
        {(!isCustom || discount.preview) && (
          <p className="text-2xl font-semibold">
            {formatMoney(discount.preview?.finalAmountMinor ?? price.amount, price.currencyCode)}
            {price.billingMode && <span className="text-sm font-normal text-muted-foreground"> / {price.billingMode}</span>}
          </p>
        )}
        <DiscountCodeField discount={discount} />
      </CardContent>
      <CardFooter className="flex-col items-start gap-2">
        <PayButton checkout={checkout} discount={discount} onPay={() => {
          if (!belowMinimum) void checkout.begin({ ...item, amountMinor, discountCode: discount.preview?.code });
        }}>
          {action}
        </PayButton>
      </CardFooter>
    </Card>
  );
}
