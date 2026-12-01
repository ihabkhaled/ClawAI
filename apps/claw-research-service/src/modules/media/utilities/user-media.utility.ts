import { canonicalUrlKey } from '../../research/utilities/fetch-targets.utility';
import {
  SPEECH_MAX_ITEMS_PER_RUN,
  SPEECH_MEDIA_EXTENSIONS,
  SPEECH_REFUSED_HOSTS,
} from '../constants/media-speech.constants';
import type { SelectUserMediaInput, UserMediaSelection } from '../types/media-speech.types';

function parsedUrl(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

/** A refused site, or anything that is not a plain public-looking http(s) address. */
export function isRefusedMediaUrl(url: string): boolean {
  const parsed = parsedUrl(url);
  if (
    parsed === null ||
    (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
    parsed.username !== '' ||
    parsed.password !== ''
  ) {
    return true;
  }
  const host = parsed.hostname.toLowerCase().replace(/\.$/u, '');
  return SPEECH_REFUSED_HOSTS.some((refused) => host === refused || host.endsWith(`.${refused}`));
}

/** The file name of the address's path, or '' when it has none. */
export function mediaFileName(url: string): string {
  const path = parsedUrl(url)?.pathname ?? '';
  return path.slice(path.lastIndexOf('/') + 1);
}

/** A direct media FILE link: its path ends in an extension the transcription reads. */
export function isDirectMediaUrl(url: string): boolean {
  const name = mediaFileName(url).toLowerCase();
  const dot = name.lastIndexOf('.');
  return dot > 0 && SPEECH_MEDIA_EXTENSIONS.includes(name.slice(dot + 1));
}

/**
 * Plan section 6: speech to text runs only on media the USER provided. An address qualifies when
 * the caller marked it as the user's own AND it is written in the request AND it is a direct media
 * file. Nothing research found (a search hit, a page link) can enter: neither list is fed by it.
 */
export function selectUserMedia(input: SelectUserMediaInput): UserMediaSelection {
  const marked = new Set(
    (input.userMediaUrls ?? []).filter(isDirectMediaUrl).map((url) => canonicalUrlKey(url)),
  );
  const media = input.writtenUrls.filter((url) => marked.has(canonicalUrlKey(url)));
  const claimed = new Set(media);
  const fresh = media.filter((url) => !input.excludes(url));
  return {
    target: fresh[0] ?? null,
    pageUrls: input.writtenUrls.filter((url) => !claimed.has(url)),
    skipped: Math.max(0, fresh.length - SPEECH_MAX_ITEMS_PER_RUN),
  };
}
