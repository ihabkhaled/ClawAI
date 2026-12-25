import {
  adminUserPlanTermsSchema,
  costLimitPercentBpsSchema,
  planTermsSchema,
} from '@/lib/validation/plan-terms.schema';
import type { AdminUserPlanTerms } from '@/types/admin-user-statistics.types';
import type { PlanTerms } from '@/types/plan.types';

/** The signed-in user's terms: a malformed value reads as `null`, so no amount is ever guessed. */
export function withValidPlanTerms<T extends object>(
  answer: T,
): T & { planTerms?: PlanTerms | null } {
  const { planTerms } = answer as { planTerms?: unknown };
  if (planTerms === undefined) {
    return answer as T & { planTerms?: undefined };
  }
  const parsed = planTermsSchema.safeParse(planTerms);
  return { ...answer, planTerms: parsed.success ? parsed.data : null };
}

/** The same for the admin view of one user, which also carries the money limit. */
export function withValidAdminTerms<T extends object>(
  answer: T,
): T & { terms?: AdminUserPlanTerms | null } {
  const { terms } = answer as { terms?: unknown };
  if (terms === undefined) {
    return answer as T & { terms?: undefined };
  }
  const parsed = adminUserPlanTermsSchema.safeParse(terms);
  return { ...answer, terms: parsed.success ? parsed.data : null };
}

/** A plan's limit share: a malformed value is dropped, so the form neither shows nor sends it. */
export function withValidCostLimit<T extends object>(
  plan: T,
): T & { costLimitPercentBps?: number | null } {
  const { costLimitPercentBps } = plan as { costLimitPercentBps?: unknown };
  if (costLimitPercentBps === undefined) {
    return plan as T & { costLimitPercentBps?: undefined };
  }
  const parsed = costLimitPercentBpsSchema.safeParse(costLimitPercentBps);
  if (parsed.success) {
    return { ...plan, costLimitPercentBps: parsed.data };
  }
  const rest: T & { costLimitPercentBps?: unknown } = { ...plan };
  delete rest.costLimitPercentBps;
  return rest as T & { costLimitPercentBps?: undefined };
}
