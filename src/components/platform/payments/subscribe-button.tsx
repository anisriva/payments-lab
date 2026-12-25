'use client';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { useCheckoutFlow } from '@/hooks/common/payments/use-checkout-flow';
import { useStartPlatformSubscription } from '@/hooks/platform/payments/use-start-platform-subscription';
import { useConfirmPlatformSubscription } from '@/hooks/platform/payments/use-confirm-platform-subscription';
import { useValidatePlatformDiscount, type DiscountPreview } from '@/hooks/platform/payments/use-platform-discounts';
import { DiscountCodeField, type DiscountFieldState } from '@/components/common/payments/discount-code-field';
import { toast } from 'sonner';

export function SubscribeButton({ gateway, payer, projectId, planPriceId, hasActivePlan, activePlanName }: {
  gateway: string; payer: string; projectId: string; planPriceId: string;
  hasActivePlan?: boolean; activePlanName?: string;
}) {
  const startSub = useStartPlatformSubscription();
  const confirmSub = useConfirmPlatformSubscription();
  const validateDiscount = useValidatePlatformDiscount();
  const [applied, setApplied] = useState<DiscountPreview | null>(null);
  const [field, setField] = useState<DiscountFieldState>({ code: '', pending: false });
  const [blocked, setBlocked] = useState(false);
  const unapplied = field.code.trim() !== '' && !applied;
  const flow = useCheckoutFlow();
  if (hasActivePlan) {
    return (
      <Tooltip><TooltipTrigger render={<span><Button size="sm" disabled>Subscribe</Button></span>} />
      <TooltipContent>Already subscribed to {activePlanName ?? 'a plan'} — cancel it first</TooltipContent></Tooltip>
    );
  }
  return (
    <div className="flex items-center gap-1">
      <Dialog>
        <DialogTrigger render={<Button variant="ghost" size="sm" />}>Code</DialogTrigger>
        <DialogContent>
          <DialogHeader><DialogTitle>Discount code</DialogTitle></DialogHeader>
          <DiscountCodeField
            onValidate={(code) => validateDiscount.mutateAsync({ code, gateway, payerCountry: payer, kind: 'plan', planPriceId })}
            onApplied={setApplied}
            onState={setField}
          />
        </DialogContent>
      </Dialog>
      <Button size="sm" disabled={startSub.isPending || field.pending} onClick={() => {
        if (unapplied) { setBlocked(true); toast.error('Apply the code first or clear it'); return; }
        flow.run({
          start: () => startSub.mutateAsync({ projectId, gateway, payerCountry: payer, planPriceId, discountCode: applied?.code }),
          confirm: confirmSub.mutateAsync,
          recordUrl: (id) => `/api/platform/payments/subscriptions/${id}`,
        });
      }}>Subscribe</Button>
      {blocked && unapplied && <p className="text-sm text-destructive">Apply the code first or clear it</p>}
      {startSub.error && <p className="text-sm text-destructive">{startSub.error.message}</p>}
    </div>
  );
}
