// Which pieces are worth aligning, and what the word times of one say about its full stops.

import type { HighlightPolicySettings } from '@claw/shared-types';

import {
  HIGHLIGHT_WORD_STOP_MIN_PART_MS,
  HIGHLIGHT_WORD_STOP_SENTENCE_END_PATTERN,
} from '../../contracts/constants/highlight-word-stop.constants';
import type { HighlightWordStop } from '../../contracts/types/highlight-speech.types';
import {
  HIGHLIGHT_ANY_LETTER_PATTERN,
  HIGHLIGHT_LATIN_LETTER_PATTERN,
  HIGHLIGHT_WORD_TIMING_LANGUAGE,
  HIGHLIGHT_WORD_TIMING_MAX_AUDIO_MS,
  HIGHLIGHT_WORD_TIMING_MIN_AUDIO_MS,
  HIGHLIGHT_WORD_TIMING_MIN_LATIN_SHARE,
  HIGHLIGHT_WORD_TIMING_SAMPLE_RATE,
} from '../constants/highlight-word-timing.constants';
import type { HighlightTranscribedPiece } from '../types/highlight-analysis.types';
import type { HighlightWordTime } from '../types/highlight-word-timing.types';
import { readHighlightPcm } from './highlight-speech-pause.utility';

/** The admin's switch. A policy version that never named it has it on. */
export function isHighlightWordTimingOn(config: HighlightPolicySettings): boolean {
  return config.wordTimingEnabled ?? true;
}

export function highlightWordTokens(text: string): string[] {
  return text.split(/\s+/u).filter(Boolean);
}

/**
 * Only a row with a full stop between two words gains anything: its other edges are the piece's
 * own, which are already measured. Skipping the rest saved more than half the CPU (ADR-247).
 */
export function needsHighlightWordTimes(piece: HighlightTranscribedPiece): boolean {
  if (piece.language !== HIGHLIGHT_WORD_TIMING_LANGUAGE) return false;
  const length = piece.endMs - piece.startMs;
  const isAlignable =
    length >= HIGHLIGHT_WORD_TIMING_MIN_AUDIO_MS && length <= HIGHLIGHT_WORD_TIMING_MAX_AUDIO_MS;
  if (!isAlignable) return false;
  const letters = piece.text.match(HIGHLIGHT_ANY_LETTER_PATTERN)?.length ?? 0;
  const latin = piece.text.match(HIGHLIGHT_LATIN_LETTER_PATTERN)?.length ?? 0;
  const isLatin = letters > 0 && latin >= letters * HIGHLIGHT_WORD_TIMING_MIN_LATIN_SHARE;
  const inner = highlightWordTokens(piece.text).slice(0, -1);
  return isLatin && inner.some((token) => HIGHLIGHT_WORD_STOP_SENTENCE_END_PATTERN.test(token));
}

/** The samples of a 16 kHz mono 16-bit WAV, -1 to 1; null for anything else. */
export function highlightAlignSamples(wav: Buffer): Float32Array | null {
  const audio = readHighlightPcm(wav);
  if (audio?.channels !== 1 || audio.sampleRate !== HIGHLIGHT_WORD_TIMING_SAMPLE_RATE) return null;
  const samples = new Float32Array(Math.floor(audio.data.length / 2));
  return samples.map((_unused, index) => audio.data.readInt16LE(index * 2) / 32_768);
}

/**
 * Where each full stop inside the row falls, from the word before it to the word after it. Word
 * times count from `startMs`, the piece's first sample. A stop whose words have no time, or that
 * leaves a sliver of a row, is left to today's estimate.
 */
export function highlightWordStopsOf(
  piece: { startMs: number; endMs: number },
  tokens: readonly string[],
  times: readonly (HighlightWordTime | null)[],
): HighlightWordStop[] {
  const stops: HighlightWordStop[] = [];
  let fromMs = piece.startMs;
  for (const [index, token] of tokens.slice(0, -1).entries()) {
    if (!HIGHLIGHT_WORD_STOP_SENTENCE_END_PATTERN.test(token)) continue;
    const here = times.at(index);
    const next = times.at(index + 1);
    if (!here || !next) continue;
    const stopMs = Math.round(piece.startMs + here.endMs);
    const goMs = Math.round(piece.startMs + next.startMs);
    const fits =
      stopMs > fromMs + HIGHLIGHT_WORD_STOP_MIN_PART_MS &&
      goMs < piece.endMs - HIGHLIGHT_WORD_STOP_MIN_PART_MS &&
      goMs >= stopMs;
    if (!fits) continue;
    stops.push({ tail: tokens.length - 1 - index, stopMs, goMs });
    fromMs = goMs;
  }
  return stops;
}
