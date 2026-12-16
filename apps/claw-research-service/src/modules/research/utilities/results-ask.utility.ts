import { SEARCH_MAX_MAX_RESULTS } from '../../../common/constants/search.constants';
import { ResearchWorkflowKind } from '../../../common/enums/research-workflow-kind.enum';
import type { ResearchTunables } from '../../tunable-settings/utilities/research-tunables.utility';

/**
 * How many results each search provider is asked for in a run (`research.search.results*`). The caller's own number
 * is a floor, never a ceiling: chat sends 8 and still gets the registry's larger ask. A deeper mode never asks for
 * fewer than a shallower one (extract >= fetch-less search), whatever was stored. At most the DTO's own bound.
 */
export function resultsAskFor(
  workflow: ResearchWorkflowKind,
  requested: number | undefined,
  tunables: ResearchTunables,
): number {
  const { search, fetch, extract } = tunables.resultsPerProvider;
  let base = search;
  if (workflow === ResearchWorkflowKind.SEARCH_THEN_FETCH) {
    base = fetch;
  } else if (workflow === ResearchWorkflowKind.SEARCH_FETCH_EXTRACT) {
    base = Math.max(search, extract);
  }
  return Math.min(SEARCH_MAX_MAX_RESULTS, Math.max(requested ?? 0, base));
}
