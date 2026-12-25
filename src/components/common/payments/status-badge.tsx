import { Badge } from '@/components/ui/badge';

export function StatusBadge({ status }: { status: string }) {
  const variant =
    status === 'paid' || status === 'active'
      ? 'default'
      : status === 'pending' || status === 'incomplete'
        ? 'secondary'
        : status === 'failed' || status === 'past_due'
          ? 'destructive'
          : 'outline';
  return <Badge variant={variant}>{status}</Badge>;
}
