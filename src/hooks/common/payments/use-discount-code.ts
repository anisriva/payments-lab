'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import type { DiscountPreview } from './use-discounts';

const NOT_APPLIED = 'Apply the code first or clear it';

/**
 * State of a checkout's discount code. `purchase` identifies what is being bought (item, amount).
 * An answer holds only for the purchase and the code it was asked for: when either changes, even
 * while the check is still running, the code has to be applied again.
 */
export function useDiscountCode(purchase: string, validate: (code: string) => Promise<DiscountPreview>) {
  const [code, setCode] = useState('');
  const [pending, setPending] = useState(false);
  const [answer, setAnswer] = useState<{ purchase: string; code: string; preview?: DiscountPreview; error?: string } | null>(null);
  const typed = code.trim();
  const current = answer?.purchase === purchase && answer.code === typed ? answer : null;
  const preview = current?.preview ?? null;

  return {
    code,
    pending,
    preview,
    error: current?.error,
    type(value: string) { setCode(value); setAnswer(null); },
    clear() { setCode(''); setAnswer(null); },
    async apply() {
      if (!typed) return;
      setPending(true);
      try {
        setAnswer({ purchase, code: typed, preview: await validate(typed) });
      } catch (e) {
        setAnswer({ purchase, code: typed, error: e instanceof Error ? e.message : 'Invalid code' });
      } finally {
        setPending(false);
      }
    },
    /** Call before paying: a typed code that isn't applied must not be dropped silently. */
    isSettled(): boolean {
      if (!typed || preview) return true;
      setAnswer({ purchase, code: typed, error: NOT_APPLIED });
      toast.error(NOT_APPLIED);
      return false;
    },
  };
}

export type DiscountCode = ReturnType<typeof useDiscountCode>;
