import {
  HIGHLIGHT_DESCRIPTION_MAX_BYTES,
  HIGHLIGHT_TAGS_MAX_CHARS,
  HIGHLIGHT_TITLE_MAX_CHARS,
} from '../../contracts/constants/highlight-limits.constants';
import { HIGHLIGHT_YOUTUBE_SOURCE_PLATFORM } from '../../contracts/constants/highlight-policy.constants';
import {
  HIGHLIGHT_SOURCE_URL_CHECK_MAX_CHARS,
  HIGHLIGHT_YOUTUBE_SOURCE_DOMAINS,
} from '../constants/highlight-youtube-upload.constants';
import type {
  HighlightPublishSource,
  HighlightYoutubeText,
} from '../types/highlight-publication.types';

/** The stored comma-separated string as the list videos.insert takes. */
export function highlightTagList(tags: string): string[] {
  return tags
    .split(',')
    .map((tag) => tag.trim())
    .filter((tag) => tag !== '');
}

/** How YouTube counts tags: the commas between them, and two quotes around a tag with a space. */
export function highlightYoutubeTagsLength(tags: readonly string[]): number {
  const text = tags.reduce(
    (total, tag) => total + [...tag].length + (tag.includes(' ') ? 2 : 0),
    0,
  );
  return text + Math.max(0, tags.length - 1);
}

/**
 * True when YouTube accepts the text as it is. A value is never cut or changed to fit: what the
 * user approved is what is sent, or nothing is.
 */
export function isHighlightYoutubeText(text: HighlightYoutubeText): boolean {
  const angle = [text.title, text.description, text.tags].some(
    (value) => value.includes('<') || value.includes('>'),
  );
  return (
    !angle &&
    text.title.trim() !== '' &&
    [...text.title].length <= HIGHLIGHT_TITLE_MAX_CHARS &&
    Buffer.byteLength(text.description, 'utf8') <= HIGHLIGHT_DESCRIPTION_MAX_BYTES &&
    text.tags.length <= HIGHLIGHT_TAGS_MAX_CHARS &&
    highlightYoutubeTagsLength(highlightTagList(text.tags)) <= HIGHLIGHT_TAGS_MAX_CHARS
  );
}

function isYoutubeHost(value: string): boolean {
  try {
    const host = new URL(value.slice(0, HIGHLIGHT_SOURCE_URL_CHECK_MAX_CHARS)).hostname
      .toLowerCase()
      .split('.')
      .filter((label) => label !== '')
      .join('.');
    return HIGHLIGHT_YOUTUBE_SOURCE_DOMAINS.some(
      (domain) => host === domain || host.endsWith(`.${domain}`),
    );
  } catch {
    return false;
  }
}

/**
 * A YouTube-link source is never uploaded. The stored platform decides; the stored addresses are
 * checked too, so a source filed under another platform cannot slip through.
 */
export function isHighlightYoutubeSource(source: HighlightPublishSource): boolean {
  return (
    source.platform === HIGHLIGHT_YOUTUBE_SOURCE_PLATFORM ||
    isYoutubeHost(source.watchUrl) ||
    isYoutubeHost(source.sourceUrl)
  );
}
