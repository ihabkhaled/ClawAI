import type { MediaLinkFailureCode } from '@claw/shared-types';

import { PLAN_LIMIT_MESSAGE_KEY } from '@/constants/plan-limit.constants';
import { MediaTranscriptRefusal } from '@/enums/media-transcript-refusal.enum';
import { MediaWatchRefusal } from '@/enums/media-watch-refusal.enum';
import { PlatformContentBlockedReason } from '@/enums/platform-content-blocked-reason.enum';
import { PlatformContentProvenance } from '@/enums/platform-content-provenance.enum';

/** Joins the research counters after a work-log line: "Searched with Brave: 6 sources read · 4 queries". */
export const NARRATION_COUNTER_SEPARATOR = ' · ';

/** A `round` from this value up is a follow-up research round; round 1 (or none) reads as the plain line. */
export const NARRATION_FIRST_FOLLOW_UP_ROUND = 2;

/** i18n bases of the counted phrases; `pluralText` appends the plural form (`.one`, `.few`, `.other`, ...). */
export const NARRATION_COUNT_KEYS = {
  queries: 'narration.count.queries',
  moreQueries: 'narration.count.moreQueries',
  newQueries: 'narration.count.newQueries',
  languages: 'narration.count.languages',
  duplicatesRemoved: 'narration.count.duplicatesRemoved',
  reusedFromThread: 'narration.count.reusedFromThread',
} as const;

/**
 * Why a linked video could not be read (live-service's MediaLinkFailureCode) as a sentence key. Type-only import:
 * the browser needs no runtime value from shared-types for this.
 */
export const MEDIA_LINK_FAILURE_KEYS: Readonly<Record<`${MediaLinkFailureCode}`, string>> = {
  UNSUPPORTED_LINK: 'narration.mediaFailureUnsupported',
  BLOCKED_BY_PLATFORM: 'narration.mediaFailureBlocked',
  NOT_PUBLIC: 'narration.mediaFailureNotPublic',
  LIVE_STREAM: 'narration.mediaFailureLiveStream',
  TOO_LONG: 'narration.mediaFailureTooLong',
  TOO_LARGE: 'narration.mediaFailureTooLarge',
  LIMIT_REACHED: 'narration.mediaFailureLimitReached',
  UNSAFE_FILE: 'narration.mediaFailureUnsafe',
  TIMEOUT: 'narration.mediaFailureTimeout',
  UNAVAILABLE: 'narration.mediaFailureUnavailable',
  DOWNLOAD_DISABLED: 'narration.mediaFailureDownloadDisabled',
};

/**
 * Why a platform page could not be read (`blockedReason`, ADR-275). More exact than the failure code sent with it,
 * so it is shown instead; a reason with no sentence here falls back to the code's.
 */
export const PLATFORM_BLOCKED_REASON_KEYS: Readonly<Record<PlatformContentBlockedReason, string>> =
  {
    [PlatformContentBlockedReason.LOGIN_WALL]: 'narration.mediaBlockedLoginWall',
    [PlatformContentBlockedReason.CAPTCHA]: 'narration.mediaBlockedCaptcha',
    [PlatformContentBlockedReason.RATE_LIMITED]: 'narration.mediaBlockedRateLimited',
    [PlatformContentBlockedReason.FORBIDDEN]: 'narration.mediaBlockedForbidden',
    [PlatformContentBlockedReason.JS_ONLY]: 'narration.mediaBlockedJsOnly',
    [PlatformContentBlockedReason.NOT_FOUND]: 'narration.mediaBlockedNotFound',
    [PlatformContentBlockedReason.UNSUPPORTED]: 'narration.mediaFailureUnsupported',
    [PlatformContentBlockedReason.UNAVAILABLE]: 'narration.mediaFailureUnavailable',
    [PlatformContentBlockedReason.SCAN_REFUSED]: 'narration.mediaBlockedScanRefused',
  };

/** The whole "read it" line by where the text came from (`provenance`); chat-service sends it only when not live. */
export const PLATFORM_PROVENANCE_READ_KEYS: Readonly<Record<PlatformContentProvenance, string>> = {
  [PlatformContentProvenance.LIVE]: 'narration.mediaRead',
  [PlatformContentProvenance.ARCHIVED]: 'narration.mediaReadArchived',
  [PlatformContentProvenance.SNIPPET]: 'narration.mediaReadSnippet',
};

/** Why chat did not download a linked video to watch it. */
/** A whole sentence each: the video was watched, only its words are missing. */
export const MEDIA_TRANSCRIPT_REFUSAL_KEYS: Readonly<Record<MediaTranscriptRefusal, string>> = {
  [MediaTranscriptRefusal.NO_CREDIT]: 'narration.mediaNoCredit',
  [MediaTranscriptRefusal.CREDIT_CHECK_UNAVAILABLE]: 'narration.mediaCreditUnknown',
  [MediaTranscriptRefusal.PLAN_LIMIT]: PLAN_LIMIT_MESSAGE_KEY,
};

export const MEDIA_WATCH_REFUSAL_KEYS: Readonly<Record<MediaWatchRefusal, string>> = {
  [MediaWatchRefusal.PLAN_DISABLED]: 'narration.mediaSkipPlanDisabled',
  [MediaWatchRefusal.PLAN_TOO_LONG]: 'narration.mediaSkipPlanTooLong',
  [MediaWatchRefusal.PLAN_UNKNOWN]: 'narration.mediaSkipPlanUnknown',
  [MediaWatchRefusal.LOCAL_ONLY]: 'narration.mediaSkipLocalOnly',
};
