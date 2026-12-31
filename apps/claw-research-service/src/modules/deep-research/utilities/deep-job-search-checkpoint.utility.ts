import { sliceLeaseUntil } from './deep-job-limits.utility';
import { planStateOf } from './deep-job-plan-state.utility';
import { afterUnitSearch, optionWorkOf, withOptionWork } from './deep-option-work.utility';
import { addedTallies } from './deep-language-outcomes.utility';
import { addedEngineStats } from './deep-routing.utility';
import { mergeHits } from './deep-job-sources.utility';
import { hasNewerPricePolicy } from './deep-price-policy.utility';
import type { DeepResearchPriceLineKey } from '@claw/shared-types';
import type { SpendTotals } from '../../governance/types/research-governance.types';
import type {
  DeepJobCheckpoint,
  DeepJobHit,
  DeepJobPlanState,
  DeepJobSearchPhase,
  DeepJobSliceContext,
} from '../types/deep-research.types';

/** New pages stop being stored once the job holds its maximum; known ones still gain score. */
function storableHits(
  phase: DeepJobSearchPhase,
  storedBefore: number,
  maxLinks: number,
): DeepJobHit[] {
  const room = Math.max(0, maxLinks - storedBefore);
  return mergeHits(phase.hits).slice(0, room);
}

/** The searches of the job so far, for a job that is priced on them. */
function unitsAfter(
  context: DeepJobSliceContext,
  state: DeepJobPlanState,
  phase: DeepJobSearchPhase,
): Pick<DeepJobPlanState, 'searchUnits'> {
  return hasNewerPricePolicy(context.job.pricePolicyVersion)
    ? {
        searchUnits: {
          answered: (state.searchUnits?.answered ?? 0) + phase.units.answered,
          failed: (state.searchUnits?.failed ?? 0) + phase.units.failed,
        },
      }
    : {};
}

/**
 * The write after a slice's searches. Queries that were charged but never sent go
 * back to the front of the queue and are given back; the sent ones stay charged.
 */
export function checkpointAfterSearch(
  context: DeepJobSliceContext,
  phase: DeepJobSearchPhase,
  totals: SpendTotals,
  maxLinks: number,
  vendorCostMicroUsd = 0,
): DeepJobCheckpoint {
  const state = planStateOf(context.job.planState);
  const unsent = phase.untried;
  return {
    jobId: context.job.id,
    leaseToken: context.leaseToken,
    leaseUntil: sliceLeaseUntil(context),
    planState: {
      ...state,
      ...unitsAfter(context, state, phase),
      inflight: [],
      pending: [...unsent, ...state.pending],
      dryQueries: phase.dryQueries,
      drySiteQueries: phase.drySiteQueries,
      engines: addedEngineStats(state.engines ?? {}, phase.engines),
      cachedSearches: state.cachedSearches + phase.cachedSearches,
      languages: addedTallies(state.languages ?? {}, phase.languages),
      providersUsed: [...new Set([...state.providersUsed, ...phase.providersUsed])],
    },
    add: {
      queriesUsed: -unsent.length,
      // Sent minus answered result-page requests; with `searchesAnswered` it is the K2 ledger.
      failedQueries: phase.requestsSent - phase.requestsAnswered,
      searchesAnswered: phase.requestsAnswered,
      linksSeen: phase.hits.length,
      searchCalls: totals.searchCalls,
      platformCalls: totals.platformCalls,
      costMicroUsd: totals.costMicroUsd,
      // Already inside costMicroUsd; kept apart so the owner's report can show what vendors charged.
      vendorCostMicroUsd,
      // The job's own working time: waiting behind other jobs' searches is left out.
      activeMs: Math.max(0, Date.now() - context.startedAt - phase.queuedMs),
    },
    consecutiveFailures: phase.consecutiveFailures,
    progressed: phase.attempted.length > phase.failed,
    hits: storableHits(phase, context.job.sourcesFound, maxLinks),
  };
}

/**
 * The write after an option's searches. They are the option's units, so they never use the job's own search count,
 * its searches answered or failed as a priced part, its "nothing new" counter or its failure counter. The requests and
 * the links join the job's coverage like any other.
 */
export function checkpointAfterOptionSearch(
  context: DeepJobSliceContext,
  option: { key: DeepResearchPriceLineKey; sent: number; phase: DeepJobSearchPhase },
  totals: SpendTotals,
  maxLinks: number,
): DeepJobCheckpoint {
  const { key, sent, phase } = option;
  const own = checkpointAfterSearch(context, phase, totals, maxLinks);
  const state = planStateOf(context.job.planState);
  const { queriesUsed: _notTheJobs, ...add } = own.add;
  const { consecutiveFailures: _notTheJobsEither, ...checkpoint } = own;
  return {
    ...checkpoint,
    add,
    planState: withOptionWork(
      {
        ...state,
        cachedSearches: state.cachedSearches + phase.cachedSearches,
        languages: addedTallies(state.languages ?? {}, phase.languages),
        engines: addedEngineStats(state.engines ?? {}, phase.engines),
        providersUsed: [...new Set([...state.providersUsed, ...phase.providersUsed])],
      },
      key,
      afterUnitSearch(optionWorkOf(state, key), sent, phase),
    ),
  };
}
