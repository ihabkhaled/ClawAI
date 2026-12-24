import { type FileFormat, resolveFileFormat } from '@claw/shared-types';
import {
  FILE_SOURCE_MARKERS_BEFORE,
  FILE_TARGET_MARKERS_AFTER,
  FILE_TARGET_MARKERS_BEFORE,
} from '../constants/file-format-aliases.constants';
import {
  FILE_ALL_TERMS,
  FILE_ENGLISH_TERMS,
  FILE_FORMAT_BY_TERM,
  FILE_SOFT_TERM_SET,
} from '../constants/file-terms.constants';
import {
  FILE_ANY_WORD_CHAR,
  FILE_CLITICS,
  FILE_LATIN_TERM,
  FILE_LATIN_WORD_CHAR,
  FILE_LOOK_BEHIND_CHARS,
  FILE_MAX_CLITIC_CHARS,
  FILE_SEMITIC_SCRIPT,
  FILE_UNSPACED_SCRIPT,
  FILE_WORD_GAP,
} from '../constants/file-text.constants';
import type { FileFormatMention } from '../types/file-understanding.types';
import { normalizeFileText } from './file-normalize.utility';

function startsWord(text: string, start: number, term: string): boolean {
  if (FILE_UNSPACED_SCRIPT.test(term)) return true;
  if (FILE_LATIN_TERM.test(term))
    return start === 0 || !FILE_LATIN_WORD_CHAR.test(text.charAt(start - 1));
  let from = start;
  while (
    from > 0 &&
    start - from < FILE_MAX_CLITIC_CHARS &&
    FILE_ANY_WORD_CHAR.test(text.charAt(from - 1))
  ) {
    from -= 1;
  }
  return (
    from === start || (FILE_SEMITIC_SCRIPT.test(term) && FILE_CLITICS.test(text.slice(from, start)))
  );
}

function endsWord(text: string, end: number, term: string): boolean {
  if (FILE_UNSPACED_SCRIPT.test(term)) return true;
  return !(FILE_LATIN_TERM.test(term) ? FILE_LATIN_WORD_CHAR : FILE_ANY_WORD_CHAR).test(
    text.charAt(end),
  );
}

/** Where `term` (already normalised) stands as its own word. Linear scan, no regex over the text. */
export function findTerm(text: string, term: string): number[] {
  const found: number[] = [];
  for (let at = text.indexOf(term); at !== -1; at = text.indexOf(term, at + term.length)) {
    if (startsWord(text, at, term) && endsWord(text, at + term.length, term)) found.push(at);
  }
  return found;
}

/** One of `words` stands right before the position. */
export function followsAny(text: string, start: number, words: readonly string[]): boolean {
  const before = text.slice(Math.max(0, start - FILE_LOOK_BEHIND_CHARS), start).trimEnd();
  return words.some((word) => {
    const wanted = normalizeFileText(word);
    const at = before.length - wanted.length;
    return at >= 0 && before.endsWith(wanted) && startsWord(before, at, wanted);
  });
}

export function containsAny(text: string, phrases: readonly string[]): boolean {
  return phrases.some((phrase) => findTerm(text, normalizeFileText(phrase)).length > 0);
}

/** Format names in an already normalised message, in reading order, without overlaps. */
export function findFormatMentions(text: string): FileFormatMention[] {
  const mentions: FileFormatMention[] = [];
  for (const [term, format] of FILE_ALL_TERMS) {
    if (!text.includes(term)) continue;
    for (const start of findTerm(text, term)) {
      const end = start + term.length;
      if (mentions.some((other) => start < other.end && end > other.start)) continue;
      mentions.push({
        format,
        start,
        end,
        soft: FILE_SOFT_TERM_SET.has(term),
        native: !FILE_ENGLISH_TERMS.has(term),
      });
    }
  }
  return [...mentions].sort((left, right) => left.start - right.start);
}

/**
 * A format as a person or a model writes it: "docx", ".DOCX", "Word", "Microsoft Word", "وورد". Null when
 * the name is unknown or says two formats.
 */
export function formatNamed(name: string): FileFormat | null {
  const known = resolveFileFormat(name);
  if (known !== null) return known;
  const text = normalizeFileText(name).trim();
  const exact = FILE_FORMAT_BY_TERM.get(text);
  if (exact !== undefined) return exact;
  const [first, ...others] = new Set(findFormatMentions(text).map((mention) => mention.format));
  return first !== undefined && others.length === 0 ? first : null;
}

/** The word (or glued clitic) right before a mention. */
function wordBefore(text: string, start: number): string {
  const words = text.slice(Math.max(0, start - FILE_LOOK_BEHIND_CHARS), start).split(FILE_WORD_GAP);
  return words.reverse().find((word) => word.length > 0) ?? '';
}

export function hasTargetMarker(text: string, mention: FileFormatMention): boolean {
  const before = wordBefore(text, mention.start);
  const after = text.slice(mention.end).trimStart();
  return (
    FILE_TARGET_MARKERS_BEFORE.some((marker) => {
      const wanted = normalizeFileText(marker);
      return before === wanted || (wanted === 'ل' && before.endsWith(wanted));
    }) ||
    FILE_TARGET_MARKERS_AFTER.some((marker) => after.startsWith(marker)) ||
    before.endsWith('成') ||
    before.endsWith('为')
  );
}

/**
 * The one format being asked for. Null when two readings remain: only a source named with "from", or
 * two formats and no marker saying which is wanted.
 */
export function targetFormat(
  text: string,
  mentions: readonly FileFormatMention[],
): FileFormat | null {
  const sources = new Set(FILE_SOURCE_MARKERS_BEFORE.map(normalizeFileText));
  const wanted = mentions.filter((mention) => !sources.has(wordBefore(text, mention.start)));
  const formats = [...new Set(wanted.map((mention) => mention.format))];
  if (formats.length < 2) return formats.at(0) ?? null;
  const marked = [
    ...new Set(
      wanted.filter((mention) => hasTargetMarker(text, mention)).map((mention) => mention.format),
    ),
  ];
  return marked.length === 1 ? (marked.at(0) ?? null) : null;
}
