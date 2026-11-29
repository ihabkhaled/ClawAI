// What the panel's votes add up to (06-selection.md, step 7). Each judge's scores are turned into
// its own percentiles, which removes a generous or a harsh judge's bias; the median quality is the
// absolute floor. A candidate a judge did not score simply has one vote less.

import {
  HighlightAgreement,
  type HighlightCategory,
  HighlightModerationFlag,
  HighlightVerificationStatus,
} from '@claw/shared-types';

import {
  HIGHLIGHT_AGREEMENT_MAD_SPAN,
  HIGHLIGHT_FINAL_WEIGHT_JURY,
  HIGHLIGHT_FINAL_WEIGHT_RAW,
  HIGHLIGHT_FINAL_WEIGHT_SIGNAL,
  HIGHLIGHT_FINAL_WEIGHT_SUPPORT,
  HIGHLIGHT_FLAG_PENALTIES,
  HIGHLIGHT_FLAG_QUORUM,
  HIGHLIGHT_HIGH_AGREEMENT,
  HIGHLIGHT_MEDIAN_MAX_JURORS,
  HIGHLIGHT_VERIFY_DROP_REJECTIONS,
  HIGHLIGHT_VERIFY_MIN_VIEWERS,
  HIGHLIGHT_WEIGHT_CATEGORY_FIT,
  HIGHLIGHT_WEIGHT_HOOK,
  HIGHLIGHT_WEIGHT_PAYOFF,
  HIGHLIGHT_WEIGHT_STANDALONE,
} from '../constants/highlight-ranking.constants';
import type { HighlightJurorVote } from '../types/highlight-selection.types';

/** One vote's quality, 0..10. */
export function highlightVoteQuality(
  vote: Pick<HighlightJurorVote, 'hook' | 'payoff' | 'standalone' | 'categoryFit'>,
): number {
  return (
    vote.hook * HIGHLIGHT_WEIGHT_HOOK +
    vote.payoff * HIGHLIGHT_WEIGHT_PAYOFF +
    vote.standalone * HIGHLIGHT_WEIGHT_STANDALONE +
    vote.categoryFit * HIGHLIGHT_WEIGHT_CATEGORY_FIT
  );
}

export function highlightMedian(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((first, second) => first - second);
  const middle = Math.floor(sorted.length / 2);
  const upper = sorted.at(middle) ?? 0;
  return sorted.length % 2 === 1 ? upper : (upper + (sorted.at(middle - 1) ?? 0)) / 2;
}

/** Each vote's midrank percentile among the same judge's votes, keyed `position:candidate`. */
export function highlightJurorPercentiles(
  votes: readonly HighlightJurorVote[],
): ReadonlyMap<string, number> {
  const byJuror = new Map<number, number[]>();
  for (const vote of votes) {
    const list = byJuror.get(vote.position) ?? [];
    list.push(highlightVoteQuality(vote));
    byJuror.set(vote.position, list);
  }
  return new Map(
    votes.map((vote) => {
      const own = byJuror.get(vote.position) ?? [];
      const quality = highlightVoteQuality(vote);
      const below = own.filter((value) => value < quality).length;
      const equal = own.filter((value) => value === quality).length;
      return [highlightPercentileKey(vote), (below + equal / 2) / Math.max(1, own.length)];
    }),
  );
}

export function highlightPercentileKey(vote: HighlightJurorVote): string {
  return `${String(vote.position)}:${vote.candidateKey}`;
}

/** The median with three judges or fewer; with more, the mean without the highest and lowest. */
export function highlightJuryValue(percentiles: readonly number[]): number {
  if (percentiles.length <= HIGHLIGHT_MEDIAN_MAX_JURORS) return highlightMedian(percentiles);
  const inner = [...percentiles].sort((first, second) => first - second).slice(1, -1);
  return inner.reduce((sum, value) => sum + value, 0) / inner.length;
}

