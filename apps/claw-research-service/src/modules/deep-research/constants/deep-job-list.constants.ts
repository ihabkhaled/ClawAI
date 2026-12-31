import { sqlFragment } from '../utilities/deep-sql.utility';

/** Page sizes the Deep research jobs table offers. invariant(wire): the product decision, CONTRACTS section 4. */
export const DEEP_JOB_PAGE_SIZES = [10, 25, 50, 100] as const;

/** invariant(wire): the size a request without `limit` gets. */
export const DEEP_JOB_DEFAULT_PAGE_SIZE = 25;

/** invariant(security): longest page number accepted; stops an absurd OFFSET, not a business limit. */
export const DEEP_JOB_LIST_MAX_PAGE = 100_000;

/** invariant(security): longest search text; the trigram match costs more with longer text. */
export const DEEP_JOB_SEARCH_MAX_CHARS = 200;

/** invariant(security): longest language code in a filter ("zh-Hans-CN" fits). */
export const DEEP_JOB_LANGUAGE_FILTER_MAX_CHARS = 16;

/**
 * Columns a caller may sort by. The value is the SQL fragment, never taken from the request:
 * the request only picks a key of this table.
 */
export const DEEP_JOB_SORT_COLUMNS = {
  createdAt: sqlFragment`"createdAt"`,
  status: sqlFragment`"status"`,
  title: sqlFragment`lower(coalesce("title", "topic"))`,
  duration: sqlFragment`"activeMs"`,
  sources: sqlFragment`"pagesRead"`,
  billing: sqlFragment`"billing"`,
  origin: sqlFragment`"origin"`,
} as const;

export const DEEP_JOB_SORT_KEYS = [
  'relevance',
  ...(Object.keys(DEEP_JOB_SORT_COLUMNS) as (keyof typeof DEEP_JOB_SORT_COLUMNS)[]),
] as const;

/** invariant(wire): a job counts as a "still working" job in these states. */
export const DEEP_JOB_RUNNING_STATES = ['QUEUED', 'RUNNING', 'WRITING'] as const;

/** invariant(pg_trgm): the shortest text the trigram index can serve; below it only the owner's own rows are scanned. */
export const DEEP_JOB_TRIGRAM_MIN_CHARS = 3;
