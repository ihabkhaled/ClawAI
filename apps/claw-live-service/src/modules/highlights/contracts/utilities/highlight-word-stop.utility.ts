// A row whose full stops have measured times is cut there into shorter rows, each starting and
// ending where its words do (ADR-247). The rules that read rows then work on better times; none of
// them changed. A stop that does not fit the row is ignored.

import {
  HIGHLIGHT_WORD_STOP_MIN_PART_MS,
  HIGHLIGHT_WORD_STOP_PAUSE_REACH_MS,
  HIGHLIGHT_WORD_STOP_SENTENCE_END_PATTERN,
} from '../constants/highlight-word-stop.constants';
import { highlightPausesSchema } from '../schemas/highlight-pause.schema';
import { highlightWordStopsSchema } from '../schemas/highlight-word-stop.schema';
import type {
  HighlightPause,
  HighlightSpeechSegment,
  HighlightWordSplit,
  HighlightWordStop,
} from '../types/highlight-speech.types';

/**
 * The stops that fit this text, in order. `tail` counts the words after a stop, so words trimmed
 * off the front of a row (repeated by the piece before) do not move it.
 */
function splitsOf(
  segment: HighlightSpeechSegment,
  tokens: readonly string[],
  stops: readonly HighlightWordStop[],
): HighlightWordSplit[] {
  const splits: HighlightWordSplit[] = [];
  let fromMs = segment.startMs;
  let fromToken = 0;
  for (const stop of [...stops].sort((first, second) => second.tail - first.tail)) {
    const next = tokens.length - stop.tail;
    const fits =
      next > fromToken &&
      HIGHLIGHT_WORD_STOP_SENTENCE_END_PATTERN.test(tokens.at(next - 1) ?? '') &&
      stop.stopMs > fromMs + HIGHLIGHT_WORD_STOP_MIN_PART_MS &&
      stop.goMs < segment.endMs - HIGHLIGHT_WORD_STOP_MIN_PART_MS &&
      stop.goMs >= stop.stopMs;
    if (!fits) continue;
    splits.push({ next, stopMs: stop.stopMs, goMs: stop.goMs });
    fromMs = stop.goMs;
    fromToken = next;
  }
  return splits;
}

function pausesNear(
  pauses: readonly HighlightPause[],
  startMs: number,
  endMs: number,
): HighlightPause[] {
  return pauses.flatMap((pause) => {
    const from = Math.max(pause.startMs, startMs - HIGHLIGHT_WORD_STOP_PAUSE_REACH_MS);
    const to = Math.min(pause.endMs, endMs + HIGHLIGHT_WORD_STOP_PAUSE_REACH_MS);
    return to > from ? [{ startMs: from, endMs: to }] : [];
  });
}

function splitRow<T extends HighlightSpeechSegment>(segment: T): T[] {
  const parsed = highlightWordStopsSchema.safeParse(segment.wordStops);
  if (!parsed.success) return [segment];
  const tokens = segment.text.split(/\s+/u).filter(Boolean);
  const splits = splitsOf(segment, tokens, parsed.data);
  if (splits.length === 0) return [segment];
  const pauses = highlightPausesSchema.safeParse(segment.pauses);
  const { wordStops: _wordStops, ...row } = segment;
  const edges = [
    { next: 0, stopMs: segment.startMs, goMs: segment.startMs },
    ...splits,
    { next: tokens.length, stopMs: segment.endMs, goMs: segment.endMs },
  ];
  return edges.slice(1).map((end, index) => {
    const begin = edges.at(index) ?? end;
    // `T` loses only the field that was just used.
    return {
      ...row,
      startMs: begin.goMs,
      endMs: end.stopMs,
      text: tokens.slice(begin.next, end.next).join(' '),
      pauses: pauses.success ? pausesNear(pauses.data, begin.goMs, end.stopMs) : segment.pauses,
    } as T;
  });
}

/** Rows without measured stops come back as they are. */
export function splitHighlightRowsAtWordStops<T extends HighlightSpeechSegment>(
  segments: readonly T[],
): T[] {
  return segments.flatMap((segment) => splitRow(segment));
}
