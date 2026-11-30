// A transcript line is one speech chunk of up to 29 s, with no word timing. This keeps the part of a
// line that is spoken inside a time range. Captions, clip copy and judges all read speech through it.

import { HIGHLIGHT_OPENING_PUNCTUATION_PATTERN } from '../constants/highlight-speech.constants';
import type { HighlightTimedText } from '../types/highlight-speech.types';

const wordSegmenter = new Intl.Segmenter(undefined, { granularity: 'word' });

/**
 * The line's words, each with the punctuation and space that follow it, so that joining them gives
 * the line back. Intl.Segmenter also finds words in text written without spaces.
 */
function pieces(text: string): string[] {
  const found: string[] = [];
  let opening = '';
  for (const part of wordSegmenter.segment(text)) {
    if (part.isWordLike === true) {
      found.push(`${opening}${part.segment}`);
      opening = '';
    } else if (found.length === 0 || HIGHLIGHT_OPENING_PUNCTUATION_PATTERN.test(part.segment)) {
      opening += part.segment;
    } else {
      found[found.length - 1] += part.segment;
    }
  }
  if (opening !== '') found.push(opening);
  return found;
}

/**
 * The part of `line` spoken inside `[fromMs, toMs]`, or null when none of it is. A word is placed
 * by its share of the line's characters (speech runs at a near steady pace), and it belongs to the
 * range when its middle does. This is an estimate: it is right to about a second, never to a word.
 * The caller bounds the text's length first.
 */
export function highlightSpeechWithin(
  line: HighlightTimedText,
  fromMs: number,
  toMs: number,
): HighlightTimedText | null {
  if (line.endMs <= fromMs || line.startMs >= toMs) return null;
  if (line.startMs >= fromMs && line.endMs <= toMs) return line;
  const words = pieces(line.text);
  const total = words.reduce((sum, word) => sum + word.length, 0);
  if (total === 0) return null;
  const msPerCharacter = (line.endMs - line.startMs) / total;
  let offset = 0;
  let first: number | null = null;
  let last = 0;
  let kept = '';
  for (const word of words) {
    const middle = line.startMs + (offset + word.length / 2) * msPerCharacter;
    if (middle >= fromMs && middle <= toMs) {
      first ??= offset;
      last = offset + word.length;
      kept += word;
    }
    offset += word.length;
  }
  if (first === null) return null;
  return {
    startMs: Math.max(fromMs, Math.round(line.startMs + first * msPerCharacter)),
    endMs: Math.min(toMs, Math.round(line.startMs + last * msPerCharacter)),
    text: kept.trim(),
  };
}
