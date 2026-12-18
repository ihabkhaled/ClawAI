import { type DeepResearchJobSize } from '@claw/shared-types';
import { type ThreadAllowanceLimits } from '../../quota/types/quota.types';
import { type PlanWithAccess } from '../../plans/types/plans.types';

// Plan-derived projections used by EntitlementsService.getForUser. ALLOW_ALL
// plans use an empty model list as the unrestricted routing hot path, so only
// enabled rows are returned; the access mode keeps an empty allow-list or
// DENY_ALL policy restrictive downstream.
export function pickAllowedModelAccess(plan: PlanWithAccess | null): PlanWithAccess['modelAccess'] {
  return (plan?.modelAccess ?? []).filter((m) => m.isAllowed);
}

// The dearest model the plan's free credit-connector requests cover (ADR-162).
// null = no limit, and always null for an administrator.
export function resolveFreeCreditCeiling(
  isAdmin: boolean,
  plan: PlanWithAccess | null,
): number | null {
  const ceiling = plan?.creditConnectorFreeMaxModelOutputMicroUsd;
  return isAdmin || ceiling === null || ceiling === undefined ? null : Number(ceiling);
}

/** The Deep research allowance as the payload carries it. */
export function pickDeepResearchAllowance(plan: {
  deepResearchJobsPerMonth: number | null;
  deepResearchJobSize: string;
  deepResearchMaxCostMicroUsdPerJob: number | null;
}): {
  deepResearchJobsPerMonth: number | null;
  deepResearchJobSize: DeepResearchJobSize;
  deepResearchMaxCostMicroUsdPerJob: number | null;
} {
  return {
    deepResearchJobsPerMonth: plan.deepResearchJobsPerMonth,
    deepResearchJobSize: plan.deepResearchJobSize as DeepResearchJobSize,
    deepResearchMaxCostMicroUsdPerJob: plan.deepResearchMaxCostMicroUsdPerJob,
  };
}

/** The two Thread caps as the payload carries them (ADR-242). */
export function pickThreadAllowance(plan: ThreadAllowanceLimits): ThreadAllowanceLimits {
  return {
    maxThreadGenerationsPerMonth: plan.maxThreadGenerationsPerMonth,
    maxThreadGenerationsLifetime: plan.maxThreadGenerationsLifetime,
  };
}
