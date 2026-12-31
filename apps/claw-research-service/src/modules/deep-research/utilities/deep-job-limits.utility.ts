import { DEEP_JOB_ACADEMIC_CALLS } from '../constants/deep-research.constants';
import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import { DEFAULT_DEEP_WORKER_LIMITS } from './deep-worker-limits.utility';
import { ownBoundsOf } from './deep-job-bounds.utility';
import { initialCoverageMet } from './deep-initial-coverage.utility';
import { mayUseWhileSwitch } from './deep-research-availability.utility';
import { planStateOf } from './deep-job-plan-state.utility';
import { stopReasonOf } from './deep-stop-reason.utility';
import type { ResearchJob } from '../../../generated/prisma';
import type { UnitCosts } from '../../governance/types/research-governance.types';
import type { DeepJobBounds } from '../types/deep-discovery.types';
import type {
  DeepJobRunLimits,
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
function interruptionOf(
  job: ResearchJob,
  settings: DeepJobSettings,
  limits: Pick<DeepJobRunLimits, 'maxResumes'>,
): DeepJobStopReason | null {
  if (job.cancelRequested) {
    return DeepJobStopReason.CANCELLED_BY_USER;
  }
  if (!mayUseWhileSwitch(settings, job.startedByAdmin)) {
    return DeepJobStopReason.FEATURE_SWITCHED_OFF;
  }
  if (job.resumeCount > limits.maxResumes) {
    return DeepJobStopReason.TOO_MANY_RESTARTS;
  }
  return typeof job.finishReason === 'string' ? stopReasonOf(job.finishReason) : null;
}

/**
 * What the job's cap already carries: what was spent, what calls still hold and what is kept for the report.
 * The last two stay 0 for a job without a charge ledger.
 */
export function committedMicroUsdOf(
  job: Pick<ResearchJob, 'costMicroUsd' | 'heldMicroUsd' | 'finalizationReserveMicroUsd'>,
): number {
  return Number(job.costMicroUsd + job.heldMicroUsd + job.finalizationReserveMicroUsd);
}

/** Money still unspent under the job's money cap; null = no cap. */
function moneyLeft(job: ResearchJob, bounds: DeepJobBounds): number | null {
  return bounds.maxCostMicroUsd === null ? null : bounds.maxCostMicroUsd - committedMicroUsdOf(job);
}

/** The job used up one of its own bounds. A money cap of 0 only bites once something costs money. */
function exhaustionOf(
  job: ResearchJob,
  now: number,
  bounds: DeepJobBounds,
  limits: Pick<DeepJobRunLimits, 'maxConsecutiveFailures' | 'maxDryQueries'>,
): DeepJobStopReason | null {
  if (now >= job.expiresAt.getTime() || job.activeMs >= bounds.maxMinutes * MS_PER_MINUTE) {
    return DeepJobStopReason.TIME_CAP;
  }
  const left = moneyLeft(job, bounds);
  if (left !== null && left <= 0 && committedMicroUsdOf(job) > 0) {
    return DeepJobStopReason.COST_CAP;
  }
  if (job.queriesUsed >= bounds.maxQueries) {
    return DeepJobStopReason.QUERY_CAP;
  }
  if (job.pagesUsed >= bounds.maxPages) {
    return DeepJobStopReason.PAGE_CAP;
  }
  if (job.consecutiveFailures >= limits.maxConsecutiveFailures) {
    return DeepJobStopReason.PROVIDERS_UNAVAILABLE;
  }
  const state = planStateOf(job.planState);
  const noNewSites = bounds.maxDrySiteQueries ?? 0;
  const saturated =
    state.dryQueries >= limits.maxDryQueries ||
    (noNewSites > 0 && (state.drySiteQueries ?? 0) >= noNewSites);
  return saturated && initialCoverageMet(state) ? DeepJobStopReason.SATURATED : null;
}

/** The first bound the job has hit, checked before every slice; null = it may go on. */
export function stopReasonBeforeSlice(
  job: ResearchJob,
  settings: DeepJobSettings,
  now: number,
  bounds: DeepJobBounds = ownBoundsOf(job),
  limits: Pick<
    DeepJobRunLimits,
    'maxResumes' | 'maxConsecutiveFailures' | 'maxDryQueries'
  > = DEFAULT_DEEP_WORKER_LIMITS,
): DeepJobStopReason | null {
  return interruptionOf(job, settings, limits) ?? exhaustionOf(job, now, bounds, limits);
}

/**
 * The stop reasons after which a job still reads the pages it found before it ends: searching is over, reading is
 * not. A page cap, the clock, a cancel or a switch-off end it at once.
 */
export const DRAINABLE_STOP_REASONS: ReadonlySet<DeepJobStopReason> = new Set([
  DeepJobStopReason.COST_CAP,
  DeepJobStopReason.QUERY_CAP,
  DeepJobStopReason.SATURATED,
  DeepJobStopReason.NO_NEW_QUERIES,
  DeepJobStopReason.PROVIDERS_UNAVAILABLE,
  DeepJobStopReason.NO_SEARCH_PROVIDER,
]);

/**
 * How many queries the next slice may send: never past the query cap or the money cap. `queryCostMicroUsd` is
 * what one query could cost at most (every engine row, every page), 0 when no price is set.
 */
export function sliceQueryRoom(
  job: ResearchJob,
  queryCostMicroUsd: number,
  bounds: DeepJobBounds = ownBoundsOf(job),
  limits: Pick<DeepJobRunLimits, 'sliceQueries'> = DEFAULT_DEEP_WORKER_LIMITS,
): number {
  const byCount = Math.min(limits.sliceQueries, bounds.maxQueries - job.queriesUsed);
  const left = moneyLeft(job, bounds);
  const room =
    left === null || queryCostMicroUsd === 0
      ? byCount
      : Math.min(byCount, Math.floor(left / queryCostMicroUsd));
  return Math.max(0, room);
}

/** True when the money cap still covers the academic round and the searches sent beside it. */
export function academicRoundIsAffordable(
  job: ResearchJob,
  prices: UnitCosts,
  search: { queries: number; queryCostMicroUsd: number },
  bounds: DeepJobBounds = ownBoundsOf(job),
): boolean {
  const left = moneyLeft(job, bounds);
  const needed =
    DEEP_JOB_ACADEMIC_CALLS * prices.platformCall + search.queries * search.queryCostMicroUsd;
  return left === null || prices.platformCall === 0 || left >= needed;
}

/**
 * How many pages this slice may open: the pages still allowed spread over the slices still ahead, so early
 * searches do not take the whole page budget. A draining job (searching is over) has no slices ahead.
 */
export function slicePageRoom(
  job: ResearchJob,
  prices: UnitCosts,
  bounds: DeepJobBounds = ownBoundsOf(job),
  draining = false,
  limits: Pick<DeepJobRunLimits, 'sliceQueries'> = DEFAULT_DEEP_WORKER_LIMITS,
): number {
  const pagesLeft = bounds.maxPages - job.pagesUsed;
  if (pagesLeft <= 0) {
    return 0;
  }
  const queriesLeft = draining ? 0 : Math.max(0, bounds.maxQueries - job.queriesUsed);
  const slicesLeft = 1 + Math.ceil(queriesLeft / limits.sliceQueries);
  const share = Math.max(1, Math.ceil(pagesLeft / slicesLeft));
  const left = moneyLeft(job, bounds);
  if (left !== null && left <= 0) {
    return 0;
  }
  const pagePrice = prices.pageFetch + prices.pageExtract;
  const affordable = left === null || pagePrice === 0 ? share : Math.floor(left / pagePrice);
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
export function sliceTimeIsUp(
  job: ResearchJob,
  sliceStartedAt: number,
  now: number,
  bounds: Pick<DeepJobBounds, 'maxMinutes'> = ownBoundsOf(job),
): boolean {
  return job.activeMs + (now - sliceStartedAt) >= bounds.maxMinutes * MS_PER_MINUTE;
}
