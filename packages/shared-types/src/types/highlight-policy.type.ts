import type { HighlightModelApiStyle } from '../enums/highlight-model-api-style.enum';

/**
 * Limits and price of one plan. Money is integer micro-USD. A zero price is valid
 * only for the `free` plan, whose limits the policy enforces.
 */
export type HighlightPlanPolicy = {
  /** False refuses job creation for the plan (fail closed). */
  enabled: boolean;
  /** Jobs per calendar month (UTC); null = no monthly limit. */
  jobsPerMonth: number | null;
  jobsPerDay: number;
  /** Jobs of one user that may be non-terminal at once. */
  concurrentJobs: number;
  maxSourceSeconds: number;
  maxClips: number;
  /** Short side of the largest output: 720 or 1080. */
  maxOutputHeight: number;
  priceMicroUsdPerSourceMinute: number;
  priceMicroUsdPerRendition: number;
  /** Bytes of unexpired clips one user may hold. */
  maxStoredBytes: number;
};

/** A model the platform pays for. A chain is walked in order. */
export type HighlightPlatformModelRef = {
  connector: string;
  model: string;
  style: HighlightModelApiStyle;
};

export type HighlightPlatformModelChains = {
  /** Observes sampled frames. */
  vision: HighlightPlatformModelRef[];
  /** Text work the platform pays for (research brief, category classification). */
  text: HighlightPlatformModelRef[];
  /**
   * Models that hear the whole video's audio (TRANSCRIBE), tried first by file-service. Optional,
   * never seeded: absent means the speech walk is file-service's own ranking, as before. Like the
   * added numbers, an older live-service refuses a version that carries it.
   */
  speech?: HighlightPlatformModelRef[];
  /** Models that re-hear a chosen clip for its captions. Optional and never seeded, like `speech`. */
  speechClip?: HighlightPlatformModelRef[];
};

/**
 * `HighlightPolicyVersion.config`. Every change is a new immutable version. A job
 * pins the version it was created under; the kill switch and retention use the
 * active one.
 */
export type HighlightPolicyConfig = {
  featureEnabled: boolean;
  killSwitch: boolean;
  /** YouTube uploads. Off until a Google OAuth app is configured. */
  uploadsEnabled: boolean;
  /** Registry platform names whose links are refused. */
  deniedPlatforms: string[];
  plans: Record<string, HighlightPlanPolicy>;
  /** Used by a plan slug with no row. Disabled in the seed. */
  defaultPlan: HighlightPlanPolicy;

  minClipMs: number;
  maxClipMs: number;
  defaultClipMinMs: number;
  defaultClipMaxMs: number;

  defaultApprovedMaxMicroUsd: number;
  maxApprovedMaxMicroUsd: number;
  /** Stop for platform-paid provider cost per UTC day. */
  platformDailyBudgetMicroUsd: number;

  minPickedModels: number;
  maxPickedModels: number;
  minVisionModels: number;
  /** Judge models that must succeed for a job to be judged. */
  minJudgeModels: number;

  /** Jobs the whole platform runs at once. */
  maxActiveJobs: number;
  /** Jobs one worker replica runs at once. */
  workerSlots: number;
  ffmpegThreads: number;
  maxSourceHeight: number;
  maxSourceBytes: number;
  diskBudgetBytes: number;
  minFreeDiskBytes: number;
  sourceRetentionHours: number;
  /**
   * No longer sets how long results are kept: `resultRetentionHours` does (ADR-249). It stays so
   * older policy versions validate and a rollback works; it only dates a finished job that was
   * stored with no expiry time of its own.
   */
  clipRetentionDays: number;
  jobRetentionDays: number;
  jobMaxRunHours: number;

  youtubeDailyInsertCap: number;
  userDailyUploadCap: number;

  platformModelChains: HighlightPlatformModelChains;
};

/** One policy number's range; `allowed` when only some values in it exist. */
export type HighlightNumberBound = { min: number; max: number; allowed?: number[] };

