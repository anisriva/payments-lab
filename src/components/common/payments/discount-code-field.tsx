'use client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { DiscountCode } from '@/hooks/common/payments/use-discount-code';
import { formatMoney } from '@/lib/common/helpers/money';

/** A checkout's discount code input. State lives in useDiscountCode, so the pay button can see it. */
export function DiscountCodeField({ discount }: { discount: DiscountCode }) {
  const { code, preview, pending, error } = discount;
  return (
    <div className="space-y-1.5">
      <div className="flex gap-2">
        <Input placeholder="Discount code" value={code} disabled={preview !== null} onChange={(e) => discount.type(e.target.value)} />
        {preview ? (
          <Button type="button" variant="ghost" size="sm" onClick={discount.clear}>Clear</Button>
        ) : (
          <Button type="button" variant="secondary" size="sm" disabled={pending || !code.trim()} onClick={discount.apply}>
            {pending ? '…' : 'Apply'}
          </Button>
        )}
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      {preview && (
        <p className="text-sm text-green-600">
          {preview.code} applied — saves {formatMoney(preview.discountAmountMinor, preview.currency)},
          you pay {formatMoney(preview.finalAmountMinor, preview.currency)}
        </p>
      )}
    </div>
  );
}
