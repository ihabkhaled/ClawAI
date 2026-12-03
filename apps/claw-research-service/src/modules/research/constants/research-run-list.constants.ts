/**
 * The runs LIST (`GET /research/runs`) sends each evidence snippet cut to this many characters (ellipsis included).
 * A fetched page's snippet is up to about 6 KB; 30 runs of up to 40 items sent whole was 3.5 MB on every poll.
 * `GET /research/runs/:id` and every other caller still get the whole snippet.
 */
export const RESEARCH_RUN_LIST_SNIPPET_MAX_CHARS = 600;

/** Closes a snippet the list cut short. */
export const RESEARCH_RUN_LIST_SNIPPET_ELLIPSIS = '…';

/**
 * Evidence item fields the runs list does not send: the runs page reads none of them. `structured` (the extracted
 * headings, paragraphs and tables) was about a third of a measured list answer. The detail route keeps them.
 */
export const RESEARCH_RUN_LIST_OMITTED_ITEM_KEYS: ReadonlySet<string> = new Set(['structured']);
