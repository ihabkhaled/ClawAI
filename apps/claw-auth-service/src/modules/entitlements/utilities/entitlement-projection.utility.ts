import { type DeepResearchJobSize } from '@claw/shared-types';
import { PlanModelAccessMode } from '../../../generated/prisma';
import { modelKeysOf } from '../../plans/utilities/plan-affordability.utility';
import { type ThreadAllowanceLimits } from '../../quota/types/quota.types';
import { type PlanWithAccess } from '../../plans/types/plans.types';

// Plan-derived projections used by EntitlementsService.getForUser. ALLOW_ALL
// plans use an empty model list as the unrestricted routing hot path, so only
// enabled rows are returned; the access mode keeps an empty allow-list or
// DENY_ALL policy restrictive downstream.
export function pickAllowedModelAccess(plan: PlanWithAccess | null): PlanWithAccess['modelAccess'] {
  return (plan?.modelAccess ?? []).filter((m) => m.isAllowed);
}

/**
 * The models an administrator switched off on this plan (`isAllowed: false` rows), under every provider name.
 * `pickAllowedModelAccess` drops those rows, and on a cost-class plan a missing row means "allowed by its class", so
 * they travel on `hiddenModels`, which every gate already refuses. The open modes read no rows.
 */
export function switchedOffModelKeys(plan: PlanWithAccess | null): string[] {
  return plan?.modelAccessMode !== PlanModelAccessMode.ALLOW_COST_CLASSES &&
    plan?.modelAccessMode !== PlanModelAccessMode.ALLOW_LIST
    ? []
    : modelKeysOf(plan.modelAccess.filter((row) => !row.isAllowed));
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
}): {
  deepResearchJobsPerMonth: number | null;
  deepResearchJobSize: DeepResearchJobSize;
} {
  return {
    deepResearchJobsPerMonth: plan.deepResearchJobsPerMonth,
    deepResearchJobSize: plan.deepResearchJobSize as DeepResearchJobSize,
  };
}

/** The two Thread caps as the payload carries them (ADR-242). */
export function pickThreadAllowance(plan: ThreadAllowanceLimits): ThreadAllowanceLimits {
  return {
    maxThreadGenerationsPerMonth: plan.maxThreadGenerationsPerMonth,
    maxThreadGenerationsLifetime: plan.maxThreadGenerationsLifetime,
  };
}
