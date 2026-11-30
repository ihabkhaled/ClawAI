// Which measured pause is which full stop or comma. The expected second of a place in the text is
// its share of the chunk's letters over the time somebody speaks (pauses taken out); a monotonic
// match then gives each place the pause that fits it best, or none. Places without a pause are
// placed between their matched neighbours: an estimate, never a place to cut.

import {
  HIGHLIGHT_ALIGN_CLAUSE_BONUS,
  HIGHLIGHT_ALIGN_DRIFT_SCALE_MS,
  HIGHLIGHT_ALIGN_MAX_DEVIATION_MS,
  HIGHLIGHT_ALIGN_MAX_DRIFT_MS,
  HIGHLIGHT_ALIGN_PAUSE_BONUS_MAX_MS,
  HIGHLIGHT_ALIGN_PAUSE_BONUS_PER_SECOND,
  HIGHLIGHT_ALIGN_RIVAL_LONGER,
  HIGHLIGHT_ALIGN_RIVAL_WINDOW_MS,
  HIGHLIGHT_ALIGN_SENTENCE_BONUS,
  HIGHLIGHT_ALIGN_SKIP_CLAUSE,
  HIGHLIGHT_ALIGN_SKIP_SENTENCE,
  HIGHLIGHT_SENTENCE_CLEAN_PAUSE_MS,
} from '../constants/highlight-sentence.constants';
import type {
  HighlightPauseAnchor,
  HighlightPauseSpot,
  HighlightPlacedBoundary,
  HighlightTextBoundary,
  HighlightVoicedWindow,
} from '../types/highlight-speech.types';

/** Each inner pause at its place on the voiced time line. */
function spotsOf(window: HighlightVoicedWindow): HighlightPauseSpot[] {
  let paused = 0;
  return window.inner.map((pause) => {
    const at = pause.startMs - window.startMs - paused;
    paused += pause.endMs - pause.startMs;
    return { at, pause };
  });
}

function voicedLength(window: HighlightVoicedWindow): number {
  const paused = window.inner.reduce((sum, pause) => sum + pause.endMs - pause.startMs, 0);
  return Math.max(0, window.endMs - window.startMs - paused);
}

/** The source millisecond of a place on the voiced time line. */
function sourceAt(
  window: HighlightVoicedWindow,
  spots: readonly HighlightPauseSpot[],
  voiced: number,
): number {
  const paused = spots
    .filter((spot) => spot.at < voiced)
    .reduce((sum, spot) => sum + spot.pause.endMs - spot.pause.startMs, 0);
  return Math.min(window.endMs, Math.round(window.startMs + voiced + paused));
}

function matchCost(
  boundary: HighlightTextBoundary,
  expected: number,
  spot: HighlightPauseSpot,
): number {
  const drift = Math.abs(spot.at - expected);
  if (drift > HIGHLIGHT_ALIGN_MAX_DRIFT_MS) return Number.POSITIVE_INFINITY;
  const length = Math.min(
    HIGHLIGHT_ALIGN_PAUSE_BONUS_MAX_MS,
    spot.pause.endMs - spot.pause.startMs,
  );
  const kind = boundary.isSentence ? HIGHLIGHT_ALIGN_SENTENCE_BONUS : HIGHLIGHT_ALIGN_CLAUSE_BONUS;
  const share = boundary.isSentence ? 1 : HIGHLIGHT_ALIGN_CLAUSE_BONUS;
  const bonus = kind + (length / 1_000) * HIGHLIGHT_ALIGN_PAUSE_BONUS_PER_SECOND * share;
  return drift / HIGHLIGHT_ALIGN_DRIFT_SCALE_MS - bonus;
}

function skipCost(boundary: HighlightTextBoundary): number {
  return boundary.isSentence ? HIGHLIGHT_ALIGN_SKIP_SENTENCE : HIGHLIGHT_ALIGN_SKIP_CLAUSE;
}

