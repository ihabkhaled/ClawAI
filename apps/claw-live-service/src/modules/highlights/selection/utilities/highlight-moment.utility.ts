// When are two stretches of the source the same moment? CANDIDATES and the final pick share these
// rules.

import { tokenSetJaccard } from '../../../../common/utilities/text-similarity.utility';
import {
  HIGHLIGHT_DUPLICATE_OVERLAP_SHARE,
  HIGHLIGHT_DUPLICATE_PAYOFF_GAP_MS,
  HIGHLIGHT_DUPLICATE_TEXT_MIN_CHARS,
  HIGHLIGHT_DUPLICATE_TEXT_SIMILARITY,
} from '../constants/highlight-candidate.constants';
import type { HighlightSpan } from '../types/highlight-selection.types';

export function highlightOverlapMs(first: HighlightSpan, second: HighlightSpan): number {
  return Math.max(0, Math.min(first.endMs, second.endMs) - Math.max(first.startMs, second.startMs));
}

/** The overlap as a share of the shorter span. */
export function highlightShorterShare(first: HighlightSpan, second: HighlightSpan): number {
  const shorter = Math.min(first.endMs - first.startMs, second.endMs - second.startMs);
  return shorter <= 0 ? 0 : highlightOverlapMs(first, second) / shorter;
}

/** Intersection over union. */
export function highlightOverlapRatio(first: HighlightSpan, second: HighlightSpan): number {
  const overlap = highlightOverlapMs(first, second);
  const union = first.endMs - first.startMs + (second.endMs - second.startMs) - overlap;
  return union <= 0 ? 0 : overlap / union;
}

/** Word overlap of two descriptions, 0 when either says too little to compare. */
export function highlightTextSimilarity(first: string, second: string): number {
  const comparable =
    first.length >= HIGHLIGHT_DUPLICATE_TEXT_MIN_CHARS &&
    second.length >= HIGHLIGHT_DUPLICATE_TEXT_MIN_CHARS;
  return comparable ? tokenSetJaccard(first, second) : 0;
}

export function isHighlightRepeatedText(first: string, second: string): boolean {
  return highlightTextSimilarity(first, second) >= HIGHLIGHT_DUPLICATE_TEXT_SIMILARITY;
}

/** One moment: much of the shorter one overlaps, or both pay off at the same place. */
export function isSameHighlightMoment(
  first: HighlightSpan & { payoffMs: number },
  second: HighlightSpan & { payoffMs: number },
): boolean {
  return (
    highlightShorterShare(first, second) >= HIGHLIGHT_DUPLICATE_OVERLAP_SHARE ||
    Math.abs(first.payoffMs - second.payoffMs) <= HIGHLIGHT_DUPLICATE_PAYOFF_GAP_MS
  );
}
