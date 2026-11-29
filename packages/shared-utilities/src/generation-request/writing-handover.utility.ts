import {
  MENTION_WRITING_HANDOVER_CONNECTORS,
  MENTION_WRITING_HANDOVER_PUNCTUATION,
} from './generation-mention.constants';
import type { WritingHandover } from './generation-request.types';

/** A whitespace character as a regular expression's `\s` reads it (`trim` removes the same set). */
function isWhitespace(text: string, index: number): boolean {
  const char = text.charAt(index);
  return char.length > 0 && char.trim().length === 0;
}

/** The index of the first character that is not whitespace, at or after `from`. */
function skipWhitespace(text: string, from: number): number {
  let index = from;
  while (isWhitespace(text, index)) {
    index += 1;
  }
  return index;
}

/** The end of one connector at `start` (its words, then at least one space), or null. */
function connectorEnd(text: string, start: number, words: readonly string[]): number | null {
  let index = start;
  for (const word of words) {
    if (index > start) {
      const next = skipWhitespace(text, index);
      if (next === index) {
        return null;
      }
      index = next;
    }
    if (!text.startsWith(word, index)) {
      return null;
    }
    index += word.length;
  }
  const end = skipWhitespace(text, index);
  return end > index ? end : null;
}

/** The end of the first connector (in list order) that starts at `start`, or null. */
function firstConnectorEnd(text: string, start: number): number | null {
  for (const words of MENTION_WRITING_HANDOVER_CONNECTORS) {
    const end = connectorEnd(text, start, words);
    if (end !== null) {
      return end;
    }
  }
  return null;
}

/**
 * Every place a lower-cased writing sentence hands over to a separate request: a comma or semicolon
 * (spaces may follow) or a run of spaces, then a connector ("and then", "puis", "ثم"…), then a
 * space. The same matches, in the same order, as the regex it replaces, found in one pass: a run of
 * spaces that is not followed by a connector is skipped as a whole instead of being re-read from each
 * of its characters (2026-11-29).
 */
export function writingHandovers(lower: string): WritingHandover[] {
  const found: WritingHandover[] = [];
  let index = 0;
  while (index < lower.length) {
    const startsWithPunctuation = MENTION_WRITING_HANDOVER_PUNCTUATION.has(lower.charAt(index));
    if (!startsWithPunctuation && !isWhitespace(lower, index)) {
      index += 1;
      continue;
    }
    // After a comma the spaces are optional; a match that starts at a space owns the whole run.
    const connectorStart = skipWhitespace(lower, startsWithPunctuation ? index + 1 : index);
    const end = firstConnectorEnd(lower, connectorStart);
    if (end === null) {
      // Every start inside the same run of spaces reaches the same connector position and fails too.
      index = Math.max(connectorStart, index + 1);
      continue;
    }
    found.push({ index, text: lower.slice(index, end) });
    index = end;
  }
  return found;
}
