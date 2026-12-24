import type { HighlightPolicyAddedNumberKey } from '@claw/shared-types';

import {
  HighlightPolicyChain,
  HighlightPolicyFieldKind,
  HighlightPolicySwitch,
} from '@/enums/highlight.enum';
import type { ModelPickerGroup } from '@/types/component.types';
import type {
  HighlightPolicyField,
  HighlightPolicyGlobalNumberKey,
  HighlightPolicyOrderRule,
  HighlightPolicyPlanNumberKey,
} from '@/types/highlight-admin.types';
import type { PlatformModelCatalog } from '@/types/platform-model.types';

export const HIGHLIGHT_BYTES_PER_MIB = 1_048_576;
export const HIGHLIGHT_BYTES_PER_GIB = 1_073_741_824;

/** The models each platform chain may offer: the chat picker's list, narrowed by what the chain sends. */
export const HIGHLIGHT_CHAIN_OFFERED: Readonly<
  Record<HighlightPolicyChain, (catalog: PlatformModelCatalog) => ModelPickerGroup[]>
> = {
  [HighlightPolicyChain.VISION]: (catalog) => catalog.vision,
  [HighlightPolicyChain.TEXT]: (catalog) => catalog.text,
  [HighlightPolicyChain.SPEECH]: (catalog) => catalog.speech,
  [HighlightPolicyChain.SPEECH_CLIP]: (catalog) => catalog.speech,
};

export const HIGHLIGHT_CHAIN_HINT_KEYS: Readonly<Record<HighlightPolicyChain, string>> = {
  [HighlightPolicyChain.VISION]: 'platformModels.visionHint',
  [HighlightPolicyChain.TEXT]: 'platformModels.textHint',
  [HighlightPolicyChain.SPEECH]: 'platformModels.speechHint',
  [HighlightPolicyChain.SPEECH_CLIP]: 'platformModels.speechClipHint',
};

/** An optional chain may be emptied: it is then absent and the walk is the service's own. */
export const HIGHLIGHT_OPTIONAL_CHAINS: ReadonlySet<HighlightPolicyChain> = new Set([
  HighlightPolicyChain.SPEECH,
  HighlightPolicyChain.SPEECH_CLIP,
]);

export const HIGHLIGHT_DEFAULT_PLAN_PATH = 'defaultPlan';
export const HIGHLIGHT_PLANS_PATH = 'plans';
export const HIGHLIGHT_DENIED_PLATFORMS_PATH = 'deniedPlatforms';

export const HIGHLIGHT_POLICY_SWITCH_KEYS: Readonly<Record<HighlightPolicySwitch, string>> = {
  [HighlightPolicySwitch.FEATURE_ENABLED]: 'highlights.admin.featureEnabled',
  [HighlightPolicySwitch.KILL_SWITCH]: 'highlights.admin.killSwitch',
  [HighlightPolicySwitch.UPLOADS_ENABLED]: 'highlights.admin.uploadsEnabled',
  [HighlightPolicySwitch.WORD_TIMING]: 'highlights.admin.wordTimingEnabled',
  [HighlightPolicySwitch.FILE_SOURCE]: 'highlights.admin.fileSourceEnabled',
  [HighlightPolicySwitch.YOUTUBE_DOWNLOAD_SCOPE]: 'highlights.admin.youtubeDownloadScopeEnabled',
  [HighlightPolicySwitch.YOUTUBE_DOWNLOAD]: 'highlights.admin.youtubeDownloadEnabled',
};

/** What a switch means while the stored policy has no key for it. Only the experiment is off. */
export const HIGHLIGHT_POLICY_SWITCH_DEFAULTS: Readonly<Record<HighlightPolicySwitch, boolean>> = {
  [HighlightPolicySwitch.FEATURE_ENABLED]: true,
  [HighlightPolicySwitch.KILL_SWITCH]: true,
  [HighlightPolicySwitch.UPLOADS_ENABLED]: true,
  [HighlightPolicySwitch.WORD_TIMING]: true,
  [HighlightPolicySwitch.FILE_SOURCE]: true,
  [HighlightPolicySwitch.YOUTUBE_DOWNLOAD_SCOPE]: false,
  [HighlightPolicySwitch.YOUTUBE_DOWNLOAD]: true,
};

/** A short explanation under a switch that needs one. */
export const HIGHLIGHT_POLICY_SWITCH_HINTS: Readonly<
  Partial<Record<HighlightPolicySwitch, string>>
