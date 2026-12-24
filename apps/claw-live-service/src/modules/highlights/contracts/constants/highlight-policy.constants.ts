import { HIGHLIGHT_CLIP_COUNT_CEILING } from './highlight-limits.constants';

/** The literal held by the one active HighlightPolicyVersion row (emulated partial unique). */
export const HIGHLIGHT_POLICY_ACTIVE_KEY = 'active';
/** The only plan whose price may be zero: the platform pays, and its limits cap it. */
/** Used while a policy version carries no `platformFreeDailyBudgetMicroUsd`: 5 USD (owner 2026-11-30). */
export const HIGHLIGHT_DEFAULT_FREE_DAILY_BUDGET_MICRO_USD = 5_000_000;
/** Used while a policy version carries no `probesPerUserPerDay`. */
export const HIGHLIGHT_DEFAULT_PROBES_PER_USER_PER_DAY = 60;

/** Used while a policy version carries no `partialUploadRetentionHours`. */
export const HIGHLIGHT_DEFAULT_PARTIAL_UPLOAD_RETENTION_HOURS = 24;
/** Used while a policy version carries no `uploadsPerDayFloor`. */
export const HIGHLIGHT_DEFAULT_UPLOADS_PER_DAY_FLOOR = 5;
/** Used while a policy version carries no `youtubeMaxAccountsPerUser`. */
export const HIGHLIGHT_DEFAULT_YOUTUBE_MAX_ACCOUNTS = 5;
/** Used while a policy version carries no `youtubeOpenPublicationsPerUser`. */
export const HIGHLIGHT_DEFAULT_OPEN_PUBLICATIONS_PER_USER = 100;
/** Used while a policy version carries no `youtubeScheduleMaxGapMinutes` (owner: at most one hour, ADR-313). */
// invariant(unit): the seeded default of the optional youtubeScheduleMaxGapMinutes policy setting (registry-editable); absent means this.
export const HIGHLIGHT_DEFAULT_SCHEDULE_MAX_GAP_MINUTES = 60;
/** Used while a policy version carries no `youtubeScheduleMinLeadMinutes`. */
// invariant(unit): the seeded default of the optional youtubeScheduleMinLeadMinutes policy setting (registry-editable); absent means this.
export const HIGHLIGHT_DEFAULT_SCHEDULE_MIN_LEAD_MINUTES = 15;
/** Used while a policy version carries no `youtubeScheduleLateLeadMinutes`. */
// invariant(unit): the seeded default of the optional youtubeScheduleLateLeadMinutes policy setting (registry-editable); absent means this.
export const HIGHLIGHT_DEFAULT_SCHEDULE_LATE_LEAD_MINUTES = 5;
/** Used while a policy version carries no `youtubeScheduleMaxDaysAhead`. */
// invariant(unit): the seeded default of the optional youtubeScheduleMaxDaysAhead policy setting (registry-editable); absent means this.
export const HIGHLIGHT_DEFAULT_SCHEDULE_MAX_DAYS_AHEAD = 30;
/** Used while a policy version carries no `tiktokScheduleMaxGapMinutes` (ADR-314). */
// invariant(unit): the seeded default of the optional tiktokScheduleMaxGapMinutes policy setting (registry-editable); absent means this.
export const HIGHLIGHT_DEFAULT_TIKTOK_MAX_GAP_MINUTES = 60;
/** Used while a policy version carries no `tiktokDefaultGapMinutes` (ADR-314). */
// invariant(unit): the seeded default of the optional tiktokDefaultGapMinutes policy setting (registry-editable); absent means this.
export const HIGHLIGHT_DEFAULT_TIKTOK_GAP_MINUTES = 30;
/** Used while a policy version carries no `tiktokScheduleMaxHoldHours` (ADR-314). */
// invariant(unit): the seeded default of the optional tiktokScheduleMaxHoldHours policy setting (registry-editable); absent means this.
export const HIGHLIGHT_DEFAULT_TIKTOK_MAX_HOLD_HOURS = 96;
/** Used while a policy version carries no `tiktokScheduleLateGraceMinutes` (ADR-314). */
// invariant(unit): the seeded default of the optional tiktokScheduleLateGraceMinutes policy setting (registry-editable); absent means this.
export const HIGHLIGHT_DEFAULT_TIKTOK_LATE_GRACE_MINUTES = 5;
/** Used while a policy version carries no `tiktokDailyPostsPerAccount` (ADR-314). */
// invariant(unit): the seeded default of the optional tiktokDailyPostsPerAccount policy setting (registry-editable); absent means this.
export const HIGHLIGHT_DEFAULT_TIKTOK_DAILY_POSTS = 15;
/** Used while a policy version carries no `tiktokMaxAccountsPerUser` (ADR-314). */
// invariant(unit): the seeded default of the optional tiktokMaxAccountsPerUser policy setting (registry-editable); absent means this.
export const HIGHLIGHT_DEFAULT_TIKTOK_MAX_ACCOUNTS = 3;
/** Used while a policy version carries no `tiktokMaxPendingPostsPerUser` (ADR-314). */
// invariant(unit): the seeded default of the optional tiktokMaxPendingPostsPerUser policy setting (registry-editable); absent means this.
export const HIGHLIGHT_DEFAULT_TIKTOK_PENDING_POSTS = 60;
/** Used while a policy version carries no `tiktokMaxHeldBytes` (ADR-314). */
// invariant(unit): the seeded default of the optional tiktokMaxHeldBytes policy setting (registry-editable); absent means this.
export const HIGHLIGHT_DEFAULT_TIKTOK_HELD_BYTES = 20 * 1024 ** 3;
/** Used while a policy version carries no `tiktokPullUrlMinutes` (ADR-314). */
// invariant(unit): the seeded default of the optional tiktokPullUrlMinutes policy setting (registry-editable); absent means this.
export const HIGHLIGHT_DEFAULT_TIKTOK_PULL_URL_MINUTES = 120;
/** Used while a policy version carries no `tiktokMaxPostAttempts` (ADR-314). */
// invariant(unit): the seeded default of the optional tiktokMaxPostAttempts policy setting (registry-editable); absent means this.
export const HIGHLIGHT_DEFAULT_TIKTOK_POST_ATTEMPTS = 3;
/** Used while a policy version carries no `tiktokProcessingTimeoutHours` (ADR-314). */
// invariant(unit): the seeded default of the optional tiktokProcessingTimeoutHours policy setting (registry-editable); absent means this.
export const HIGHLIGHT_DEFAULT_TIKTOK_PROCESSING_HOURS = 6;
/** Used while a policy version carries no `tiktokRetryDelayMinutes` (ADR-314). */
// invariant(unit): the seeded default of the optional tiktokRetryDelayMinutes policy setting (registry-editable); absent means this.
export const HIGHLIGHT_DEFAULT_TIKTOK_RETRY_MINUTES = 5;
/** The searches RESEARCH itself may make: up to 8 queries (`HIGHLIGHT_RESEARCH_MAX_QUERIES`, a spec keeps them equal). */
// invariant(math): the most queries RESEARCH plans (4, 6 or 8 by video length); the identify call makes no search.
export const HIGHLIGHT_RESEARCH_SEARCHES_PER_JOB = 8;
/**
 * Used while a policy version carries no `maxSearchesPerJob`: RESEARCH's 8 queries plus one search for each
 * clip a job can hold (50), so per-clip research is never starved of searches (2026-12-13; it was 40, which
 * 30 clips plus 8 queries already filled to within 2). An administrator may still set it lower, 1 to 100.
 */
