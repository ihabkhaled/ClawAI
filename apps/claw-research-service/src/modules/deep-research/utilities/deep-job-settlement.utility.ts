import { DeepResearchSettleCause, DeepResearchSettlement } from '@claw/shared-types';

import { type ResearchJob, ResearchJobBilling, ResearchJobStatus } from '../../../generated/prisma';

import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import type { DeepJobSettleDecision, DeepJobSettleRow } from '../types/deep-job-money.types';
import { nothingWasSearched } from './deep-job-coverage.utility';
import { hasNewerPricePolicy } from './deep-price-policy.utility';

/**
 * What an ended job does to its owner's count and price: the count and the dollar go back unless the owner
 * got a REPORT. A job that ended COMPLETED or COMPLETED_PARTIAL with a written report (`reportMarkdown`, the
 * one stored fact, a partial report included) is CONSUMED; a list of sources without a report, a failed job
 * and a job that found nothing are RELEASED. A cancel is free until a search was ANSWERED (a search charged
 * and then lost in a crash does not count) and counts after it. Null while the job has not ended (QUEUED,
 * RUNNING, WRITING). A pure function of the saved row, so every retry of one job answers the same.
 */
export function settlementOf(
  job: Pick<
    ResearchJob,
    | 'status'
    | 'sourcesFound'
    | 'queriesUsed'
    | 'searchCalls'
    | 'reportMarkdown'
    | 'searchesAnswered'
    | 'failedQueries'
  >,
): DeepResearchSettlement | null {
  switch (job.status) {
    case ResearchJobStatus.COMPLETED:
    case ResearchJobStatus.COMPLETED_PARTIAL:
      // Every search it sent failed: the report came from free sources alone, so no count and no dollar are owed.
      return job.reportMarkdown !== null &&
        job.reportMarkdown !== '' &&
        !nothingWasSearched({
          searchesSent: job.searchesAnswered + job.failedQueries,
          searchesAnswered: job.searchesAnswered,
        })
        ? DeepResearchSettlement.CONSUME
        : DeepResearchSettlement.RELEASE;
    case ResearchJobStatus.CANCELLED:
      return job.queriesUsed > 0 && (job.searchCalls > 0 || job.sourcesFound > 0)
        ? DeepResearchSettlement.CONSUME
        : DeepResearchSettlement.RELEASE;
    case ResearchJobStatus.FAILED:
      return DeepResearchSettlement.RELEASE;
    default:
      return null;
  }
}

/**
 * What an ended job tells auth-service, or null while it has not ended. A job of the older rules answers as
 * `settlementOf` does. Under the rule with an accepted limit the owner's own cancel always CONSUMES: it is charged
 * exactly what was used, zero included, and is never compensated. A stop by the platform, a failure and a job without
 * a report give everything back. auth-service computes every amount.
 */
export function settleDecisionOf(job: DeepJobSettleRow): DeepJobSettleDecision | null {
  const settlement = settlementOf(job);
  if (settlement === null || !hasNewerPricePolicy(job.pricePolicyVersion)) {
    return settlement === null ? null : { settlement, cause: null };
  }
  if (job.status === ResearchJobStatus.CANCELLED) {
    return job.stopReason === DeepJobStopReason.CANCELLED_BY_USER
      ? {
          settlement: DeepResearchSettlement.CONSUME,
          cause: DeepResearchSettleCause.CANCELLED_BY_OWNER,
        }
      : { settlement: DeepResearchSettlement.RELEASE, cause: null };
  }
  // The job was given up without a report and its owner was told so. A late report is a gift: `stopReason` never
  // changes after the end, so every retry answers the same, whether the text arrived before or after the refund.
  if (job.stopReason === DeepJobStopReason.REPORT_NOT_WRITTEN) {
    return { settlement: DeepResearchSettlement.RELEASE, cause: null };
  }
  return settlement === DeepResearchSettlement.CONSUME
    ? { settlement, cause: DeepResearchSettleCause.DELIVERED }
    : { settlement, cause: null };
}

/** An administrator's job and a row from before the hold existed owe auth-service nothing. */
export function owesNothing(job: Pick<ResearchJob, 'billing' | 'requestKey'>): boolean {
  return job.billing === ResearchJobBilling.EXEMPT || job.requestKey === null;
}
