import type { HighlightPolicyBounds } from '@claw/shared-types';

import {
  HIGHLIGHT_CANDIDATES_PER_CLIP_CEILING,
  HIGHLIGHT_CLIP_COUNT_CEILING,
  HIGHLIGHT_CLIP_MAX_MS_CEILING,
  HIGHLIGHT_CLIP_MIN_MS_FLOOR,
  HIGHLIGHT_JUDGES_MIN,
  HIGHLIGHT_MAX_CANDIDATES_CEILING,
  HIGHLIGHT_PICKS_MAX,
  HIGHLIGHT_PICKS_MIN,
  HIGHLIGHT_SOURCE_SECONDS_CEILING,
  HIGHLIGHT_VISION_PICKS_MIN,
} from '../../contracts/constants/highlight-limits.constants';
import {
  HIGHLIGHT_ACTIVE_JOBS_CEILING,
  HIGHLIGHT_APPROVED_MAX_CEILING_MICRO_USD,
  HIGHLIGHT_CLIP_RETENTION_DAYS_CEILING,
  HIGHLIGHT_CONCURRENT_JOBS_CEILING,
  HIGHLIGHT_DISK_BYTES_CEILING,
  HIGHLIGHT_FFMPEG_THREADS_CEILING,
  HIGHLIGHT_FIXED_HOLD_CEILING_MICRO_USD,
  HIGHLIGHT_JOB_RETENTION_DAYS_CEILING,
  HIGHLIGHT_JOB_RUN_HOURS_CEILING,
  HIGHLIGHT_JOBS_PER_DAY_CEILING,
  HIGHLIGHT_JOBS_PER_MONTH_CEILING,
  HIGHLIGHT_KEPT_UPLOAD_HOURS_CEILING,
  HIGHLIGHT_OPEN_PUBLICATIONS_CEILING,
  HIGHLIGHT_OUTPUT_HEIGHTS,
  HIGHLIGHT_PARTIAL_UPLOAD_HOURS_CEILING,
  HIGHLIGHT_PLATFORM_BUDGET_CEILING_MICRO_USD,
  HIGHLIGHT_POLICY_BLOCK_MINUTES,
  HIGHLIGHT_PROBES_PER_DAY_CEILING,
  HIGHLIGHT_RESULT_RETENTION_HOURS_CEILING,
  HIGHLIGHT_SCHEDULE_DAYS_AHEAD_CEILING,
  HIGHLIGHT_SCHEDULE_GAP_MINUTES_CEILING,
  HIGHLIGHT_SCHEDULE_LEAD_MINUTES_CEILING,
  HIGHLIGHT_SEARCHES_PER_JOB_CEILING,
  HIGHLIGHT_SOURCE_BYTES_CEILING,
  HIGHLIGHT_SOURCE_HEIGHT_CEILING,
  HIGHLIGHT_SOURCE_HEIGHT_FLOOR,
  HIGHLIGHT_SOURCE_RETENTION_HOURS_CEILING,
  HIGHLIGHT_UPLOADS_PER_DAY_FLOOR_CEILING,
  HIGHLIGHT_USER_UPLOAD_CAP_CEILING,
  HIGHLIGHT_WORKER_SLOTS_CEILING,
  HIGHLIGHT_YOUTUBE_ACCOUNTS_CEILING,
  HIGHLIGHT_YOUTUBE_INSERT_CAP_CEILING,
} from './highlight-policy-schema.constants';

const between = (min: number, max: number): { min: number; max: number } => ({ min, max });
const clipMs = between(HIGHLIGHT_CLIP_MIN_MS_FLOOR, HIGHLIGHT_CLIP_MAX_MS_CEILING);
const approval = between(0, HIGHLIGHT_APPROVED_MAX_CEILING_MICRO_USD);

/**
 * Every number's range, in one table: the schema is built from it and the admin policy view sends
 * it to the editor, so the two cannot disagree. Rules over more than one field are in
 * `highlight-policy-rules.utility.ts`.
 */
