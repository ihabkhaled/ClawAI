import type { HighlightErrorCode } from '../enums/highlight-error-code.enum';
import type { HighlightFailureSide } from '../enums/highlight-failure-side.enum';
import type { FeatureDenialReason } from '../feature-access/feature-denial-reason.enum';
import type { HighlightJobStatus } from '../enums/highlight-job-status.enum';
import type { HighlightStage } from '../enums/highlight-stage.enum';
import type { HighlightYoutubeAppRequirement } from '../enums/highlight-youtube-app-requirement.enum';
import type { HighlightYoutubeAppState } from '../enums/highlight-youtube-app-state.enum';
import type { HighlightSourceFetchTestStatus } from '../enums/highlight-source-fetch-test-status.enum';
import type { HighlightLimitsView } from './highlight-config.type';
import type {
  HighlightPolicyAddedSettings,
  HighlightPolicyBounds,
  HighlightPolicyConfig,
} from './highlight-policy.type';

// REST contract of `/api/v1/highlights/admin` (permission ADMIN_HIGHLIGHTS_MANAGE).

/** `GET /highlights/admin/overview` */
export type HighlightAdminOverview = {
  featureEnabled: boolean;
  killSwitch: boolean;
  policyVersion: number;
  activeJobs: number;
  queuedJobs: number;
  jobsLast24Hours: number;
  failedLast24Hours: number;
  diskUsedBytes: number;
  diskBudgetBytes: number;
  /** Null when the free space could not be measured. */
  freeDiskBytes: number | null;
  youtubeInsertsToday: number;
  youtubeDailyInsertCap: number;
  providerCostTodayMicroUsd: number;
  /** The part of it spent on Free jobs, which has its own daily cap. */
  freeProviderCostTodayMicroUsd?: number;
};

/** A named failure reason with the model it came from, for administrators only (ADR-305). */
export type HighlightAdminFailureReasonView = {
  stage: HighlightStage;
  code: HighlightErrorCode;
  side: HighlightFailureSide;
  /** The pick's provider and model; null for a reason that is not a model's. */
  provider: string | null;
  model: string | null;
  count: number;
};

/** A job as an administrator sees it. No source URL, title or transcript. */
export type HighlightAdminJobView = {
  id: string;
  userId: string;
  status: HighlightJobStatus;
  currentStage: HighlightStage | null;
  progressPercent: number;
  platform: string;
  durationMs: number;
  chargedMicroUsd: number;
  failureCode: HighlightErrorCode | null;
  /** Per-pick reasons of a failed job (ADR-305); empty for an older job or one that did not fail. */
  failureReasons: HighlightAdminFailureReasonView[];
  createdAt: string;
  finishedAt: string | null;
};

/** `GET /highlights/admin/jobs?cursor&limit`; `POST /highlights/admin/jobs/:id/stop`. */
export type HighlightAdminJobListResponse = {
  items: HighlightAdminJobView[];
  nextCursor: string | null;
};

/** `GET /highlights/admin/policy` */
export type HighlightAdminPolicyView = {
  version: number;
  config: HighlightPolicyConfig;
  /** The ranges a new version is validated against. */
  bounds: HighlightPolicyBounds;
  /** What applies to an optional setting the version does not carry. */
  defaults?: Required<HighlightPolicyAddedSettings>;
  note: string | null;
  createdBy: string | null;
  createdAt: string;
};

/** `PUT /highlights/admin/policy`: writes a new version. */
export type HighlightAdminPolicyUpdateRequest = {
  /** The version the editor started from. A stale value is a 409. */
  baseVersion: number;
  config: HighlightPolicyConfig;
  note?: string;
};

/** `POST /highlights/admin/policy/rollback` */
export type HighlightAdminPolicyRollbackRequest = {
  version: number;
};

