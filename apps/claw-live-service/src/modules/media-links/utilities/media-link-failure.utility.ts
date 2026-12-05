import { HighlightErrorCode, MediaLinkFailureCode } from '@claw/shared-types';

import { BoundedProcessError } from '../../../common/utilities/process.utility';
import { highlightYtdlpErrorCode } from '../../highlights/media/utilities/highlight-ytdlp-error.utility';
import {
  MEDIA_LINK_NOT_PUBLIC_PATTERN,
  MEDIA_LINK_SIGN_IN_WALL_PATTERN,
} from '../constants/media-link-ytdlp.constants';
import { MediaLinkError } from '../errors/media-link.error';

/** What yt-dlp's error and warning lines mean. The lines echo the link: they are never logged. */
export function classifyMediaLinkFailure(
  watchUrl: string,
  lines: readonly string[],
): MediaLinkFailureCode {
  const text = lines.join('\n');
  if (MEDIA_LINK_NOT_PUBLIC_PATTERN.test(text)) return MediaLinkFailureCode.NOT_PUBLIC;
  if (MEDIA_LINK_SIGN_IN_WALL_PATTERN.test(text)) return MediaLinkFailureCode.BLOCKED_BY_PLATFORM;
  switch (highlightYtdlpErrorCode(watchUrl, lines)) {
    case HighlightErrorCode.HIGHLIGHT_SOURCE_LOGIN_REQUIRED:
    case HighlightErrorCode.HIGHLIGHT_SOURCE_SERVER_BLOCKED:
    case HighlightErrorCode.HIGHLIGHT_SOURCE_GEO_BLOCKED:
    case HighlightErrorCode.HIGHLIGHT_SOURCE_RATE_LIMITED:
      return MediaLinkFailureCode.BLOCKED_BY_PLATFORM;
    case HighlightErrorCode.HIGHLIGHT_YOUTUBE_DOWNLOAD_DISABLED:
      return MediaLinkFailureCode.DOWNLOAD_DISABLED;
    case HighlightErrorCode.HIGHLIGHT_SOURCE_TIMEOUT:
      return MediaLinkFailureCode.TIMEOUT;
    case HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE:
      return MediaLinkFailureCode.TOO_LARGE;
    case HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LONG:
      return MediaLinkFailureCode.TOO_LONG;
    case HighlightErrorCode.HIGHLIGHT_SOURCE_UPCOMING:
    case HighlightErrorCode.HIGHLIGHT_SOURCE_STILL_PROCESSING:
      return MediaLinkFailureCode.LIVE_STREAM;
    default:
      return MediaLinkFailureCode.UNAVAILABLE;
  }
}

/** The answer's code for anything that was thrown; an unknown error is UNAVAILABLE. */
export function mediaLinkCodeOf(error: unknown): MediaLinkFailureCode {
  if (error instanceof MediaLinkError) return error.code;
  const timedOut =
    error instanceof BoundedProcessError &&
    (error.code === 'PROCESS_TIMEOUT' || error.code === 'PROCESS_ABORTED');
  return timedOut ? MediaLinkFailureCode.TIMEOUT : MediaLinkFailureCode.UNAVAILABLE;
}
