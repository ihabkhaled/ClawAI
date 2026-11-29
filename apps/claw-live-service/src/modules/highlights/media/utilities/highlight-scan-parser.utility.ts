// Folds the SCAN decode's stderr into one entry per second. Lines are read one at a time with plain
// string searches (linear, no backtracking). Only lines a filter wrote are read; ffmpeg also prints
// the file's own metadata, which starts with spaces. Whatever a hostile file prints can only skew
// the signals of its own owner's video.

import type { HighlightSignalSecond } from '../../contracts/types/highlight-signal.types';
import {
  HIGHLIGHT_SCAN_AUDIO_FRAME_TAG,
  HIGHLIGHT_SCAN_BLACK_TAG,
  HIGHLIGHT_SCAN_CUT_TAG,
  HIGHLIGHT_SCAN_FREEZE_TAG,
  HIGHLIGHT_SCAN_LOUDNESS_FLOOR_LUFS,
  HIGHLIGHT_SCAN_RANGE_SHARE,
  HIGHLIGHT_SCAN_SILENCE_TAG,
  HIGHLIGHT_SCAN_VIDEO_FRAME_TAG,
} from '../constants/highlight-scan.constants';
import type {
  HighlightScanAccumulator,
  HighlightScanParser,
  HighlightScanSecond,
  HighlightTimeRange,
} from '../types/highlight-media-module.types';

/** The number right after `key` in the line, or null. */
export function highlightNumberAfter(line: string, key: string): number | null {
  const at = line.indexOf(key);
  if (at === -1) return null;
  const rest = line.slice(at + key.length, at + key.length + 32).trimStart();
  const value = Number.parseFloat(rest);
  return Number.isFinite(value) ? value : null;
}

function secondAt(
  accumulator: HighlightScanAccumulator,
  time: number | null,
): HighlightScanSecond | null {
  return time === null || time < 0 ? null : (accumulator.seconds.at(Math.floor(time)) ?? null);
}

function readVideoFrame(accumulator: HighlightScanAccumulator, body: string): void {
  if (body.startsWith('frame:')) {
    accumulator.videoTime = highlightNumberAfter(body, 'pts_time:');
    if (accumulator.videoTime !== null) {
      accumulator.lastVideoTime = Math.max(accumulator.lastVideoTime ?? 0, accumulator.videoTime);
    }
    return;
  }
  const motion = body.startsWith('lavfi.scd.mafd=') ? highlightNumberAfter(body, 'mafd=') : null;
  const second = secondAt(accumulator, accumulator.videoTime);
  if (motion === null || second === null) return;
  second.motionSum += motion;
  second.motionCount += 1;
}

function readAudioFrame(accumulator: HighlightScanAccumulator, body: string): void {
  if (body.startsWith('frame:')) {
    accumulator.audioTime = highlightNumberAfter(body, 'pts_time:');
    return;
  }
  const loudness = body.startsWith('lavfi.r128.M=') ? highlightNumberAfter(body, 'r128.M=') : null;
  const second = secondAt(accumulator, accumulator.audioTime);
  if (loudness === null || second === null) return;
  second.loudnessSum += Math.max(loudness, HIGHLIGHT_SCAN_LOUDNESS_FLOOR_LUFS);
  second.loudnessCount += 1;
}

/** Opens or closes the last range of `ranges` (a start and its end arrive on separate lines). */
function readRange(
  ranges: HighlightTimeRange[],
  line: string,
  startKey: string,
  endKey: string,
): void {
  const start = highlightNumberAfter(line, startKey);
  if (start !== null) ranges.push({ start, end: null });
  const end = highlightNumberAfter(line, endKey);
  const open = ranges.at(-1);
  if (end !== null && open?.end === null) open.end = end;
}

