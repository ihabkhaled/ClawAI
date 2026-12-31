import { queryKeyOf } from './deep-job-query-planner.utility';
import type { DeepJobPlanState } from '../types/deep-research.types';

/**
 * True once every planned language has had its first search, or has none left to send (plan 6.6). Until then a run of
 * searches that found nothing new is not saturation: a language nobody asked about yet cannot have repeated itself.
 * A search that was sent and failed counts as tried; the report says it failed. Code-written queries carry no language.
 */
export function initialCoverageMet(
  state: Pick<DeepJobPlanState, 'pending' | 'inflight' | 'meta' | 'languages'>,
): boolean {
  const meta = new Map(Object.entries(state.meta ?? {}));
  const tallies = new Map(Object.entries(state.languages ?? {}));
  return [...state.inflight, ...state.pending].every((query) => {
    const language = meta.get(queryKeyOf(query))?.language;
    return language === null || language === undefined || (tallies.get(language)?.sent ?? 0) > 0;
  });
}
