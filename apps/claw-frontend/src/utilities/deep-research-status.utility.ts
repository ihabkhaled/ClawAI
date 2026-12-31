import {
  DEEP_RESEARCH_POLL_MAX_AGE_MS,
  DEEP_RESEARCH_STATUS_BADGE_VARIANTS,
  DEEP_RESEARCH_STATUS_LABEL_KEYS,
} from '@/constants/deep-research-jobs.constants';
import {
  DEEP_RESEARCH_PAUSE_REASON_KEYS,
  DEEP_RESEARCH_PAUSE_SLACK_MS,
  DEEP_RESEARCH_PAUSED_POLL_MS,
  DEEP_RESEARCH_PAUSED_STATUSES,
  DEEP_RESEARCH_POLL_CEILING_MS,
  DEEP_RESEARCH_POLL_MS,
  DEEP_RESEARCH_SETTLED_STATUSES,
} from '@/constants/deep-research.constants';
import type { DeepResearchProgressState } from '@/types/deep-research.types';

// One reading of a job's status for the chat card, the job page and the list. A status this build does not know
// (a newer server) is a job that is still going, unless the server says when it finished.

/** The words for a status; "Working" for one this build does not know. */
export const deepStatusLabelKey = (status: string): string =>
  Object.entries(DEEP_RESEARCH_STATUS_LABEL_KEYS).find(([known]) => known === status)?.[1] ??
  'deepResearchJobs.status.working';

export const deepStatusBadgeVariant = (
  status: string,
): 'success' | 'warning' | 'info' | 'destructive' | 'outline' =>
  Object.entries(DEEP_RESEARCH_STATUS_BADGE_VARIANTS).find(([known]) => known === status)?.[1] ??
  'info';

/** True when nothing about the job changes any more. */
export function isDeepJobOver(job: { status: string; finishedAt?: string | null }): boolean {
  if (DEEP_RESEARCH_SETTLED_STATUSES.has(job.status)) {
    return true;
  }
  const known = Object.keys(DEEP_RESEARCH_STATUS_LABEL_KEYS).includes(job.status);
  return !known && (job.finishedAt ?? null) !== null;
}

export const isPausedDeepStatus = (status: string): boolean =>
  DEEP_RESEARCH_PAUSED_STATUSES.has(status);

/**
 * Why a waiting job waits, in words: "Working" for a reason this build does not know; null when the job is not
 * waiting or gave no reason.
 */
export function deepPauseReasonKey(
  job: Pick<DeepResearchProgressState, 'status' | 'pause'>,
): string | null {
  const reason = job.pause?.reason ?? null;
  if (!isPausedDeepStatus(job.status) || reason === null) {
    return null;
  }
  return (
    Object.entries(DEEP_RESEARCH_PAUSE_REASON_KEYS).find(([known]) => known === reason)?.[1] ??
    'deepResearchJobs.status.working'
  );
}

/**
 * How long until a job is asked about again; false = stop. A job is asked about for a bounded time after it was
 * created. A decision deadline only ever moves that bound later (a waiting job to the deadline plus a little, a job
 * that went on after it for as long as a new one), and never past the ceiling counted from its creation.
 */
export function deepJobPollDelayMs(job: DeepResearchProgressState, now: number): number | false {
  if (isDeepJobOver(job)) {
    return false;
  }
  const paused = isPausedDeepStatus(job.status);
  const createdBound = Date.parse(job.createdAt) + DEEP_RESEARCH_POLL_MAX_AGE_MS;
  const deadline = Date.parse(job.pause?.deadlineAt ?? '');
  const deadlineBound = Number.isNaN(deadline)
    ? createdBound
    : deadline + (paused ? DEEP_RESEARCH_PAUSE_SLACK_MS : DEEP_RESEARCH_POLL_MAX_AGE_MS);
  const ceiling = Date.parse(job.createdAt) + DEEP_RESEARCH_POLL_CEILING_MS;
  // A job that was paused ends later: it is asked about until then.
  const expiry = Date.parse(job.expiresAt ?? '');
  const expiryBound = Number.isNaN(expiry) ? createdBound : expiry + DEEP_RESEARCH_PAUSE_SLACK_MS;
  if (!(now < Math.min(ceiling, Math.max(createdBound, deadlineBound, expiryBound)))) {
    return false;
  }
  return paused ? DEEP_RESEARCH_PAUSED_POLL_MS : DEEP_RESEARCH_POLL_MS;
}
