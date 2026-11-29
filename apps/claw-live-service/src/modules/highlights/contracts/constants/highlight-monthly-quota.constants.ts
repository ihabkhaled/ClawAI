import { HighlightErrorCode } from '@claw/shared-types';

/**
 * The failure codes that are clearly the caller's own doing: the video they chose cannot be used,
 * or a pause for credit or the approved maximum was never resumed. A job that failed with any OTHER
 * code, including one nobody has classified and a cause that is only likely theirs (a site that
 * says "not found" or "sign in" may be blocking our server), does not count against the monthly
 * plan limit. Finished, cancelled and deleted jobs count. The daily limit counts every job, which
 * keeps abuse bounded.
 */
export const HIGHLIGHT_USER_CAUSED_FAILURE_CODES: readonly string[] = [
  HighlightErrorCode.HIGHLIGHT_SOURCE_IS_LIVE,
  HighlightErrorCode.HIGHLIGHT_SOURCE_UPCOMING,
  HighlightErrorCode.HIGHLIGHT_SOURCE_STILL_PROCESSING,
  HighlightErrorCode.HIGHLIGHT_SOURCE_ENCRYPTED,
  HighlightErrorCode.HIGHLIGHT_SOURCE_NO_VIDEO,
  HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LONG,
  HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE,
  /** Only an unresumed pause fails a job with it. */
  HighlightErrorCode.HIGHLIGHT_SOURCE_EXPIRED,
];
