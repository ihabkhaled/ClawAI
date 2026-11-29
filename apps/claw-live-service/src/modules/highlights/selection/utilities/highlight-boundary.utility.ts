// Where a clip starts and ends. Code owns every timestamp: a model's seconds are only a request, and
// the cut lands on a measured pause or scene change, or keeps the time and says HARD.

import { HighlightBoundaryQuality } from '@claw/shared-types';

import {
  HIGHLIGHT_END_AFTER_PAYOFF_MS,
  HIGHLIGHT_END_SEARCH_AFTER_MS,
  HIGHLIGHT_END_SEARCH_BEFORE_MS,
  HIGHLIGHT_LEAD_PAD_MS,
  HIGHLIGHT_PENALTY_INTO_MOMENT,
  HIGHLIGHT_PENALTY_PER_SECOND_MOVED,
  HIGHLIGHT_SETUP_LEAD_MS,
  HIGHLIGHT_SPEECH_PAUSE_MS,
  HIGHLIGHT_START_BEFORE_PAYOFF_MS,
  HIGHLIGHT_START_SEARCH_AFTER_MS,
  HIGHLIGHT_START_SEARCH_BEFORE_MS,
  HIGHLIGHT_TAIL_PAD_MS,
  HIGHLIGHT_WEIGHT_CUT_IN_SILENCE,
  HIGHLIGHT_WEIGHT_CUT_NO_SPEECH,
  HIGHLIGHT_WEIGHT_SILENCE,
  HIGHLIGHT_WEIGHT_SPEECH_EDGE,
} from '../constants/highlight-boundary.constants';
import type {
  HighlightCut,
  HighlightCutRequest,
  HighlightEdge,
  HighlightEdgePoint,
  HighlightEdgeSearch,
  HighlightSpeechLine,
  HighlightTimeline,
  HighlightTimelineSources,
} from '../types/highlight-selection.types';

export function buildHighlightTimeline(sources: HighlightTimelineSources): HighlightTimeline {
  const silentSeconds = new Set<number>();
  const cutSeconds = new Set<number>();
  for (const second of sources.signals) {
    if (second.silent) silentSeconds.add(second.second);
    if (second.cuts > 0) cutSeconds.add(second.second);
  }
  const speech = [...sources.speech].sort((first, second) => first.startMs - second.startMs);
  return { durationMs: sources.durationMs, silentSeconds, cutSeconds, speech };
}

/** The line that is being spoken at `ms`. Lines are sorted, so a binary search is enough. */
function lineAt(speech: readonly HighlightSpeechLine[], ms: number): HighlightSpeechLine | null {
  let low = 0;
  let high = speech.length - 1;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const line = speech.at(middle);
    if (line === undefined) return null;
    if (ms < line.startMs) high = middle - 1;
    else if (ms > line.endMs) low = middle + 1;
    else return line;
  }
  return null;
}

/** The silence before a line (a start) or after it (an end); the first and last line have one. */
function pauseBeside(
  speech: readonly HighlightSpeechLine[],
  index: number,
  isStart: boolean,
): number {
  const line = speech.at(index);
  // `at(-1)` would read the last line as the one before the first.
  const neighbour = isStart && index === 0 ? undefined : speech.at(isStart ? index - 1 : index + 1);
  if (line === undefined || neighbour === undefined) return HIGHLIGHT_SPEECH_PAUSE_MS;
  return isStart ? line.startMs - neighbour.endMs : neighbour.startMs - line.endMs;
}

/** Transcript edges with a real pause beside them. */
function speechPoints(timeline: HighlightTimeline, isStart: boolean): HighlightEdgePoint[] {
  return timeline.speech.flatMap((line, index) => {
    if (pauseBeside(timeline.speech, index, isStart) < HIGHLIGHT_SPEECH_PAUSE_MS) return [];
    return [{ ms: isStart ? line.startMs : line.endMs, weight: HIGHLIGHT_WEIGHT_SPEECH_EDGE }];
  });
}

/** Where a silence ends (a start) or begins (an end). */
function silencePoints(timeline: HighlightTimeline, isStart: boolean): HighlightEdgePoint[] {
  return [...timeline.silentSeconds].flatMap((second) => {
    const beside = isStart ? second + 1 : second - 1;
    if (timeline.silentSeconds.has(beside)) return [];
    return [{ ms: (isStart ? second + 1 : second) * 1_000, weight: HIGHLIGHT_WEIGHT_SILENCE }];
  });
}

function cutPoints(timeline: HighlightTimeline): HighlightEdgePoint[] {
  return [...timeline.cutSeconds].flatMap((second) => {
    const ms = second * 1_000;
    if (timeline.silentSeconds.has(second)) {
      return [{ ms, weight: HIGHLIGHT_WEIGHT_CUT_IN_SILENCE }];
    }
    return lineAt(timeline.speech, ms) === null
      ? [{ ms, weight: HIGHLIGHT_WEIGHT_CUT_NO_SPEECH }]
      : [];
  });
}

