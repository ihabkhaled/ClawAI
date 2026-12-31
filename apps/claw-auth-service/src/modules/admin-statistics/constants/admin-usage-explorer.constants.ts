import { type SqlFragment } from '../types/sql-fragment.types';
import { sqlFragment } from '../utilities/sql-fragment.utility';
import { type ExplorerSumsRow } from '../types/admin-usage-explorer.types';

/** Rows per page when the caller sends no `limit`. */
export const EXPLORER_DEFAULT_LIMIT = 25;
export const EXPLORER_MAX_LIMIT = 100;

/** Most rows one export may return. Larger sets must narrow the filters. */
export const EXPLORER_EXPORT_MAX_ROWS = 5000;
export const EXPLORER_EXPORT_PAGE_SIZE = 500;

/** Longest search text accepted. */
export const EXPLORER_SEARCH_MAX_LENGTH = 100;

/** Longest provider / model / workflow filter value accepted. */
export const EXPLORER_FILTER_MAX_LENGTH = 200;

/** Rows in each per-user breakdown table, and the cap of each filter option list. */
export const EXPLORER_BREAKDOWN_LIMIT = 50;
export const EXPLORER_FILTER_OPTIONS_LIMIT = 100;

/** Heaviest requests shown on the per-user view. */
export const EXPLORER_HEAVIEST_LIMIT = 10;

/** `days` preset ceiling: matches the 90-day range cap. */
export const EXPLORER_MAX_DAYS = 90;

/** Default window for every explorer endpoint, in days. */
export const EXPLORER_DEFAULT_DAYS = 7;

/** Routing keys for the admin read audit trail (consumed by audit-service). */
export const ADMIN_USAGE_VIEWED_EVENT = 'admin.usage.viewed';
export const ADMIN_USAGE_EXPORTED_EVENT = 'admin.usage.exported';
export const ADMIN_USAGE_LISTED_EVENT = 'admin.usage.listed';

/** Escapes the three LIKE metacharacters so user text matches literally. */
export const LIKE_ESCAPE_PATTERN = /[\\%_]/g;

/** A sort value in a keyset cursor: a plain decimal, cast to numeric in SQL. */
export const CURSOR_NUMERIC_PATTERN = /^(?:-?\d+|-?\d+\.\d+)$/;

/**
 * Normalised provider key: `local-ollama` and `LOCAL_OLLAMA` group together.
 * Written once; every explorer query reads `k.provider_key` / `k.workflow_key`.
 */
export const EXPLORER_FROM_SQL = sqlFragment`
  weighted_usage_records w
  LEFT JOIN users u ON u.id = w.user_id
  CROSS JOIN LATERAL (
    SELECT UPPER(regexp_replace(w.provider, '[^A-Za-z0-9]+', '_', 'g')) AS provider_key,
           COALESCE(w.workflow, 'UNKNOWN') AS workflow_key
  ) k`;

const PRICED_SQL = sqlFragment`(w.actual_cost_micro_usd > 0)`;
const FALLBACK_SQL = sqlFragment`(w.actual_cost_micro_usd IS NULL AND w.estimated_cost_micro_usd > 0)`;
const UNMETERED_SQL = sqlFragment`(NOT ${PRICED_SQL} AND NOT ${FALLBACK_SQL} AND u.role::text = 'ADMIN')`;

/** Per-row cost kind, one expression every query agrees on. */
export const ROW_COST_KIND_SQL = sqlFragment`CASE
  WHEN ${PRICED_SQL} THEN 'PRICED'
  WHEN ${FALLBACK_SQL} THEN 'FALLBACK'
  WHEN ${UNMETERED_SQL} THEN 'UNMETERED'
  ELSE 'UNPRICED' END`;

/** Per-row billing kind. */
export const ROW_BILLING_KIND_SQL = sqlFragment`CASE
  WHEN w.is_payg THEN 'CREDIT'
  WHEN w.is_free_allowance THEN 'ALLOWANCE'
  WHEN u.role::text = 'ADMIN' THEN 'UNMETERED'
  ELSE 'PLAN' END`;

/** Cost of one row: the settled figure when there is one, else the estimate. */
export const ROW_COST_SQL = sqlFragment`COALESCE(w.actual_cost_micro_usd, w.estimated_cost_micro_usd)`;

/**
 * The whole prompt and the whole reply of one row. A metered call's only row is
 * its credit hold's, which stores disjoint slices, so "input" and "output" add
 * the slices back and agree with the quota meter. The slices stay readable on
 * their own (cached, cache write, reasoning) as parts of those two totals.
 */
export const ROW_INPUT_TOKENS_SQL = sqlFragment`(w.raw_input_tokens + w.raw_cached_tokens + w.raw_cache_write_tokens)`;
export const ROW_OUTPUT_TOKENS_SQL = sqlFragment`(w.raw_output_tokens + w.raw_reasoning_tokens)`;