// invariant(unit): the seeded default of the optional maxSearchesPerJob policy setting (registry-editable); absent means this. 8 + 50 clips.
export const HIGHLIGHT_DEFAULT_SEARCHES_PER_JOB =
  HIGHLIGHT_RESEARCH_SEARCHES_PER_JOB + HIGHLIGHT_CLIP_COUNT_CEILING;
/** Used while a policy version carries no `candidatesPerClip` (ADR-237 amendment 2026-12-13: it was 3). */
export const HIGHLIGHT_DEFAULT_CANDIDATES_PER_CLIP = 5;
/** Used while a policy version carries no `maxCandidates` (ADR-237 amendment 2026-12-13: it was 60). */
// invariant(unit): the seeded default of the optional maxCandidates policy setting (registry-editable); absent means this.
export const HIGHLIGHT_DEFAULT_MAX_CANDIDATES = 150;
/** Used while a policy version carries no `unpaidDailyLimitMicroUsd` (ADR-250: 1 USD; ADR-305 made it a policy setting). */
// invariant(unit): the seeded default of the optional unpaidDailyLimitMicroUsd policy setting (registry-editable); absent means this.
export const HIGHLIGHT_DEFAULT_UNPAID_DAILY_LIMIT_MICRO_USD = 1_000_000;

