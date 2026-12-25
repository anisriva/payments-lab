'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import type { DiscountPreview } from './use-discounts';

const NOT_APPLIED = 'Apply the code first or clear it';

/**
 * State of a checkout's discount code. `purchase` identifies what is being bought (item, amount):
 * when it changes, the previous answer no longer holds and the code has to be applied again.
 */
export function useDiscountCode(purchase: string, validate: (code: string) => Promise<DiscountPreview>) {
  const [code, setCode] = useState('');
  const [pending, setPending] = useState(false);
  const [answer, setAnswer] = useState<{ purchase: string; preview?: DiscountPreview; error?: string } | null>(null);
  const current = answer?.purchase === purchase ? answer : null;
  const preview = current?.preview ?? null;

  return {
    code,
    pending,
    preview,
    error: current?.error,
    type(value: string) { setCode(value); setAnswer(null); },
    clear() { setCode(''); setAnswer(null); },
    async apply() {
      if (!code.trim()) return;
      setPending(true);
      try {
        setAnswer({ purchase, preview: await validate(code.trim()) });
      } catch (e) {
        setAnswer({ purchase, error: e instanceof Error ? e.message : 'Invalid code' });
      } finally {
        setPending(false);
      }
    },
    /** Call before paying: a typed code that isn't applied must not be dropped silently. */
    isSettled(): boolean {
      if (!code.trim() || preview) return true;
      setAnswer({ purchase, error: NOT_APPLIED });
      toast.error(NOT_APPLIED);
      return false;
    },
  };
}

export type DiscountCode = ReturnType<typeof useDiscountCode>;