/** The policy's own numbers (a plan's are in HighlightPlanNumberKey). */
export type HighlightPolicyNumberKey = {
  [Key in keyof HighlightPolicyConfig]: HighlightPolicyConfig[Key] extends number ? Key : never;
}[keyof HighlightPolicyConfig];

export type HighlightPlanNumberKey = Exclude<keyof HighlightPlanPolicy, 'enabled'>;

/**
 * Policy numbers added after version 1, kept apart from HighlightPolicyConfig on purpose. Absent
 * means the server's default (see `bounds` and `defaults` of the admin view). The policy schema is
 * strict, so an older live-service refuses a version that carries one: nothing writes them on its
 * own, and an administrator sets them only once a rollback past this release is no longer wanted.
 */
export type HighlightPolicyAddedSettings = {
  /** Stop for what the platform pays on Free jobs per UTC day. Default 5 USD. */
  platformFreeDailyBudgetMicroUsd?: number;
  /** Source checks one user may make per UTC day. Default 60. */
  probesPerUserPerDay?: number;
  /**
   * Hours the results of a finished job (clips, thumbnails, captions, titles, descriptions, tags
   * and everything derived for them) can be downloaded before they are wiped for good. Default 4
   * (ADR-249). A job keeps the value of the policy version it was started under.
   */
  resultRetentionHours?: number;
  /**
   * The largest video file one upload may be, in bytes (ADR-254). Default 4 GiB; never more than
   * `maxSourceBytes`, which the worker enforces again.
   */
  maxUploadBytes?: number;
  /**
   * The bytes one user's uploads that are open or waiting to be checked may reserve together.
   * Default 4 GiB.
   */
  maxOpenUploadBytesPerUser?: number;
  /** The same for a Free account. Default one largest file; never above the cap of every user. */
  freeMaxOpenUploadBytesPerUser?: number;
  /** Share of `diskBudgetBytes` all open uploads may reach before Free is refused. Default 50. */
  freeUploadSharePercent?: number;
  /** Hours the uploaded file of an unsuccessful job is kept for a retry. Default 24; 0 keeps none. */
  failedUploadRetentionHours?: number;
  /**
   * Hours an unfinished upload that holds at least one part waits for the rest after its last part.
   * Default 24. An empty upload and a checked file keep their own shorter windows.
   */
  partialUploadRetentionHours?: number;
  /** Uploads a user may always start in a UTC day, whatever the plan's jobs. Default 5. */
  uploadsPerDayFloor?: number;
  /** YouTube channels one user may have connected. Default 5. */
  youtubeMaxAccountsPerUser?: number;
  /** YouTube uploads one user may have waiting or running. Default 100. */
  youtubeOpenPublicationsPerUser?: number;
  /** Web searches the research stage of one job may make. Default 40. */
  maxSearchesPerJob?: number;
  /**
   * Candidates CANDIDATES shortlists for each clip the user asked for (ADR-237, 2026-12-13). Default 5
   * (it was 3). The shortlist is `max(clips, min(clips x this, maxCandidates))`; JUDGE reads it 8 at a
   * time, so it sets the number of judge calls the estimate prices.
   */
  candidatesPerClip?: number;
  /** The most candidates one job shortlists, whatever the clip count. Default 150 (it was 60). */
  maxCandidates?: number;
  /**
   * What one user's unpaid model calls (replies the user was not charged for) may cost the platform in one UTC day,
   * in micro-USD, all jobs together (ADR-250, ADR-305). Default 1,000,000 (1 USD). Reaching it never fails a job:
   * further calls of that user go through the platform's own path and the reason is recorded. Admin plans never reach it.
   */
  unpaidDailyLimitMicroUsd?: number;
  /**
   * The most minutes between two consecutive scheduled publications of one request (ADR-313).
   * Default 60, and never above 60.
   */
  youtubeScheduleMaxGapMinutes?: number;
  /** How far ahead the earliest scheduled time of a request must be, in minutes. Default 15. */
  youtubeScheduleMinLeadMinutes?: number;
  /**
   * An upload that starts when its publish time is nearer than this many minutes (or passed) is
   * moved later. Default 5; never more than the lead above.
   */
  youtubeScheduleLateLeadMinutes?: number;
  /** How many days ahead a schedule may start. Default 30. */
  youtubeScheduleMaxDaysAhead?: number;
  /**
   * TikTok posting (ADR-314). The most minutes between two consecutive posts of one account, and
   * from now (or the last waiting post) to the first. Default 60, and never above 60.
   */
  tiktokScheduleMaxGapMinutes?: number;
  /** The gap the post form starts with. Default 30. */
  tiktokDefaultGapMinutes?: number;
  /** The longest ClawAI holds a clip waiting to be posted, in hours. Default 96. */
  tiktokScheduleMaxHoldHours?: number;
  /** A post later than this many minutes is a backlog: the whole queue moves later. Default 5. */
  tiktokScheduleLateGraceMinutes?: number;
  /** Posts per TikTok account in any 24 hours. Default 15, TikTok's own cap. */
  tiktokDailyPostsPerAccount?: number;
  /** TikTok accounts one user may have connected. Default 3. */
  tiktokMaxAccountsPerUser?: number;
  /** TikTok posts one user may have waiting or running. Default 60. */
  tiktokMaxPendingPostsPerUser?: number;
  /** Bytes of clip files held for one user's waiting TikTok posts. Default 20 GiB. */
  tiktokMaxHeldBytes?: number;
  /** How long the address TikTok downloads a clip from stays open, in minutes. Default 120. */
  tiktokPullUrlMinutes?: number;
  /** How many times one post is sent after a refusal or a failed download. Default 3. */
  tiktokMaxPostAttempts?: number;
  /** A post TikTok is still processing after this many hours is left as unknown. Default 6. */
  tiktokProcessingTimeoutHours?: number;
  /** Wait before a refused or failed post is tried again, in minutes. Default 5. */
  tiktokRetryDelayMinutes?: number;
  /**
   * Share of a piece's spoken words, in percent, that must be found in the speech vendor's word list
   * before its word times are trusted. Default 80.
   */
  providerWordMinMatchPercent?: number;
};

