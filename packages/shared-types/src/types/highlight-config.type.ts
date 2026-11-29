import type { HighlightCategory } from '../enums/highlight-category.enum';
import type { HighlightCategoryPack } from '../enums/highlight-category-pack.enum';
import type { HighlightErrorCode } from '../enums/highlight-error-code.enum';
import type { HighlightYoutubeAvailability } from '../enums/highlight-youtube-availability.enum';
import type { Locale } from '../enums/locale.enum';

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
};

/**
 * `GET /highlights/config`. The only `/highlights` route that answers while the feature is off.
 *
 * Besides the HIGHLIGHTS_USE permission (held by every user, so it can never hide the feature) the
 * server checks the policy: `featureEnabled` false or `killSwitch` on blocks new work (probe,
 * estimates, create, resume, re-render, publish) with 403, while a user's own job reads, clip
 * downloads and deletes stay allowed; `plans[slug].enabled` false blocks creating jobs only. The
 * frontend shows the nav and the routes only with HIGHLIGHTS_USE and `featureAvailable`, and the
 * create form only with `planAllowed`.
 */
export type HighlightConfigResponse = {
  /** False when the feature is switched off or the kill switch is on. */
  featureAvailable: boolean;
  /** False when the caller's plan may not create a job. */
  planAllowed: boolean;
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
