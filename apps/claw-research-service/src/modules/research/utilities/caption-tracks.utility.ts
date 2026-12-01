import {
  CAPTION_FILE_PATTERN,
  CAPTION_KINDS,
  CAPTION_MAX_TRACK_TAGS,
  CAPTION_REFUSED_HOSTS,
  CAPTION_REFUSED_PATH_PART,
  CAPTION_TRACK_OPENER_RE,
} from '../../../common/constants/media-research.constants';
import { HTML_ATTR_RE, HTML_MAX_URL_CHARS } from '../../../common/constants/html-extract.constants';
import { openTags } from '../../../common/utilities/html-scan.utility';
import {
  CAPTION_KIND_ATTRIBUTE_RE,
  CAPTION_LANGUAGE_ATTRIBUTE_RE,
  CAPTION_SRC_ATTRIBUTE_RE,
} from '../../../common/constants/media-attribute.constants';
import { isPublicLookingHost } from './public-looking-host.utility';
import type { CaptionTrack } from '../types/media-frontier.types';

/** A caption address research never asks for, whatever robots.txt says. */
export function isRefusedCaptionUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase();
    return (
      CAPTION_REFUSED_HOSTS.some((refused) => host === refused || host.endsWith(`.${refused}`)) ||
      url.pathname.toLowerCase().includes(CAPTION_REFUSED_PATH_PART)
    );
  } catch {
    return true;
  }
}

/**
 * The caption file a page offers for its own video (`<track kind="captions">`),
 * in the question's language when offered. Only http(s) VTT or SRT files, never a
 * refused host. The fetch itself still goes through `FetchService` (robots.txt,
 * SSRF, domain policy).
 */
export function captionTrackOf(
  html: string,
  pageUrl: string,
  languages: readonly string[],
): CaptionTrack | null {
  const tracks = openTags(html, CAPTION_TRACK_OPENER_RE)
    .slice(0, CAPTION_MAX_TRACK_TAGS)
    .flatMap(({ tag }) => {
      const track = readTrack(tag, pageUrl);
      return track === null ? [] : [track];
    });
  const wanted = tracks.find((track) =>
    languages.some((language) => track.language?.toLowerCase().startsWith(language) === true),
  );
  return wanted ?? tracks[0] ?? null;
}

function readTrack(tag: string, pageUrl: string): CaptionTrack | null {
  const kind = CAPTION_KIND_ATTRIBUTE_RE.exec(tag)?.[1]?.toLowerCase() ?? 'subtitles';
  const src = CAPTION_SRC_ATTRIBUTE_RE.exec(tag)?.[1] ?? HTML_ATTR_RE.href.exec(tag)?.[1];
  if (!CAPTION_KINDS.includes(kind) || src === undefined || src.length > HTML_MAX_URL_CHARS) {
    return null;
  }
  try {
    const url = new URL(src, pageUrl);
    const usable =
      (url.protocol === 'https:' || url.protocol === 'http:') &&
      url.username === '' &&
      isPublicLookingHost(url.hostname) &&
      CAPTION_FILE_PATTERN.test(url.pathname.toLowerCase()) &&
      !isRefusedCaptionUrl(url.href);
    return usable
      ? { url: url.href, language: CAPTION_LANGUAGE_ATTRIBUTE_RE.exec(tag)?.[1] ?? null }
      : null;
  } catch {
    return null;
  }
}
