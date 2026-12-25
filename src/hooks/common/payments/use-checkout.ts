'use client';

import { useMutation } from '@tanstack/react-query';
import { usePathname, useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/common/utils/api-fetch';
import type { CheckoutInstruction } from '@/lib/common/payments/core/contracts/checkout';
import type { ProviderKey } from '@/lib/common/payments/core/contracts/provider';
import { getClientAdapter } from '@/lib/common/payments/core/registry.client';
import type { PaymentConfirmation } from '@/schemas/common/payments/payment-confirmation.schema';

interface StartedCheckout { recordId: string; provider: ProviderKey; instruction: CheckoutInstruction }

/**
 * Every checkout in the app: start it on our API, open the provider's checkout, confirm, show the result.
 * `recordsUrl` is the collection that owns the record, e.g. `/api/project/{id}/payments/orders`;
 * TInput is that endpoint's Zod-inferred input.
 */
export function useCheckout<TInput>(recordsUrl: string) {
  const router = useRouter();
  const pathname = usePathname();
  const start = useMutation<StartedCheckout, Error, TInput>({
    mutationFn: (input) => apiFetch(recordsUrl, { method: 'POST', body: JSON.stringify(input) }),
    onError: (e) => toast.error(e.message),
  });
  const confirm = useMutation<unknown, Error, { recordUrl: string } & PaymentConfirmation>({
    mutationFn: ({ recordUrl, ...data }) => apiFetch(`${recordUrl}/confirm`, { method: 'POST', body: JSON.stringify(data) }),
    onError: (e) => toast.error(e.message),
  });

  async function begin(input: TInput): Promise<void> {
    const started = await start.mutateAsync(input).catch(() => null);
    if (!started) return; // already toasted
    const recordUrl = `${recordsUrl}/${started.recordId}`;
    const { client } = getClientAdapter(started.provider);
    try {
      await client.launch(started.instruction, {
        onSuccess: async (payload) => {
          // Only modal checkouts get here; redirects come back through the return page
          const confirmation = client.confirmationSchema.parse(payload) as PaymentConfirmation;
          await confirm.mutateAsync({ recordUrl, ...confirmation }).catch(() => null);
          // Even if confirming failed the webhook may still settle it: the return page keeps looking
          router.push(`/checkout/return?${new URLSearchParams({ url: recordUrl, back: pathname, provider: started.provider })}`);
        },
        onDismiss: () => toast('Checkout closed — the payment stays pending'),
        onFailure: (message) => toast.error(message),
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not open checkout');
    }
  }

  return { begin, isPending: start.isPending, error: start.error };
}

export type Checkout = Pick<ReturnType<typeof useCheckout>, 'isPending' | 'error'>;
