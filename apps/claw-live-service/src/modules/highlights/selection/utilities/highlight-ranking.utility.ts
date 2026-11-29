// Every candidate scored, its cut moved where the judges agree, and the reason it cannot become a
// clip, if any. The quality floor is never relaxed.

import { HighlightBoundaryQuality, HighlightVerificationStatus } from '@claw/shared-types';

import {
  HIGHLIGHT_BETTER_EDGE_AGREEMENT_MS,
  HIGHLIGHT_BETTER_EDGE_QUORUM,
  HIGHLIGHT_MIN_RAW_QUALITY,
} from '../constants/highlight-ranking.constants';
import { HighlightDropReason } from '../enums/highlight-drop-reason.enum';
import type {
  HighlightCut,
  HighlightJurorVote,
  HighlightRankingInput,
  HighlightScoredCandidate,
  HighlightStoredCandidate,
} from '../types/highlight-selection.types';
import { moveHighlightEdge } from './highlight-boundary.utility';
import {
  highlightAgreementOf,
  highlightAgreementScore,
  highlightClipFlags,
  highlightFinalScore,
  highlightJurorPercentiles,
  highlightJuryValue,
  highlightMedian,
  highlightPanelCategory,
  highlightPenalty,
  highlightPercentileKey,
  highlightVerification,
  highlightVoteQuality,
} from './highlight-juror-score.utility';

/** The second that enough judges asked for: the middle of the largest group that agrees. */
export function highlightAgreedEdge(suggested: readonly number[]): number | null {
  const sorted = [...suggested].sort((first, second) => first - second);
  let group: number[] = [];
  for (const start of sorted) {
    const near = sorted.filter(
      (value) => value >= start && value - start <= HIGHLIGHT_BETTER_EDGE_AGREEMENT_MS,
    );
    if (near.length > group.length) group = near;
  }
  return group.length >= HIGHLIGHT_BETTER_EDGE_QUORUM ? Math.round(highlightMedian(group)) : null;
}

/** The cut after the judges' agreed moves, each snapped again. */
function refinedCut(
  candidate: HighlightStoredCandidate,
  votes: readonly HighlightJurorVote[],
  input: HighlightRankingInput,
): HighlightCut {
  let cut: HighlightCut = {
    startMs: candidate.startMs,
    endMs: candidate.endMs,
    boundary: candidate.boundary,
  };
  for (const isStart of [true, false]) {
    const toMs = highlightAgreedEdge(
      votes.flatMap((vote) => (isStart ? vote.betterStartMs : vote.betterEndMs) ?? []),
    );
    if (toMs === null) continue;
    const moved = moveHighlightEdge(input.timeline, cut, {
      isStart,
      toMs,
      payoffMs: candidate.payoffMs,
      minMs: input.minMs,
      maxMs: input.maxMs,
    });
    if (moved === null) continue;
    // A moved edge that found no clean point leaves the whole cut HARD.
    const boundary = moved.clean ? cut.boundary : HighlightBoundaryQuality.HARD;
    cut = { startMs: moved.startMs, endMs: moved.endMs, boundary };
  }
  return cut;
}

function dropReasonOf(parts: {
  votes: number;
  minJudges: number;
  raw: number;
  keeps: number;
  supported: boolean;
}): HighlightDropReason | null {
  if (parts.votes < parts.minJudges) return HighlightDropReason.UNDER_QUORUM;
  if (!parts.supported) return HighlightDropReason.UNSUPPORTED;
  if (parts.raw < HIGHLIGHT_MIN_RAW_QUALITY) return HighlightDropReason.LOW_QUALITY;
  return parts.keeps === 0 ? HighlightDropReason.NOT_RECOMMENDED : null;
}

function scoreCandidate(
  candidate: HighlightStoredCandidate,
  votes: HighlightJurorVote[],
  percentiles: ReadonlyMap<string, number>,
  input: HighlightRankingInput,
): HighlightScoredCandidate {
  const qualities = votes.map(highlightVoteQuality);
  const raw = highlightMedian(qualities) / 10;
  const keeps = votes.filter((vote) => vote.keep).length;
  const support = keeps / Math.max(1, votes.length);
  const flags = highlightClipFlags(votes);
  const verification = highlightVerification(votes);
  const agreementScore = highlightAgreementScore(qualities);
  const lead = votes.find((vote) => vote.position === 0);
  return {
    candidate,
    votes,
    cut: refinedCut(candidate, votes, input),
    category: highlightPanelCategory(votes, candidate.category),
    finalScore: highlightFinalScore({
      jury: highlightJuryValue(
        votes.map((vote) => percentiles.get(highlightPercentileKey(vote)) ?? 0),
      ),
      raw,
      support,
      signal: candidate.localScore / 100,
      penalty: highlightPenalty(flags),
    }),
    leadQuality: lead === undefined ? 0 : highlightVoteQuality(lead),
    support,
    keeps,
    agreementScore,
    agreement: highlightAgreementOf(agreementScore),
    verification: verification ?? HighlightVerificationStatus.DISPUTED,
    flags,
    dropReason: dropReasonOf({
      votes: votes.length,
      minJudges: input.minJudges,
      raw,
      keeps,
      supported: verification !== null,
    }),
  };
}

/** Best first; a tie goes to the lead pick's score, then the observed signal, then source order. */
export function compareHighlightScored(
  first: HighlightScoredCandidate,
  second: HighlightScoredCandidate,
): number {
  return (
    second.finalScore - first.finalScore ||
    second.leadQuality - first.leadQuality ||
    second.candidate.localScore - first.candidate.localScore ||
    first.candidate.startMs - second.candidate.startMs
  );
}

export function scoreHighlightCandidates(input: HighlightRankingInput): HighlightScoredCandidate[] {
  const percentiles = highlightJurorPercentiles(input.votes);
  const byCandidate = new Map<string, HighlightJurorVote[]>();
  for (const vote of input.votes) {
    const list = byCandidate.get(vote.candidateKey) ?? [];
    list.push(vote);
    byCandidate.set(vote.candidateKey, list);
  }
  return input.candidates
    .map((candidate) => {
      const votes = (byCandidate.get(candidate.candidateKey) ?? []).sort(
        (first, second) => first.position - second.position,
      );
      return scoreCandidate(candidate, votes, percentiles, input);
    })
    .sort(compareHighlightScored);
}
