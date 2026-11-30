import type { HighlightErrorCode } from '../enums/highlight-error-code.enum';
import type { HighlightJobStatus } from '../enums/highlight-job-status.enum';
import type { HighlightStage } from '../enums/highlight-stage.enum';
import type { HighlightPolicyBounds, HighlightPolicyConfig } from './highlight-policy.type';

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
   * The server accepts only `https://<CLAW_HOSTNAME>/highlights/youtube/callback` (and returns it
   * read-only in the view), so an administrator cannot point users' Google consent and
   * authorization codes at another host.
   */
  redirectUri: string;
  enabled: boolean;
};
