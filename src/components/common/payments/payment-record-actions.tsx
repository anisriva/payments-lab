'use client';
import { Clock, RefreshCw, X } from 'lucide-react';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useCancelSubscription, useRefreshPaymentRecord } from '@/hooks/common/payments/use-payment-record-actions';

/** `recordUrl` is the record's own API URL; the same buttons serve both audiences. */
export function RefreshRecordButton({ recordUrl }: { recordUrl: string }) {
  const refresh = useRefreshPaymentRecord(recordUrl);
  return (
    <Tooltip>
      <TooltipTrigger render={<Button variant="ghost" size="icon" disabled={refresh.isPending} onClick={() => refresh.mutate()}><RefreshCw /></Button>} />
      <TooltipContent>Refresh status</TooltipContent>
    </Tooltip>
  );
}

export function CancelSubscriptionButton({ recordUrl, status, cancelAtPeriodEnd, periodEnd, canCancelAtPeriodEnd }: {
  recordUrl: string;
  status: string;
  cancelAtPeriodEnd: boolean;
  periodEnd: string | Date | null;
  /** The provider's `subscription.cancel_at_period_end` feature. */
  canCancelAtPeriodEnd: boolean;
}) {
  const cancel = useCancelSubscription(recordUrl);
  if (status === 'canceled' || status === 'completed') return null;
  const end = periodEnd ? new Date(periodEnd).toLocaleDateString() : 'the end of the current period';
  return (
    <span className="flex flex-col gap-1">
      <span className="flex gap-1">
        <ConfirmCancel
          icon={<X />} label="Cancel now" title="Cancel subscription now?" pending={cancel.isPending}
          description="Access ends as soon as the provider confirms. The subscription does not renew."
          onConfirm={() => cancel.mutate({ atCycleEnd: false })}
        />
        {canCancelAtPeriodEnd && !cancelAtPeriodEnd && (
          <ConfirmCancel
            icon={<Clock />} label="Cancel at period end" title="Cancel at period end?" pending={cancel.isPending}
            description={`The subscription stays active until ${end}, then ends. It does not renew.`}
            onConfirm={() => cancel.mutate({ atCycleEnd: true })}
          />
        )}
      </span>
      {cancel.error && <p className="text-xs text-destructive">{cancel.error.message}</p>}
    </span>
  );
}

function ConfirmCancel({ icon, label, title, description, pending, onConfirm }: {
  icon: React.ReactNode; label: string; title: string; description: string; pending: boolean; onConfirm: () => void;
}) {
  return (
    <AlertDialog>
      <Tooltip>
        <AlertDialogTrigger render={<TooltipTrigger render={<Button variant="ghost" size="icon" disabled={pending}>{icon}</Button>} />} />
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Back</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm} disabled={pending}>{label}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