export const HIGHLIGHT_POLICY_BOUNDS: Required<HighlightPolicyBounds> = {
  // Optional settings: a version without one uses the server default.
  added: {
    platformFreeDailyBudgetMicroUsd: between(0, HIGHLIGHT_PLATFORM_BUDGET_CEILING_MICRO_USD),
    probesPerUserPerDay: between(1, HIGHLIGHT_PROBES_PER_DAY_CEILING),
    resultRetentionHours: between(1, HIGHLIGHT_RESULT_RETENTION_HOURS_CEILING),
    maxUploadBytes: between(1, HIGHLIGHT_SOURCE_BYTES_CEILING),
    maxOpenUploadBytesPerUser: between(1, HIGHLIGHT_DISK_BYTES_CEILING),
    freeMaxOpenUploadBytesPerUser: between(1, HIGHLIGHT_DISK_BYTES_CEILING),
    freeUploadSharePercent: between(1, 100),
    failedUploadRetentionHours: between(0, HIGHLIGHT_KEPT_UPLOAD_HOURS_CEILING),
    // At least an hour (the idle window it replaces), at most three days of held space.
    partialUploadRetentionHours: between(1, HIGHLIGHT_PARTIAL_UPLOAD_HOURS_CEILING),
    // Abuse guards: each has a floor of one and a ceiling, so none can be switched off.
    uploadsPerDayFloor: between(1, HIGHLIGHT_UPLOADS_PER_DAY_FLOOR_CEILING),
    youtubeMaxAccountsPerUser: between(1, HIGHLIGHT_YOUTUBE_ACCOUNTS_CEILING),
    youtubeOpenPublicationsPerUser: between(1, HIGHLIGHT_OPEN_PUBLICATIONS_CEILING),
    maxSearchesPerJob: between(1, HIGHLIGHT_SEARCHES_PER_JOB_CEILING),
    // The shortlist (ADR-237 amendment 2026-12-13): at least one candidate a clip, never more than a stored result holds.
    candidatesPerClip: between(1, HIGHLIGHT_CANDIDATES_PER_CLIP_CEILING),
    maxCandidates: between(1, HIGHLIGHT_MAX_CANDIDATES_CEILING),
    // What the platform absorbs of one user's unpaid calls a day (ADR-305): zero sends every call of the user to the platform path.
    unpaidDailyLimitMicroUsd: between(0, HIGHLIGHT_PLATFORM_BUDGET_CEILING_MICRO_USD),
    // Spaced publishing (ADR-313). The lead has a floor: YouTube publishes a past time at once.
    youtubeScheduleMaxGapMinutes: between(1, HIGHLIGHT_SCHEDULE_GAP_MINUTES_CEILING),
    youtubeScheduleMinLeadMinutes: between(2, HIGHLIGHT_SCHEDULE_LEAD_MINUTES_CEILING),
    youtubeScheduleLateLeadMinutes: between(1, HIGHLIGHT_SCHEDULE_LEAD_MINUTES_CEILING),
    youtubeScheduleMaxDaysAhead: between(1, HIGHLIGHT_SCHEDULE_DAYS_AHEAD_CEILING),
    // TikTok posting (ADR-314). The gap ceiling and the daily cap are the owner's and TikTok's own.
    tiktokScheduleMaxGapMinutes: between(1, HIGHLIGHT_SCHEDULE_GAP_MINUTES_CEILING),
    tiktokDefaultGapMinutes: between(1, HIGHLIGHT_SCHEDULE_GAP_MINUTES_CEILING),
    tiktokScheduleMaxHoldHours: between(1, 168),
    tiktokScheduleLateGraceMinutes: between(1, 60),
    tiktokDailyPostsPerAccount: between(1, 15),
    tiktokMaxAccountsPerUser: between(1, HIGHLIGHT_YOUTUBE_ACCOUNTS_CEILING),
    tiktokMaxPendingPostsPerUser: between(1, HIGHLIGHT_OPEN_PUBLICATIONS_CEILING),
    tiktokMaxHeldBytes: between(1, HIGHLIGHT_DISK_BYTES_CEILING),
    tiktokPullUrlMinutes: between(60, 360),
    tiktokMaxPostAttempts: between(1, 10),
    tiktokProcessingTimeoutHours: between(1, 48),
    tiktokRetryDelayMinutes: between(1, 60),
    // Under half, a drifted match would be trusted and a cut could fall inside a word.
    providerWordMinMatchPercent: between(50, 100),
  },
  global: {
    minClipMs: clipMs,
    maxClipMs: clipMs,
    defaultClipMinMs: clipMs,
    defaultClipMaxMs: clipMs,
    defaultApprovedMaxMicroUsd: approval,
    maxApprovedMaxMicroUsd: approval,
    platformDailyBudgetMicroUsd: between(0, HIGHLIGHT_PLATFORM_BUDGET_CEILING_MICRO_USD),
    minPickedModels: between(HIGHLIGHT_PICKS_MIN, HIGHLIGHT_PICKS_MAX),
    maxPickedModels: between(HIGHLIGHT_PICKS_MIN, HIGHLIGHT_PICKS_MAX),
    minVisionModels: between(HIGHLIGHT_VISION_PICKS_MIN, HIGHLIGHT_PICKS_MAX),
    minJudgeModels: between(HIGHLIGHT_JUDGES_MIN, HIGHLIGHT_PICKS_MAX),
    maxActiveJobs: between(1, HIGHLIGHT_ACTIVE_JOBS_CEILING),
    workerSlots: between(1, HIGHLIGHT_WORKER_SLOTS_CEILING),
    ffmpegThreads: between(1, HIGHLIGHT_FFMPEG_THREADS_CEILING),
    maxSourceHeight: between(HIGHLIGHT_SOURCE_HEIGHT_FLOOR, HIGHLIGHT_SOURCE_HEIGHT_CEILING),
    maxSourceBytes: between(1, HIGHLIGHT_SOURCE_BYTES_CEILING),
    diskBudgetBytes: between(1, HIGHLIGHT_DISK_BYTES_CEILING),
    minFreeDiskBytes: between(0, HIGHLIGHT_DISK_BYTES_CEILING),
    sourceRetentionHours: between(1, HIGHLIGHT_SOURCE_RETENTION_HOURS_CEILING),
    clipRetentionDays: between(1, HIGHLIGHT_CLIP_RETENTION_DAYS_CEILING),
    jobRetentionDays: between(1, HIGHLIGHT_JOB_RETENTION_DAYS_CEILING),
    jobMaxRunHours: between(1, HIGHLIGHT_JOB_RUN_HOURS_CEILING),
    youtubeDailyInsertCap: between(0, HIGHLIGHT_YOUTUBE_INSERT_CAP_CEILING),
    userDailyUploadCap: between(0, HIGHLIGHT_USER_UPLOAD_CAP_CEILING),
  },
  plan: {
    jobsPerMonth: between(0, HIGHLIGHT_JOBS_PER_MONTH_CEILING),
    jobsPerDay: between(0, HIGHLIGHT_JOBS_PER_DAY_CEILING),
    concurrentJobs: between(0, HIGHLIGHT_CONCURRENT_JOBS_CEILING),
    maxSourceSeconds: between(1, HIGHLIGHT_SOURCE_SECONDS_CEILING),
    maxClips: between(1, HIGHLIGHT_CLIP_COUNT_CEILING),
    maxOutputHeight: {
      min: Math.min(...HIGHLIGHT_OUTPUT_HEIGHTS),
      max: Math.max(...HIGHLIGHT_OUTPUT_HEIGHTS),
      allowed: [...HIGHLIGHT_OUTPUT_HEIGHTS],
    },
    // One analysis block is one hold, and no hold passes the ceiling.
    priceMicroUsdPerSourceMinute: between(
      0,
      Math.floor(HIGHLIGHT_FIXED_HOLD_CEILING_MICRO_USD / HIGHLIGHT_POLICY_BLOCK_MINUTES),
    ),
    priceMicroUsdPerRendition: between(0, HIGHLIGHT_FIXED_HOLD_CEILING_MICRO_USD),
    maxStoredBytes: between(0, HIGHLIGHT_DISK_BYTES_CEILING),
  },
};