export type HighlightPolicyAddedNumberKey = keyof HighlightPolicyAddedSettings;

/** Switches added after version 1, with the same rollback rule as the added numbers. */
export type HighlightPolicyAddedSwitches = {
  /**
   * Time each full stop of an English transcript against its audio on the worker's own CPU, so clip
   * edges fall inside a sentence less often (ADR-247). Absent means on. No extra provider call.
   */
  wordTimingEnabled?: boolean;
  /**
   * Whether a user may start a job from a video file they upload (ADR-254). Absent means on. The
   * feature switch and the kill switch apply on top of it; links are not affected.
   */
  fileSourceEnabled?: boolean;
  /**
   * Ask for the experimental `youtube.download` permission, as an optional extra, when a user
   * connects a YouTube channel (ADR-237 note, 2026-12-02). Absent means OFF, and OFF is the only
   * state in which the sign-in request is exactly what it was before. Nothing in ClawAI uses the
   * permission yet. Like the other added keys, an older live-service refuses a version that
   * carries it.
   */
  youtubeDownloadScopeEnabled?: boolean;
  /**
   * Whether the video of a YouTube link may be downloaded, by a Highlight job and by chat's link
   * analysis (ADR-272). Absent means ON. Off refuses before any charge; titles, captions and
   * uploading TO YouTube are not affected.
   */
  youtubeDownloadEnabled?: boolean;
};

/** What a stored policy version may hold. */
export type HighlightPolicySettings = HighlightPolicyConfig &
  HighlightPolicyAddedSettings &
  HighlightPolicyAddedSwitches;

/** What the policy validator accepts, for the admin editor. Cross-field rules are not in it. */
export type HighlightPolicyBounds = {
  global: Record<HighlightPolicyNumberKey, HighlightNumberBound>;
  plan: Record<HighlightPlanNumberKey, HighlightNumberBound>;
  /** The ranges of the optional settings. An older server sends none. */
  added?: Record<HighlightPolicyAddedNumberKey, HighlightNumberBound>;
};