/** The columns of a per-client split over `EXPLORER_FROM_SQL` or `OBS_FROM_SQL`. */
export const CLIENT_SPLIT_COLUMNS_SQL = sqlFragment`
  w.client_kind::text AS client_kind,
  COUNT(*)::int AS requests,
  COALESCE(SUM(${ROW_INPUT_TOKENS_SQL}), 0)::bigint AS input_tokens,
  COALESCE(SUM(${ROW_OUTPUT_TOKENS_SQL}), 0)::bigint AS output_tokens,
  COALESCE(SUM(w.weighted_tokens), 0)::bigint AS weighted_tokens,
  COALESCE(SUM(${ROW_COST_SQL}), 0)::text AS cost_micro_usd`;

/** Most client groups a split can return (four apps and rows with none). */
export const CLIENT_SPLIT_LIMIT = 10;

/** Aggregate columns every grouped explorer query returns. */
export const EXPLORER_SUMS_SQL = sqlFragment`
  COUNT(*)::int AS requests,
  COALESCE(SUM(${ROW_INPUT_TOKENS_SQL}), 0)::bigint AS input_tokens,
  COALESCE(SUM(${ROW_OUTPUT_TOKENS_SQL}), 0)::bigint AS output_tokens,
  COALESCE(SUM(w.raw_cached_tokens), 0)::bigint AS cached_tokens,
  COALESCE(SUM(w.raw_cache_write_tokens), 0)::bigint AS cache_write_tokens,
  COALESCE(SUM(w.raw_reasoning_tokens), 0)::bigint AS reasoning_tokens,
  COALESCE(SUM(w.weighted_tokens), 0)::bigint AS weighted_tokens,
  COALESCE(SUM(w.tool_call_count), 0)::bigint AS tool_calls,
  COALESCE(SUM(w.actual_cost_micro_usd), 0)::text AS actual_micro_usd,
  COALESCE(SUM(CASE WHEN w.actual_cost_micro_usd IS NULL THEN w.estimated_cost_micro_usd END), 0)::text AS estimated_micro_usd,
  COUNT(*) FILTER (WHERE ${PRICED_SQL})::int AS priced_requests,
  COUNT(*) FILTER (WHERE ${FALLBACK_SQL})::int AS fallback_requests,
  COUNT(*) FILTER (WHERE ${UNMETERED_SQL})::int AS unmetered_requests,
  COUNT(*) FILTER (WHERE NOT ${PRICED_SQL} AND NOT ${FALLBACK_SQL} AND NOT ${UNMETERED_SQL})::int AS unpriced_requests,
  COUNT(*) FILTER (WHERE w.is_payg)::int AS credit_requests,
  COUNT(*) FILTER (WHERE w.is_free_allowance)::int AS allowance_requests,
  COALESCE(SUM(w.credit_grant_micro_usd + w.credit_purchased_micro_usd), 0)::text AS credit_spend_micro_usd,
  MAX(w.created_at) AS last_seen_at`;

/** SQL pieces that differ per leaderboard dimension. Static fragments: no caller text is ever interpolated. */
export type ExplorerDimensionSql = {
  key: SqlFragment;
  groupBy: SqlFragment;
  extras: SqlFragment;
};

const NO_USER_COLUMNS = sqlFragment`NULL::text AS email, NULL::text AS username, NULL::text AS role`;

export const EXPLORER_DIMENSION_SQL: Readonly<Record<string, ExplorerDimensionSql>> = {
  provider: {
    key: sqlFragment`k.provider_key`,
    groupBy: sqlFragment`k.provider_key`,
    extras: sqlFragment`${NO_USER_COLUMNS}, MIN(w.provider) AS raw_provider, NULL::text AS model`,
  },
  model: {
    key: sqlFragment`k.provider_key || '/' || w.model`,
    groupBy: sqlFragment`k.provider_key, w.model`,
    extras: sqlFragment`${NO_USER_COLUMNS}, MIN(w.provider) AS raw_provider, w.model AS model`,
  },
  workflow: {
    key: sqlFragment`k.workflow_key`,
    groupBy: sqlFragment`k.workflow_key`,
    extras: sqlFragment`${NO_USER_COLUMNS}, NULL::text AS raw_provider, NULL::text AS model`,
  },
  user: {
    key: sqlFragment`w.user_id`,
    groupBy: sqlFragment`w.user_id`,
    extras: sqlFragment`MAX(u.email) AS email, MAX(u.username) AS username, MAX(u.role::text) AS role, NULL::text AS raw_provider, NULL::text AS model`,
  },
};

