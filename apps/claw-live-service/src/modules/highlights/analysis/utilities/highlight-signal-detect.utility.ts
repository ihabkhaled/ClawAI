import { HIGHLIGHT_OBSERVATION_MAX_EVENTS } from '../../contracts/constants/highlight-schema.constants';
import type { HighlightObservationEvent } from '../../contracts/schemas/highlight-observation-event.schema';
import type { HighlightSignalSecond } from '../../contracts/types/highlight-signal.types';
import {
  HIGHLIGHT_CUT_BURST,
  HIGHLIGHT_CUT_WINDOW_SECONDS,
  HIGHLIGHT_DETECT_MAD_SCALE,
  HIGHLIGHT_DETECT_MIN_SAMPLES,
  HIGHLIGHT_DETECT_RADIUS_SECONDS,
  HIGHLIGHT_EVENT_MERGE_GAP_SECONDS,
  HIGHLIGHT_LOCAL_TAG_CUTS,
  HIGHLIGHT_LOCAL_TAG_LOUD,
  HIGHLIGHT_LOCAL_TAG_MOTION,
  HIGHLIGHT_LOCAL_TAG_ONSET,
  HIGHLIGHT_LOCAL_WHY,
  HIGHLIGHT_LOUD_MIN_SPREAD,
  HIGHLIGHT_LOUD_Z,
  HIGHLIGHT_MOTION_MIN_SPREAD_RATIO,
  HIGHLIGHT_MOTION_Z,
  HIGHLIGHT_ONSET_LOOKBACK_SECONDS,
  HIGHLIGHT_ONSET_RISE_LU,
} from '../constants/highlight-signal-detect.constants';
import type { HighlightSignalFlag } from '../types/highlight-analysis.types';

function median(sorted: readonly number[]): number {
  const middle = Math.floor(sorted.length / 2);
  const upper = sorted.at(middle) ?? 0;
  return sorted.length % 2 === 1 ? upper : (upper + (sorted.at(middle - 1) ?? 0)) / 2;
}

function strength(value: number): number {
  return Math.min(9, Math.max(1, Math.round(value)));
}

/**
 * How far a value stands above its surroundings, in robust standard deviations: the median and the
 * median absolute deviation, so one loud moment does not hide the next one.
 */
function robustScore(value: number, around: readonly number[], minSpread: number): number {
  const sorted = [...around].sort((first, second) => first - second);
  const middle = median(sorted);
  const deviations = sorted.map((sample) => Math.abs(sample - middle));
  deviations.sort((first, second) => first - second);
  const spread = Math.max(HIGHLIGHT_DETECT_MAD_SCALE * median(deviations), minSpread);
  return spread > 0 ? (value - middle) / spread : 0;
}

/** The measured values of one signal within the radius of `index` (seconds are sorted). */
function surroundings(
  seconds: readonly HighlightSignalSecond[],
  index: number,
  read: (second: HighlightSignalSecond) => number | null,
): number[] {
  const centre = seconds.at(index)?.second ?? 0;
  const values: number[] = [];
  for (const step of [-1, 1]) {
    let at = step === -1 ? index - 1 : index;
    while (at >= 0 && at < seconds.length) {
      const sample = seconds.at(at);
      const away = Math.abs((sample?.second ?? centre) - centre);
      if (sample === undefined || away > HIGHLIGHT_DETECT_RADIUS_SECONDS) break;
      const value = read(sample);
      if (value !== null) values.push(value);
      at += step;
    }
  }
  return values;
}

function loudFlags(
  seconds: readonly HighlightSignalSecond[],
  index: number,
  current: HighlightSignalSecond,
): HighlightSignalFlag[] {
  if (current.loudnessLufs === null || current.silent) return [];
  const around = surroundings(seconds, index, (second) => second.loudnessLufs);
  if (around.length < HIGHLIGHT_DETECT_MIN_SAMPLES) return [];
  const flags: HighlightSignalFlag[] = [];
  const score = robustScore(current.loudnessLufs, around, HIGHLIGHT_LOUD_MIN_SPREAD);
  if (score >= HIGHLIGHT_LOUD_Z) {
    flags.push({
      second: current.second,
      tag: HIGHLIGHT_LOCAL_TAG_LOUD,
      strength: strength(score * 2),
    });
  }
  const before = seconds
    .slice(Math.max(0, index - HIGHLIGHT_ONSET_LOOKBACK_SECONDS), index)
    .flatMap((second) => (second.loudnessLufs === null ? [] : [second.loudnessLufs]));
  if (before.length === 0) return flags;
  const rise = current.loudnessLufs - before.reduce((sum, value) => sum + value, 0) / before.length;
  if (rise >= HIGHLIGHT_ONSET_RISE_LU) {
    flags.push({
      second: current.second,
      tag: HIGHLIGHT_LOCAL_TAG_ONSET,
      strength: strength(rise / 2),
    });
  }
  return flags;
}

