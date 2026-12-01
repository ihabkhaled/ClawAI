// Where a clip starts and ends. Code owns every timestamp: a model's seconds are only a request. A
// clip is cut between two sentences, or on a measured pause or scene change where nobody speaks, and
// stays inside the wanted length. Only when no such pair exists does a cut fall in speech; it is
// marked so, and gives way to any clean one. Even then it falls at a measured pause when it can.

import { HighlightBoundaryQuality } from '@claw/shared-types';

import type { HighlightSpeechSpan } from '../../contracts/types/highlight-speech.types';
import { highlightMeasuredPauses } from '../../contracts/utilities/highlight-measured-pause.utility';
import {
  highlightSentenceLines,
  highlightSpeechSpans,
} from '../../contracts/utilities/highlight-sentence.utility';
import {
  HIGHLIGHT_END_AFTER_PAYOFF_MS,
  HIGHLIGHT_LEAD_PAD_MS,
  HIGHLIGHT_MOVE_SEARCH_MS,
  HIGHLIGHT_PENALTY_BREATH_MS,
  HIGHLIGHT_PENALTY_FREE_POINT_MS,
  HIGHLIGHT_PENALTY_SHORT_PAUSE_MS,
  HIGHLIGHT_PENALTY_SIGNAL_POINT_MS,
  HIGHLIGHT_PROMO_TOLERANCE_MS,
  HIGHLIGHT_SETUP_LEAD_MS,
  HIGHLIGHT_SHORT_PAUSE_MS,
  HIGHLIGHT_START_BEFORE_PAYOFF_MS,
  HIGHLIGHT_TAIL_PAD_MS,
} from '../constants/highlight-boundary.constants';
import type {
  HighlightCut,
  HighlightCutRequest,
  HighlightEdgePoint,
  HighlightSpan,
  HighlightTimeline,
  HighlightTimelineSources,
} from '../types/highlight-selection.types';
import { bestHighlightPair } from './highlight-cut-pair.utility';
import { highlightPromoSpans } from './highlight-promo.utility';

export function buildHighlightTimeline(sources: HighlightTimelineSources): HighlightTimeline {
  const silentSeconds = new Set<number>();
  const cutSeconds = new Set<number>();
  for (const second of sources.signals) {
    if (second.silent) silentSeconds.add(second.second);
    if (second.cuts > 0) cutSeconds.add(second.second);
  }
  const lines = highlightSentenceLines(sources.speech);
  return {
    durationMs: sources.durationMs,
    silentSeconds,
    cutSeconds,
    speech: highlightSpeechSpans(lines),
    promos: highlightPromoSpans(lines, sources.durationMs),
    pauses: highlightMeasuredPauses(sources.speech),
  };
}

/** True when `ms` is strictly inside speech. Spans are sorted, so a binary search is enough. */
export function isHighlightMidSpeech(timeline: HighlightTimeline, ms: number): boolean {
  let low = 0;
  let high = timeline.speech.length - 1;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const span = timeline.speech.at(middle);
    if (span === undefined) return false;
    if (ms <= span.startMs) high = middle - 1;
    else if (ms >= span.endMs) low = middle + 1;
    else return true;
  }
  return false;
}

/** Just before a sentence starts (a start) or just after it ends (an end). */
function speechPoints(timeline: HighlightTimeline, isStart: boolean): HighlightEdgePoint[] {
  return timeline.speech.map((span, index) => {
    // `at(-1)` would read the last span as the one before the first.
    const previous = index === 0 ? undefined : timeline.speech.at(index - 1);
    const next = timeline.speech.at(index + 1);
    const ms = isStart
      ? Math.max(previous?.endMs ?? 0, span.startMs - HIGHLIGHT_LEAD_PAD_MS)
      : Math.min(next?.startMs ?? timeline.durationMs, span.endMs + HIGHLIGHT_TAIL_PAD_MS);
    const pauseMs = isStart ? pauseBetween(previous, span) : pauseBetween(span, next);
    const short = pauseMs !== null && pauseMs < HIGHLIGHT_SHORT_PAUSE_MS;
    return { ms, penaltyMs: short ? HIGHLIGHT_PENALTY_SHORT_PAUSE_MS : 0, clean: true };
  });
}

/** The silence between two stretches of speech; null at the first or last one. */
function pauseBetween(
  before: HighlightSpeechSpan | undefined,
  after: HighlightSpeechSpan | undefined,
): number | null {
  return before === undefined || after === undefined ? null : after.startMs - before.endMs;
}