/** Used while a policy version carries no `providerWordMinMatchPercent` (ADR-247). */
// invariant(unit): the seeded default of the optional providerWordMinMatchPercent policy setting (registry-editable); absent means this.
export const HIGHLIGHT_DEFAULT_PROVIDER_WORD_MIN_MATCH_PERCENT = 80;

export const HIGHLIGHT_FREE_PLAN_SLUG = 'free';
/** Staff plan slug; the policy must have a row for it. */
export const HIGHLIGHT_ADMIN_PLAN_SLUG = 'admin';
/** The YouTube-link platform: its sources are never uploaded to YouTube. */
export const HIGHLIGHT_YOUTUBE_SOURCE_PLATFORM = 'YOUTUBE';
/**
 * The version of the rights text a user certifies. It is a code constant tied to the text: change
 * both together, in all 13 languages.
 */
export const HIGHLIGHT_RIGHTS_VERSION = 'highlight-rights-v1';
/**
 * Hours the results of a finished job can be downloaded before they are wiped (owner 2026-12-01,
 * ADR-249; 4 since the owner raised it from 2 on 2026-12-02). Used while a policy version carries no
 * `resultRetentionHours`.
 */
export const HIGHLIGHT_DEFAULT_RESULT_RETENTION_HOURS = 4;
export const HIGHLIGHT_MS_PER_HOUR = 3_600_000;
export const HIGHLIGHT_HOURS_PER_DAY = 24;

/**
 * The platform an uploaded video's job and token carry (`platform` is not nullable). It is never
 * shown (the views say `UPLOAD`), never denied and never a source for a download tool: every reader
 * checks `sourceKind` first (ADR-254).
 */
export const HIGHLIGHT_UPLOAD_PLATFORM_PLACEHOLDER = 'DISCORD';
/** What the job views and lists call the platform of an uploaded video. */
export const HIGHLIGHT_UPLOAD_PLATFORM_LABEL = 'UPLOAD';
/** The address of an uploaded file's job: `upload:<id>`. Not a link, never fetched. */
export const HIGHLIGHT_UPLOAD_ADDRESS_PREFIX = 'upload:';
/** Used while a policy version carries no `maxUploadBytes`: 4 GiB (never above `maxSourceBytes`). */
export const HIGHLIGHT_DEFAULT_MAX_UPLOAD_BYTES = 4 * 1024 ** 3;
/**
 * Used while a policy version carries no `maxOpenUploadBytesPerUser`: 4 GiB of one user's open or
 * queued uploads (two files of the largest size ClamAV can scan).
 */
export const HIGHLIGHT_DEFAULT_MAX_OPEN_UPLOAD_BYTES_PER_USER = 4 * 1024 ** 3;
/**
 * Used while a policy version carries no `freeUploadSharePercent`: Free uploads are accepted only
 * while all open uploads together stay within half of `diskBudgetBytes`; the rest is for priced plans.
 */
export const HIGHLIGHT_DEFAULT_FREE_UPLOAD_SHARE_PERCENT = 50;
/**
 * The largest file ClamAV can scan: 2,147,483,645 bytes (measured on the pinned image: a stream of exactly that
 * size is scanned, one byte more is `Heuristics.Limits.Exceeded.MaxFileSize FOUND`; libclamav takes 2 off the
 * 2,147,483,647 that `infra/clamav/clamd.conf` sets for StreamMaxLength, MaxFileSize and MaxScanSize). An upload
 * above it could not be checked, and a file is never accepted unscanned (ADR-259), so the upload cap never
 * exceeds it. `tools/__tests__/highlight-clamav-config.test.mjs` keeps the two numbers in step.
 */
export const HIGHLIGHT_CLAMD_MAX_STREAM_BYTES = 2_147_483_645;
