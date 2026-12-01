// Sentences from speech-to-text chunks that have no word times. A chunk's text is cut at its
// punctuation, each place is matched to a pause measured in the same audio, and only a place with a
// pause is somewhere a clip may be cut. Speech-to-text ends every chunk with a full stop, even in the
// middle of a sentence, so a stop at a chunk join counts only with a pause or a gap beside it.

import {
  HIGHLIGHT_LETTER_OR_DIGIT_PATTERN,
  HIGHLIGHT_LOWERCASE_PATTERN,
  HIGHLIGHT_PHRASE_MIN_WEIGHT,
  HIGHLIGHT_PHRASE_PAUSE_MS,
  HIGHLIGHT_PUNCTUATED_CHUNK_SHARE,
  HIGHLIGHT_SENTENCE_CLEAN_PAUSE_MS,
  HIGHLIGHT_SENTENCE_EDGE_SLACK_MS,
  HIGHLIGHT_SENTENCE_LONG_GAP_MS,
  HIGHLIGHT_SENTENCE_MAX_BOUNDARIES,
  HIGHLIGHT_SENTENCE_UNMEASURED_GAP_MS,
} from '../constants/highlight-sentence.constants';
import { HighlightTextEnding } from '../enums/highlight-text-ending.enum';
import { highlightPausesSchema } from '../schemas/highlight-pause.schema';
import type {
  HighlightLineOf,
  HighlightPause,
  HighlightPreparedChunk,
  HighlightSentenceLine,
  HighlightSpeechSegment,
  HighlightSpeechSpan,
  HighlightTextBoundary,
  HighlightTextUnit,
  HighlightVoicedWindow,
} from '../types/highlight-speech.types';
import { placeHighlightBoundaries } from './highlight-pause-align.utility';
import { highlightTextUnits, highlightTextWeight } from './highlight-sentence-text.utility';
import { splitHighlightRowsAtWordStops } from './highlight-word-stop.utility';

/** The part of `[from, to]` where the words are: the silence before and after them is taken off. */
function voicedWindow(
  from: number,
  to: number,
  pauses: readonly HighlightPause[],
): HighlightVoicedWindow {
  const near = pauses
    .filter(
      (pause) =>
        pause.endMs > from - HIGHLIGHT_SENTENCE_EDGE_SLACK_MS &&
        pause.startMs < to + HIGHLIGHT_SENTENCE_EDGE_SLACK_MS,
    )
    .sort((first, second) => first.startMs - second.startMs);
  let startMs = from;
  let pausedBefore = false;
  for (const pause of near) {
    if (pause.startMs > startMs + HIGHLIGHT_SENTENCE_EDGE_SLACK_MS) break;
    startMs = Math.min(to, Math.max(startMs, pause.endMs));
    pausedBefore = true;
  }
  let endMs = to;
  let pausedAfter = false;
  for (const pause of [...near].reverse()) {
    if (pause.endMs < endMs - HIGHLIGHT_SENTENCE_EDGE_SLACK_MS) break;
    endMs = Math.max(startMs, Math.min(endMs, pause.startMs));
    pausedAfter = true;
  }
  const inner = near.filter((pause) => pause.startMs > startMs && pause.endMs < endMs);
  return { startMs, endMs, inner, pausedBefore, pausedAfter };
}

/** A chunk that overlaps the one before had its repeated words removed, so its speech starts later. */
function prepare(
  segment: HighlightSpeechSegment,
  previous: HighlightSpeechSegment | undefined,
): HighlightPreparedChunk {
  const parsed = highlightPausesSchema.safeParse(segment.pauses);
  const overlapped = previous !== undefined && previous.endMs > segment.startMs;
  const from = overlapped ? Math.min(segment.endMs, previous.endMs) : segment.startMs;
  return {
    units: highlightTextUnits(segment.text),
    window: voicedWindow(from, segment.endMs, parsed.success ? parsed.data : []),
    measured: parsed.success,
    startMs: segment.startMs,
    endMs: segment.endMs,
  };
}

function hasSentenceMark(units: readonly HighlightTextUnit[]): boolean {
  return units.some((unit) => unit.ending === HighlightTextEnding.SENTENCE);
}

/**
 * Whether speech-to-text punctuates this transcript at all. Where it does, a piece without a full
 * stop went on, however it paused; only a transcript without them is cut at its pauses alone.
 */
