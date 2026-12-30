import {
  type DeepResearchLineFacts,
  type DeepResearchPause,
  DeepResearchPauseReason,
  DeepResearchPauseState,
  DeepResearchPriceLineKey,
} from '@claw/shared-types';

import type { ResearchJob } from '../../../generated/prisma';
import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import type { DeepJobOptionTotals } from '../types/deep-job-money.types';
import { planStateOf } from './deep-job-plan-state.utility';

/** The job ended because no search provider was left: what it still planned is our failure. */
const OUTAGE_REASONS: ReadonlySet<string> = new Set([
  DeepJobStopReason.PROVIDERS_UNAVAILABLE,
  DeepJobStopReason.NO_SEARCH_PROVIDER,
]);

type MoneyRow = Pick<ResearchJob, 'costMicroUsd' | 'maxQueries' | 'planState' | 'stopReason'>;

/** Searches still planned when the providers died, never more than the job could have sent. */
function lostToOutage(job: MoneyRow, sent: number): number {
  if (job.stopReason === null || !OUTAGE_REASONS.has(job.stopReason)) {
    return 0;
  }
  const { pending, inflight } = planStateOf(job.planState);
  return Math.min(pending.length + inflight.length, Math.max(0, job.maxQueries - sent));
}

/**
 * What each priced part of a job did: facts only, never a price. Everything that is not an option's belongs to the job
 * itself, so no cost is told twice and the parts never add up to more than the job cost.
 */
export function lineFactsOf(
  job: MoneyRow,
  options: readonly DeepJobOptionTotals[],
): DeepResearchLineFacts[] {
  const units = planStateOf(job.planState).searchUnits ?? { answered: 0, failed: 0 };
  const sent = units.answered + units.failed;
  const optionCost = options.reduce((sum, option) => sum + option.costMicroUsd, 0);
  const baseCost = Math.max(0, Number(job.costMicroUsd) - optionCost);
  return [
    {
      key: DeepResearchPriceLineKey.BASE,
      usedCostMicroUsd: baseCost,
      ran: baseCost > 0 || units.answered > 0,
      countedUnits: sent + lostToOutage(job, sent),
      doneUnits: units.answered,
    },
    ...options.map((option) => ({
      key: option.key,
      usedCostMicroUsd: option.costMicroUsd,
      ran: option.done > 0,
      countedUnits: option.tried,
      doneUnits: option.done,
    })),
  ];
}

/** The stored caps of a job's options by line; a value that is not such a list is no option at all. */
export function optionCapsOf(stored: unknown): Map<string, bigint> {
  const rows: unknown[] = Array.isArray(stored) ? stored : [];
  return new Map(
    rows.flatMap((row) => {
      const { key, maxCostMicroUsd } = (row ?? {}) as Record<string, unknown>;
      return typeof key === 'string' && Number.isSafeInteger(maxCostMicroUsd)
        ? [[key, BigInt(maxCostMicroUsd as number)] as const]
        : [];
    }),
  );
}

const isWordOf = <T extends string>(words: Record<string, T>, value: string | null): value is T =>
  value !== null && Object.values<string>(words).includes(value);

/** The pause of a job as its owner sees it; null when it is not paused, or by a word this image does not know. */
export function pauseOf(
  job: Pick<
    ResearchJob,
    'status' | 'pauseId' | 'pauseRevision' | 'pauseReason' | 'pausedAt' | 'decisionDeadlineAt'
  >,
): DeepResearchPause | null {
  const state: string = job.status;
  const { pauseId, pauseReason, pausedAt } = job;
  if (
    !isWordOf(DeepResearchPauseState, state) ||
    !isWordOf(DeepResearchPauseReason, pauseReason) ||
    pauseId === null ||
    pausedAt === null
  ) {
    return null;
  }
  return {
    state,
    reason: pauseReason,
    pauseId,
    revision: job.pauseRevision,
    pausedAt: pausedAt.toISOString(),
    deadlineAt: job.decisionDeadlineAt?.toISOString() ?? null,
    // The range comes with the top-up itself, which no image offers yet.
    topUp: null,
  };
}
