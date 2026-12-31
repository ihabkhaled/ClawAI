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
import { optionWorkOf, unitTotalsOf } from './deep-option-work.utility';

/**
 * The job ended because no search provider was left, or our time limit ran out: what it still planned was never
 * delivered, so it counts. The owner's cancel and the job's own money and count limits are not here.
 */
const UNDELIVERED_REASONS: ReadonlySet<string> = new Set([
  DeepJobStopReason.TIME_CAP,
  DeepJobStopReason.PROVIDERS_UNAVAILABLE,
  DeepJobStopReason.NO_SEARCH_PROVIDER,
]);

type MoneyRow = Pick<ResearchJob, 'costMicroUsd' | 'maxQueries' | 'planState' | 'stopReason'>;

/** Searches still planned when the job was cut short, never more than it could have sent. */
function neverSearched(job: MoneyRow, sent: number): number {
  if (job.stopReason === null || !UNDELIVERED_REASONS.has(job.stopReason)) {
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
      countedUnits: sent + neverSearched(job, sent),
      doneUnits: units.answered,
    },
    ...optionFactsOf(job, options),
  ];
}

/**
 * The units of an option are what it sold (languages, rounds), not its calls; an option this image keeps no units for
 * is told by its calls. Paid work that brought no unit counts as one that failed, so nobody pays for nothing.
 */
function optionFactsOf(
  job: MoneyRow,
  options: readonly DeepJobOptionTotals[],
): DeepResearchLineFacts[] {
  const state = planStateOf(job.planState);
  const cutShort = job.stopReason !== null && UNDELIVERED_REASONS.has(job.stopReason);
  const worked = Object.values(DeepResearchPriceLineKey).filter((key) =>
    new Map(Object.entries(state.optionWork ?? {})).has(key),
  );
  const keys = new Set([...options.map((option) => option.key), ...worked]);
  return [...keys].map((key) => {
    const calls = options.find((option) => option.key === key);
    const cost = calls?.costMicroUsd ?? 0;
    const units = worked.includes(key)
      ? unitTotalsOf(optionWorkOf(state, key), cutShort)
      : { counted: calls?.tried ?? 0, done: calls?.done ?? 0 };
    return {
      key,
      usedCostMicroUsd: cost,
      ran: units.done > 0 || (calls?.done ?? 0) > 0,
      countedUnits: Math.max(units.counted, cost > 0 ? 1 : 0),
      doneUnits: units.done,
    };
  });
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
    // No range is told yet: auth-service checks the amount when it is approved.
    topUp: null,
  };
}