/** The cheapest monotonic match: for each boundary the index of its pause, or null. */
function matchSpots(
  boundaries: readonly HighlightTextBoundary[],
  expected: readonly number[],
  spots: readonly HighlightPauseSpot[],
): ReadonlyMap<number, number> {
  const width = spots.length + 1;
  const cost = new Float64Array((boundaries.length + 1) * width);
  // 0 = the boundary has no pause, 1 = the pause has no boundary, 2 = they are matched.
  const step = new Uint8Array(cost.length);
  for (const [row, boundary] of boundaries.entries()) {
    const target = expected.at(row) ?? 0;
    for (let column = 0; column < width; column += 1) {
      const here = (row + 1) * width + column;
      let best = (cost[row * width + column] ?? 0) + skipCost(boundary);
      let move = 0;
      const spot = column === 0 ? undefined : spots.at(column - 1);
      if (spot !== undefined) {
        const unused = cost[here - 1] ?? 0;
        if (unused < best) [best, move] = [unused, 1];
        const matched = (cost[row * width + column - 1] ?? 0) + matchCost(boundary, target, spot);
        if (matched < best) [best, move] = [matched, 2];
      }
      cost.set([best], here);
      step.set([move], here);
    }
  }
  const matches = new Map<number, number>();
  let row = boundaries.length;
  let column = spots.length;
  while (row > 0) {
    const move = step.at(row * width + column);
    if (move === 1) {
      column -= 1;
    } else {
      if (move === 2) {
        matches.set(row - 1, column - 1);
        column -= 1;
      }
      row -= 1;
    }
  }
  return matches;
}

function between(anchors: readonly HighlightPauseAnchor[], weight: number): number {
  const after = anchors.findIndex((anchor) => anchor.weight >= weight);
  const right = anchors.at(after) ?? { weight, at: 0 };
  const left = anchors.at(Math.max(0, after - 1)) ?? right;
  const span = right.weight - left.weight;
  return span <= 0 ? right.at : left.at + ((weight - left.weight) / span) * (right.at - left.at);
}

/** True when a clearly longer pause nearby went to no sentence end: the match is a guess. */
function hasRival(
  spot: HighlightPauseSpot,
  spots: readonly HighlightPauseSpot[],
  sentenceSpots: ReadonlySet<HighlightPauseSpot>,
): boolean {
  const length = spot.pause.endMs - spot.pause.startMs;
  return spots.some(
    (other) =>
      !sentenceSpots.has(other) &&
      other !== spot &&
      Math.max(other.pause.startMs - spot.pause.endMs, spot.pause.startMs - other.pause.endMs) <=
        HIGHLIGHT_ALIGN_RIVAL_WINDOW_MS &&
      other.pause.endMs - other.pause.startMs >= length * HIGHLIGHT_ALIGN_RIVAL_LONGER,
  );
}

/** True when the matches on either side put the place near its pause, and the pause is long enough. */
function isSure(
  spot: HighlightPauseSpot,
  weight: number,
  anchors: readonly HighlightPauseAnchor[],
): boolean {
  const others = anchors.filter((anchor) => anchor.weight !== weight);
  return (
    spot.pause.endMs - spot.pause.startMs >= HIGHLIGHT_SENTENCE_CLEAN_PAUSE_MS &&
    Math.abs(spot.at - between(others, weight)) <= HIGHLIGHT_ALIGN_MAX_DEVIATION_MS
  );
}

/** Every boundary in time, in order. Only one surely matched to a pause is clean. */
export function placeHighlightBoundaries(
  boundaries: readonly HighlightTextBoundary[],
  totalWeight: number,
  window: HighlightVoicedWindow,
): HighlightPlacedBoundary[] {
  const spots = spotsOf(window);
  const length = voicedLength(window);
  const expected = boundaries.map(
    (boundary) => (length * boundary.weightBefore) / Math.max(1, totalWeight),
  );
  const found = matchSpots(boundaries, expected, spots);
  const spotFor = (index: number): HighlightPauseSpot | undefined => {
    const match = found.get(index);
    return match === undefined ? undefined : spots.at(match);
  };
  const anchors: HighlightPauseAnchor[] = [{ weight: 0, at: 0 }];
  for (const [index, boundary] of boundaries.entries()) {
    const spot = spotFor(index);
    if (spot !== undefined) anchors.push({ weight: boundary.weightBefore, at: spot.at });
  }
  anchors.push({ weight: totalWeight, at: length });
  const sentenceSpots = new Set(
    boundaries.flatMap((boundary, index) => (boundary.isSentence ? (spotFor(index) ?? []) : [])),
  );
  return boundaries.map((boundary, index) => {
    const spot = spotFor(index);
    if (spot !== undefined) {
      const clean =
        isSure(spot, boundary.weightBefore, anchors) && !hasRival(spot, spots, sentenceSpots);
      return { stopMs: spot.pause.startMs, goMs: spot.pause.endMs, clean };
    }
    const at = sourceAt(window, spots, between(anchors, boundary.weightBefore));
    return { stopMs: at, goMs: at, clean: false };
  });
}