/** `GET /highlights/admin/youtube-app`. The client secret is never returned. */
export type HighlightAdminYoutubeAppView = {
  clientId: string | null;
  hasClientSecret: boolean;
  redirectUri: string | null;
  enabled: boolean;
  updatedAt: string | null;
  /** True when a usable client id and secret are stored. */
  configured?: boolean;
  state?: HighlightYoutubeAppState;
  /** What is still missing before the app is usable. */
  missing?: HighlightYoutubeAppRequirement[];
  /** The policy's `uploadsEnabled`; null when the policy cannot be read. */
  uploadsEnabledByPolicy?: boolean | null;
};

/** The source qualities an administrator may choose for the paid YouTube fetch (ADR-302). */
export type HighlightSourceFetchQuality = 360 | 480 | 720 | 1080;

/** `GET /highlights/admin/source-fetch`. The API token is never returned. */
export type HighlightAdminSourceFetchView = {
  enabled: boolean;
  hasToken: boolean;
  /** False when ENCRYPTION_KEY is missing: no token can be stored or opened. */
  encryptionReady: boolean;
  quality: HighlightSourceFetchQuality;
  maxAttemptsPerJob: number;
  maxCallsPerDay: number;
  requestTimeoutSeconds: number;
  /** Paid calls made today (UTC): video facts and download links together. */
  callsToday: number;
  /** The policy's `maxSourceHeight`: the quality in force is never above it. */
  maxSourceHeight: number | null;
  updatedAt: string | null;
};

/** `PUT /highlights/admin/source-fetch`. Audited without the token. */
export type HighlightAdminSourceFetchUpdateRequest = {
  enabled: boolean;
  /** Write-only. Absent keeps the stored token; an empty string is refused. */
  apiToken?: string;
  /** True removes the stored token (and `apiToken` must be absent). */
  clearToken?: boolean;
  quality: HighlightSourceFetchQuality;
  maxAttemptsPerJob: number;
  maxCallsPerDay: number;
  requestTimeoutSeconds: number;
};

/** `POST /highlights/admin/source-fetch/test`. Fixed fields only, never the service's raw answer. */
export type HighlightAdminSourceFetchTestResult = {
  status: HighlightSourceFetchTestStatus;
  plan: string | null;
  /** Credit left this month on the service account, in US dollars; null when it is not stated. */
  creditLeftUsd: number | null;
};

/**
 * `PUT /highlights/admin/youtube-app`. The change is audited without the secret.
 */
export type HighlightAdminYoutubeAppUpdateRequest = {
  clientId: string;
  /**
   * Write-only. Absent keeps the stored secret, but only when `clientId` equals the stored one: a
   * changed `clientId` without a new secret is refused (the old secret would break every refresh).
   */
  clientSecret?: string;
  /**
   * Optional. The server accepts only `https://<CLAW_HOSTNAME>/highlights/youtube/callback` (and
   * returns it read-only in the view, to copy into Google), so an administrator cannot point users'
   * consent and authorization codes at another host.
   */
  redirectUri?: string;
  enabled: boolean;
};

/**
 * `GET /highlights/admin/users/:userId/usage`: one user's use of Highlight Studio. No title, URL or
 * transcript. `planKnown` false means the account service could not be asked: the plan fields are
 * null, never a default plan.
 */
export type HighlightAdminUserUsage = {
  userId: string;
  planKnown: boolean;
  planSlug: string | null;
  accessAllowed: boolean | null;
  reason: FeatureDenialReason | null;
  /** The plan's limits under the active policy, with the jobs counted this month. */
  limits: HighlightLimitsView | null;
  jobsUsedThisMonth: number;
  jobsLast24Hours: number;
  activeJobs: number;
  storedClipBytes: number;
  /** Null when the counter cannot be read. */
  probesToday: number | null;
  probesPerDay: number;
  /** What the platform paid providers for this user's jobs this UTC month (known costs). */
  platformCostThisMonthMicroUsd: number;
  recentJobs: HighlightAdminJobView[];
};
