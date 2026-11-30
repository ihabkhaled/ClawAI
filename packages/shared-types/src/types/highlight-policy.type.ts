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

/** What the policy validator accepts, for the admin editor. Cross-field rules are not in it. */
export type HighlightPolicyBounds = {
  global: Record<HighlightPolicyNumberKey, HighlightNumberBound>;
  plan: Record<HighlightPlanNumberKey, HighlightNumberBound>;
};
