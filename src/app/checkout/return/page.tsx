'use client';

import { Suspense } from 'react';
import Link from 'next/link';
import { getClientAdapter, isProviderKey } from '@/lib/common/payments/core/registry.client';
import { useSearchParams } from 'next/navigation';
import { isOpenStatus, usePaymentRecordStatus } from '@/hooks/common/payments/use-payment-record-status';
import { StatusBadge } from '@/components/common/payments/status-badge';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Button, buttonVariants } from '@/components/ui/button';

const ownPath = (value: string | null, prefix: string): string | null =>
  value?.startsWith(prefix) && !value.startsWith('//') ? value : null;

function ReturnContent() {
  const searchParams = useSearchParams();
  // From the address bar, so only our own paths: never fetch or link to another site
  const url = ownPath(searchParams.get('url'), '/api/');
  const back = ownPath(searchParams.get('back'), '/') ?? '/';
  const { data, timedOut, refresh } = usePaymentRecordStatus(url);
  const provider = searchParams.get('provider');
  const brand = provider && isProviderKey(provider) ? getClientAdapter(provider).manifest.brand.name : undefined;

  return (
    <Card className="mx-auto max-w-md">
      <CardHeader>
        <CardTitle>Payment status</CardTitle>
        <CardDescription>Latest state of your payment</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {!data || isOpenStatus(data.status) ? (
          timedOut ? (
            <>
              <p className="text-sm text-muted-foreground">Confirmation is taking longer than usual — the webhook may still update it later.</p>
              <Button variant="outline" size="sm" onClick={refresh}>Refresh</Button>
            </>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">Confirming payment…</p>
              <Skeleton className="h-6 w-24" />
              <p className="text-sm text-muted-foreground">Still pending — the webhook will update it automatically</p>
            </>
          )
        ) : (
          <StatusBadge status={data.status} />
        )}
      </CardContent>
      <CardFooter className="flex-col items-start gap-2">
        {brand && <p className="text-xs text-muted-foreground">Powered by {brand}</p>}
        <Link href={back} className={buttonVariants({ variant: 'outline' })}>Back</Link>
      </CardFooter>
    </Card>
  );
}

export default function CheckoutReturnPage() {
  return <Suspense fallback={<Skeleton className="mx-auto h-40 max-w-md" />}><ReturnContent /></Suspense>;
}
