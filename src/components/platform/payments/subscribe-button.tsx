'use client';
import { DiscountCodeField } from '@/components/common/payments/discount-code-field';
import { PayButton } from '@/components/common/payments/pay-button';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useCheckout } from '@/hooks/common/payments/use-checkout';
import { useDiscountCode } from '@/hooks/common/payments/use-discount-code';
import { useValidateDiscount } from '@/hooks/common/payments/use-discounts';
import type { PlatformDiscountValidate } from '@/schemas/common/payments/discount.schema';
import type { PlatformSubscriptionCreate } from '@/schemas/platform/payments/subscription.schema';

export function SubscribeButton({ gateway, payer, projectId, planPriceId, activePlanName }: {
  gateway: string; payer: string; projectId: string; planPriceId: string;
  /** Set when the project already has a running plan. */
  activePlanName?: string;
}) {
  const checkout = useCheckout<PlatformSubscriptionCreate>('/api/platform/payments/subscriptions');
  const validate = useValidateDiscount<PlatformDiscountValidate>('/api/platform/payments/discounts');
  const discount = useDiscountCode(`${gateway}:${payer}:${planPriceId}`, (code) =>
    validate.mutateAsync({ code, gateway, payerCountry: payer, kind: 'plan', planPriceId }));
  if (activePlanName) {
    return (
      <Tooltip>
        <TooltipTrigger render={<span><Button size="sm" disabled>Subscribe</Button></span>} />
        <TooltipContent>Already subscribed to {activePlanName} — cancel it first</TooltipContent>
      </Tooltip>
    );
  }
  return (
    <div className="flex items-center gap-1">
      <Dialog>
        <DialogTrigger render={<Button variant="ghost" size="sm" />}>{discount.preview?.code ?? 'Code'}</DialogTrigger>
        <DialogContent>
          <DialogHeader><DialogTitle>Discount code</DialogTitle></DialogHeader>
          <DiscountCodeField discount={discount} />
        </DialogContent>
      </Dialog>
      <PayButton size="sm" checkout={checkout} discount={discount} onPay={() =>
        checkout.begin({ projectId, gateway, payerCountry: payer, planPriceId, discountCode: discount.preview?.code })}>
        Subscribe
      </PayButton>
    </div>
  );
}
