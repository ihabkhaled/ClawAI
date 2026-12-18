import { type ResearchJob, ResearchJobStatus } from '../../../generated/prisma';
import {
  DEEP_JOB_CANCEL_REASONS,
  DEEP_JOB_FAILURE_REASONS,
} from '../constants/deep-research.constants';
import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import type { DeepJobCoverage } from '../types/deep-discovery.types';

type LedgerJob = Pick<
  ResearchJob,
  | 'searchesAnswered'
  | 'failedQueries'
  | 'linksSeen'
  | 'pagesAttempted'
  | 'pagesRead'
  | 'pagesReplaced'
  | 'pagesBlocked'
>;

/**
 * The coverage ledger of a job: searches sent and answered, links seen, pages attempted, read, replaced and blocked
 * by robots. "Sent" is answered plus failed requests. The owner sees these counts for their own job; the success
 * measures below are admin-only and never go into a reply.
 */
export function coverageOf(job: LedgerJob): DeepJobCoverage {
  return {
    searchesSent: job.searchesAnswered + job.failedQueries,
    searchesAnswered: job.searchesAnswered,
    linksSeen: job.linksSeen,
    pagesAttempted: job.pagesAttempted,
    pagesRead: job.pagesRead,
    pagesReplaced: job.pagesReplaced,
    pagesBlocked: job.pagesBlocked,
  };
}

const ratio = (part: number, whole: number): number | null => (whole <= 0 ? null : part / whole);

/** K1: pages read with real text over pages attempted. Robots refusals were never attempted, so they do not count. */
export const pageSuccessOf = (coverage: DeepJobCoverage): number | null =>
  ratio(coverage.pagesRead, coverage.pagesAttempted);

/** K2: searches answered over searches sent. */
export const searchSuccessOf = (coverage: DeepJobCoverage): number | null =>
  ratio(coverage.searchesAnswered, coverage.searchesSent);

/** Pages that failed for good and were not replaced by another candidate: a gap in the delivered sources. */
export const unreplacedPagesOf = (coverage: DeepJobCoverage): number =>
  Math.max(0, coverage.pagesAttempted - coverage.pagesRead - coverage.pagesReplaced);

/** Reasons that mean the job ended before it did all it set out to do. */
const GAP_REASONS: ReadonlySet<DeepJobStopReason> = new Set([
  ...DEEP_JOB_FAILURE_REASONS,
  DeepJobStopReason.PROVIDERS_UNAVAILABLE,
  DeepJobStopReason.NO_SEARCH_PROVIDER,
  DeepJobStopReason.ALLOWANCE_USED,
  DeepJobStopReason.TIME_CAP,
]);

/** Searches were sent and none was answered: no research happened, whatever the free sources still gave. */
export const nothingWasSearched = (
  coverage: Pick<DeepJobCoverage, 'searchesSent' | 'searchesAnswered'>,
): boolean => coverage.searchesSent > 0 && coverage.searchesAnswered === 0;

/**
 * How a job ends (plan 6.4). Cancelled stays cancelled. A job with nothing collected is FAILED (the caller releases
 * the owner's count and money). A job that collected something is COMPLETED, or COMPLETED_PARTIAL when it stopped
 * early, or pages failed for good without a replacement, or every search it sent failed. An internal error with evidence in hand is a partial
 * delivery, never a failure.
 */
export function endStatusOf(
  reason: DeepJobStopReason,
  hasBundle: boolean,
  coverage: DeepJobCoverage,
): ResearchJobStatus {
  if (DEEP_JOB_CANCEL_REASONS.has(reason)) {
    return ResearchJobStatus.CANCELLED;
  }
  if (!hasBundle) {
    return ResearchJobStatus.FAILED;
  }
  if (nothingWasSearched(coverage)) {
    return ResearchJobStatus.COMPLETED_PARTIAL;
  }
  return GAP_REASONS.has(reason) || unreplacedPagesOf(coverage) > 0
    ? ResearchJobStatus.COMPLETED_PARTIAL
    : ResearchJobStatus.COMPLETED;
}
