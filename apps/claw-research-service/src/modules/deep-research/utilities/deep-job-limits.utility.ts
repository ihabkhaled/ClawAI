import {
  DEEP_JOB_ACADEMIC_CALLS,
  DEEP_JOB_CALLS_PER_QUERY,
  DEEP_JOB_MAX_CONSECUTIVE_FAILURES,
  DEEP_JOB_MAX_DRY_QUERIES,
  DEEP_JOB_MAX_RESUMES,
  DEEP_JOB_SLICE_QUERIES,
} from '../constants/deep-research.constants';
import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import { DEFAULT_DEEP_WORKER_LIMITS } from './deep-worker-limits.utility';
import { dearestSearchPrice } from './deep-job-admission.utility';
import { planStateOf } from './deep-job-plan-state.utility';
import type { ResearchJob } from '../../../generated/prisma';
import type { UnitCosts } from '../../governance/types/research-governance.types';
import type {
  DeepJobSettings,
  DeepJobSliceContext,
  DeepWorkerLimits,
} from '../types/deep-research.types';

const MS_PER_MINUTE = 60_000;

/**
 * When a lease given now ends. It outlasts the longest wait the shared pacer can
 * put before a search (every job this worker runs queued at the admin's interval).
 */
export const leaseUntilFor = (
  searchIntervalMs: number,
  now: Date = new Date(),
  limits: Pick<DeepWorkerLimits, 'leaseMs' | 'jobsAtOnce'> = DEFAULT_DEEP_WORKER_LIMITS,
): Date => new Date(now.getTime() + limits.leaseMs + searchIntervalMs * limits.jobsAtOnce);

/** The lease a slice renews under, from the limits it started with. */
export const sliceLeaseUntil = (context: Pick<DeepJobSliceContext, 'settings' | 'limits'>): Date =>
  leaseUntilFor(context.settings.searchIntervalMs, new Date(), context.limits);

/** Someone, or something, ended the job from outside. */
function interruptionOf(job: ResearchJob, settings: DeepJobSettings): DeepJobStopReason | null {
  if (job.cancelRequested) {
    return DeepJobStopReason.CANCELLED_BY_USER;
  }
  if (!settings.enabled) {
    return DeepJobStopReason.FEATURE_SWITCHED_OFF;
  }
  return job.resumeCount > DEEP_JOB_MAX_RESUMES ? DeepJobStopReason.TOO_MANY_RESTARTS : null;
}

/** Money still unspent under the job's money cap; null = no cap. */
function moneyLeft(job: ResearchJob): number | null {
  return job.maxCostMicroUsd === null ? null : Number(job.maxCostMicroUsd - job.costMicroUsd);
}

/** The job used up one of its own bounds. A money cap of 0 only bites once something costs money. */
function exhaustionOf(job: ResearchJob, now: number): DeepJobStopReason | null {
  if (now >= job.expiresAt.getTime() || job.activeMs >= job.maxMinutes * MS_PER_MINUTE) {
    return DeepJobStopReason.TIME_CAP;
  }
  const left = moneyLeft(job);
  if (left !== null && left <= 0 && job.costMicroUsd > 0n) {
    return DeepJobStopReason.COST_CAP;
  }
  if (job.queriesUsed >= job.maxQueries) {
    return DeepJobStopReason.QUERY_CAP;
  }
  if (job.consecutiveFailures >= DEEP_JOB_MAX_CONSECUTIVE_FAILURES) {
    return DeepJobStopReason.PROVIDERS_UNAVAILABLE;
  }
  return planStateOf(job.planState).dryQueries >= DEEP_JOB_MAX_DRY_QUERIES
    ? DeepJobStopReason.SATURATED
    : null;
}

/** The first bound the job has hit, checked before every slice; null = it may go on. */
export function stopReasonBeforeSlice(
  job: ResearchJob,
  settings: DeepJobSettings,
  now: number,
): DeepJobStopReason | null {
  return interruptionOf(job, settings) ?? exhaustionOf(job, now);
}

/** How many queries the next slice may send: never past the query cap or the money cap. */
export function sliceQueryRoom(job: ResearchJob, prices: UnitCosts): number {
  const byCount = Math.min(DEEP_JOB_SLICE_QUERIES, job.maxQueries - job.queriesUsed);
  const price = DEEP_JOB_CALLS_PER_QUERY * dearestSearchPrice(prices);
  const left = moneyLeft(job);
  const room = left === null || price === 0 ? byCount : Math.min(byCount, Math.floor(left / price));
  return Math.max(0, room);
}

/** True when the money cap still covers the academic round and the searches sent beside it. */
export function academicRoundIsAffordable(
  job: ResearchJob,
  prices: UnitCosts,
  searches: number,
): boolean {
  const left = moneyLeft(job);
  const needed =
    DEEP_JOB_ACADEMIC_CALLS * prices.platformCall +
    searches * DEEP_JOB_CALLS_PER_QUERY * dearestSearchPrice(prices);
  return left === null || prices.platformCall === 0 || left >= needed;
}

/**
 * How many pages this slice may open: the pages still allowed spread over the
 * slices still ahead, so early searches do not take the whole page budget.
 */
export function slicePageRoom(job: ResearchJob, prices: UnitCosts): number {
  const pagesLeft = job.maxPages - job.pagesUsed;
  if (pagesLeft <= 0) {
    return 0;
  }
  const queriesLeft = Math.max(0, job.maxQueries - job.queriesUsed);
  const slicesLeft = 1 + Math.ceil(queriesLeft / DEEP_JOB_SLICE_QUERIES);
  const share = Math.max(1, Math.ceil(pagesLeft / slicesLeft));
  const left = moneyLeft(job);
  const affordable =
    left === null || prices.pageFetch === 0 ? share : Math.floor(left / prices.pageFetch);
  return Math.max(0, Math.min(share, pagesLeft, affordable));
}

/** Doubles with every failed query in a row, capped. */
export function backoffDelayMs(
  consecutiveFailures: number,
  limits: Pick<DeepWorkerLimits, 'backoffBaseMs' | 'backoffMaxMs'> = DEFAULT_DEEP_WORKER_LIMITS,
): number {
  const steps = Math.max(0, Math.min(consecutiveFailures, 10) - 1);
  return Math.min(limits.backoffMaxMs, limits.backoffBaseMs * 2 ** steps);
}

/** True when the job's own time runs out during the current slice. */
export function sliceTimeIsUp(job: ResearchJob, sliceStartedAt: number, now: number): boolean {
  return job.activeMs + (now - sliceStartedAt) >= job.maxMinutes * MS_PER_MINUTE;
}