> = {
  [HighlightPolicySwitch.YOUTUBE_DOWNLOAD_SCOPE]: 'highlights.admin.youtubeDownloadScopeHint',
  [HighlightPolicySwitch.YOUTUBE_DOWNLOAD]: 'highlights.admin.youtubeDownloadEnabledHint',
};

const { INTEGER, OPTIONAL_INTEGER, MONEY, MEBIBYTES, GIBIBYTES } = HighlightPolicyFieldKind;

/** Optional settings: sent only when typed (an older server rejects the keys). */
export const HIGHLIGHT_POLICY_ADDED_FIELDS: ReadonlyArray<
  HighlightPolicyField<HighlightPolicyAddedNumberKey>
> = [
  {
    key: 'platformFreeDailyBudgetMicroUsd',
    labelKey: 'featureAccess.highlightAdmin.freeDailyBudget',
    kind: MONEY,
  },
  {
    key: 'probesPerUserPerDay',
    labelKey: 'featureAccess.highlightAdmin.probesPerDay',
    kind: INTEGER,
  },
  {
    key: 'resultRetentionHours',
    labelKey: 'highlights.admin.resultRetentionHours',
    kind: INTEGER,
  },
  { key: 'maxUploadBytes', labelKey: 'highlights.admin.maxUploadGib', kind: GIBIBYTES },
  {
    key: 'maxOpenUploadBytesPerUser',
    labelKey: 'highlights.admin.maxOpenUploadMibPerUser',
    kind: MEBIBYTES,
  },
  {
    key: 'freeMaxOpenUploadBytesPerUser',
    labelKey: 'highlights.admin.freeMaxOpenUploadMibPerUser',
    kind: MEBIBYTES,
  },
  {
    key: 'freeUploadSharePercent',
    labelKey: 'highlights.admin.freeUploadSharePercent',
    kind: INTEGER,
  },
  {
    key: 'failedUploadRetentionHours',
    labelKey: 'highlights.admin.failedUploadRetentionHours',
    kind: INTEGER,
  },
  {
    key: 'partialUploadRetentionHours',
    labelKey: 'highlights.admin.partialUploadRetentionHours',
    kind: INTEGER,
  },
  { key: 'uploadsPerDayFloor', labelKey: 'highlights.admin.uploadsPerDayFloor', kind: INTEGER },
  {
    key: 'youtubeMaxAccountsPerUser',
    labelKey: 'highlights.admin.youtubeMaxAccountsPerUser',
    kind: INTEGER,
  },
  {
    key: 'youtubeOpenPublicationsPerUser',
    labelKey: 'highlights.admin.youtubeOpenPublicationsPerUser',
    kind: INTEGER,
  },
  // Spaced publishing (ADR-313). The server holds the bounds.
  {
    key: 'youtubeScheduleMaxGapMinutes',
    labelKey: 'highlights.admin.youtubeScheduleMaxGapMinutes',
    kind: INTEGER,
  },
  {
    key: 'youtubeScheduleMinLeadMinutes',
    labelKey: 'highlights.admin.youtubeScheduleMinLeadMinutes',
    kind: INTEGER,
  },
  {
    key: 'youtubeScheduleLateLeadMinutes',
    labelKey: 'highlights.admin.youtubeScheduleLateLeadMinutes',
    kind: INTEGER,
  },
  {
    key: 'youtubeScheduleMaxDaysAhead',
    labelKey: 'highlights.admin.youtubeScheduleMaxDaysAhead',
    kind: INTEGER,
  },
  // TikTok posting (ADR-314). The server holds the bounds.
  {
    key: 'tiktokScheduleMaxGapMinutes',
    labelKey: 'highlights.admin.tiktokScheduleMaxGapMinutes',
    kind: INTEGER,
  },
  {
    key: 'tiktokDefaultGapMinutes',
    labelKey: 'highlights.admin.tiktokDefaultGapMinutes',
    kind: INTEGER,
  },
  {
    key: 'tiktokScheduleMaxHoldHours',
    labelKey: 'highlights.admin.tiktokScheduleMaxHoldHours',
    kind: INTEGER,
  },
  {
    key: 'tiktokScheduleLateGraceMinutes',
    labelKey: 'highlights.admin.tiktokScheduleLateGraceMinutes',
    kind: INTEGER,
  },
  {
    key: 'tiktokDailyPostsPerAccount',
    labelKey: 'highlights.admin.tiktokDailyPostsPerAccount',
    kind: INTEGER,
  },
  {
    key: 'tiktokMaxAccountsPerUser',
    labelKey: 'highlights.admin.tiktokMaxAccountsPerUser',
    kind: INTEGER,
  },
  {
    key: 'tiktokMaxPendingPostsPerUser',
    labelKey: 'highlights.admin.tiktokMaxPendingPostsPerUser',
    kind: INTEGER,
  },
  {
    key: 'tiktokMaxHeldBytes',
    labelKey: 'highlights.admin.tiktokMaxHeldBytes',
    kind: GIBIBYTES,
  },
  {
    key: 'tiktokPullUrlMinutes',
    labelKey: 'highlights.admin.tiktokPullUrlMinutes',
    kind: INTEGER,
  },
  {
    key: 'tiktokMaxPostAttempts',
    labelKey: 'highlights.admin.tiktokMaxPostAttempts',
    kind: INTEGER,
  },
  {
    key: 'tiktokProcessingTimeoutHours',
    labelKey: 'highlights.admin.tiktokProcessingTimeoutHours',
    kind: INTEGER,
  },
  {
    key: 'tiktokRetryDelayMinutes',
    labelKey: 'highlights.admin.tiktokRetryDelayMinutes',
    kind: INTEGER,
  },
  // Share of spoken words that must be found before a speech vendor's word times are trusted (ADR-247).
  {
    key: 'providerWordMinMatchPercent',
    labelKey: 'highlights.admin.providerWordMinMatchPercent',
    kind: INTEGER,
  },
  { key: 'maxSearchesPerJob', labelKey: 'highlights.admin.maxSearchesPerJob', kind: INTEGER },
  // The shortlist the judges read (ADR-237, 2026-12-13): candidates per clip asked for, and the most a job keeps.
  { key: 'candidatesPerClip', labelKey: 'highlights.admin.candidatesPerClip', kind: INTEGER },
  { key: 'maxCandidates', labelKey: 'highlights.admin.maxCandidates', kind: INTEGER },
  // What one user's unpaid model calls may cost per UTC day before the platform's own path serves them (ADR-305).
  {
    key: 'unpaidDailyLimitMicroUsd',
    labelKey: 'highlights.admin.unpaidDailyLimitMicroUsd',
    kind: MONEY,
  },
];

