import type { MediaLinkFailureCode } from '@claw/shared-types';

import { MediaTranscriptRefusal } from '@/enums/media-transcript-refusal.enum';
import { MediaWatchRefusal } from '@/enums/media-watch-refusal.enum';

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

/** Why chat did not download a linked video to watch it. */
/** A whole sentence each: the video was watched, only its words are missing. */
export const MEDIA_TRANSCRIPT_REFUSAL_KEYS: Readonly<Record<MediaTranscriptRefusal, string>> = {
  [MediaTranscriptRefusal.NO_CREDIT]: 'narration.mediaNoCredit',
  [MediaTranscriptRefusal.CREDIT_CHECK_UNAVAILABLE]: 'narration.mediaCreditUnknown',
};

export const MEDIA_WATCH_REFUSAL_KEYS: Readonly<Record<MediaWatchRefusal, string>> = {
  [MediaWatchRefusal.PLAN_DISABLED]: 'narration.mediaSkipPlanDisabled',
  [MediaWatchRefusal.PLAN_TOO_LONG]: 'narration.mediaSkipPlanTooLong',
  [MediaWatchRefusal.PLAN_UNKNOWN]: 'narration.mediaSkipPlanUnknown',
  [MediaWatchRefusal.LOCAL_ONLY]: 'narration.mediaSkipLocalOnly',
};
