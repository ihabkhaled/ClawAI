/** Maximum evidence items included in a bundle regardless of mode. */
export const EVIDENCE_MAX_ITEMS = 20;
/** Snippet length in compressed mode. */
export const EVIDENCE_COMPRESSED_SNIPPET_LENGTH = 200;
/** Snippet length in detailed mode. */
export const EVIDENCE_DETAILED_SNIPPET_LENGTH = 1500;

/*
 * How many search hits a run opens, how many pages of one host, how many in flight and how long the page phase may
 * take are registry settings now (`research.pages.*`, `research.run.workDeadlineMs`, rule 76, 2026-12-16).
 */
/**
 * The page count the governance level table may never be set below (a plan level reads at least this many).
 * invariant(contract): the floor the admin Research levels were validated against before the page count became a setting.
 */
export const EVIDENCE_FETCH_TOP_N = 8;
/**
 * Pages in flight at once for the callers that have no run settings (deep-research job pages, caption reads);
 * a search run reads `research.pages.concurrency`.
 */
export const EVIDENCE_FETCH_CONCURRENCY = 6;
/**
 * Total characters of fetched-page text one bundle may carry above the
 * per-item floor (`EVIDENCE_DETAILED_SNIPPET_LENGTH`). Shared fairly,
 * best-ranked first, so eight pages cannot blow the model's window.
 */
export const EVIDENCE_FETCH_CONTEXT_BUDGET_CHARS = 96_000;
