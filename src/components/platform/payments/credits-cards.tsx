'use client';
import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { DiscountCodeField } from '@/components/common/payments/discount-code-field';
import { PayButton } from '@/components/common/payments/pay-button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useCheckout } from '@/hooks/common/payments/use-checkout';
import { useDiscountCode } from '@/hooks/common/payments/use-discount-code';
import { useValidateDiscount } from '@/hooks/common/payments/use-discounts';
import { formatMoney } from '@/lib/common/helpers/money';
import { CREDIT_QUICK_PICKS, MAX_CREDITS, MIN_CREDITS } from '@/lib/common/services/payments/payment-constants';
import type { PlatformDiscountValidate } from '@/schemas/common/payments/discount.schema';
import { creditPurchaseCreateSchema, type CreditPurchaseCreate } from '@/schemas/platform/payments/credit-purchase.schema';

interface CreditsProps { gateway: string; payer: string; projectId: string; rateMinor: number; currencyCode: string }

function useCreditsCheckout({ gateway, payer }: CreditsProps, credits: number) {
  const checkout = useCheckout<CreditPurchaseCreate>('/api/platform/payments/credit-purchases');
  const validate = useValidateDiscount<PlatformDiscountValidate>('/api/platform/payments/discounts');
  const discount = useDiscountCode(`${gateway}:${payer}:${credits}`, (code) =>
    validate.mutateAsync({ code, gateway, payerCountry: payer, kind: 'credits', credits }));
  return { checkout, discount };
}

/** Preset credit packs. */
export function FixedCreditsCard(props: CreditsProps) {
  const { gateway, payer, projectId, rateMinor, currencyCode } = props;
  const [credits, setCredits] = useState<number>(CREDIT_QUICK_PICKS[0]);
  const { checkout, discount } = useCreditsCheckout(props, credits);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Quick purchase</CardTitle>
        <CardDescription>Buy a preset credit pack at {formatMoney(rateMinor, currencyCode)}/credit</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <ToggleGroup value={[String(credits)]} onValueChange={(v) => v.length > 0 && setCredits(Number(v[0]))}>
          {CREDIT_QUICK_PICKS.map((c) => <ToggleGroupItem key={c} value={String(c)}>{c}</ToggleGroupItem>)}
        </ToggleGroup>
        <Total credits={credits} amountMinor={discount.preview?.finalAmountMinor ?? credits * rateMinor} currencyCode={currencyCode} />
        <DiscountCodeField discount={discount} />
      </CardContent>
      <CardFooter className="flex-col items-start gap-2">
        <PayButton checkout={checkout} discount={discount} onPay={() =>
          checkout.begin({ projectId, gateway, payerCountry: payer, credits, kind: 'fixed', discountCode: discount.preview?.code })}>
          Buy credits
        </PayButton>
      </CardFooter>
    </Card>
  );
}

/** Any number of credits. */
export function CustomCreditsForm(props: CreditsProps) {
  const { gateway, payer, projectId, rateMinor, currencyCode } = props;
  const form = useForm<CreditPurchaseCreate>({
    resolver: zodResolver(creditPurchaseCreateSchema),
    defaultValues: { projectId, gateway, payerCountry: payer, credits: MIN_CREDITS, kind: 'custom' },
  });
  const typed = form.watch('credits');
  const credits = Number.isInteger(typed) ? typed : 0;
  const { checkout, discount } = useCreditsCheckout(props, credits);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Custom amount</CardTitle>
        <CardDescription>Any credit amount between {MIN_CREDITS} and {MAX_CREDITS}</CardDescription>
      </CardHeader>
      <Form {...form}>
        <form onSubmit={form.handleSubmit((data) => {
          if (discount.isSettled()) return checkout.begin({ ...data, discountCode: discount.preview?.code });
        })}>
          <CardContent className="space-y-3">
            <FormField control={form.control} name="credits" render={({ field }) => (
              <FormItem>
                <FormLabel>Credits</FormLabel>
                <FormControl>
                  <Input type="number" value={Number.isNaN(field.value) ? '' : field.value} onChange={(e) => field.onChange(e.target.valueAsNumber)} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )} />
            <Total credits={credits} amountMinor={discount.preview?.finalAmountMinor ?? credits * rateMinor} currencyCode={currencyCode} />
            <DiscountCodeField discount={discount} />
          </CardContent>
          <CardFooter className="flex-col items-start gap-2">
            <PayButton checkout={checkout} discount={discount}>Buy credits</PayButton>
          </CardFooter>
        </form>
      </Form>
    </Card>
  );
}

function Total({ credits, amountMinor, currencyCode }: { credits: number; amountMinor: number; currencyCode: string }) {
  return (
    <div>
      <p className="text-2xl font-semibold">{credits > 0 ? formatMoney(amountMinor, currencyCode) : '—'}</p>
      <p className="text-sm text-muted-foreground">≈ {credits} credits</p>
    </div>
  );
}
