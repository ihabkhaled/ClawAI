/**
 * What a run says when its search step failed outright but the run goes on (a page the user linked,
 * an expansion query or an official API still answered). Fixed text: `warnings` are printed by
 * chat outside the `web_source` fence, so nothing a provider or a page wrote may reach them.
 */
export const SEARCH_TIMED_OUT_WARNING =
  'The web search did not answer in time (a search provider timed out); the run continued without search results.';

export const SEARCH_FAILED_WARNING =
  'The web search failed (no search provider answered); the run continued without search results.';

/** The `search` trace line of a main query that failed while the run went on. */
export const SEARCH_FAILED_TRACE_DETAIL = 'main query: no search provider answered';
