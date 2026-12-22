// Bounds of the admin-editable policy. The ceilings shared with other packages live in
// contracts/constants/highlight-limits.constants.ts; these are the ones only the validator needs.

/** A plan slug is a lower-case word. It must start with a letter, so `__proto__` is refused. */
export const HIGHLIGHT_PLAN_SLUG_PATTERN = /^[a-z][a-z0-9_-]{0,63}$/u;
export const HIGHLIGHT_POLICY_MAX_PLANS = 50;
export const HIGHLIGHT_OUTPUT_HEIGHTS = [720, 1080] as const;

/** No job may be approved for more than 100 USD (lead decision). */
export const HIGHLIGHT_APPROVED_MAX_CEILING_MICRO_USD = 100_000_000;
/** One fixed-price hold is at most 100 USD: one rendition, or one 10-minute analysis block. */
export const HIGHLIGHT_FIXED_HOLD_CEILING_MICRO_USD = 100_000_000;
export const HIGHLIGHT_PLATFORM_BUDGET_CEILING_MICRO_USD = 1_000_000_000_000;

export const HIGHLIGHT_PROBES_PER_DAY_CEILING = 10_000;
export const HIGHLIGHT_JOBS_PER_MONTH_CEILING = 100_000;
export const HIGHLIGHT_JOBS_PER_DAY_CEILING = 1000;
export const HIGHLIGHT_CONCURRENT_JOBS_CEILING = 20;
export const HIGHLIGHT_ACTIVE_JOBS_CEILING = 50;
export const HIGHLIGHT_WORKER_SLOTS_CEILING = 16;
export const HIGHLIGHT_FFMPEG_THREADS_CEILING = 64;
export const HIGHLIGHT_SOURCE_HEIGHT_FLOOR = 144;
export const HIGHLIGHT_SOURCE_HEIGHT_CEILING = 1080;
export const HIGHLIGHT_SOURCE_BYTES_CEILING = 20 * 1024 ** 3;
export const HIGHLIGHT_DISK_BYTES_CEILING = 10 * 1024 ** 4;
export const HIGHLIGHT_SOURCE_RETENTION_HOURS_CEILING = 72;
export const HIGHLIGHT_CLIP_RETENTION_DAYS_CEILING = 30;
/** A week, which is what clips were kept for before the 2-hour rule (ADR-249). */
export const HIGHLIGHT_RESULT_RETENTION_HOURS_CEILING = 168;
export const HIGHLIGHT_JOB_RETENTION_DAYS_CEILING = 365;
export const HIGHLIGHT_JOB_RUN_HOURS_CEILING = 48;
export const HIGHLIGHT_YOUTUBE_INSERT_CAP_CEILING = 10_000;
export const HIGHLIGHT_USER_UPLOAD_CAP_CEILING = 1000;
export const HIGHLIGHT_KEPT_UPLOAD_HOURS_CEILING = 72;
export const HIGHLIGHT_PARTIAL_UPLOAD_HOURS_CEILING = 72;
export const HIGHLIGHT_UPLOADS_PER_DAY_FLOOR_CEILING = 100;
export const HIGHLIGHT_YOUTUBE_ACCOUNTS_CEILING = 20;
export const HIGHLIGHT_OPEN_PUBLICATIONS_CEILING = 500;
/** The owner's rule: never more than one hour between two scheduled publications (ADR-313). */
// invariant(unit): one hour in minutes, the owner's hard rule; the setting may only be lowered.
export const HIGHLIGHT_SCHEDULE_GAP_MINUTES_CEILING = 60;
// invariant(unit): one day in minutes, the widest lead the schedule settings accept.
export const HIGHLIGHT_SCHEDULE_LEAD_MINUTES_CEILING = 1440;
// invariant(unit): half a year in days, the range end of youtubeScheduleMaxDaysAhead.
export const HIGHLIGHT_SCHEDULE_DAYS_AHEAD_CEILING = 180;
export const HIGHLIGHT_SEARCHES_PER_JOB_CEILING = 100;

export const HIGHLIGHT_CONNECTOR_PATTERN = /^[A-Za-z0-9_-]{1,64}$/u;
export const HIGHLIGHT_MODEL_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/u;

/** How long one replica trusts its cached active policy; the kill switch lands within this. */
export const HIGHLIGHT_POLICY_CACHE_MS = 5000;
/** Immutable versions a replica keeps (jobs pin the version they were created under). */
export const HIGHLIGHT_POLICY_VERSION_CACHE_MAX = 100;
/** Serializes admin publishes and rollbacks. */
export const HIGHLIGHT_POLICY_LOCK_KEY = 'highlight:policy';
/** Minutes in one fixed-price analysis block, for the hold ceiling. */
export const HIGHLIGHT_POLICY_BLOCK_MINUTES = 10;
export const HIGHLIGHT_POLICY_ERROR_LIMIT = 20;
