import { HighlightErrorCode } from '@claw/shared-types';

import { HighlightYoutubeFailure } from '../enums/highlight-youtube-failure.enum';

/** The error code of a refusal that ends an upload, or null for one that makes it wait. */
export function highlightFailureEnd(failure: HighlightYoutubeFailure): HighlightErrorCode | null {
  switch (failure) {
    case HighlightYoutubeFailure.CHANNEL_UNUSABLE: {
      return HighlightErrorCode.HIGHLIGHT_YOUTUBE_NO_CHANNEL;
    }
    case HighlightYoutubeFailure.METADATA: {
      return HighlightErrorCode.HIGHLIGHT_CLIP_TEXT_INVALID;
    }
    case HighlightYoutubeFailure.REJECTED: {
      return HighlightErrorCode.HIGHLIGHT_YOUTUBE_REJECTED;
    }
    case HighlightYoutubeFailure.UNRECOGNIZED: {
      return HighlightErrorCode.HIGHLIGHT_YOUTUBE_FAILED;
    }
    default: {
      return null;
    }
  }
}