/** Where a silence ends (a start) or begins (an end), and every scene change, with the pads. */
function signalPoints(timeline: HighlightTimeline, isStart: boolean): HighlightEdgePoint[] {
  const silences = [...timeline.silentSeconds].flatMap((second) => {
    const beside = isStart ? second + 1 : second - 1;
    if (timeline.silentSeconds.has(beside)) return [];
    return [(isStart ? second + 1 : second) * 1_000];
  });
  const cuts = [...timeline.cutSeconds].map((second) => second * 1_000);
  const pad = isStart ? -HIGHLIGHT_LEAD_PAD_MS : HIGHLIGHT_TAIL_PAD_MS;
  return [...silences, ...cuts]
    .filter((ms) => !isHighlightMidSpeech(timeline, ms))
    .map((ms) => ({ ms: ms + pad, penaltyMs: HIGHLIGHT_PENALTY_SIGNAL_POINT_MS, clean: true }));
}

/** Every place a start or an end may go without cutting into speech. */
export function highlightEdgePoints(
  timeline: HighlightTimeline,
  isStart: boolean,
): HighlightEdgePoint[] {
  // The first and last frame of the source are clean edges by nature.
  const sourceEdge = { ms: isStart ? 0 : timeline.durationMs, penaltyMs: 0, clean: true };
  return [...speechPoints(timeline, isStart), ...signalPoints(timeline, isStart), sourceEdge]
    .map((point) => ({ ...point, ms: Math.round(point.ms) }))
    .filter(
      (point) =>
        point.ms >= 0 &&
        point.ms <= timeline.durationMs &&
        !isHighlightMidSpeech(timeline, point.ms),
    )
    .sort((first, second) => first.ms - second.ms);
}

/** Just before a measured pause ends (a start) or just after it begins (an end). */
function breathPoints(timeline: HighlightTimeline, isStart: boolean): HighlightEdgePoint[] {
  return timeline.pauses.map((pause) => {
    const ms = isStart
      ? Math.max(pause.startMs, pause.endMs - HIGHLIGHT_LEAD_PAD_MS)
      : Math.min(pause.endMs, pause.startMs + HIGHLIGHT_TAIL_PAD_MS);
    const short = pause.endMs - pause.startMs < HIGHLIGHT_SHORT_PAUSE_MS;
    const penaltyMs = HIGHLIGHT_PENALTY_BREATH_MS + (short ? HIGHLIGHT_PENALTY_SHORT_PAUSE_MS : 0);
    return { ms, penaltyMs, clean: false };
  });
}

/**
 * When no two clean places fit: a sentence end where one does, else a breath, so no word is
 * chopped. Null when not even pauses fit the length.
 */
function breathCut(
  timeline: HighlightTimeline,
  aim: HighlightSpan,
  request: HighlightCutRequest,
): HighlightSpan | null {
  const inOrder = (isStart: boolean): HighlightEdgePoint[] =>
    [...highlightEdgePoints(timeline, isStart), ...breathPoints(timeline, isStart)].sort(
      (first, second) => first.ms - second.ms,
    );
  const pair = bestHighlightPair({
    starts: inOrder(true),
    ends: inOrder(false),
    aim,
    request,
    allowed: (span) => !touchesHighlightPromo(timeline, span),
  });
  return pair === null ? null : { startMs: pair.start.ms, endMs: pair.end.ms };
}

/** The aimed second itself, when nobody speaks there. Not measured, so the cut is not SOFT. */
function freePoint(timeline: HighlightTimeline, ms: number): HighlightEdgePoint[] {
  return isHighlightMidSpeech(timeline, ms)
    ? []
    : [{ ms, penaltyMs: HIGHLIGHT_PENALTY_FREE_POINT_MS, clean: false }];
}

export function touchesHighlightPromo(timeline: HighlightTimeline, span: HighlightSpan): boolean {
  return timeline.promos.some(
    (promo) =>
      Math.min(span.endMs, promo.endMs) - Math.max(span.startMs, promo.startMs) >
      HIGHLIGHT_PROMO_TOLERANCE_MS,
  );
}