/** One stderr line of the SCAN decode. */
export function readHighlightScanLine(accumulator: HighlightScanAccumulator, line: string): void {
  if (!line.startsWith('[')) return;
  const close = line.indexOf('] ');
  if (close === -1) return;
  const body = line.slice(close + 2);
  if (line.startsWith(HIGHLIGHT_SCAN_VIDEO_FRAME_TAG)) readVideoFrame(accumulator, body);
  else if (line.startsWith(HIGHLIGHT_SCAN_AUDIO_FRAME_TAG)) readAudioFrame(accumulator, body);
  else if (line.startsWith(HIGHLIGHT_SCAN_CUT_TAG)) {
    const second = secondAt(accumulator, highlightNumberAfter(body, 'lavfi.scd.time:'));
    if (second !== null) second.cuts += 1;
  } else if (line.startsWith(HIGHLIGHT_SCAN_BLACK_TAG)) {
    readRange(accumulator.black, body, 'black_start:', 'black_end:');
  } else if (line.startsWith(HIGHLIGHT_SCAN_FREEZE_TAG)) {
    readRange(accumulator.frozen, body, 'freeze_start:', 'freeze_end:');
  } else if (line.startsWith(HIGHLIGHT_SCAN_SILENCE_TAG)) {
    readRange(accumulator.silent, body, 'silence_start:', 'silence_end:');
  }
}

/**
 * Marks the seconds at least HIGHLIGHT_SCAN_RANGE_SHARE covered by the ranges. A range with no end
 * runs to the end of the scan. Each range is walked once over its own seconds.
 */
export function highlightCoveredSeconds(
  ranges: readonly HighlightTimeRange[],
  lengthSeconds: number,
): boolean[] {
  const covered = new Map<number, number>();
  for (const range of ranges) {
    const from = Math.max(0, range.start);
    const to = Math.min(lengthSeconds, range.end ?? lengthSeconds);
    for (let second = Math.floor(from); second < to; second += 1) {
      const overlap = Math.min(to, second + 1) - Math.max(from, second);
      covered.set(second, (covered.get(second) ?? 0) + Math.max(0, overlap));
    }
  }
  return Array.from({ length: Math.ceil(lengthSeconds) }, (_unused, second) => {
    const length = Math.min(1, lengthSeconds - second);
    return (covered.get(second) ?? 0) >= length * HIGHLIGHT_SCAN_RANGE_SHARE;
  });
}

function mean(sum: number, samples: number): number | null {
  return samples === 0 ? null : Math.round((sum / samples) * 1000) / 1000;
}

function foldSeconds(
  accumulator: HighlightScanAccumulator,
  lengthSeconds: number,
  firstSecond: number,
): HighlightSignalSecond[] {
  const black = highlightCoveredSeconds(accumulator.black, lengthSeconds);
  const frozen = highlightCoveredSeconds(accumulator.frozen, lengthSeconds);
  const silent = highlightCoveredSeconds(accumulator.silent, lengthSeconds);
  return accumulator.seconds.map((totals, index) => ({
    second: firstSecond + index,
    loudnessLufs: mean(totals.loudnessSum, totals.loudnessCount),
    motion: mean(totals.motionSum, totals.motionCount),
    cuts: totals.cuts,
    frozen: frozen.at(index) ?? false,
    black: black.at(index) ?? false,
    silent: silent.at(index) ?? false,
    // No speech detector runs here: not measured, never zero.
    speech: null,
  }));
}

/** A parser for one scanned range of `lengthMs`. Memory grows with the length only. */
export function createHighlightScanParser(lengthMs: number): HighlightScanParser {
  const lengthSeconds = lengthMs / 1000;
  const accumulator: HighlightScanAccumulator = {
    seconds: Array.from({ length: Math.ceil(lengthSeconds) }, () => ({
      motionSum: 0,
      motionCount: 0,
      loudnessSum: 0,
      loudnessCount: 0,
      cuts: 0,
    })),
    black: [],
    frozen: [],
    silent: [],
    videoTime: null,
    audioTime: null,
    lastVideoTime: null,
  };
  return {
    push: (line) => readHighlightScanLine(accumulator, line),
    signals: (firstSecond) => foldSeconds(accumulator, lengthSeconds, firstSecond),
    coveredMs: () =>
      accumulator.lastVideoTime === null ? 0 : Math.round(accumulator.lastVideoTime * 1000),
  };
}