function isPunctuated(chunks: readonly HighlightPreparedChunk[]): boolean {
  const marked = chunks.filter((chunk) => hasSentenceMark(chunk.units)).length;
  return marked > 0 && marked >= chunks.length * HIGHLIGHT_PUNCTUATED_CHUNK_SHARE;
}

/** Speech written with no full stop at all: only a long pause ends a phrase. */
function phraseLines(chunk: HighlightPreparedChunk, text: string): HighlightSentenceLine[] {
  const words = text.trim().split(/\s+/u);
  const weights = words.map((word) => highlightTextWeight(word));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const { startMs, endMs, inner } = chunk.window;
  const paused = inner.reduce((sum, pause) => sum + pause.endMs - pause.startMs, 0);
  const voiced = Math.max(1, endMs - startMs - paused);
  const lines: HighlightSentenceLine[] = [];
  let word = 0;
  let weight = 0;
  let before = 0;
  let lineStart = startMs;
  let pausedSoFar = 0;
  for (const pause of inner) {
    const length = pause.endMs - pause.startMs;
    if (length >= HIGHLIGHT_PHRASE_PAUSE_MS) {
      const target = (total * (pause.startMs - startMs - pausedSoFar)) / voiced;
      while (word < words.length && weight + (weights.at(word) ?? 0) / 2 <= target) {
        weight += weights.at(word) ?? 0;
        word += 1;
      }
      if (word > before && word < words.length) {
        lines.push({
          startMs: lineStart,
          endMs: pause.startMs,
          text: words.slice(before, word).join(' '),
          cleanStart: true,
          cleanEnd: true,
        });
        before = word;
        lineStart = pause.endMs;
      }
    }
    pausedSoFar += length;
  }
  lines.push({
    startMs: lineStart,
    endMs,
    text: words.slice(before).join(' '),
    cleanStart: true,
    cleanEnd: true,
  });
  return lines;
}

/** The places in the text where a pause may belong. Commas give way first when there are too many. */
function boundariesOf(units: readonly HighlightTextUnit[]): (HighlightTextBoundary & {
  unit: number;
})[] {
  let weightBefore = 0;
  const all = units.slice(0, -1).flatMap((unit, index) => {
    weightBefore += unit.weight;
    return unit.ending === HighlightTextEnding.NONE
      ? []
      : [{ unit: index, weightBefore, isSentence: unit.ending === HighlightTextEnding.SENTENCE }];
  });
  const kept =
    all.length > HIGHLIGHT_SENTENCE_MAX_BOUNDARIES
      ? all.filter((boundary) => boundary.isSentence)
      : all;
  return kept.slice(0, HIGHLIGHT_SENTENCE_MAX_BOUNDARIES);
}

/** The sentences of one chunk. Its first and last edge are decided by the chunks beside it. */
function sentenceLines(chunk: HighlightPreparedChunk): HighlightSentenceLine[] {
  const { units, window } = chunk;
  const total = units.reduce((sum, unit) => sum + unit.weight, 0);
  const boundaries = boundariesOf(units);
  const placed = placeHighlightBoundaries(boundaries, total, window);
  const lines: HighlightSentenceLine[] = [];
  let from = 0;
  let startMs = window.startMs;
  let cleanStart = false;
  for (const [index, boundary] of boundaries.entries()) {
    const place = placed.at(index);
    if (!boundary.isSentence || place === undefined) continue;
    lines.push({
      startMs,
      endMs: Math.max(startMs, place.stopMs),
      text: units
        .slice(from, boundary.unit + 1)
        .map((unit) => unit.text)
        .join('')
        .trim(),
      cleanStart,
      cleanEnd: place.clean,
    });
    from = boundary.unit + 1;
    startMs = Math.max(startMs, place.goMs);
    cleanStart = place.clean;
  }
  lines.push({
    startMs,
    endMs: Math.max(startMs, window.endMs),
    text: units
      .slice(from)
      .map((unit) => unit.text)
      .join('')
      .trim(),
    cleanStart,
    cleanEnd: false,
  });
  return lines;
}