/**
 * What a policy version without `maxUploadBytes` allows, and the hard ceiling the server holds it
 * to (ADR-272: a file above the scanner's limit is scanned in windows, up to 20 GiB).
 */
export const HIGHLIGHT_DEFAULT_MAX_UPLOAD_BYTES = 4 * 1024 ** 3;
export const HIGHLIGHT_UPLOAD_HARD_MAX_BYTES = 20 * 1024 ** 3;

/** What a policy version without `resultRetentionHours` gives (live-service's default). */
export const HIGHLIGHT_DEFAULT_RESULT_RETENTION_HOURS = 4;
export const HIGHLIGHT_HOURS_PER_DAY = 24;

export const HIGHLIGHT_POLICY_PLAN_FIELDS: ReadonlyArray<
  HighlightPolicyField<HighlightPolicyPlanNumberKey>
> = [
  { key: 'jobsPerMonth', labelKey: 'highlights.admin.jobsPerMonth', kind: OPTIONAL_INTEGER },
  { key: 'jobsPerDay', labelKey: 'highlights.admin.jobsPerDay', kind: INTEGER },
  { key: 'concurrentJobs', labelKey: 'highlights.admin.concurrentJobs', kind: INTEGER },
  { key: 'maxSourceSeconds', labelKey: 'highlights.admin.maxSourceSeconds', kind: INTEGER },
  { key: 'maxClips', labelKey: 'highlights.admin.maxClips', kind: INTEGER },
  { key: 'maxOutputHeight', labelKey: 'highlights.admin.maxOutputHeight', kind: INTEGER },
  {
    key: 'priceMicroUsdPerSourceMinute',
    labelKey: 'highlights.admin.pricePerMinute',
    kind: MONEY,
  },
  { key: 'priceMicroUsdPerRendition', labelKey: 'highlights.admin.pricePerRendition', kind: MONEY },
  { key: 'maxStoredBytes', labelKey: 'highlights.admin.maxStoredMib', kind: MEBIBYTES },
];