/** The clip as it would be cut with no places to cut at: the setup, the moment and its reaction. */
function aimedSpan(timeline: HighlightTimeline, request: HighlightCutRequest): HighlightSpan {
  const setup = Math.max(0, request.coreStartMs - HIGHLIGHT_SETUP_LEAD_MS);
  const latestStart = Math.max(0, request.payoffMs - HIGHLIGHT_START_BEFORE_PAYOFF_MS);
  const earliestEnd = request.payoffMs + HIGHLIGHT_END_AFTER_PAYOFF_MS;
  let startMs = Math.min(setup, latestStart);
  let endMs = Math.min(timeline.durationMs, Math.max(request.coreEndMs, earliestEnd));
  if (endMs - startMs > request.maxMs) {
    // The reaction goes first, then setup the payoff can spare.
    endMs = Math.min(timeline.durationMs, Math.max(earliestEnd, startMs + request.maxMs));
    startMs = Math.max(startMs, endMs - request.maxMs);
  }
  if (endMs - startMs < request.minMs) {
    // The tail grows first, then the lead.
    endMs = Math.min(timeline.durationMs, startMs + request.minMs);
    startMs = Math.max(0, endMs - request.minMs);
  }
  return { startMs, endMs };
}

/**
 * The cut around one observed moment, inside the user's clip length. Null when the source cannot
 * hold a clip that long, or the moment is in an outro or sponsor part.
 */
export function cutHighlightClip(
  timeline: HighlightTimeline,
  request: HighlightCutRequest,
): HighlightCut | null {
  const { payoffMs } = request;
  if (timeline.promos.some((promo) => payoffMs >= promo.startMs && payoffMs < promo.endMs)) {
    return null;
  }
  const aim = aimedSpan(timeline, request);
  if (aim.endMs - aim.startMs < request.minMs) return null;
  const pair = bestHighlightPair({
    starts: [...highlightEdgePoints(timeline, true), ...freePoint(timeline, aim.startMs)],
    ends: [...highlightEdgePoints(timeline, false), ...freePoint(timeline, aim.endMs)],
    aim,
    request,
    allowed: (span) => !touchesHighlightPromo(timeline, span),
  });
  if (pair !== null) {
    const boundary =
      pair.start.clean && pair.end.clean
        ? HighlightBoundaryQuality.SOFT
        : HighlightBoundaryQuality.HARD;
    return { startMs: pair.start.ms, endMs: pair.end.ms, boundary, midSpeech: false };
  }
  const forced = breathCut(timeline, aim, request) ?? aim;
  if (touchesHighlightPromo(timeline, forced)) return null;
  const midSpeech =
    isHighlightMidSpeech(timeline, forced.startMs) || isHighlightMidSpeech(timeline, forced.endMs);
  return { ...forced, boundary: HighlightBoundaryQuality.HARD, midSpeech };
}

/** The clean place nearest to a judge's second, else that second when nobody speaks there. */
function nearestEdge(
  timeline: HighlightTimeline,
  isStart: boolean,
  toMs: number,
): HighlightEdgePoint | null {
  let best: HighlightEdgePoint | null = null;
  for (const point of highlightEdgePoints(timeline, isStart)) {
    const away = Math.abs(point.ms - toMs);
    if (away > HIGHLIGHT_MOVE_SEARCH_MS) continue;
    if (best === null || away < Math.abs(best.ms - toMs)) best = point;
  }
  return best ?? freePoint(timeline, toMs)[0] ?? null;
}

/**
 * Moves one edge to another second the judges asked for. Null when that would cut into speech or an
 * outro, break the length or cut off the payoff: the clip then keeps the edge it had.
 */
export function moveHighlightEdge(
  timeline: HighlightTimeline,
  cut: HighlightCut,
  edge: { isStart: boolean; toMs: number; payoffMs: number; minMs: number; maxMs: number },
): { startMs: number; endMs: number; clean: boolean } | null {
  const moved = nearestEdge(timeline, edge.isStart, edge.toMs);
  if (moved === null) return null;
  const startMs = edge.isStart ? moved.ms : cut.startMs;
  const endMs = edge.isStart ? cut.endMs : moved.ms;
  const length = endMs - startMs;
  const fits =
    length >= edge.minMs &&
    length <= edge.maxMs &&
    startMs <= edge.payoffMs &&
    endMs >= edge.payoffMs &&
    !touchesHighlightPromo(timeline, { startMs, endMs });
  return fits ? { startMs, endMs, clean: moved.clean } : null;
}