function chunkLines(
  chunk: HighlightPreparedChunk,
  text: string,
  punctuated: boolean,
): HighlightSentenceLine[] {
  if (!chunk.measured) {
    // No pauses were measured: nothing is known inside the chunk.
    const whole = { startMs: chunk.startMs, endMs: chunk.endMs, text: text.trim() };
    return [{ ...whole, cleanStart: false, cleanEnd: false }];
  }
  const total = chunk.units.reduce((sum, unit) => sum + unit.weight, 0);
  const byPauses = !punctuated && total >= HIGHLIGHT_PHRASE_MIN_WEIGHT;
  const lines = byPauses ? phraseLines(chunk, text) : sentenceLines(chunk);
  return lines.filter((line) => line.text !== '');
}

function withoutPauses<T extends HighlightSpeechSegment>(
  segment: T,
): Omit<T, 'pauses' | 'wordStops'> {
  const { pauses: _pauses, wordStops: _wordStops, ...kept } = segment;
  return kept;
}

/**
 * True when the text starts with a lowercase letter: in a script with letter case, speech-to-text
 * writes one only when the sentence goes on, whatever full stop the piece before was given.
 */
function startsInLowercase(units: readonly HighlightTextUnit[]): boolean {
  const first = HIGHLIGHT_LETTER_OR_DIGIT_PATTERN.exec(units.at(0)?.text ?? '')?.[0];
  return first !== undefined && HIGHLIGHT_LOWERCASE_PATTERN.test(first);
}

/** True when a clip may be cut between two chunks. */
function isCleanJoin(
  left: HighlightPreparedChunk,
  right: HighlightPreparedChunk,
  punctuated: boolean,
): boolean {
  const gap = right.startMs - left.endMs;
  // Overlapping chunks were cut with no pause to cut at: speech-to-text ends the first with a full
  // stop whatever was said, and the second hears the same words again.
  if (gap < 0) return false;
  if (gap >= HIGHLIGHT_SENTENCE_LONG_GAP_MS) return true;
  if (startsInLowercase(right.units)) return false;
  if (!left.measured || !right.measured) return gap >= HIGHLIGHT_SENTENCE_UNMEASURED_GAP_MS;
  // Without punctuation, only silence on both sides of the join says anything.
  if (!punctuated) return left.window.pausedAfter && right.window.pausedBefore;
  if (left.units.at(-1)?.ending !== HighlightTextEnding.SENTENCE) return false;
  // The same silence as a full stop inside a piece needs, from the last word to the next one.
  return right.window.startMs - left.window.endMs >= HIGHLIGHT_SENTENCE_CLEAN_PAUSE_MS;
}

/**
 * The transcript as sentences in source order, each with the time it is spoken. Every other field of
 * a segment (its language) stays on its sentences.
 */
export function highlightSentenceLines<T extends HighlightSpeechSegment>(
  segments: readonly T[],
): HighlightLineOf<T>[] {
  const sorted = splitHighlightRowsAtWordStops(segments).sort(
    (first, second) => first.startMs - second.startMs,
  );
  const prepared = sorted.map((segment, index) => ({
    segment,
    chunk: prepare(segment, index === 0 ? undefined : sorted.at(index - 1)),
  }));
  const punctuated = isPunctuated(prepared.map(({ chunk }) => chunk));
  const all: HighlightLineOf<T>[] = [];
  let previous: HighlightPreparedChunk | null = null;
  for (const { segment, chunk } of prepared) {
    const lines: HighlightLineOf<T>[] = chunkLines(chunk, segment.text, punctuated).map((line) => ({
      ...withoutPauses(segment),
      ...line,
    }));
    const [first] = lines;
    if (first === undefined) continue;
    const clean = previous === null || isCleanJoin(previous, chunk, punctuated);
    const last = all.at(-1);
    if (last !== undefined) last.cleanEnd = clean;
    first.cleanStart = clean;
    all.push(...lines);
    previous = chunk;
  }
  const end = all.at(-1);
  if (end !== undefined) end.cleanEnd = true;
  return all;
}

/** The stretches of speech with no clean place inside: a clip may be cut anywhere between two. */
export function highlightSpeechSpans(
  lines: readonly HighlightSentenceLine[],
): HighlightSpeechSpan[] {
  const spans: HighlightSpeechSpan[] = [];
  let open: HighlightSpeechSpan | null = null;
  for (const line of lines) {
    if (open === null) {
      open = { startMs: line.startMs, endMs: line.endMs };
    } else {
      open.endMs = Math.max(open.endMs, line.endMs);
    }
    if (line.cleanEnd) {
      spans.push(open);
      open = null;
    }
  }
  if (open !== null) spans.push(open);
  return spans;
}
