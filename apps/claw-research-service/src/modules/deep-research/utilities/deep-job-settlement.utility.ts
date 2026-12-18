import { DeepResearchSettlement } from '@claw/shared-types';

import { type ResearchJob, ResearchJobBilling, ResearchJobStatus } from '../../../generated/prisma';

import { nothingWasSearched } from './deep-job-coverage.utility';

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

/** An administrator's job and a row from before the hold existed owe auth-service nothing. */
export function owesNothing(job: Pick<ResearchJob, 'billing' | 'requestKey'>): boolean {
  return job.billing === ResearchJobBilling.EXEMPT || job.requestKey === null;
}
