/**
 * Most non-blank lines one `POST /memories-portable/import` may carry. Each line is a
 * memory create (entitlement lookup, sensitivity classifier, advisory-lock transaction,
 * audit row, event), so the count, not only the byte size, bounds the work. 1,000 is
 * well past a hand-made file and fits a typical plan's memory limit; a longer export is
 * imported in several files. A request over it is refused whole with 400.
 */
export const MEMORY_IMPORT_MAX_LINES = 1_000;

/**
 * Longest `ndjson` text. Kept under the service's 4 MiB JSON body limit
 * (`MEMORY_SERVICE_BODY_LIMIT`) so the DTO refuses, with a field name, what the transport
 * would still carry (rule 11 item 8).
 */
export const MEMORY_IMPORT_NDJSON_MAX_CHARS = 4_000_000;

/** Longest `type` text read before it is matched against the importable memory types. */
export const MEMORY_IMPORT_TYPE_MAX_CHARS = 32;

/** Plan refusals that repeat for every remaining line: the import stops at the first one. */
export const MEMORY_IMPORT_STOP_CODES: readonly string[] = [
  'PLAN_MEMORY_ITEM_LIMIT_EXCEEDED',
  'PLAN_FEATURE_DISABLED',
];

/**
 * How long one import request keeps creating rows. The rows are created one after the other
 * (each is an entitlement lookup, a classifier run, an advisory-lock transaction and an audit
 * row), and the edge proxy gives up on a route that sets no read timeout after 60 s; a
 * request that outlived it was answered 504 while the server kept inserting, and the retry
 * made every row twice. Past this budget the import stops, answers with what it did, and
 * reports the rest as skipped `time_budget`; resending the same file continues it, because a
 * row whose content already exists is skipped as `duplicate`. 30 s leaves room for the one
 * row in flight and for the response.
 */
export const MEMORY_IMPORT_TIME_BUDGET_MS = 30_000;

/**
 * What this service's export writes as the text of a row whose stored content was masked as
 * a secret (sensitivity REDACTED). It is a placeholder, not a memory: import skips it.
 */
export const MEMORY_EXPORT_REDACTED_MARKER = '[REDACTED]';

/** `errors[].reason` values for a row that was not imported. */
export const MemoryImportReason = {
  INVALID_JSON: 'invalid_json',
  INVALID_ROW: 'invalid_row',
  MISSING_CONTENT: 'missing_content',
  CONTENT_TOO_LONG: 'content_too_long',
  INVALID_TYPE: 'invalid_type',
  CREATE_FAILED: 'create_failed',
  /** The row is the export's redaction marker, not a memory. */
  REDACTED: 'redacted',
  /** The user already has a memory with exactly this content. */
  DUPLICATE: 'duplicate',
  /** Left unprocessed after a plan refusal stopped the import (one reason, no parsing). */
  NOT_ATTEMPTED_PLAN_LIMIT: 'not_attempted_plan_limit',
  /** Left unprocessed because the time budget ran out; also the `stoppedReason`. */
  TIME_BUDGET: 'time_budget',
} as const;
