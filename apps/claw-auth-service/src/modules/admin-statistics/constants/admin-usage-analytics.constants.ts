import { sqlFragment } from '../utilities/sql-fragment.utility';

/** Hard ceiling on a requested range, in days. A wider window is rejected, never clamped. */
export const ADMIN_USAGE_MAX_RANGE_DAYS = 90;

/** Ranges up to this many days are bucketed hourly; wider ranges are bucketed daily. */
export const ADMIN_USAGE_HOURLY_MAX_DAYS = 7;

/** Largest `hours` preset: exactly the hourly ceiling. */
export const ADMIN_USAGE_MAX_HOURS = ADMIN_USAGE_HOURLY_MAX_DAYS * 24;

/** Rows per ranked list (models, users, tools) when the caller sends no `limit`. */
export const ADMIN_USAGE_DEFAULT_LIMIT = 10;

/** Most rows a ranked list may ask for. Bounds every GROUP BY result. */
export const ADMIN_USAGE_MAX_LIMIT = 50;

/** Rows in the per-user model table; the modal shows every model a user used, bounded. */
export const ADMIN_USAGE_USER_MODELS_LIMIT = 50;

/** Default per-user breakdown window: this many days back from now. */
export const ADMIN_USAGE_USER_DEFAULT_DAYS = 30;

/** Look-back when the admin-wide view is opened with no range at all. */
export const ADMIN_USAGE_OVERVIEW_DEFAULT_DAYS = 1;

/**
 * Aggregate columns shared by every grouped usage query.
 *
 * A metered call's only row is its credit hold's, which stores disjoint token
 * slices; these views show just input and output, so both add the slices back
 * (an unmetered row has zero slices). Cost is the settled
 * figure when there is one, else the reservation estimate: one expression so
 * every query agrees on what "cost" means.
 */
export const USAGE_SUMS_SQL = sqlFragment`
  COUNT(*)::int AS requests,
  COALESCE(SUM(raw_input_tokens + raw_cached_tokens + raw_cache_write_tokens), 0)::bigint AS input_tokens,
  COALESCE(SUM(raw_output_tokens + raw_reasoning_tokens), 0)::bigint AS output_tokens,
  COALESCE(SUM(weighted_tokens), 0)::bigint AS weighted_tokens,
  COALESCE(SUM(COALESCE(actual_cost_micro_usd, estimated_cost_micro_usd)), 0)::text AS cost_micro_usd,
  COALESCE(SUM(tool_call_count), 0)::bigint AS tool_calls`;

/** Label for a ledger row written before `workflow` was recorded. */
export const ADMIN_USAGE_UNKNOWN_WORKFLOW = 'UNKNOWN';

export const MS_PER_HOUR = 3_600_000;
export const MS_PER_DAY = 86_400_000;

/** The columns of `USAGE_SUMS_SQL`, with the codec that decodes each one. */
export const USAGE_SUMS_ROW = {
  requests: 'pg/int4@1',
  input_tokens: 'pg/int8@1',
  output_tokens: 'pg/int8@1',
  weighted_tokens: 'pg/int8@1',
  cost_micro_usd: 'pg/text@1',
  tool_calls: 'pg/int8@1',
} as const;

/** The credit-connector counters of a window or of one model line. */
export const USAGE_CREDIT_ROW = {
  credit_requests: 'pg/int4@1',
  free_requests: 'pg/int4@1',
  wallet_micro_usd: 'pg/text@1',
} as const;
