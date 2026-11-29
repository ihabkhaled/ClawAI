import {
  STEP_SECRET_ASSIGNMENT,
  STEP_SECRET_DOUBLE_QUOTE,
  STEP_SECRET_ESCAPE,
  STEP_SECRET_KEY_MAX_CHARS,
  STEP_SECRET_KEY_SUFFIX,
  STEP_SECRET_LINE_TERMINATORS,
  STEP_SECRET_QUOTES,
  STEP_SECRET_RUN_CHARACTER,
  STEP_SECRET_SINGLE_QUOTE,
  STEP_SECRET_WORD_CHARACTER,
} from '../constants/step-recorder.constants';
import type { TextRange } from '../types/citation-marker.types';
import { isWhitespace } from './whitespace.utility';

function isRunCharacter(character: string): boolean {
  return STEP_SECRET_RUN_CHARACTER.test(character);
}

function skipWhitespace(text: string, from: number): number {
  let index = from;
  while (index < text.length && isWhitespace(text.charAt(index))) index += 1;
  return index;
}

/** End of `"(?:[^"\\]|\\.)*"` opening at `from`, or -1 when it never closes. */
function doubleQuotedEnd(text: string, from: number): number {
  let index = from + 1;
  while (index < text.length) {
    const character = text.charAt(index);
    if (character === STEP_SECRET_DOUBLE_QUOTE) return index + 1;
    if (character === STEP_SECRET_ESCAPE) {
      // `\\.` needs a character after the backslash, and `.` matches no line terminator.
      if (index + 1 >= text.length || STEP_SECRET_LINE_TERMINATORS.has(text.charAt(index + 1))) {
        return -1;
      }
      index += 2;
    } else {
      index += 1;
    }
  }
  return -1;
}

/** End of the value that starts at `from`, in the regex's order: `"..."`, `'...'`, then `\S+`. */
function valueEnd(text: string, from: number): number {
  if (from >= text.length) return -1;
  const opening = text.charAt(from);
  if (opening === STEP_SECRET_DOUBLE_QUOTE) {
    const end = doubleQuotedEnd(text, from);
    if (end >= 0) return end;
  } else if (opening === STEP_SECRET_SINGLE_QUOTE) {
    const close = text.indexOf(STEP_SECRET_SINGLE_QUOTE, from + 1);
    if (close >= 0) return close + 1;
  }
  let end = from;
  while (end < text.length && !isWhitespace(text.charAt(end))) end += 1;
  return end;
}

/**
 * The match for one maximal run of word characters and hyphens `[runStart, runEnd)`, or null: the
 * run ends with a key word, then an optional quote, blanks, `:` or `=`, blanks and a value. It starts
 * at the run's first word character (the `\b`), or at a quote just before the run when the run starts
 * with a word character and that quote was not used by the previous match (`minStart`).
 */
function keyedSecretAt(text: string, run: TextRange, minStart: number): TextRange | null {
  const tail = text.slice(Math.max(run.start, run.end - STEP_SECRET_KEY_MAX_CHARS), run.end);
  if (!STEP_SECRET_KEY_SUFFIX.test(tail)) return null;
  let cursor = run.end;
  if (STEP_SECRET_QUOTES.has(text.charAt(cursor))) cursor += 1;
  cursor = skipWhitespace(text, cursor);
  if (cursor >= text.length || !STEP_SECRET_ASSIGNMENT.has(text.charAt(cursor))) return null;
  const end = valueEnd(text, skipWhitespace(text, cursor + 1));
  if (end < 0) return null;
  let first = run.start;
  while (!STEP_SECRET_WORD_CHARACTER.test(text.charAt(first))) first += 1;
  const quoted =
    first === run.start &&
    run.start - 1 >= minStart &&
    STEP_SECRET_QUOTES.has(text.charAt(run.start - 1));
  return { start: quoted ? run.start - 1 : first, end };
}

/**
 * Replaces every `name = value` secret (`api_key=...`, `"token": "..."`, `password: '...'`) with
 * `mark`: the same matches, left to right, as the regex in the `STEP_SECRET_KEY_SUFFIX` note, in
 * one pass over the text.
 */
export function redactKeyedSecrets(text: string, mark: string): string {
  let output = '';
  let copied = 0;
  let index = 0;
  while (index < text.length) {
    if (!isRunCharacter(text.charAt(index))) {
      index += 1;
      continue;
    }
    let runEnd = index + 1;
    while (runEnd < text.length && isRunCharacter(text.charAt(runEnd))) runEnd += 1;
    const match = keyedSecretAt(text, { start: index, end: runEnd }, copied);
    if (match) {
      output += text.slice(copied, match.start) + mark;
      copied = match.end;
      index = match.end;
    } else {
      index = runEnd;
    }
  }
  return output + text.slice(copied);
}
