// One TRANSCRIBE chunk is sent to speech-to-text in pieces of at most 12 s cut at its measured
// pauses (ADR-247). Speech-to-text gives no word times, so a full stop inside a chunk is placed by
// guesswork between the pauses; every piece edge is a second that is known. Measured on a 32 minute
// unscripted show: cuts far from an edge missed on both sides 37% of the time, near one 10%.

import { pcmToWav } from '../../../processing/utilities/wav.utility';
import type { HighlightPause } from '../../contracts/types/highlight-speech.types';
import {
  HIGHLIGHT_MIN_TAIL_MS,
  HIGHLIGHT_STT_MIN_CHUNK_MS,
  HIGHLIGHT_STT_PIECE_MAX_MS,
  HIGHLIGHT_STT_PIECE_MIN_MS,
  HIGHLIGHT_STT_PIECE_OVERLAP_MS,
  HIGHLIGHT_STT_PIECE_SEQ_BASE,
  HIGHLIGHT_STT_PIECE_SEQ_STRIDE,
} from '../constants/highlight-analysis.constants';
import type { HighlightTimeRange } from '../types/highlight-analysis.types';
import { readHighlightPcm } from './highlight-speech-pause.utility';

/** The middle of the longest pause whose middle lies in `[fromMs, toMs]`, or null. */
function longestPauseMiddle(
  pauses: readonly HighlightPause[],
  fromMs: number,
  toMs: number,
): number | null {
  let best: number | null = null;
  let bestLength = 0;
  for (const pause of pauses) {
    const middle = Math.round((pause.startMs + pause.endMs) / 2);
    const length = pause.endMs - pause.startMs;
    if (middle >= fromMs && middle <= toMs && length > bestLength) {
      best = middle;
      bestLength = length;
    }
  }
  return best;
}

/**
 * The speech-to-text pieces of a chunk, in order: each at most 12 s, cut in the longest pause at
 * least 5 s in. With no pause the next piece starts 1.5 s earlier. At most six for a 29 s chunk.
 */
export function planHighlightPieces(
  chunk: HighlightTimeRange,
  pauses: readonly HighlightPause[],
): HighlightTimeRange[] {
  const pieces: HighlightTimeRange[] = [];
  let cursor = chunk.startMs;
  while (chunk.endMs - cursor > HIGHLIGHT_STT_PIECE_MAX_MS) {
    const latest = cursor + HIGHLIGHT_STT_PIECE_MAX_MS;
    const pause = longestPauseMiddle(
      pauses,
      cursor + HIGHLIGHT_STT_PIECE_MIN_MS,
      Math.min(latest, chunk.endMs - HIGHLIGHT_MIN_TAIL_MS),
    );
    pieces.push({ startMs: cursor, endMs: pause ?? latest });
    cursor = pause ?? latest - HIGHLIGHT_STT_PIECE_OVERLAP_MS;
  }
  pieces.push({ startMs: cursor, endMs: chunk.endMs });
  return pieces;
}

/** The samples from `fromMs` to `toMs` of a 16-bit PCM WAV, as a WAV; null when unreadable. */
export function sliceHighlightWav(wav: Buffer, fromMs: number, toMs: number): Buffer | null {
  const audio = readHighlightPcm(wav);
  if (audio === null) return null;
  const frameBytes = audio.channels * 2;
  const byteAt = (ms: number): number =>
    Math.min(audio.data.length, Math.floor((ms * audio.sampleRate) / 1_000) * frameBytes);
  return pcmToWav(
    audio.data.subarray(byteAt(fromMs), byteAt(toMs)),
    audio.sampleRate,
    audio.channels,
  );
}

/** The pauses of a chunk that fall inside one piece, cut to its edges. Null stays null. */
export function highlightPiecePauses(
  pauses: readonly HighlightPause[] | null,
  piece: HighlightTimeRange,
): HighlightPause[] | null {
  if (pauses === null) return null;
  return pauses.flatMap((pause) => {
    const startMs = Math.max(pause.startMs, piece.startMs);
    const endMs = Math.min(pause.endMs, piece.endMs);
    return endMs > startMs ? [{ startMs, endMs }] : [];
  });
}

/**
 * The most pieces a source can make: chunks are at least 12 s (one spare), and a piece moves on at
 * least 5 s except a chunk's last one. The gateway bounds a job's platform-paid speech calls by it.
 */
export function maxHighlightPieces(durationMs: number): number {
  const chunks = Math.ceil(durationMs / HIGHLIGHT_STT_MIN_CHUNK_MS) + 1;
  return Math.ceil(durationMs / HIGHLIGHT_STT_PIECE_MIN_MS) + chunks;
}

/** The transcript row number of a piece. Rows of jobs transcribed before pieces count from 0. */
export function highlightPieceSeq(chunkSeq: number, index: number): number {
  return HIGHLIGHT_STT_PIECE_SEQ_BASE + chunkSeq * HIGHLIGHT_STT_PIECE_SEQ_STRIDE + index;
}
