import { API_BASE_URL } from '@/constants/api.constants';
import {
  HIGHLIGHT_GOOGLE_AUTH_ORIGIN,
  HIGHLIGHT_MEDIA_PATH_PREFIX,
  HIGHLIGHT_VIDEO_ID_PATTERN,
  HIGHLIGHT_YOUTUBE_STUDIO_URL,
  HIGHLIGHT_YOUTUBE_WATCH_URL,
} from '@/constants/highlight.constants';

/**
 * The playable URL of a media token answer, or null for anything that is not the server's own media
 * path. A `..` segment is refused so the prefix cannot be walked out of.
 */
export function resolveHighlightMediaUrl(url: string): string | null {
  if (!url.startsWith(HIGHLIGHT_MEDIA_PATH_PREFIX) || url.includes('..') || url.includes('\\')) {
    return null;
  }
  return `${API_BASE_URL.slice(0, -'/api/v1'.length)}${url}`;
}

/** A web link from untrusted research results: only `http` and `https`, otherwise null. */
export function safeHighlightWebUrl(url: string | null): string | null {
  if (url === null) {
    return null;
  }
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : null;
  } catch {
    return null;
  }
}

/** The consent redirect is followed only when it goes to Google's own sign-in origin. */
export function isGoogleAuthorizationUrl(url: string): boolean {
  try {
    return new URL(url).origin === HIGHLIGHT_GOOGLE_AUTH_ORIGIN;
  } catch {
    return false;
  }
}

export function highlightYoutubeWatchUrl(videoId: string | null): string | null {
  return videoId !== null && HIGHLIGHT_VIDEO_ID_PATTERN.test(videoId)
    ? `${HIGHLIGHT_YOUTUBE_WATCH_URL}${videoId}`
    : null;
}

export function highlightYoutubeStudioUrl(videoId: string | null): string | null {
  return videoId !== null && HIGHLIGHT_VIDEO_ID_PATTERN.test(videoId)
    ? `${HIGHLIGHT_YOUTUBE_STUDIO_URL}${videoId}/edit`
    : null;
}

/** Starts a download of a signed attachment URL without opening a window. */
export function startHighlightDownload(url: string): void {
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = '';
  anchor.rel = 'noopener';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
}

export function goToExternalUrl(url: string): void {
  window.location.assign(url);
}
