// Text that is shown, copied and may be sent to YouTube. Every input is length-bounded before any
// scan. No link or address survives (a model is never given one, so any it writes is invented), no
// markup, no angle bracket and no @mention. The limits are YouTube's: a title of 100 code points, a
// description of 5000 UTF-8 bytes and one comma-separated tags string of at most 500 characters,
// counted both as stored and as YouTube counts it (quotes around a tag with a space).

import {
  HIGHLIGHT_DESCRIPTION_MAX_BYTES,
  HIGHLIGHT_TAGS_MAX_CHARS,
  HIGHLIGHT_TITLE_MAX_CHARS,
} from '../../contracts/constants/highlight-limits.constants';
import {
  cleanHighlightText,
  cutHighlightText,
} from '../../research/utilities/highlight-untrusted-text.utility';
import {
  HIGHLIGHT_COPY_ANGLE_PATTERN,
  HIGHLIGHT_COPY_DESCRIPTION_MAX_LINES,
  HIGHLIGHT_COPY_LINE_MAX_CHARS,
  HIGHLIGHT_COPY_MENTION_PATTERN,
  HIGHLIGHT_COPY_RAW_DESCRIPTION_MAX_CHARS,
  HIGHLIGHT_COPY_RAW_TAGS_MAX_CHARS,
  HIGHLIGHT_COPY_RAW_TAGS_MAX_ITEMS,
  HIGHLIGHT_COPY_RAW_TITLE_MAX_CHARS,
  HIGHLIGHT_COPY_SCRIPT_PATTERNS,
  HIGHLIGHT_COPY_SPACE_RUN_PATTERN,
  HIGHLIGHT_COPY_TAG_BREAKERS_PATTERN,
  HIGHLIGHT_COPY_TAG_MAX_CHARS,
} from '../constants/highlight-copy.constants';

/** One safe line of at most `maxChars` UTF-16 units. */
export function cleanHighlightCopyLine(raw: string, maxChars: number): string {
  return cleanHighlightText(raw, maxChars)
    .replaceAll(HIGHLIGHT_COPY_ANGLE_PATTERN, ' ')
    .replaceAll(HIGHLIGHT_COPY_MENTION_PATTERN, '')
    .replaceAll(HIGHLIGHT_COPY_SPACE_RUN_PATTERN, ' ')
    .trim();
}

/** At most `maxPoints` code points, cut at a word when one ends near the limit. */
export function cutHighlightAtWord(text: string, maxPoints: number): string {
  const points = [...text];
  if (points.length <= maxPoints) return text;
  const cut = points.slice(0, maxPoints).join('');
  const space = cut.lastIndexOf(' ');
  // A script written without spaces (Japanese, Thai) is cut at the limit.
  return (space >= cut.length / 2 ? cut.slice(0, space) : cut).trim();
}

export function sanitizeHighlightTitle(raw: string): string {
  const line = cleanHighlightCopyLine(
    cutHighlightText(raw, HIGHLIGHT_COPY_RAW_TITLE_MAX_CHARS),
    HIGHLIGHT_COPY_RAW_TITLE_MAX_CHARS,
  );
  return cutHighlightAtWord(line, HIGHLIGHT_TITLE_MAX_CHARS);
}

/** Keeps line breaks (one blank line at most) and fits the byte limit with whole lines. */
export function sanitizeHighlightDescription(raw: string): string {
  const lines = cutHighlightText(raw, HIGHLIGHT_COPY_RAW_DESCRIPTION_MAX_CHARS)
    .split('\n', HIGHLIGHT_COPY_DESCRIPTION_MAX_LINES)
    .map((item) => cleanHighlightCopyLine(item, HIGHLIGHT_COPY_LINE_MAX_CHARS));
  let text = '';
  let blank = false;
  for (const item of lines) {
    if (item === '') {
      blank = text !== '';
      continue;
    }
    const next = text === '' ? item : `${text}${blank ? '\n\n' : '\n'}${item}`;
    if (Buffer.byteLength(next, 'utf8') > HIGHLIGHT_DESCRIPTION_MAX_BYTES) break;
    text = next;
    blank = false;
  }
  return text;
}

/** How YouTube counts a tag list: the commas, and two quotes around a tag with a space. */
function youtubeLength(tags: readonly string[]): number {
  const text = tags.reduce(
    (total, tag) => total + [...tag].length + (tag.includes(' ') ? 2 : 0),
    0,
  );
  return text + Math.max(0, tags.length - 1);
}

function cleanTag(raw: string): string {
  const tag = cleanHighlightText(
    cutHighlightText(raw, HIGHLIGHT_COPY_RAW_TITLE_MAX_CHARS).replaceAll(
      HIGHLIGHT_COPY_TAG_BREAKERS_PATTERN,
      ' ',
    ),
    HIGHLIGHT_COPY_RAW_TITLE_MAX_CHARS,
  )
    .replaceAll(HIGHLIGHT_COPY_TAG_BREAKERS_PATTERN, ' ')
    .replaceAll(HIGHLIGHT_COPY_SPACE_RUN_PATTERN, ' ')
    .trim();
  // A tag too long to be a tag is dropped, never cut into something else.
  return [...tag].length > HIGHLIGHT_COPY_TAG_MAX_CHARS || mixesScripts(tag) ? '' : tag;
}

function mixesScripts(tag: string): boolean {
  return HIGHLIGHT_COPY_SCRIPT_PATTERNS.filter((pattern) => pattern.test(tag)).length > 1;
}

/** One comma-separated string: no empty or repeated tag, within both ways of counting 500. */
export function buildHighlightTags(raw: readonly string[] | string): string {
  const parts =
    typeof raw === 'string'
      ? cutHighlightText(raw, HIGHLIGHT_COPY_RAW_TAGS_MAX_CHARS).split(',')
      : raw;
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const part of parts.slice(0, HIGHLIGHT_COPY_RAW_TAGS_MAX_ITEMS)) {
    const tag = cleanTag(part);
    const key = tag.toLowerCase();
    if (tag === '' || seen.has(key)) continue;
    const next = [...kept, tag];
    const fits =
      next.join(',').length <= HIGHLIGHT_TAGS_MAX_CHARS &&
      youtubeLength(next) <= HIGHLIGHT_TAGS_MAX_CHARS;
    if (!fits) continue;
    seen.add(key);
    kept.push(tag);
  }
  return kept.join(',');
}
