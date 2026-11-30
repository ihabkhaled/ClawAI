// The best start and end together: both places the clip may be cut, inside the wanted length, around
// the payoff, as close as possible to where the clip was aimed.

import {
  HIGHLIGHT_COST_EARLIER_START,
  HIGHLIGHT_COST_INTO_MOMENT,
  HIGHLIGHT_COST_LATER_END,
  HIGHLIGHT_PAYOFF_MARGIN_MS,
  HIGHLIGHT_PENALTY_NEAR_PAYOFF_MS,
} from '../constants/highlight-boundary.constants';
import type {
  HighlightEdgePoint,
  HighlightPair,
  HighlightPairSearch,
} from '../types/highlight-selection.types';

function startCost(point: HighlightEdgePoint, search: HighlightPairSearch): number {
  const late = point.ms - search.aim.startMs;
  const distance =
    late > 0 ? late * HIGHLIGHT_COST_INTO_MOMENT : -late * HIGHLIGHT_COST_EARLIER_START;
  const tight = point.ms > 0 && search.request.payoffMs - point.ms < HIGHLIGHT_PAYOFF_MARGIN_MS;
  return distance + point.penaltyMs + (tight ? HIGHLIGHT_PENALTY_NEAR_PAYOFF_MS : 0);
}

function endCost(point: HighlightEdgePoint, search: HighlightPairSearch): number {
  const early = search.aim.endMs - point.ms;
  const distance =
    early > 0 ? early * HIGHLIGHT_COST_INTO_MOMENT : -early * HIGHLIGHT_COST_LATER_END;
  const tight = point.ms - search.request.payoffMs < HIGHLIGHT_PAYOFF_MARGIN_MS;
  return distance + point.penaltyMs + (tight ? HIGHLIGHT_PENALTY_NEAR_PAYOFF_MS : 0);
}

/** Null when no pair of the places given fits. Both lists hold the places in time order. */
export function bestHighlightPair(search: HighlightPairSearch): HighlightPair | null {
  const { payoffMs, minMs, maxMs } = search.request;
  const ends = search.ends.filter((point) => point.ms >= payoffMs && point.ms <= payoffMs + maxMs);
  let best: (HighlightPair & { cost: number }) | null = null;
  for (const start of search.starts) {
    if (start.ms > payoffMs || start.ms < payoffMs - maxMs) continue;
    const opening = startCost(start, search);
    // Already dearer than the best pair: no end can help it.
    if (best !== null && opening >= best.cost) continue;
    for (const end of ends) {
      const length = end.ms - start.ms;
      if (length < minMs || length > maxMs) continue;
      const cost = opening + endCost(end, search);
      if (
        (best === null || cost < best.cost) &&
        search.allowed({ startMs: start.ms, endMs: end.ms })
      ) {
        best = { start, end, cost };
      }
    }
  }
  return best === null ? null : { start: best.start, end: best.end };
}
