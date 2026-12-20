'use client';
import { useRouter } from 'next/navigation';
import { useRevalidateConnection } from '@/hooks/platform/projects/use-revalidate-connection';
import { useDisconnectPaymentGateway } from '@/hooks/platform/projects/use-disconnect-payment-gateway';
import { getClientAdapter } from '@/lib/common/payments/core/registry.client';
import type { ProviderKey } from '@/lib/common/payments/core/contracts/provider';
import { Button } from '@/components/ui/button';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from '@/components/ui/alert-dialog';

export function RevalidateButton({ projectId, connectionId }: { projectId: string; connectionId: string }) {
  const router = useRouter();
  const m = useRevalidateConnection(projectId);
  return (
    <Button variant="outline" size="sm" disabled={m.isPending}
      onClick={() => m.mutate({ connectionId }, { onSuccess: () => router.refresh() })}>
      Revalidate
    </Button>
  );
}

export function DisconnectDialogButton({ projectId, connectionId, provider }: { projectId: string; connectionId: string; provider: ProviderKey }) {
  const router = useRouter();
  const m = useDisconnectPaymentGateway(projectId);
  const { manifest } = getClientAdapter(provider);
  const feature = manifest.features['webhook.delete'];
  const manual = feature.supported ? undefined : feature.manual;
  return (
    <AlertDialog>
      <AlertDialogTrigger render={<Button variant="outline" size="sm" />}>Disconnect</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Disconnect this provider?</AlertDialogTitle>
          <AlertDialogDescription>
            {manual
              ? 'Payments stop and the webhook is disabled.'
              : `Payments stop and Folio deletes the webhook from ${manifest.brand.name}.`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {manual && (
          <div className="text-sm text-muted-foreground space-y-1">
            <p className="font-medium text-foreground">{manual.title}</p>
            <ol className="list-decimal list-inside space-y-1">
              {manual.steps.map((s) => <li key={s}>{s}</li>)}
            </ol>
          </div>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => m.mutate({ connectionId }, { onSuccess: () => router.refresh() })}
            disabled={m.isPending}
          >
            Disconnect
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
