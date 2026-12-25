'use client';
import { Button } from '@/components/ui/button';
import type { Checkout } from '@/hooks/common/payments/use-checkout';
import type { DiscountCode } from '@/hooks/common/payments/use-discount-code';

/** The button that starts a checkout. Omit `onPay` inside a form: it then submits. */
export function PayButton({ checkout, discount, onPay, size, children }: {
  checkout: Checkout; discount: DiscountCode; onPay?: () => void; size?: 'sm'; children: React.ReactNode;
}) {
  return (
    <>
      <Button type={onPay ? 'button' : 'submit'} size={size} disabled={checkout.isPending || discount.pending}
        onClick={onPay && (() => { if (discount.isSettled()) onPay(); })}>
        {children}
      </Button>
      {checkout.error && <p className="w-full text-sm text-destructive">{checkout.error.message}</p>}
    </>
  );
}
