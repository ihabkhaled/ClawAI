import { isWhitespace } from '../../../common/utilities/whitespace.utility';
import {
  TRANSLATION_DEFINITION_ANGLE_CLOSE,
  TRANSLATION_DEFINITION_ANGLE_OPEN,
  TRANSLATION_DEFINITION_CLOSE,
  TRANSLATION_DEFINITION_COLON,
  TRANSLATION_DEFINITION_LINE_FEED,
  TRANSLATION_DEFINITION_OPEN,
  TRANSLATION_LINE_TERMINATORS,
} from '../constants/publication-translation.constants';
import type { DefinitionMatch, ScanMemo } from '../types/publication-translation.types';

function skipWhitespace(text: string, from: number): number {
  let index = from;
  while (index < text.length && isWhitespace(text.charAt(index))) index += 1;
  return index;
}

function skipNonWhitespace(text: string, from: number): number {
  let index = from;
  while (index < text.length && !isWhitespace(text.charAt(index))) index += 1;
  return index;
}

/** The first position at or after `from` where `^` holds with the `m` flag, or -1. */
function nextLineStart(text: string, from: number): number {
  if (from >= text.length) return -1;
  if (from === 0 || TRANSLATION_LINE_TERMINATORS.has(text.charAt(from - 1))) return from;
  for (let index = from; index < text.length - 1; index += 1) {
    if (TRANSLATION_LINE_TERMINATORS.has(text.charAt(index))) return index + 1;
  }
  return -1;
}

/**
 * Where a label opened before `from` stops: the first `]` or line feed. Every label that starts
 * before that stop ends at it too, so the answer is reused (labels may hold `\r`, after which a new
 * line, and a new label, can start).
 */
function labelStop(text: string, from: number, memo: ScanMemo): number {
  if (from >= memo.from && from <= memo.at) return memo.at;
  let index = from;
  while (index < text.length) {
    const character = text.charAt(index);
    if (
      character === TRANSLATION_DEFINITION_CLOSE ||
      character === TRANSLATION_DEFINITION_LINE_FEED
    ) {
      break;
    }
    index += 1;
  }
  memo.from = from;
  memo.at = index;
  return index;
}

/** Where `\s*$` (`m` flag) ends after `from`: the end of the text, or the last line end before more text; -1 if none. */
function lineEndAfter(text: string, from: number): number {
  let lastTerminator = -1;
  let index = from;
  while (index < text.length && isWhitespace(text.charAt(index))) {
    if (TRANSLATION_LINE_TERMINATORS.has(text.charAt(index))) lastTerminator = index;
    index += 1;
  }
  return index === text.length ? index : lastTerminator;
}

/** The definition whose `[` is at `open`, or null: `[label]:`, blanks, `<dest>` or `dest`, blanks to a line end. */
function definitionAt(text: string, open: number, memo: ScanMemo): DefinitionMatch | null {
  const close = labelStop(text, open + 1, memo);
  if (
    close === open + 1 ||
    text.charAt(close) !== TRANSLATION_DEFINITION_CLOSE ||
    text.charAt(close + 1) !== TRANSLATION_DEFINITION_COLON
  ) {
    return null;
  }
  const valueStart = skipWhitespace(text, close + 2);
  if (valueStart >= text.length) return null;
  const valueEnd = skipNonWhitespace(text, valueStart);
  const end = lineEndAfter(text, valueEnd);
  if (end < 0) return null;
  // `<?` takes the `<` only when a destination is left after it; the lazy group leaves one closing `>` to `>?`.
  const start =
    text.charAt(valueStart) === TRANSLATION_DEFINITION_ANGLE_OPEN && valueEnd > valueStart + 1
      ? valueStart + 1
      : valueStart;
  const destinationEnd =
    valueEnd - 1 > start && text.charAt(valueEnd - 1) === TRANSLATION_DEFINITION_ANGLE_CLOSE
      ? valueEnd - 1
      : valueEnd;
  return { destination: text.slice(start, destinationEnd), end };
}

/**
 * The destination of every reference definition (`[ref]: dest`, `[ref]: <dest>`), in order: the
 * first groups `matchAll` returned for the regex in the `TRANSLATION_DEFINITION_OPEN` note, read in
 * one pass. Blanks (empty lines too) may stand before the `[` and after the destination, as that regex
 * allowed; when a line fails, every line start up to its `[` fails with it and is skipped.
 */
export function definitionDestinations(text: string): string[] {
  const found: string[] = [];
  const memo: ScanMemo = { from: -1, at: -1 };
  let from = 0;
  while (from < text.length) {
    const lineStart = nextLineStart(text, from);
    if (lineStart < 0) break;
    const open = skipWhitespace(text, lineStart);
    const match =
      text.charAt(open) === TRANSLATION_DEFINITION_OPEN ? definitionAt(text, open, memo) : null;
    if (match) {
      found.push(match.destination);
      from = match.end;
    } else {
      from = open + 1;
    }
  }
  return found;
}
