import type { HighlightCategory } from '../enums/highlight-category.enum';
import type { HighlightCategoryPack } from '../enums/highlight-category-pack.enum';
import type { HighlightErrorCode } from '../enums/highlight-error-code.enum';
import type { HighlightYoutubeAvailability } from '../enums/highlight-youtube-availability.enum';
import type { Locale } from '../enums/locale.enum';
import type { FeatureDenialReason } from '../feature-access/feature-denial-reason.enum';

export type HighlightCategoryPackView = {
  pack: HighlightCategoryPack;
  categories: HighlightCategory[];
};

/** The limits of the caller's plan under the active policy. */
export type HighlightLimitsView = {
  maxSourceSeconds: number;
  maxClips: number;
  maxOutputHeight: number;
  concurrentJobs: number;
  jobsPerDay: number;
  jobsPerMonth: number | null;
  jobsUsedThisMonth: number;
  minClipMs: number;
  maxClipMs: number;
  defaultClipMinMs: number;
  defaultClipMaxMs: number;
  minModels: number;
  maxModels: number;
  minVisionModels: number;
  userNoteMaxChars: number;
  /** The largest video file an upload may be, in bytes. Absent from an older server. */
  maxUploadBytes?: number;
  /** False when an administrator switched video-file uploads off. Absent reads as on. */
  fileSourceEnabled?: boolean;
  /** The largest smaller side of a source video, in pixels (policy). Absent from an older server. */
  maxSourceHeight?: number;
  /** The most pixels one frame of a source video may have. Absent from an older server. */
  maxSourcePixels?: number;
};

/**
 * `GET /highlights/config`. The only `/highlights` route that answers while the feature is off.
 *
 * It answers a caller who is denied too. New work (probe, estimates, create, resume, rights, YouTube
 * connect, publish, retry and visibility) needs the feature-access rule: the platform switches on,
 * and for a non-administrator both the role permission and the plan state ENABLED. A user's own job
 * reads, clip downloads, deletes, upload cancels and channel disconnects stay allowed.
 * `plans[slug].enabled` false (retired, kept so older servers read the policy) can only refuse
 * creating a job. The frontend decides what to show from `accessAllowed` and `reason`, and shows the
 * create form only with `planAllowed`.
 */
export type HighlightConfigResponse = {
  /** False when the feature is switched off or the kill switch is on. */
  featureAvailable: boolean;
  /** False when the caller's plan may not create a job. */
  planAllowed: boolean;
  /** The feature-access decision. Optional: an older server sends none. */
  accessAllowed?: boolean;
  /** Why access is refused; null when allowed or when it could not be checked. */
  reason?: FeatureDenialReason | null;
  refusal: HighlightErrorCode | null;
  policyVersion: number;
  limits: HighlightLimitsView;
  categoryPacks: HighlightCategoryPackView[];
  languages: Locale[];
  rightsVersion: string;
  youtubeUpload: HighlightYoutubeAvailability;
  defaultApprovedMaxMicroUsd: number;
  maxApprovedMaxMicroUsd: number;
};
