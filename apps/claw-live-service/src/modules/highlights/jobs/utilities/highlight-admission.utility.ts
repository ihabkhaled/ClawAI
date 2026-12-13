import { HighlightErrorCode, type HighlightPlanPolicy } from '@claw/shared-types';

import type { HighlightCallerAccess } from '../../shared/types/highlight-access.types';
import type {
  HighlightPlanUsage,
  HighlightUsageWindow,
} from '../types/highlight-job-records.types';

/** The UTC day and UTC calendar month a new job counts against. */
export function highlightUsageWindow(at: Date): HighlightUsageWindow {
  const year = at.getUTCFullYear();
  const month = at.getUTCMonth();
  return {
    dayStart: new Date(Date.UTC(year, month, at.getUTCDate())),
    monthStart: new Date(Date.UTC(year, month, 1)),
  };
}

/** The first plan limit one more job would break, or null. */
export function highlightPlanLimitError(
  plan: HighlightPlanPolicy,
  usage: HighlightPlanUsage,
): HighlightErrorCode | null {
  if (usage.activeJobs >= plan.concurrentJobs) {
    return HighlightErrorCode.HIGHLIGHT_CONCURRENCY_LIMIT;
  }
  if (usage.jobsToday >= plan.jobsPerDay) return HighlightErrorCode.HIGHLIGHT_DAILY_JOB_LIMIT;
  if (plan.jobsPerMonth !== null && usage.jobsThisMonth >= plan.jobsPerMonth) {
    return HighlightErrorCode.HIGHLIGHT_MONTHLY_JOB_LIMIT;
  }
  return usage.storedBytes >= BigInt(plan.maxStoredBytes)
    ? HighlightErrorCode.HIGHLIGHT_STORAGE_LIMIT
    : null;
}

/**
 * The same limits for one more run of a failed job (ADR-270 amendment): the run counts against
 * the day like a new job, and against the month only when the job does not count there already
 * (a job that failed because of our error stops counting, and would count again once it finishes).
 */
export function highlightContinueLimitError(
  plan: HighlightPlanPolicy,
  usage: HighlightPlanUsage,
  alreadyCounted: boolean,
): HighlightErrorCode | null {
  return highlightPlanLimitError(plan, {
    ...usage,
    jobsThisMonth: alreadyCounted ? 0 : usage.jobsThisMonth,
  });
}

/**
 * A plan with no row is refused; the retired `enabled` flag can only refuse, and never an
 * administrator. New work: create and the retry draft.
 */
export function highlightPlanAllowsCreate(caller: HighlightCallerAccess): boolean {
  return caller.planSlug !== null && (caller.plan.enabled || caller.isAdmin);
}
