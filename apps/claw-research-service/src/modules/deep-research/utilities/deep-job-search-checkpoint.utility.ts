import { DEEP_JOB_MAX_SOURCES } from '../constants/deep-research.constants';
import { leaseUntilFor } from './deep-job-limits.utility';
import { planStateOf } from './deep-job-plan-state.utility';
import { mergeHits } from './deep-job-sources.utility';
import type { SpendTotals } from '../../governance/types/research-governance.types';
import type {
  DeepJobCheckpoint,
  DeepJobHit,
  DeepJobSearchPhase,
  DeepJobSliceContext,
} from '../types/deep-research.types';

/** New pages stop being stored once the job holds its maximum; known ones still gain score. */
function storableHits(phase: DeepJobSearchPhase, storedBefore: number): DeepJobHit[] {
  const room = Math.max(0, DEEP_JOB_MAX_SOURCES - storedBefore);
  return mergeHits(phase.hits).slice(0, room);
}

/**
 * The write after a slice's searches. Queries that were charged but never sent go
 * back to the front of the queue and are given back; the sent ones stay charged.
 */
export function checkpointAfterSearch(
  context: DeepJobSliceContext,
  phase: DeepJobSearchPhase,
  totals: SpendTotals,
): DeepJobCheckpoint {
  const state = planStateOf(context.job.planState);
  const unsent = phase.untried;
  return {
    jobId: context.job.id,
    leaseToken: context.leaseToken,
    leaseUntil: leaseUntilFor(context.settings.searchIntervalMs),
    planState: {
      ...state,
      inflight: [],
      pending: [...unsent, ...state.pending],
      dryQueries: phase.dryQueries,
      cachedSearches: state.cachedSearches + phase.cachedSearches,
      providersUsed: [...new Set([...state.providersUsed, ...phase.providersUsed])],
    },
    add: {
      queriesUsed: -unsent.length,
      failedQueries: phase.failed,
      searchCalls: totals.searchCalls,
      platformCalls: totals.platformCalls,
      costMicroUsd: totals.costMicroUsd,
      activeMs: Date.now() - context.startedAt,
    },
    consecutiveFailures: phase.consecutiveFailures,
    progressed: phase.attempted.length > phase.failed,
    hits: storableHits(phase, context.job.sourcesFound),
  };
}
