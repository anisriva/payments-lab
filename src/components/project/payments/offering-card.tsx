'use client';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { projectOrderCreateSchema, type ProjectOrderCreate } from '@/schemas/project/payments/project-order.schema';
import { useCheckoutFlow } from '@/hooks/common/payments/use-checkout-flow';
import { useStartProjectOrder } from '@/hooks/project/payments/use-start-project-order';
import { useConfirmProjectOrder } from '@/hooks/project/payments/use-confirm-project-order';
import { useStartProjectSubscription } from '@/hooks/project/payments/use-start-project-subscription';
import { useConfirmProjectSubscription } from '@/hooks/project/payments/use-confirm-project-subscription';
import { useValidateProjectDiscount } from '@/hooks/project/payments/use-project-discounts';
import type { DiscountPreview } from '@/hooks/platform/payments/use-platform-discounts';
import { DiscountCodeField, type DiscountFieldState } from '@/components/common/payments/discount-code-field';
import { toast } from 'sonner';
import { formatMoney } from '@/lib/common/helpers/money';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Form, FormControl, FormField, FormItem, FormMessage } from '@/components/ui/form';
import type { ProjectOffering } from '@/generated/prisma';

export function OfferingCard({ projectId, offering, buyer, provider }: { projectId: string; offering: ProjectOffering & { prices?: import('@/generated/prisma').ProjectOfferingPrice[] }; buyer: string; provider: string }) {
  const startOrder = useStartProjectOrder(projectId);
  const confirmOrder = useConfirmProjectOrder(projectId);
  const startSub = useStartProjectSubscription(projectId);
  const confirmSub = useConfirmProjectSubscription(projectId);
  const validateDiscount = useValidateProjectDiscount(projectId);
  const [applied, setApplied] = useState<DiscountPreview | null>(null);
  const [field, setField] = useState<DiscountFieldState>({ code: '', pending: false });
  const [blocked, setBlocked] = useState(false);
  const unapplied = field.code.trim() !== '' && !applied;
  const guardCode = () => { if (unapplied) { setBlocked(true); toast.error('Apply the code first or clear it'); return true; } return false; };
  const blockedMsg = blocked && unapplied && <p className="w-full text-sm text-destructive">Apply the code first or clear it</p>;
  const flow = useCheckoutFlow();
  const form = useForm<ProjectOrderCreate>({
    resolver: zodResolver(projectOrderCreateSchema),
    defaultValues: { provider, offeringId: offering.id, buyerEmail: buyer, amountMinor: offering.prices?.[0]?.amount ?? 0 },
  });
  const priceType = offering.prices?.[0]?.priceType ?? 'fixed';
  const validate = (amountMinor?: number) => (code: string) =>
    validateDiscount.mutateAsync({ code, provider, offeringId: offering.id, buyerEmail: buyer, amountMinor });

  if (priceType === 'recurring') {
    return (
      <Card>
        <CardHeader><CardTitle>{offering.name}</CardTitle><CardDescription>Subscription</CardDescription></CardHeader>
        <CardContent className="space-y-3">
          <p className="text-2xl font-semibold">{formatMoney(applied?.finalAmountMinor ?? offering.prices?.[0]?.amount ?? 0, offering.prices?.[0]?.currencyCode ?? '')}<span className="text-sm font-normal text-muted-foreground"> / {offering.prices?.[0]?.billingMode}</span></p>
          <DiscountCodeField onValidate={validate()} onApplied={setApplied} onState={setField} />
        </CardContent>
        <CardFooter>
          <Button disabled={startSub.isPending || field.pending} onClick={() => {
            if (guardCode()) return;
            flow.run({
              start: () => startSub.mutateAsync({ provider, offeringId: offering.id, buyerEmail: buyer, discountCode: applied?.code }),
              confirm: confirmSub.mutateAsync,
              recordUrl: (id) => `/api/project/${projectId}/payments/subscriptions/${id}`,
            });
          }}>Subscribe</Button>
          {blockedMsg}
          {startSub.error && <p className="w-full text-sm text-destructive">{startSub.error.message}</p>}
        </CardFooter>
      </Card>
    );
  }

  if (priceType === 'custom') {
    return (
      <Card>
        <CardHeader><CardTitle>{offering.name}</CardTitle><CardDescription>Pay what you want</CardDescription></CardHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit((data) => {
            if (guardCode()) return;
            flow.run({
              start: () => startOrder.mutateAsync({ ...data, discountCode: applied?.code }),
              confirm: confirmOrder.mutateAsync,
              recordUrl: (id) => `/api/project/${projectId}/payments/orders/${id}`,
            });
          })}>
            <CardContent className="space-y-3">
              <FormField control={form.control} name="amountMinor" render={({ field }) => (
                <FormItem>
                  <FormControl>
                    <Input type="number" step="0.01" min={(offering.prices?.[0]?.amount ?? 0) / 100}
                      value={Number.isNaN(field.value) ? '' : (field.value ?? 0) / 100}
                      onChange={(e) => field.onChange(Number.isNaN(e.target.valueAsNumber) ? undefined : Math.round(e.target.valueAsNumber * 100))} />
                  </FormControl>
                  <p className="text-sm text-muted-foreground">min {formatMoney(offering.prices?.[0]?.amount ?? 0, offering.prices?.[0]?.currencyCode ?? '')}</p>
                  <FormMessage />
                </FormItem>
              )} />
              <DiscountCodeField onValidate={validate(form.getValues('amountMinor'))} onApplied={setApplied} onState={setField} />
            </CardContent>
            <CardFooter className="flex-col items-start gap-2">
              <Button type="submit" disabled={startOrder.isPending || field.pending}>Pay</Button>
              {blockedMsg}
              {startOrder.error && <p className="text-sm text-destructive">{startOrder.error.message}</p>}
            </CardFooter>
          </form>
        </Form>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader><CardTitle>{offering.name}</CardTitle><CardDescription>One-time</CardDescription></CardHeader>
      <CardContent className="space-y-3">
        <p className="text-2xl font-semibold">{formatMoney(applied?.finalAmountMinor ?? offering.prices?.[0]?.amount ?? 0, offering.prices?.[0]?.currencyCode ?? '')}</p>
        <DiscountCodeField onValidate={validate()} onApplied={setApplied} onState={setField} />
      </CardContent>
      <CardFooter>
        <Button disabled={startOrder.isPending || field.pending} onClick={() => {
          if (guardCode()) return;
          flow.run({
            start: () => startOrder.mutateAsync({ provider, offeringId: offering.id, buyerEmail: buyer, discountCode: applied?.code }),
            confirm: confirmOrder.mutateAsync,
            recordUrl: (id) => `/api/project/${projectId}/payments/orders/${id}`,
          });
        }}>Buy</Button>
        {blockedMsg}
        {startOrder.error && <p className="w-full text-sm text-destructive">{startOrder.error.message}</p>}
      </CardFooter>
    </Card>
  );
}
