import type { Prisma } from '@/generated/prisma';
import { requireFeature, supports } from '@/lib/common/payments/core/contracts/features';
import type { PaymentProvider, SubscriptionPlanInput } from '@/lib/common/payments/core/contracts/provider';

/**
 * Keeps our recurring prices and the providers' plan objects in step. Each price row's
 * `providerPlanRefs` JSON maps an account to its plan: { [provider key | connection id]: provider ref }.
 */
type PlanRefs = Record<string, string>;

const readRefs = (json: unknown): PlanRefs => (json && typeof json === 'object' ? (json as PlanRefs) : {});

/** Creates the plan in every account that can hold one. For a new price; any failure aborts it. */
export async function createPlanRefs(
  accounts: { scope: string; adapter: PaymentProvider }[],
  plan: SubscriptionPlanInput,
): Promise<PlanRefs> {
  const refs: PlanRefs = {};
  for (const { scope, adapter } of accounts) {
    if (!supports(adapter.manifest, 'subscription_plan.create')) continue;
    refs[scope] = (await adapter.createSubscriptionPlan!(plan)).providerRef;
  }
  return refs;
}

/** The plan a checkout bills against, created now if this account was added after the price was. */
export async function ensurePlanRef(input: {
  providerPlanRefs: unknown;
  scope: string;
  adapter: PaymentProvider;
  plan: SubscriptionPlanInput;
  persist: (refs: Prisma.InputJsonValue) => Promise<unknown>;
}): Promise<string> {
  const refs = readRefs(input.providerPlanRefs);
  if (refs[input.scope]) return refs[input.scope];
  requireFeature(input.adapter, 'subscription_plan.create', 'subscription plans');
  const { providerRef } = await input.adapter.createSubscriptionPlan!(input.plan);
  await input.persist({ ...refs, [input.scope]: providerRef });
  return providerRef;
}

/**
 * Renames or (de)activates the plan in every account that supports it; the others have a manual step.
 * Our own row is already saved, so failures are returned for the message instead of thrown.
 */
export async function updatePlanRefs(
  providerPlanRefs: unknown,
  adapterFor: (scope: string) => PaymentProvider | Promise<PaymentProvider>,
  update: { name?: string; active?: boolean },
): Promise<string[]> {
  const failures: string[] = [];
  if (update.name === undefined && update.active === undefined) return failures;
  for (const [scope, ref] of Object.entries(readRefs(providerPlanRefs))) {
    try {
      const adapter = await adapterFor(scope);
      if (supports(adapter.manifest, 'subscription_plan.update')) await adapter.updateSubscriptionPlan!(ref, update);
    } catch (e) {
      failures.push(e instanceof Error ? e.message : String(e));
    }
  }
  return failures;
}
