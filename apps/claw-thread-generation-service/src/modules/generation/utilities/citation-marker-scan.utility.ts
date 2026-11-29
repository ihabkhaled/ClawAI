import {
  BMP_MAX_CODE_POINT,
  CITATION_MARKER_BODY_MAX,
  CITATION_MARKER_BODY_MIN,
  CITATION_MARKER_CLOSERS,
  CITATION_MARKER_LINE_FEED,
  CITATION_MARKER_OPENERS,
} from '../constants/citation-markup.constants';
import type { CitationMarkerMatch, TextRange } from '../types/citation-marker.types';
import { isWhitespace } from './whitespace.utility';

function codePointLength(text: string, index: number): number {
  return (text.codePointAt(index) ?? 0) > BMP_MAX_CODE_POINT ? 2 : 1;
}

function isBracket(character: string): boolean {
  return CITATION_MARKER_OPENERS.has(character) || CITATION_MARKER_CLOSERS.has(character);
}

/** Index after `count` code points from `start`, or Infinity when the text ends first. */
function indexAfterCodePoints(text: string, start: number, count: number): number {
  let index = start;
  for (let step = 0; step < count; step += 1) {
    if (index >= text.length) return Number.POSITIVE_INFINITY;
    index += codePointLength(text, index);
  }
  return index;
}

/** A body holds no line feed and at most the maximum number of code points. */
function isMarkerBodyText(text: string, start: number, end: number): boolean {
  let points = 0;
  for (let index = start; index < end; index += codePointLength(text, index)) {
    points += 1;
    if (points > CITATION_MARKER_BODY_MAX || text.charAt(index) === CITATION_MARKER_LINE_FEED) {
      return false;
    }
  }
  return true;
}

/** Only blanks between the brackets: the regex took the last four that hold no line feed. */
function blankMarkerBody(text: string, from: number, close: number): TextRange | null {
  let run = 0;
  for (let start = close - 1; start >= from; start -= 1) {
    run = text.charAt(start) === CITATION_MARKER_LINE_FEED ? 0 : run + 1;
    if (run === CITATION_MARKER_BODY_MIN) return { start, end: start + CITATION_MARKER_BODY_MIN };
  }
  return null;
}

/**
 * The body between `from` and the closing bracket at `close` (no bracket lies between them), as
 * `\s*(body{4,200}?)\s*` chose it: the leading blanks are skipped (given back one at a time only
 * when the text is shorter than four code points), the body ends at the last non-blank (or after
 * four code points), and the trailing blanks are skipped. Null when no body fits.
 */
function markerBody(text: string, from: number, close: number): TextRange | null {
  let first = from;
  while (first < close && isWhitespace(text.charAt(first))) first += 1;
  if (first === close) return blankMarkerBody(text, from, close);
  let last = close;
  while (isWhitespace(text.charAt(last - 1))) last -= 1;
  for (let start = first; start >= from; start -= 1) {
    const shortest = indexAfterCodePoints(text, start, CITATION_MARKER_BODY_MIN);
    const end = Math.max(last, shortest);
    if (end <= close && isMarkerBodyText(text, start, end)) return { start, end };
    // The body already reaches the last non-blank: starting earlier only makes it longer.
    if (shortest <= last) return null;
  }
  return null;
}

/** Index of the first bracket of any kind at or after `from`, or the text length. */
function firstBracketAt(text: string, from: number): number {
  let index = from;
  while (index < text.length && !isBracket(text.charAt(index))) index += 1;
  return index;
}

/**
 * Every citation marker in the text, leftmost first and without overlaps: the same matches,
 * bodies and order as `matchAll` of the regex `[[［【〔]{1,2}\s*([^[\]［］【】〔〕\n]{4,200}?)\s*[\]］】〕]{1,2}`
 * (`gu`), in one pass. That regex re-scanned a bracket-and-blank run from every bracket and blank,
 * so one long run in a model reply blocked the worker for minutes.
 */
export function findCitationMarkers(markdown: string): CitationMarkerMatch[] {
  const found: CitationMarkerMatch[] = [];
  let index = 0;
  while (index < markdown.length) {
    if (!CITATION_MARKER_OPENERS.has(markdown.charAt(index))) {
      index += 1;
      continue;
    }
    const doubled = CITATION_MARKER_OPENERS.has(markdown.charAt(index + 1));
    const from = doubled ? index + 2 : index + 1;
    const close = firstBracketAt(markdown, from);
    const body = CITATION_MARKER_CLOSERS.has(markdown.charAt(close))
      ? markerBody(markdown, from, close)
      : null;
    if (body) {
      const end = CITATION_MARKER_CLOSERS.has(markdown.charAt(close + 1)) ? close + 2 : close + 1;
      found.push({ start: index, end, body: markdown.slice(body.start, body.end) });
      index = end;
    } else {
      // A second opening bracket is tried next; after a single one nothing opens before `close`.
      index = doubled ? index + 1 : close;
    }
  }
  return found;
}

/** `replaceAll(marker regex, replace)`: each marker replaced by what `replace` returns for it. */
export function replaceCitationMarkers(
  markdown: string,
  replace: (marker: string, body: string) => string,
): string {
  let output = '';
  let copied = 0;
  for (const { start, end, body } of findCitationMarkers(markdown)) {
    output += markdown.slice(copied, start) + replace(markdown.slice(start, end), body);
    copied = end;
  }
  return output + markdown.slice(copied);
}
