/**
 * The runs LIST (`GET /research/runs`) sends each evidence snippet cut to this many characters (ellipsis included).
 * A fetched page's snippet is up to about 6 KB; 30 runs of up to 40 items sent whole was 3.5 MB on every poll.
 * `GET /research/runs/:id` and every other caller still get the whole snippet.
 */
export const RESEARCH_RUN_LIST_SNIPPET_MAX_CHARS = 600;

/** Closes a snippet the list cut short. */
export const RESEARCH_RUN_LIST_SNIPPET_ELLIPSIS = '…';
