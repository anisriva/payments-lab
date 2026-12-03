import { z } from 'zod';
import { MarketKey } from '@/generated/prisma/enums';

export const planPriceCreateSchema = z.object({
  planKey: z.string().min(1).max(50),
  displayName: z.string().min(1).max(100),
  interval: z.enum(['monthly', 'yearly']),
  amountMinor: z.number().int(),
  marketKey: z.enum(MarketKey),
});

export const planPriceUpdateSchema = z.object({
  displayName: z.string().min(1).max(100).optional(),
  isActive: z.boolean().optional(),
});

export type PlanPriceCreate = z.infer<typeof planPriceCreateSchema>;
export type PlanPriceUpdate = z.infer<typeof planPriceUpdateSchema>;