export function highlightEdgePoints(
  timeline: HighlightTimeline,
  isStart: boolean,
): HighlightEdgePoint[] {
  return [
    ...speechPoints(timeline, isStart),
    ...silencePoints(timeline, isStart),
    ...cutPoints(timeline),
  ];
}

/** The best clean point near the target, or the target itself, marked unclean. */
export function snapHighlightEdge(search: HighlightEdgeSearch): HighlightEdge {
  let best: { ms: number; score: number } | null = null;
  for (const point of search.points) {
    if (point.ms < search.fromMs || point.ms > search.toMs) continue;
    const moved = Math.abs(point.ms - search.targetMs) / 1_000;
    const cuts = search.intoMomentWhenLater
      ? point.ms > search.targetMs
      : point.ms < search.targetMs;
    const score =
      point.weight -
      moved * HIGHLIGHT_PENALTY_PER_SECOND_MOVED -
      (cuts ? HIGHLIGHT_PENALTY_INTO_MOMENT : 0);
    if (score > 0 && (best === null || score > best.score)) best = { ms: point.ms, score };
  }
  if (best !== null) return { ms: best.ms, clean: true };
  const kept = Math.min(search.toMs, Math.max(search.fromMs, search.targetMs));
  return { ms: kept, clean: false };
}

/** The first and last frame of the source are clean edges by nature. */
function padded(edge: HighlightEdge, isStart: boolean, durationMs: number): HighlightEdge {
  const pad = edge.clean ? (isStart ? -HIGHLIGHT_LEAD_PAD_MS : HIGHLIGHT_TAIL_PAD_MS) : 0;
  const ms = Math.min(durationMs, Math.max(0, Math.round(edge.ms + pad)));
  const atSourceEdge = isStart ? ms === 0 : ms === durationMs;
  return { ms, clean: edge.clean || atSourceEdge };
}

function snapStart(
  timeline: HighlightTimeline,
  targetMs: number,
  fromMs: number,
  toMs: number,
): HighlightEdge {
  if (targetMs <= 0) return { ms: 0, clean: true };
  const low = Math.max(0, fromMs);
  const edge = snapHighlightEdge({
    points: highlightEdgePoints(timeline, true),
    targetMs,
    fromMs: low,
    toMs: Math.max(low, toMs),
    intoMomentWhenLater: true,
  });
  return padded(edge, true, timeline.durationMs);
}

function snapEnd(
  timeline: HighlightTimeline,
  targetMs: number,
  fromMs: number,
  toMs: number,
): HighlightEdge {
  if (targetMs >= timeline.durationMs) return { ms: timeline.durationMs, clean: true };
  const high = Math.min(timeline.durationMs, toMs);
  const edge = snapHighlightEdge({
    points: highlightEdgePoints(timeline, false),
    targetMs,
    fromMs: Math.min(high, fromMs),
    toMs: high,
    intoMomentWhenLater: false,
  });
  return padded(edge, false, timeline.durationMs);
}

/** Grows the clip to the shortest wanted length: the tail first, then the lead. */
function lengthen(
  timeline: HighlightTimeline,
  start: HighlightEdge,
  end: HighlightEdge,
  request: HighlightCutRequest,
): [HighlightEdge, HighlightEdge] {
  const wantedEnd = Math.min(timeline.durationMs, start.ms + request.minMs);
  const grownEnd = snapEnd(
    timeline,
    Math.max(end.ms, wantedEnd),
    Math.max(end.ms, wantedEnd),
    Math.min(start.ms + request.maxMs, wantedEnd + HIGHLIGHT_END_SEARCH_AFTER_MS),
  );
  const newEnd = grownEnd.ms >= end.ms ? grownEnd : end;
  if (newEnd.ms - start.ms >= request.minMs) return [start, newEnd];
  const wantedStart = Math.max(0, newEnd.ms - request.minMs);
  const grownStart = snapStart(
    timeline,
    wantedStart,
    Math.max(newEnd.ms - request.maxMs, wantedStart - HIGHLIGHT_START_SEARCH_BEFORE_MS),
    wantedStart,
  );
  return [grownStart, newEnd];
}

