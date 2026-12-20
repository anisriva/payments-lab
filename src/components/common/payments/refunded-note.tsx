import { formatMoney } from '@/lib/common/helpers/money';

/** "Refunded ₹x of ₹y" for a partially refunded order (status stays paid);
 * full refunds show via the order's `refunded` status badge instead. */
export function RefundedNote({ payments, status }: {
  payments: { kind: string; amount: number; currencyCode: string }[];
  status: string;
}) {
  if (status !== 'paid') return null;
  const refunded = -payments.filter((p) => p.kind === 'refund').reduce((s, p) => s + p.amount, 0);
  if (refunded <= 0) return null;
  const charged = payments.filter((p) => p.kind !== 'refund').reduce((s, p) => s + p.amount, 0);
  const currency = payments[0]?.currencyCode ?? 'INR';
  return (
    <div className="text-xs text-muted-foreground">
      Refunded {formatMoney(refunded, currency)} of {formatMoney(charged, currency)}
    </div>
  );
}
