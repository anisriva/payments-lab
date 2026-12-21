'use client';
import { useRouter } from 'next/navigation';
import { Clock, RefreshCw, X } from 'lucide-react';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useRefreshProjectOrder } from '@/hooks/project/payments/use-refresh-project-order';
import { useRefreshProjectSubscription } from '@/hooks/project/payments/use-refresh-project-subscription';
import { useCancelProjectSubscription } from '@/hooks/project/payments/use-cancel-project-subscription';

export function RefreshProjectOrderButton({ projectId, id }: { projectId: string; id: string }) {
  const router = useRouter();
  const m = useRefreshProjectOrder(projectId);
  return (
    <Tooltip><TooltipTrigger render={<Button variant="ghost" size="icon" disabled={m.isPending}
      onClick={() => m.mutate({ id }, { onSuccess: () => router.refresh() })}><RefreshCw /></Button>} />
    <TooltipContent>Refresh status</TooltipContent></Tooltip>
  );
}
export function RefreshProjectSubscriptionButton({ projectId, id }: { projectId: string; id: string }) {
  const router = useRouter();
  const m = useRefreshProjectSubscription(projectId);
  return (
    <Tooltip><TooltipTrigger render={<Button variant="ghost" size="icon" disabled={m.isPending}
      onClick={() => m.mutate({ id }, { onSuccess: () => router.refresh() })}><RefreshCw /></Button>} />
    <TooltipContent>Refresh status</TooltipContent></Tooltip>
  );
}
export function CancelProjectSubscriptionButton({
  projectId,
  id,
  status,
  cancelAtPeriodEnd = false,
  periodEnd,
  canCancelAtPeriodEnd = true,
}: {
  projectId: string;
  id: string;
  status: string;
  cancelAtPeriodEnd?: boolean;
  periodEnd?: string | Date | null;
  canCancelAtPeriodEnd?: boolean;
}) {
  const router = useRouter();
  const m = useCancelProjectSubscription(projectId);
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
