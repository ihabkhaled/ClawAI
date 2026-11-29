import { Locale } from '@claw/shared-types';

import {
  HIGHLIGHT_DESCRIPTION_MAX_BYTES,
  HIGHLIGHT_TAGS_MAX_CHARS,
  HIGHLIGHT_TITLE_MAX_CHARS,
} from '../../contracts/constants/highlight-limits.constants';
import { HIGHLIGHT_ACCEPT_LANGUAGE_MAX_CHARS } from '../constants/highlight-job.constants';
import {
  HIGHLIGHT_ANGLE_BRACKET_PATTERN,
  HIGHLIGHT_CONTROL_EXCEPT_NEWLINE_PATTERN,
  HIGHLIGHT_CONTROL_PATTERN,
} from '../constants/highlight-text.constants';

/** One line of untrusted text: control characters become spaces; cut to `maxChars`; empty is null. */
export function cleanHighlightLine(
  text: string | null | undefined,
  maxChars: number,
): string | null {
  if (typeof text !== 'string') return null;
  const cleaned = text.slice(0, maxChars).replaceAll(HIGHLIGHT_CONTROL_PATTERN, ' ').trim();
  return cleaned === '' ? null : cleaned;
}

/** A clip title as the user typed it, or null when it breaks a rule. */
export function validHighlightTitle(input: string): string | null {
  const title = input.trim();
  const valid =
    title !== '' &&
    [...title].length <= HIGHLIGHT_TITLE_MAX_CHARS &&
    !HIGHLIGHT_ANGLE_BRACKET_PATTERN.test(title) &&
    title.search(HIGHLIGHT_CONTROL_PATTERN) === -1;
  return valid ? title : null;
}

/** A description: at most 5000 UTF-8 bytes, no angle bracket; new lines and tabs are allowed. */
export function validHighlightDescription(input: string): string | null {
  const description = input.replaceAll('\r\n', '\n').trim();
  const valid =
    Buffer.byteLength(description, 'utf8') <= HIGHLIGHT_DESCRIPTION_MAX_BYTES &&
    !HIGHLIGHT_ANGLE_BRACKET_PATTERN.test(description) &&
    description.search(HIGHLIGHT_CONTROL_EXCEPT_NEWLINE_PATTERN) === -1;
  return valid ? description : null;
}

/** One comma-separated string: trimmed tags, no empties, no repeats; at most 500 characters. */
export function validHighlightTags(input: string): string | null {
  if (HIGHLIGHT_ANGLE_BRACKET_PATTERN.test(input)) return null;
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const part of input.replaceAll(HIGHLIGHT_CONTROL_PATTERN, ' ').split(',')) {
    const tag = part.trim();
    const key = tag.toLowerCase();
    if (tag !== '' && !seen.has(key)) {
      seen.add(key);
      tags.push(tag);
    }
  }
  const joined = tags.join(',');
  return joined.length <= HIGHLIGHT_TAGS_MAX_CHARS ? joined : null;
}

/** The locale of the page the user acted on, from the first Accept-Language entry; else null. */
export function highlightLocaleFromHeader(header: string | undefined): Locale | null {
  if (header === undefined) return null;
  const first = header.slice(0, HIGHLIGHT_ACCEPT_LANGUAGE_MAX_CHARS).split(',')[0] ?? '';
  const language = first.split(';')[0]?.split('-')[0]?.trim().toLowerCase() ?? '';
  return Object.values(Locale).find((locale) => String(locale).toLowerCase() === language) ?? null;
}
