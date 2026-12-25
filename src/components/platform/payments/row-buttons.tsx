'use client';
import { useRouter } from 'next/navigation';
import { Clock, RefreshCw, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useRefreshCreditPurchase } from '@/hooks/platform/payments/use-refresh-credit-purchase';
import { useRefreshPlatformSubscription } from '@/hooks/platform/payments/use-refresh-platform-subscription';
import { useCancelPlatformSubscription } from '@/hooks/platform/payments/use-cancel-platform-subscription';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';

export function RefreshPurchaseButton({ id }: { id: string }) {
  const router = useRouter();
  const m = useRefreshCreditPurchase();
  return (
    <Tooltip><TooltipTrigger render={<Button variant="ghost" size="icon" disabled={m.isPending}
      onClick={() => m.mutate({ id }, { onSuccess: () => router.refresh() })}><RefreshCw /></Button>} />
    <TooltipContent>Refresh status</TooltipContent></Tooltip>
  );
}
export function RefreshSubscriptionButton({ id }: { id: string }) {
  const router = useRouter();
  const m = useRefreshPlatformSubscription();
  return (
    <Tooltip><TooltipTrigger render={<Button variant="ghost" size="icon" disabled={m.isPending}
      onClick={() => m.mutate({ id }, { onSuccess: () => router.refresh() })}><RefreshCw /></Button>} />
    <TooltipContent>Refresh status</TooltipContent></Tooltip>
  );
}
export function CancelSubscriptionButton({
  id,
  status,
  cancelAtPeriodEnd = false,
  periodEnd,
  canCancelAtPeriodEnd = true,
}: {
  id: string;
  status: string;
  cancelAtPeriodEnd?: boolean;
  periodEnd?: string | Date | null;
  canCancelAtPeriodEnd?: boolean;
}) {
  const router = useRouter();
  const m = useCancelPlatformSubscription();
  if (status === 'canceled' || status === 'completed') return null;
  const run = (atCycleEnd: boolean) => m.mutate({ id, atCycleEnd }, { onSuccess: () => router.refresh() });
  const end = periodEnd ? new Date(periodEnd).toLocaleDateString() : null;
  return (
    <span className="flex flex-col gap-1">
      <span className="flex gap-1">
        <AlertDialog>
          <Tooltip>
            <AlertDialogTrigger render={<TooltipTrigger render={<Button variant="ghost" size="icon" disabled={m.isPending}><X /></Button>} />} />
            <TooltipContent>Cancel immediately</TooltipContent>
          </Tooltip>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Cancel subscription now?</AlertDialogTitle>
              <AlertDialogDescription>Access ends as soon as the provider confirms — the subscription is canceled immediately and does not renew.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Back</AlertDialogCancel>
              <AlertDialogAction onClick={() => run(false)} disabled={m.isPending}>Cancel now</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
        {canCancelAtPeriodEnd && !cancelAtPeriodEnd && (
          <AlertDialog>
            <Tooltip>
              <AlertDialogTrigger render={<TooltipTrigger render={<Button variant="ghost" size="icon" disabled={m.isPending}><Clock /></Button>} />} />
              <TooltipContent>Cancel at period end</TooltipContent>
            </Tooltip>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Cancel at period end?</AlertDialogTitle>
                <AlertDialogDescription>The subscription stays active until {end ?? 'the end of the current period'}, then cancels — no renewal.</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Back</AlertDialogCancel>
                <AlertDialogAction onClick={() => run(true)} disabled={m.isPending}>Cancel at period end</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </span>
      {m.error && <p className="text-xs text-destructive">{m.error.message}</p>}
    </span>
  );
}

export function RefundButton({ id }: { id: string }) {
  // Rendered only when the row's provider manifest declares refund.create.
  return (
    <Tooltip><TooltipTrigger render={<Button variant="ghost" size="icon"><RefreshCw /></Button>} />
    <TooltipContent>Refund payment {id}</TooltipContent></Tooltip>
  );
}
