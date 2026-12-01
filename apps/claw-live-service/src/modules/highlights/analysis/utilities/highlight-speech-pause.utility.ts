// Where the voice stops inside one speech-to-text chunk. Speech-to-text gives no word times, so these
// measured gaps are what tells a sentence boundary's real second. One pass over the samples: no model,
// no second decode.

import type { HighlightPause } from '../../contracts/types/highlight-speech.types';
import {
  HIGHLIGHT_PAUSE_FLOOR_DB,
  HIGHLIGHT_PAUSE_FRAME_MS,
  HIGHLIGHT_PAUSE_HIGH_PERCENTILE,
  HIGHLIGHT_PAUSE_LEVEL_SHARE,
  HIGHLIGHT_PAUSE_LOW_PERCENTILE,
  HIGHLIGHT_PAUSE_MAX_BLIP_FRAMES,
  HIGHLIGHT_PAUSE_MAX_PER_CHUNK,
  HIGHLIGHT_PAUSE_MIN_MS,
  HIGHLIGHT_PAUSE_MIN_RANGE_DB,
  HIGHLIGHT_PAUSE_SPARSE_BELOW_DB,
  HIGHLIGHT_PAUSE_SPARSE_PERCENTILE,
  HIGHLIGHT_PCM_FULL_SCALE,
  HIGHLIGHT_WAV_BITS,
  HIGHLIGHT_WAV_PCM_FORMAT,
} from '../constants/highlight-speech-pause.constants';
import type { HighlightPcmAudio } from '../types/highlight-analysis.types';

/** The samples of a 16-bit PCM WAV, or null for anything else. Chunk sizes are read, not trusted. */
export function readHighlightPcm(wav: Buffer): HighlightPcmAudio | null {
  if (wav.length < 12 || wav.toString('ascii', 0, 4) !== 'RIFF') return null;
  if (wav.toString('ascii', 8, 12) !== 'WAVE') return null;
  let offset = 12;
  let sampleRate = 0;
  let channels = 0;
  while (offset + 8 <= wav.length) {
    const id = wav.toString('ascii', offset, offset + 4);
    const size = wav.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === 'fmt ' && size >= 16 && body + 16 <= wav.length) {
      const supported =
        wav.readUInt16LE(body) === HIGHLIGHT_WAV_PCM_FORMAT &&
        wav.readUInt16LE(body + 14) === HIGHLIGHT_WAV_BITS;
      if (!supported) return null;
      channels = wav.readUInt16LE(body + 2);
      sampleRate = wav.readUInt32LE(body + 4);
    }
    if (id === 'data') {
      if (sampleRate === 0 || channels === 0) return null;
      const data = wav.subarray(body, Math.min(wav.length, body + size));
      return { data, sampleRate, channels };
    }
    // RIFF pads every chunk to an even length.
    offset = body + size + (size % 2);
  }
  return null;
}

/** The level of every whole frame in dBFS, floored. Only the first channel is read. */
function frameLevels(audio: HighlightPcmAudio): number[] {
  const perFrame = Math.floor((audio.sampleRate * HIGHLIGHT_PAUSE_FRAME_MS) / 1_000);
  const stride = audio.channels * 2;
  const frames = perFrame === 0 ? 0 : Math.floor(audio.data.length / stride / perFrame);
  return Array.from({ length: frames }, (_unused, frame) => {
    let sum = 0;
    for (let sample = frame * perFrame; sample < (frame + 1) * perFrame; sample += 1) {
      const value = audio.data.readInt16LE(sample * stride) / HIGHLIGHT_PCM_FULL_SCALE;
      sum += value * value;
    }
    const mean = sum / perFrame;
    return mean <= 0
      ? HIGHLIGHT_PAUSE_FLOOR_DB
      : Math.max(HIGHLIGHT_PAUSE_FLOOR_DB, 10 * Math.log10(mean));
  });
}

/** The level below which a frame is quiet for this chunk, or null when nothing stands out. */
function quietBelow(levels: readonly number[]): number | null {
  const sorted = [...levels].sort((first, second) => first - second);
  const at = (share: number): number => sorted.at(Math.floor((sorted.length - 1) * share)) ?? 0;
  const high = at(HIGHLIGHT_PAUSE_HIGH_PERCENTILE);
  const usual = at(HIGHLIGHT_PAUSE_LOW_PERCENTILE);
  const low =
    high - usual < HIGHLIGHT_PAUSE_SPARSE_BELOW_DB ? at(HIGHLIGHT_PAUSE_SPARSE_PERCENTILE) : usual;
  return high - low < HIGHLIGHT_PAUSE_MIN_RANGE_DB
    ? null
    : low + (high - low) * HIGHLIGHT_PAUSE_LEVEL_SHARE;
}

/** `[first, last]` frame of each quiet run, a short blip inside one included. */
function quietRuns(levels: readonly number[], threshold: number): [number, number][] {
  const runs: [number, number][] = [];
  let first: number | null = null;
  let last = 0;
  for (const [frame, level] of levels.entries()) {
    if (level < threshold) {
      first ??= frame;
      last = frame;
    } else if (first !== null && frame - last > HIGHLIGHT_PAUSE_MAX_BLIP_FRAMES) {
      runs.push([first, last]);
      first = null;
    }
  }
  if (first !== null) runs.push([first, last]);
  return runs;
}

/**
 * The pauses of a chunk's audio as source milliseconds (`offsetMs` is where the chunk starts). Null
 * when the bytes cannot be read, which is not the same as no pause.
 */
export function highlightWavPauses(wav: Buffer, offsetMs: number): HighlightPause[] | null {
  const audio = readHighlightPcm(wav);
  if (audio === null) return null;
  const levels = frameLevels(audio);
  const threshold = quietBelow(levels);
  if (threshold === null) return [];
  return quietRuns(levels, threshold)
    .map(([first, last]) => ({
      startMs: offsetMs + first * HIGHLIGHT_PAUSE_FRAME_MS,
      endMs: offsetMs + (last + 1) * HIGHLIGHT_PAUSE_FRAME_MS,
    }))
    .filter((pause) => pause.endMs - pause.startMs >= HIGHLIGHT_PAUSE_MIN_MS)
    .slice(0, HIGHLIGHT_PAUSE_MAX_PER_CHUNK);
}
