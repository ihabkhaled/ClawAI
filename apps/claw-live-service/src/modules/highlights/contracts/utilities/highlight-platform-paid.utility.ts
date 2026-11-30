import { HIGHLIGHT_FREE_PLAN_SLUG } from '../constants/highlight-policy.constants';

/**
 * Owner decision 2026-11-30: ClawAI pays the judge and clip-copy models of a Free job. The plan is
 * the one the job was admitted under, so a plan change mid-job moves no bill.
 */
export function isHighlightPlatformPaidPlan(planSlug: string | null | undefined): boolean {
  return planSlug === HIGHLIGHT_FREE_PLAN_SLUG;
}
