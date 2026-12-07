import {
  type HighlightConfigResponse,
  type HighlightErrorCode,
  type HighlightLimitsView,
  type HighlightPlanPolicy,
  type HighlightPolicySettings,
  HighlightYoutubeAvailability,
  Locale,
} from '@claw/shared-types';

import {
  HIGHLIGHT_CLIP_COUNT_CEILING,
  HIGHLIGHT_SOURCE_SECONDS_CEILING,
  HIGHLIGHT_USER_NOTE_MAX_CHARS,
} from '../../contracts/constants/highlight-limits.constants';
import { HIGHLIGHT_RIGHTS_VERSION } from '../../contracts/constants/highlight-policy.constants';
import { highlightUploadMaxBytes } from '../../contracts/utilities/highlight-upload-limit.utility';
import { HIGHLIGHT_MAX_PIXELS } from '../../media/constants/highlight-ffmpeg.constants';
import { HIGHLIGHT_NO_LIMITS } from '../constants/highlight-config.constants';
import { highlightMaxPicks } from './highlight-picks.utility';

export function toHighlightLimits(
  config: HighlightPolicySettings,
  plan: HighlightPlanPolicy,
  jobsUsedThisMonth: number,
  planSlug: string | null,
): HighlightLimitsView {
  return {
    maxSourceSeconds: Math.min(plan.maxSourceSeconds, HIGHLIGHT_SOURCE_SECONDS_CEILING),
    maxClips: Math.min(plan.maxClips, HIGHLIGHT_CLIP_COUNT_CEILING),
    maxOutputHeight: plan.maxOutputHeight,
    concurrentJobs: plan.concurrentJobs,
    jobsPerDay: plan.jobsPerDay,
    jobsPerMonth: plan.jobsPerMonth,
    jobsUsedThisMonth,
    minClipMs: config.minClipMs,
    maxClipMs: config.maxClipMs,
    defaultClipMinMs: config.defaultClipMinMs,
    defaultClipMaxMs: config.defaultClipMaxMs,
    minModels: config.minPickedModels,
    maxModels: highlightMaxPicks(config, planSlug),
    minVisionModels: config.minVisionModels,
    userNoteMaxChars: HIGHLIGHT_USER_NOTE_MAX_CHARS,
    maxUploadBytes: highlightUploadMaxBytes(config),
    fileSourceEnabled: config.fileSourceEnabled !== false,
    // So the browser can refuse a file before sending it; the upload check stays the authority.
    maxSourceHeight: config.maxSourceHeight,
    maxSourcePixels: HIGHLIGHT_MAX_PIXELS,
  };
}

/** What the config says when the policy or the plan could not be read: nothing is allowed. */
export function unavailableHighlightConfig(refusal: HighlightErrorCode): HighlightConfigResponse {
  return {
    featureAvailable: false,
    planAllowed: false,
    accessAllowed: false,
    // Not known: nothing was refused for a reason.
    reason: null,
    refusal,
    policyVersion: 0,
    limits: { ...HIGHLIGHT_NO_LIMITS },
    categoryPacks: [],
    languages: Object.values(Locale),
    rightsVersion: HIGHLIGHT_RIGHTS_VERSION,
    youtubeUpload: HighlightYoutubeAvailability.NOT_CONFIGURED,
    defaultApprovedMaxMicroUsd: 0,
    maxApprovedMaxMicroUsd: 0,
  };
}
