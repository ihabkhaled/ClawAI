import type { HighlightSourceFetchQuality } from '@claw/shared-types';

import { extractYoutubeId } from '../../../sources/utilities/youtube-url.utility';
import { HIGHLIGHT_SOURCE_FETCH_QUALITIES } from '../constants/highlight-source-fetch.constants';
import { HIGHLIGHT_SOURCE_FETCH_WATCH_BASE } from '../constants/highlight-source-fetch-vendor.constants';

/**
 * The highest quality the administrator allows that is not above the policy's `maxSourceHeight`.
 * Null when the ceiling is below the lowest offered quality (360): the caller refuses, because a
 * lower file would be a worse clip and the vendor charges the same for every quality.
 */
export function highlightSourceFetchQualityInForce(
  configured: HighlightSourceFetchQuality,
  maxSourceHeight: number,
): HighlightSourceFetchQuality | null {
  return (
    HIGHLIGHT_SOURCE_FETCH_QUALITIES.find(
      (quality) => quality <= configured && quality <= maxSourceHeight,
    ) ?? null
  );
}

/** The vendor's format word for a quality ("720p"). */
export function highlightSourceFetchFormat(quality: HighlightSourceFetchQuality): string {
  return `${String(quality)}p`;
}

/** The next lower offered quality, or null at the bottom. */
export function highlightSourceFetchStepDown(
  quality: HighlightSourceFetchQuality,
): HighlightSourceFetchQuality | null {
  return HIGHLIGHT_SOURCE_FETCH_QUALITIES.find((candidate) => candidate < quality) ?? null;
}

/** The 11-character video id of a YouTube address, or null. */
export function highlightSourceFetchVideoIdOf(watchUrl: string): string | null {
  try {
    return extractYoutubeId(new URL(watchUrl));
  } catch {
    return null;
  }
}

/** The address handed to the vendor: built from the id, never from the user's own text. */
export function highlightSourceFetchWatchUrl(videoId: string): string {
  return `${HIGHLIGHT_SOURCE_FETCH_WATCH_BASE}${videoId}`;
}