/** Shrinks to the longest allowed length: the reaction first, then setup the payoff can spare. */
function shorten(
  timeline: HighlightTimeline,
  start: HighlightEdge,
  end: HighlightEdge,
  request: HighlightCutRequest,
): [HighlightEdge, HighlightEdge] {
  const earliestEnd = request.payoffMs + HIGHLIGHT_END_AFTER_PAYOFF_MS;
  const wantedEnd = Math.min(end.ms, Math.max(earliestEnd, start.ms + request.maxMs));
  let newEnd = end;
  if (wantedEnd !== end.ms) {
    const snapped = snapEnd(
      timeline,
      wantedEnd,
      Math.max(earliestEnd, wantedEnd - HIGHLIGHT_END_SEARCH_AFTER_MS),
      wantedEnd - HIGHLIGHT_TAIL_PAD_MS,
    );
    // With no clean point, the time itself is kept: no pad is taken off the payoff's reaction.
    newEnd = snapped.clean ? snapped : { ms: wantedEnd, clean: false };
  }
  if (newEnd.ms - start.ms <= request.maxMs) return [start, newEnd];
  const wantedStart = Math.max(0, newEnd.ms - request.maxMs);
  const newStart = snapStart(
    timeline,
    wantedStart,
    wantedStart + HIGHLIGHT_LEAD_PAD_MS,
    wantedStart + HIGHLIGHT_START_SEARCH_BEFORE_MS,
  );
  return [newStart, newEnd];
}

/** Keeps the clip inside the wanted length whatever the snapping did. */
function clampLength(
  timeline: HighlightTimeline,
  start: HighlightEdge,
  end: HighlightEdge,
  request: HighlightCutRequest,
): HighlightCut | null {
  let from = start;
  let to = end;
  if (to.ms - from.ms > request.maxMs) {
    from = { ms: Math.max(0, to.ms - request.maxMs), clean: false };
  }
  if (from.ms > request.payoffMs) {
    from = { ms: Math.max(0, request.payoffMs - HIGHLIGHT_START_BEFORE_PAYOFF_MS), clean: false };
    to = { ms: Math.min(timeline.durationMs, from.ms + request.maxMs), clean: false };
  }
  if (to.ms - from.ms < request.minMs) {
    to = { ms: Math.min(timeline.durationMs, from.ms + request.minMs), clean: false };
    from = { ms: Math.max(0, to.ms - request.minMs), clean: false };
  }
  // A source shorter than the shortest wanted clip holds no clip.
  if (to.ms - from.ms < request.minMs) return null;
  const boundary =
    from.clean && to.clean ? HighlightBoundaryQuality.SOFT : HighlightBoundaryQuality.HARD;
  return { startMs: from.ms, endMs: to.ms, boundary };
}

/**
 * The cut around one observed moment, inside the user's clip length. Null only when the source
 * cannot hold a clip that long.
 */
export function cutHighlightClip(
  timeline: HighlightTimeline,
  request: HighlightCutRequest,
): HighlightCut | null {
  const setup = Math.max(0, request.coreStartMs - HIGHLIGHT_SETUP_LEAD_MS);
  const latestStart = Math.max(0, request.payoffMs - HIGHLIGHT_START_BEFORE_PAYOFF_MS);
  let start = snapStart(
    timeline,
    Math.min(setup, latestStart),
    setup - HIGHLIGHT_START_SEARCH_BEFORE_MS,
    Math.min(latestStart, setup + HIGHLIGHT_START_SEARCH_AFTER_MS),
  );
  const reaction = Math.min(timeline.durationMs, request.coreEndMs);
  const earliestEnd = request.payoffMs + HIGHLIGHT_END_AFTER_PAYOFF_MS;
  let end = snapEnd(
    timeline,
    Math.max(reaction, earliestEnd),
    Math.max(earliestEnd, reaction - HIGHLIGHT_END_SEARCH_BEFORE_MS),
    Math.max(earliestEnd, reaction + HIGHLIGHT_END_SEARCH_AFTER_MS),
  );
  if (end.ms - start.ms < request.minMs) [start, end] = lengthen(timeline, start, end, request);
  if (end.ms - start.ms > request.maxMs) [start, end] = shorten(timeline, start, end, request);
  return clampLength(timeline, start, end, request);
}

/**
 * Moves one edge to another second the judges asked for, snapped to a clean point near it. Null when
 * the result would break the length or cut off the payoff.
 */
export function moveHighlightEdge(
  timeline: HighlightTimeline,
  cut: HighlightCut,
  edge: { isStart: boolean; toMs: number; payoffMs: number; minMs: number; maxMs: number },
): { startMs: number; endMs: number; clean: boolean } | null {
  const snap = edge.isStart ? snapStart : snapEnd;
  const moved = snap(
    timeline,
    edge.toMs,
    edge.toMs - HIGHLIGHT_START_SEARCH_AFTER_MS,
    edge.toMs + HIGHLIGHT_START_SEARCH_AFTER_MS,
  );
  const startMs = edge.isStart ? moved.ms : cut.startMs;
  const endMs = edge.isStart ? cut.endMs : moved.ms;
  const length = endMs - startMs;
  const fits =
    length >= edge.minMs &&
    length <= edge.maxMs &&
    startMs <= edge.payoffMs &&
    endMs >= edge.payoffMs;
  return fits ? { startMs, endMs, clean: moved.clean } : null;
}
