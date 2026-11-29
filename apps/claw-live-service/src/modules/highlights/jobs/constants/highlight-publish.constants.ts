import { HighlightErrorCode, HighlightYoutubeAvailability } from '@claw/shared-types';

/** Why auto-upload is refused for each availability; AVAILABLE has no row. */
export const HIGHLIGHT_YOUTUBE_REFUSALS = new Map<HighlightYoutubeAvailability, HighlightErrorCode>(
  [
    [
      HighlightYoutubeAvailability.NOT_CONFIGURED,
      HighlightErrorCode.HIGHLIGHT_YOUTUBE_NOT_CONFIGURED,
    ],
    [HighlightYoutubeAvailability.DISABLED, HighlightErrorCode.HIGHLIGHT_YOUTUBE_UPLOADS_DISABLED],
    [
      HighlightYoutubeAvailability.SOURCE_IS_YOUTUBE,
      HighlightErrorCode.HIGHLIGHT_YOUTUBE_SOURCE_FORBIDDEN,
    ],
  ],
);
