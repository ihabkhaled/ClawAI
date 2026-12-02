import type {
  HighlightPlanLimitsResponse,
  HighlightPlanLimitsView,
  HighlightPolicyConfig,
} from '@claw/shared-types';

import {
  HIGHLIGHT_PLAN_LIMITS_HIDDEN,
  HIGHLIGHT_PLAN_LIMITS_ORDER,
} from '../constants/highlight-plan-limits.constants';

function rank(slug: string): number {
  const index = HIGHLIGHT_PLAN_LIMITS_ORDER.indexOf(slug);
  return index === -1 ? HIGHLIGHT_PLAN_LIMITS_ORDER.length : index;
}

/**
 * The public plan list of one policy version: limits only. Each field is copied by name, so a field
 * added to a plan row later (a price, a stored-bytes cap) never reaches a visitor by accident.
 * Disabled rows, `admin` and `unlimited` are left out.
 */
export function toHighlightPlanLimits(
  version: number,
  config: HighlightPolicyConfig,
): HighlightPlanLimitsResponse {
  const plans: HighlightPlanLimitsView[] = Object.entries(config.plans)
    .filter(([slug, plan]) => plan.enabled && !HIGHLIGHT_PLAN_LIMITS_HIDDEN.has(slug))
    .map(([slug, plan]) => ({
      slug,
      enabled: plan.enabled,
      jobsPerMonth: plan.jobsPerMonth,
      jobsPerDay: plan.jobsPerDay,
      maxSourceSeconds: plan.maxSourceSeconds,
      maxClips: plan.maxClips,
      maxOutputHeight: plan.maxOutputHeight,
      concurrentJobs: plan.concurrentJobs,
    }));
  plans.sort(
    (a, b) => rank(a.slug) - rank(b.slug) || Number(a.slug > b.slug) - Number(a.slug < b.slug),
  );
  return { policyVersion: version, plans };
}
