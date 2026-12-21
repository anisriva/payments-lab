'use client';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatMoney } from '@/lib/common/helpers/money';
import type { DiscountPreview } from '@/hooks/platform/payments/use-platform-discounts';

export type DiscountFieldState = {
  /** The raw code as typed — non-empty means the buyer expects a discount. */
  code: string;
  /** An Apply request is in flight. */
  pending: boolean;
};

/**
 * Checkout "discount code" input + Apply button. `onValidate` calls the
 * audience's validate endpoint; the field shows the error or the new total.
 * `onState` reports {code, pending} so the submit button can gate on it.
 */
export function DiscountCodeField({
  onValidate,
  onApplied,
  onState,
}: {
  onValidate: (code: string) => Promise<DiscountPreview>;
  onApplied: (preview: DiscountPreview | null) => void;
  onState?: (state: DiscountFieldState) => void;
}) {
  const [code, setCode] = useState('');
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<{ ok: true; preview: DiscountPreview } | { ok: false; message: string } | null>(null);

  useEffect(() => { onState?.({ code, pending }); }, [code, pending, onState]);

  async function apply() {
    if (!code.trim()) return;
    setPending(true);
    try {
      const preview = await onValidate(code.trim());
      setResult({ ok: true, preview });
      onApplied(preview);
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Invalid code';
      setResult({ ok: false, message });
      onApplied(null);
    } finally {
      setPending(false);
    }
  }

  function clear() {
    setCode('');
    setResult(null);
    onApplied(null);
  }

  return (
    <div className="space-y-1.5">
      <div className="flex gap-2">
        <Input
          placeholder="Discount code"
          value={code}
          disabled={result?.ok === true}
          onChange={(e) => { setCode(e.target.value); if (result) { setResult(null); onApplied(null); } }}
        />
        {result?.ok ? (
          <Button type="button" variant="ghost" size="sm" onClick={clear}>Clear</Button>
        ) : (
          <Button type="button" variant="secondary" size="sm" disabled={pending || !code.trim()} onClick={apply}>
            {pending ? '…' : 'Apply'}
          </Button>
        )}
      </div>
      {result && !result.ok && <p className="text-sm text-destructive">{result.message}</p>}
      {result?.ok && (
        <p className="text-sm text-green-600">
          {result.preview.code} applied — saves {formatMoney(result.preview.discountAmountMinor, result.preview.currency)},
          you pay {formatMoney(result.preview.finalAmountMinor, result.preview.currency)}
        </p>
      )}
    </div>
  );
}
