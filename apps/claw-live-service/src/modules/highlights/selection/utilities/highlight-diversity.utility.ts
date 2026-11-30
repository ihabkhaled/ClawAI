// The final pick: no moment twice, and a mix of categories and parts of the video. The variety caps
// give way when they would leave a requested place empty; the overlap rule and the quality floor
// never do. Fewer clips than asked is a normal result.

import type { HighlightCategory } from '@claw/shared-types';

import {
  HIGHLIGHT_CATEGORY_CAP_SHARE,
  HIGHLIGHT_DIVERSITY_CATEGORY_PENALTY,
  HIGHLIGHT_DIVERSITY_NEAR_MS,
  HIGHLIGHT_DIVERSITY_NEAR_SIMILARITY,
  HIGHLIGHT_DIVERSITY_SIMILARITY_PENALTY,
  HIGHLIGHT_DUPLICATE_QUORUM,
  HIGHLIGHT_TENTH_CAP_MIN,
  HIGHLIGHT_TENTH_CAP_SHARE,
  HIGHLIGHT_VIDEO_PARTS,
} from '../constants/highlight-ranking.constants';
import type {
  HighlightPickRequest,
  HighlightPickResult,
  HighlightScoredCandidate,
} from '../types/highlight-selection.types';
import {
  highlightTextSimilarity,
  isHighlightRepeatedText,
  isSameHighlightMoment,
} from './highlight-moment.utility';
import { compareHighlightScored } from './highlight-ranking.utility';

/** Judges who said one of the two is the other again. */
function calledSame(first: HighlightScoredCandidate, second: HighlightScoredCandidate): number {
  const naming = (from: HighlightScoredCandidate, other: HighlightScoredCandidate): number[] =>
    from.votes
      .filter((vote) => vote.duplicateOfKey === other.candidate.candidateKey)
      .map((vote) => vote.position);
  return new Set([...naming(first, second), ...naming(second, first)]).size;
}

export function isHighlightDuplicatePick(
  first: HighlightScoredCandidate,
  second: HighlightScoredCandidate,
): boolean {
  return (
    isSameHighlightMoment(
      { ...first.cut, payoffMs: first.candidate.payoffMs },
      { ...second.cut, payoffMs: second.candidate.payoffMs },
    ) ||
    isHighlightRepeatedText(first.candidate.reason, second.candidate.reason) ||
    calledSame(first, second) >= HIGHLIGHT_DUPLICATE_QUORUM
  );
}

function similarity(
  item: HighlightScoredCandidate,
  chosen: readonly HighlightScoredCandidate[],
): number {
  return chosen.reduce((highest, other) => {
    const gap = Math.abs(other.candidate.payoffMs - item.candidate.payoffMs);
    return Math.max(
      highest,
      gap < HIGHLIGHT_DIVERSITY_NEAR_MS ? HIGHLIGHT_DIVERSITY_NEAR_SIMILARITY : 0,
      highlightTextSimilarity(item.candidate.reason, other.candidate.reason),
    );
  }, 0);
}

function partOf(item: HighlightScoredCandidate, durationMs: number): number {
  const share = item.candidate.payoffMs / Math.max(1, durationMs);
  return Math.min(HIGHLIGHT_VIDEO_PARTS - 1, Math.floor(share * HIGHLIGHT_VIDEO_PARTS));
}

function countCategory(
  chosen: readonly HighlightScoredCandidate[],
  category: HighlightCategory,
): number {
  return chosen.filter((item) => item.category === category).length;
}

/** The best remaining one after the variety penalties, honouring the caps when `capped`. */
function nextPick(
  remaining: readonly HighlightScoredCandidate[],
  chosen: readonly HighlightScoredCandidate[],
  request: HighlightPickRequest,
  capped: boolean,
): HighlightScoredCandidate | null {
  const categoryCap = Math.ceil(request.clipCount * HIGHLIGHT_CATEGORY_CAP_SHARE);
  const partCap = Math.max(
    HIGHLIGHT_TENTH_CAP_MIN,
    Math.ceil(request.clipCount * HIGHLIGHT_TENTH_CAP_SHARE),
  );
  let best: { item: HighlightScoredCandidate; adjusted: number } | null = null;
  for (const item of remaining) {
    const full = countCategory(chosen, item.category) >= categoryCap;
    const part = partOf(item, request.durationMs);
    const crowded =
      chosen.filter((other) => partOf(other, request.durationMs) === part).length >= partCap;
    if (capped && (full || crowded)) continue;
    const adjusted =
      item.finalScore -
      HIGHLIGHT_DIVERSITY_SIMILARITY_PENALTY * similarity(item, chosen) -
      (full ? HIGHLIGHT_DIVERSITY_CATEGORY_PENALTY : 0);
    if (best === null || adjusted > best.adjusted) best = { item, adjusted };
  }
  return best?.item ?? null;
}

/** `eligible` is sorted best first. The chosen ones come back in rank order. */
export function pickHighlightClips(request: HighlightPickRequest): HighlightPickResult {
  const chosen: HighlightScoredCandidate[] = [];
  const duplicates = new Set<string>();
  let remaining = [...request.eligible];
  while (chosen.length < request.clipCount) {
    const next =
      nextPick(remaining, chosen, request, true) ?? nextPick(remaining, chosen, request, false);
    if (next === null) break;
    chosen.push(next);
    remaining = remaining.filter((item) => {
      if (item === next) return false;
      const repeated = isHighlightDuplicatePick(item, next);
      if (repeated) duplicates.add(item.candidate.candidateKey);
      return !repeated;
    });
  }
  // Variety decides which clips are taken; the ranks they get follow the score, so "Best first"
  // never lists a lower score above a higher one.
  return { chosen: chosen.sort(compareHighlightScored), duplicates };
}