/** 1 when the judges' qualities are identical, 0 when they are far apart. */
export function highlightAgreementScore(qualities: readonly number[]): number {
  const middle = highlightMedian(qualities);
  const spread = highlightMedian(qualities.map((value) => Math.abs(value - middle)));
  return 1 - Math.min(1, spread / HIGHLIGHT_AGREEMENT_MAD_SPAN);
}

export function highlightAgreementOf(score: number): HighlightAgreement {
  return score >= HIGHLIGHT_HIGH_AGREEMENT ? HighlightAgreement.HIGH : HighlightAgreement.MIXED;
}

function raisedBy(votes: readonly HighlightJurorVote[], flag: HighlightModerationFlag): number {
  return votes.filter((vote) => vote.flags.includes(flag)).length;
}

/**
 * The flags a clip carries. A penalty flag needs two judges; every other one (a misleading cut,
 * something sensitive) is kept as soon as one judge raises it, so a person can see it.
 */
export function highlightClipFlags(
  votes: readonly HighlightJurorVote[],
): HighlightModerationFlag[] {
  return Object.values(HighlightModerationFlag).filter((flag) => {
    const needed = HIGHLIGHT_FLAG_PENALTIES.has(flag) ? HIGHLIGHT_FLAG_QUORUM : 1;
    return raisedBy(votes, flag) >= needed;
  });
}

export function highlightPenalty(flags: readonly HighlightModerationFlag[]): number {
  return flags.reduce((sum, flag) => sum + (HIGHLIGHT_FLAG_PENALTIES.get(flag) ?? 0), 0);
}

/** 0..100: the panel's ranking, its absolute quality, how many would publish it, and the signal. */
export function highlightFinalScore(parts: {
  jury: number;
  raw: number;
  support: number;
  signal: number;
  penalty: number;
}): number {
  const score =
    100 *
      (HIGHLIGHT_FINAL_WEIGHT_JURY * parts.jury +
        HIGHLIGHT_FINAL_WEIGHT_RAW * parts.raw +
        HIGHLIGHT_FINAL_WEIGHT_SUPPORT * parts.support +
        HIGHLIGHT_FINAL_WEIGHT_SIGNAL * parts.signal) -
    parts.penalty;
  return Math.min(100, Math.max(0, Math.round(score * 100) / 100));
}

/**
 * The frame check, folded into the judging calls: only judges that were sent an image count. Two
 * rejections mean the frames do not show the claim (null: the candidate is dropped).
 */
export function highlightVerification(
  votes: readonly HighlightJurorVote[],
): HighlightVerificationStatus | null {
  const viewed = votes.filter((vote) => vote.framesSupport !== null);
  const rejected = viewed.filter((vote) => vote.framesSupport === false).length;
  if (rejected >= HIGHLIGHT_VERIFY_DROP_REJECTIONS) return null;
  if (viewed.length < HIGHLIGHT_VERIFY_MIN_VIEWERS) return HighlightVerificationStatus.UNAVAILABLE;
  return rejected > 0 ? HighlightVerificationStatus.DISPUTED : HighlightVerificationStatus.PASS;
}

/**
 * Among the categories two judges named, the best fit; else the single best fit; else what the
 * candidate already had. A tie goes to the lead pick (the lower position).
 */
export function highlightPanelCategory(
  votes: readonly HighlightJurorVote[],
  fallback: HighlightCategory,
): HighlightCategory {
  const named = new Map<HighlightCategory, { fits: number[]; lead: number }>();
  for (const vote of votes) {
    if (vote.category === null) continue;
    const entry = named.get(vote.category) ?? { fits: [], lead: vote.position };
    entry.fits.push(vote.categoryFit);
    entry.lead = Math.min(entry.lead, vote.position);
    named.set(vote.category, entry);
  }
  const shared = [...named].filter(([, entry]) => entry.fits.length >= HIGHLIGHT_FLAG_QUORUM);
  const pool = shared.length > 0 ? shared : [...named];
  pool.sort(
    ([, first], [, second]) =>
      highlightMedian(second.fits) - highlightMedian(first.fits) || first.lead - second.lead,
  );
  return pool[0]?.[0] ?? fallback;
}