function motionFlags(
  seconds: readonly HighlightSignalSecond[],
  index: number,
  current: HighlightSignalSecond,
): HighlightSignalFlag[] {
  if (current.motion === null) return [];
  const around = surroundings(seconds, index, (second) => second.motion);
  if (around.length < HIGHLIGHT_DETECT_MIN_SAMPLES) return [];
  const sorted = [...around].sort((first, second) => first - second);
  const minSpread = Math.abs(median(sorted)) * HIGHLIGHT_MOTION_MIN_SPREAD_RATIO;
  const score = robustScore(current.motion, sorted, minSpread);
  return score >= HIGHLIGHT_MOTION_Z
    ? [{ second: current.second, tag: HIGHLIGHT_LOCAL_TAG_MOTION, strength: strength(score * 2) }]
    : [];
}

function cutFlags(
  seconds: readonly HighlightSignalSecond[],
  index: number,
  current: HighlightSignalSecond,
): HighlightSignalFlag[] {
  if (current.cuts === 0) return [];
  const cuts = seconds
    .slice(Math.max(0, index - HIGHLIGHT_CUT_WINDOW_SECONDS + 1), index + 1)
    .filter((second) => current.second - second.second < HIGHLIGHT_CUT_WINDOW_SECONDS)
    .reduce((sum, second) => sum + second.cuts, 0);
  return cuts >= HIGHLIGHT_CUT_BURST
    ? [{ second: current.second, tag: HIGHLIGHT_LOCAL_TAG_CUTS, strength: strength(cuts) }]
    : [];
}

/** Neighbouring flags as events: tags joined, the strongest strength, the covered range. */
function mergeFlags(flags: readonly HighlightSignalFlag[]): HighlightObservationEvent[] {
  const groups: HighlightSignalFlag[][] = [];
  for (const flag of flags) {
    const group = groups.at(-1);
    const last = group?.at(-1);
    if (group && last && flag.second - last.second <= HIGHLIGHT_EVENT_MERGE_GAP_SECONDS) {
      group.push(flag);
    } else {
      groups.push([flag]);
    }
  }
  return groups.map((group) => {
    const tags = [...new Set(group.map((flag) => flag.tag))];
    const first = group[0]?.second ?? 0;
    return {
      fromMs: first * 1_000,
      toMs: ((group.at(-1)?.second ?? first) + 1) * 1_000,
      tags,
      intensity: Math.max(...group.map((flag) => flag.strength)),
      why: `${HIGHLIGHT_LOCAL_WHY}${tags.join(', ')}`,
    };
  });
}

/** The strongest events, back in time order. */
export function strongestHighlightEvents(
  events: readonly HighlightObservationEvent[],
  max: number = HIGHLIGHT_OBSERVATION_MAX_EVENTS,
): HighlightObservationEvent[] {
  return [...events]
    .sort((first, second) => second.intensity - first.intensity || first.fromMs - second.fromMs)
    .slice(0, max)
    .sort((first, second) => first.fromMs - second.fromMs);
}

/**
 * The seconds of `[fromSecond, toSecond)` that stand out: loudness, sudden sound, motion and bursts
 * of cuts. `signals` may reach past the range, so its edges have surroundings. Black and frozen
 * seconds are never flagged.
 */
export function detectHighlightSignalEvents(
  signals: readonly HighlightSignalSecond[],
  fromSecond: number,
  toSecond: number,
): HighlightObservationEvent[] {
  const sorted = [...signals].sort((first, second) => first.second - second.second);
  const flags: HighlightSignalFlag[] = [];
  for (const [index, current] of sorted.entries()) {
    const inRange = current.second >= fromSecond && current.second < toSecond;
    if (!inRange || current.black || current.frozen) continue;
    flags.push(
      ...loudFlags(sorted, index, current),
      ...motionFlags(sorted, index, current),
      ...cutFlags(sorted, index, current),
    );
  }
  return strongestHighlightEvents(mergeFlags(flags));
}