export const HIGHLIGHT_POLICY_GLOBAL_FIELDS: ReadonlyArray<
  HighlightPolicyField<HighlightPolicyGlobalNumberKey>
> = [
  { key: 'minClipMs', labelKey: 'highlights.admin.minClipMs', kind: INTEGER },
  { key: 'maxClipMs', labelKey: 'highlights.admin.maxClipMs', kind: INTEGER },
  { key: 'defaultClipMinMs', labelKey: 'highlights.admin.defaultClipMinMs', kind: INTEGER },
  { key: 'defaultClipMaxMs', labelKey: 'highlights.admin.defaultClipMaxMs', kind: INTEGER },
  {
    key: 'defaultApprovedMaxMicroUsd',
    labelKey: 'highlights.admin.defaultApprovedMax',
    kind: MONEY,
  },
  { key: 'maxApprovedMaxMicroUsd', labelKey: 'highlights.admin.maxApprovedMax', kind: MONEY },
  {
    key: 'platformDailyBudgetMicroUsd',
    labelKey: 'highlights.admin.platformDailyBudget',
    kind: MONEY,
  },
  { key: 'minPickedModels', labelKey: 'highlights.admin.minPickedModels', kind: INTEGER },
  { key: 'maxPickedModels', labelKey: 'highlights.admin.maxPickedModels', kind: INTEGER },
  { key: 'minVisionModels', labelKey: 'highlights.admin.minVisionModels', kind: INTEGER },
  { key: 'minJudgeModels', labelKey: 'highlights.admin.minJudgeModels', kind: INTEGER },
  { key: 'maxActiveJobs', labelKey: 'highlights.admin.maxActiveJobs', kind: INTEGER },
  { key: 'workerSlots', labelKey: 'highlights.admin.workerSlots', kind: INTEGER },
  { key: 'ffmpegThreads', labelKey: 'highlights.admin.ffmpegThreads', kind: INTEGER },
  { key: 'maxSourceHeight', labelKey: 'highlights.admin.maxSourceHeight', kind: INTEGER },
  { key: 'maxSourceBytes', labelKey: 'highlights.admin.maxSourceMib', kind: MEBIBYTES },
  { key: 'diskBudgetBytes', labelKey: 'highlights.admin.diskBudgetMib', kind: MEBIBYTES },
  { key: 'minFreeDiskBytes', labelKey: 'highlights.admin.minFreeDiskMib', kind: MEBIBYTES },
  { key: 'sourceRetentionHours', labelKey: 'highlights.admin.sourceRetentionHours', kind: INTEGER },
  { key: 'jobRetentionDays', labelKey: 'highlights.admin.jobRetentionDays', kind: INTEGER },
  { key: 'jobMaxRunHours', labelKey: 'highlights.admin.jobMaxRunHours', kind: INTEGER },
  {
    key: 'youtubeDailyInsertCap',
    labelKey: 'highlights.admin.youtubeDailyInsertCap',
    kind: INTEGER,
  },
  { key: 'userDailyUploadCap', labelKey: 'highlights.admin.userDailyUploadCap', kind: INTEGER },
];

/** The only plan whose price may be zero (live-service refuses any other). */
export const HIGHLIGHT_FREE_PLAN_SLUG = 'free';

/** The server's rules over two fields; the problem is shown on `field`. */
export const HIGHLIGHT_POLICY_ORDER_RULES: ReadonlyArray<HighlightPolicyOrderRule> = [
  { field: 'defaultClipMinMs', other: 'minClipMs', mustBeAtLeast: true },
  { field: 'defaultClipMaxMs', other: 'defaultClipMinMs', mustBeAtLeast: true },
  { field: 'defaultClipMaxMs', other: 'maxClipMs', mustBeAtLeast: false },
  { field: 'defaultApprovedMaxMicroUsd', other: 'maxApprovedMaxMicroUsd', mustBeAtLeast: false },
  { field: 'maxPickedModels', other: 'minPickedModels', mustBeAtLeast: true },
  { field: 'minVisionModels', other: 'minPickedModels', mustBeAtLeast: false },
  { field: 'minJudgeModels', other: 'minPickedModels', mustBeAtLeast: false },
];

/** Rows per page of the admin job list. The server caps a page at 50, so 50 is the top on purpose. */
export const HIGHLIGHT_ADMIN_JOB_PAGE_SIZES: readonly number[] = [10, 20, 50];
export const HIGHLIGHT_ADMIN_JOB_DEFAULT_PAGE_SIZE = 20;
