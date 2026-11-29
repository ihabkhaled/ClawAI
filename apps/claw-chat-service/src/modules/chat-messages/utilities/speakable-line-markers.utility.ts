import { isLineTerminator, lineEnd } from '../../../common/utilities/line-terminator.utility';
import {
  isRegexWhitespace,
  whitespaceRunEnd,
} from '../../../common/utilities/regex-whitespace.utility';
import { blankRunEnd, isAsciiDigit, isBlank } from './speakable-inline-markers.utility';

/*
 * Line-level Markdown markers `toSpeakableText` removes, one line at a time.
 * Each function returns exactly what the multiline regular expression named in
 * its comment returned (`speakable-markdown-parity.spec.ts`): a line starts at
 * the text's start or after `\n`, `\r`, U+2028 or U+2029, and ends before the
 * next one. The regexes tried every split of a long blank or newline run
 * between two quantifiers (~22 s to ~56 s on 200,000 characters); each line is
 * read once here.
 */

/** List markers go, the items stay. Was `/^\s*(?:[-*+]|\d{1,3}[.)])\s+/gm` with `''`. */
export function stripListMarkers(text: string): string {
  let output = '';
  let copied = 0;
  let lineStart = 0;
  while (lineStart !== -1) {
    // `^\s*` may run across line breaks; every line start inside that run
    // reaches the same marker position, so one check decides all of them.
    const marker = whitespaceRunEnd(text, lineStart);
    const afterMarker = listMarkerEnd(text, marker);
    if (afterMarker !== -1 && isRegexWhitespace(text.charCodeAt(afterMarker))) {
      const end = whitespaceRunEnd(text, afterMarker);
      output += text.slice(copied, lineStart);
      copied = end;
      lineStart =
        end > 0 && isLineTerminator(text.charCodeAt(end - 1)) ? end : nextLineStart(text, end);
    } else {
      lineStart = nextLineStart(text, marker);
    }
  }
  return output + text.slice(copied);
}

/**
 * Table separator rows (`|---|:---:|`) go, with the `\n` that ends them. Was
 * the multiline separator-row pattern: optional blanks and pipe, one or more
 * `:?-{3,}:?` cells joined by single pipes, an optional trailing pipe, blanks,
 * then the line's end.
 */
export function stripTableSeparators(text: string): string {
  let output = '';
  let copied = 0;
  let lineStart = 0;
  for (;;) {
    const end = lineEnd(text, lineStart);
    if (isTableSeparatorRow(text, lineStart, end)) {
      output += text.slice(copied, lineStart);
      // `(?:\n|$)`: a `\n` goes with the row; any other line break stays.
      copied = text.charAt(end) === '\n' ? end + 1 : end;
    }
    if (end === text.length) {
      break;
    }
    lineStart = end + 1;
  }
  return output + text.slice(copied);
}

/** Horizontal rules (`---`, `* * *`, `___`) go; the line break stays. Was `^[ \t]*(?:[-*_][ \t]*){3,}$` (gm). */
export function stripThematicBreaks(text: string): string {
  let output = '';
  let copied = 0;
  let lineStart = 0;
  for (;;) {
    const end = lineEnd(text, lineStart);
    if (isThematicBreak(text, lineStart, end)) {
      output += text.slice(copied, lineStart);
      copied = end;
    }
    if (end === text.length) {
      break;
    }
    lineStart = end + 1;
  }
  return output + text.slice(copied);
}

/** A table row loses its outer pipes (`| a | b |` becomes ` a | b `). Was `/^[ \t]*\|(.*?)\|?[ \t]*$/gm` with `'$1'`. */
export function unwrapTableRows(text: string): string {
  let output = '';
  let copied = 0;
  let lineStart = 0;
  for (;;) {
    const end = lineEnd(text, lineStart);
    const pipe = blankRunEnd(text, lineStart);
    if (pipe < end && text.charAt(pipe) === '|') {
      // The lazy group stops before the trailing blanks and one trailing pipe.
      let contentEnd = end;
      while (contentEnd > pipe + 1 && isBlank(text.charAt(contentEnd - 1))) {
        contentEnd -= 1;
      }
      if (contentEnd > pipe + 1 && text.charAt(contentEnd - 1) === '|') {
        contentEnd -= 1;
      }
      output += text.slice(copied, lineStart) + text.slice(pipe + 1, contentEnd);
      copied = end;
    }
    if (end === text.length) {
      break;
    }
    lineStart = end + 1;
  }
  return output + text.slice(copied);
}

/** The index just past the first line terminator at or after `from`, or -1 when none is left. */
function nextLineStart(text: string, from: number): number {
  const end = lineEnd(text, from);
  return end === text.length ? -1 : end + 1;
}

/** The index just past a list marker at `at` (`-`, `*`, `+`, or 1-3 digits and `.` or `)`), or -1. */
function listMarkerEnd(text: string, at: number): number {
  const character = text.charAt(at);
  if (character === '-' || character === '*' || character === '+') {
    return at + 1;
  }
  let digits = 0;
  while (digits < 3 && isAsciiDigit(text.charCodeAt(at + digits))) {
    digits += 1;
  }
  if (digits === 0) {
    return -1;
  }
  const after = text.charAt(at + digits);
  return after === '.' || after === ')' ? at + digits + 1 : -1;
}

/** Whether `[start, end)` is a separator row: `[P] C (P C)* [P]` with blanks between any two parts. */
function isTableSeparatorRow(text: string, start: number, end: number): boolean {
  let index = blankRunEnd(text, start);
  if (text.charAt(index) === '|') {
    index = blankRunEnd(text, index + 1);
  }
  for (;;) {
    const cellEnd = separatorCellEnd(text, index);
    if (cellEnd === -1) {
      return false;
    }
    index = blankRunEnd(text, cellEnd);
    if (index === end) {
      return true;
    }
    if (text.charAt(index) !== '|') {
      return false;
    }
    index = blankRunEnd(text, index + 1);
    if (index === end) {
      return true;
    }
  }
}

/** The index just past a `:?-{3,}:?` cell at `at`, or -1. A dash run is always taken whole. */
function separatorCellEnd(text: string, at: number): number {
  let index = at;
  if (text.charAt(index) === ':') {
    index += 1;
  }
  const dashes = index;
  while (text.charAt(index) === '-') {
    index += 1;
  }
  if (index - dashes < 3) {
    return -1;
  }
  return text.charAt(index) === ':' ? index + 1 : index;
}

/** Whether `[start, end)` holds only blanks and at least three of `-`, `*`, `_`. */
function isThematicBreak(text: string, start: number, end: number): boolean {
  let markers = 0;
  for (let index = start; index < end; index += 1) {
    const character = text.charAt(index);
    if (character === '-' || character === '*' || character === '_') {
      markers += 1;
    } else if (!isBlank(character)) {
      return false;
    }
  }
  return markers >= 3;
}