/** Sort expressions over a grouped query. All numeric so one keyset comparison fits every sort. */
export const EXPLORER_GROUP_SORT_SQL: Readonly<Record<string, SqlFragment>> = {
  requests: sqlFragment`COUNT(*)::numeric`,
  tokens: sqlFragment`COALESCE(SUM(${ROW_INPUT_TOKENS_SQL} + ${ROW_OUTPUT_TOKENS_SQL}), 0)::numeric`,
  cost: sqlFragment`COALESCE(SUM(${ROW_COST_SQL}), 0)::numeric`,
  lastSeen: sqlFragment`(EXTRACT(EPOCH FROM MAX(w.created_at)) * 1000)::numeric`,
};

/** Sort expressions over single ledger rows. */
export const EXPLORER_ROW_SORT_SQL: Readonly<Record<string, SqlFragment>> = {
  time: sqlFragment`(EXTRACT(EPOCH FROM w.created_at) * 1000)::numeric`,
  tokens: sqlFragment`(${ROW_INPUT_TOKENS_SQL} + ${ROW_OUTPUT_TOKENS_SQL})::numeric`,
  cost: sqlFragment`COALESCE(${ROW_COST_SQL}, 0)::numeric`,
};

/** An aggregate with no rows behind it. */
export const EMPTY_EXPLORER_SUMS_ROW: ExplorerSumsRow = {
  requests: 0,
  input_tokens: 0n,
  output_tokens: 0n,
  cached_tokens: 0n,
  cache_write_tokens: 0n,
  reasoning_tokens: 0n,
  weighted_tokens: 0n,
  tool_calls: 0n,
  actual_micro_usd: '0',
  estimated_micro_usd: '0',
  priced_requests: 0,
  fallback_requests: 0,
  unmetered_requests: 0,
  unpriced_requests: 0,
  credit_requests: 0,
  allowance_requests: 0,
  credit_spend_micro_usd: '0',
  last_seen_at: null,
};

/** A raw column that may be NULL. */
export const NULLABLE_TEXT_COLUMN = { codecId: 'pg/text@1', nullable: true } as const;
export const NULLABLE_TIME_COLUMN = { codecId: 'pg/timestamp-date@1', nullable: true } as const;

/** The columns of `CLIENT_SPLIT_COLUMNS_SQL`, with the codec that decodes each one. */
export const CLIENT_SPLIT_ROW = {
  client_kind: NULLABLE_TEXT_COLUMN,
  requests: 'pg/int4@1',
  input_tokens: 'pg/int8@1',
  output_tokens: 'pg/int8@1',
  weighted_tokens: 'pg/int8@1',
  cost_micro_usd: 'pg/text@1',
} as const;

/** The columns of `EXPLORER_SUMS_SQL`. */
export const EXPLORER_SUMS_ROW = {
  requests: 'pg/int4@1',
  input_tokens: 'pg/int8@1',
  output_tokens: 'pg/int8@1',
  cached_tokens: 'pg/int8@1',
  cache_write_tokens: 'pg/int8@1',
  reasoning_tokens: 'pg/int8@1',
  weighted_tokens: 'pg/int8@1',
  tool_calls: 'pg/int8@1',
  actual_micro_usd: 'pg/text@1',
  estimated_micro_usd: 'pg/text@1',
  priced_requests: 'pg/int4@1',
  fallback_requests: 'pg/int4@1',
  unmetered_requests: 'pg/int4@1',
  unpriced_requests: 'pg/int4@1',
  credit_requests: 'pg/int4@1',
  allowance_requests: 'pg/int4@1',
  credit_spend_micro_usd: 'pg/text@1',
  last_seen_at: NULLABLE_TIME_COLUMN,
} as const;

/** One leaderboard group: the sums, its key and the columns of its dimension. */
export const EXPLORER_GROUP_ROW = {
  ...EXPLORER_SUMS_ROW,
  group_key: 'pg/text@1',
  sort_val: 'pg/text@1',
  email: NULLABLE_TEXT_COLUMN,
  username: NULLABLE_TEXT_COLUMN,
  role: NULLABLE_TEXT_COLUMN,
  raw_provider: NULLABLE_TEXT_COLUMN,
  model: NULLABLE_TEXT_COLUMN,
} as const;

/** One single ledger row of the request list. */
export const EXPLORER_REQUEST_ROW = {
  id: 'pg/text@1',
  created_at: 'pg/timestamp-date@1',
  provider: 'pg/text@1',
  model: 'pg/text@1',
  workflow: NULLABLE_TEXT_COLUMN,
  state: 'pg/text@1',
  input_tokens: 'pg/int4@1',
  output_tokens: 'pg/int4@1',
  cached_tokens: 'pg/int4@1',
  cache_write_tokens: 'pg/int4@1',
  reasoning_tokens: 'pg/int4@1',
  weighted_tokens: 'pg/int4@1',
  tool_call_count: 'pg/int4@1',
  cost_micro_usd: 'pg/text@1',
  cost_kind: 'pg/text@1',
  billing: 'pg/text@1',
  sort_val: 'pg/text@1',
} as const;
