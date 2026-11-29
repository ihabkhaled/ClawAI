import type { HighlightSignalSecond } from '../../contracts/types/highlight-signal.types';
import {
  HIGHLIGHT_MIN_TAIL_MS,
  HIGHLIGHT_STT_MAX_CHUNK_MS,
  HIGHLIGHT_STT_MIN_CHUNK_MS,
  HIGHLIGHT_STT_OVERLAP_MS,
  HIGHLIGHT_STT_SKIP_QUIET_SECONDS,
} from '../constants/highlight-analysis.constants';
import type { HighlightAudioChunk } from '../types/highlight-analysis.types';

/** The seconds measured as silent with no speech. Unmeasured seconds are sent: unsure means send. */
export function quietHighlightSeconds(signals: readonly HighlightSignalSecond[]): Set<number> {
  return new Set(
    signals
      .filter((second) => second.silent && (second.speech === null || second.speech === 0))
      .map((second) => second.second),
  );
}

function quietRunFrom(quiet: ReadonlySet<number>, second: number, limit: number): number {
  let length = 0;
  while (second + length < limit && quiet.has(second + length)) length += 1;
  return length;
}

/** The middle of the longest pause between the earliest and latest allowed cut, or null. */
function bestPauseMs(quiet: ReadonlySet<number>, fromMs: number, toMs: number): number | null {
  const first = Math.ceil(fromMs / 1_000);
  const limit = Math.floor(toMs / 1_000);
  let best: number | null = null;
  let bestLength = 0;
  let second = first;
  while (second < limit) {
    const length = quietRunFrom(quiet, second, limit);
    if (length > bestLength) {
      best = Math.round((second + length / 2) * 1_000);
      bestLength = length;
    }
    second += Math.max(1, length);
  }
  return best;
}

function allQuiet(quiet: ReadonlySet<number>, startMs: number, endMs: number): boolean {
  for (let second = Math.floor(startMs / 1_000); second * 1_000 < endMs; second += 1) {
    if (!quiet.has(second)) return false;
  }
  return true;
}

/**
 * The speech-to-text chunks of a source: at most 29 s, cut in the longest pause after 12 s. With no
 * pause the next chunk starts 1.5 s earlier. Long silence is skipped. Deterministic: the same
 * length and the same quiet seconds give the same chunks.
 */
export function planHighlightChunks(
  durationMs: number,
  quiet: ReadonlySet<number>,
): HighlightAudioChunk[] {
  const chunks: HighlightAudioChunk[] = [];
  const totalSeconds = Math.ceil(durationMs / 1_000);
  let cursor = 0;
  while (durationMs - cursor >= HIGHLIGHT_MIN_TAIL_MS) {
    const second = Math.floor(cursor / 1_000);
    const silence = quietRunFrom(quiet, second, totalSeconds);
    if (silence >= HIGHLIGHT_STT_SKIP_QUIET_SECONDS) {
      cursor = (second + silence) * 1_000;
      continue;
    }
    const latest = Math.min(cursor + HIGHLIGHT_STT_MAX_CHUNK_MS, durationMs);
    const reachesEnd = latest >= durationMs;
    const pause = reachesEnd
      ? null
      : bestPauseMs(quiet, cursor + HIGHLIGHT_STT_MIN_CHUNK_MS, latest);
    const end = pause ?? latest;
    if (!allQuiet(quiet, cursor, end)) {
      chunks.push({ seq: chunks.length, startMs: cursor, endMs: end });
    }
    if (reachesEnd) break;
    cursor = pause ?? latest - HIGHLIGHT_STT_OVERLAP_MS;
  }
  return chunks;
}
