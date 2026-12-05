import {
  HIGHLIGHT_INSTAGRAM_HOST_SUFFIX,
  HIGHLIGHT_PLAYLIST_MAX_TRIED,
  HIGHLIGHT_PLAYLIST_SUFFIX,
} from '../constants/highlight-duration.constants';
import type { HighlightMeasureRequest } from '../types/highlight-media-module.types';
import {
  highlightFormatLinks,
  highlightHintSeconds,
  highlightPlaylistSeconds,
} from './highlight-duration.utility';
import { fetchHighlightPlaylist } from './highlight-playlist-fetch.utility';

function isPlaylist(link: string): boolean {
  return URL.canParse(link) && new URL(link).pathname.endsWith(HIGHLIGHT_PLAYLIST_SUFFIX);
}

/**
 * The length of a source whose page states none: Instagram from its media links (no request), else
 * from the first finished HLS playlist among the formats yt-dlp named. Null = unknown, refused.
 */
export async function measureHighlightSeconds(
  asked: HighlightMeasureRequest,
): Promise<number | null> {
  const links = highlightFormatLinks(asked.output);
  if (new URL(asked.watchUrl).hostname.endsWith(HIGHLIGHT_INSTAGRAM_HOST_SUFFIX)) {
    return highlightHintSeconds(links);
  }
  for (const link of links
    .filter((value) => isPlaylist(value))
    .slice(0, HIGHLIGHT_PLAYLIST_MAX_TRIED)) {
    const text = await fetchHighlightPlaylist(asked.proxyUrl, link, asked.signal);
    const seconds = text === null ? null : highlightPlaylistSeconds(text);
    if (seconds !== null) return seconds;
  }
  return null;
}
