// Ranking is code: percentiles per judge, an absolute quality floor that is never relaxed, caps that
// are, no moment twice, and fewer clips rather than a weak one.
import {
  HighlightCategory,
  HighlightModerationFlag,
  HighlightVerificationStatus,
  Locale,
} from '@claw/shared-types';

import { highlightStoredExplanationSchema } from '../../contracts/schemas/highlight-clip-explanation.schema';
import { highlightCandidateDetailsSchema } from '../../contracts/schemas/highlight-candidate.schema';
import { HighlightDropReason } from '../enums/highlight-drop-reason.enum';
import type {
  HighlightJurorVote,
  HighlightRankingInput,
  HighlightStoredCandidate,
} from '../types/highlight-selection.types';
import { pickHighlightClips } from '../utilities/highlight-diversity.utility';
import { highlightQuorum } from '../utilities/highlight-judge-plan.utility';
import {
  highlightJuryValue,
  highlightPanelCategory,
  highlightVerification,
} from '../utilities/highlight-juror-score.utility';
import {
  highlightAgreedEdge,
  scoreHighlightCandidates,
} from '../utilities/highlight-ranking.utility';
import {
  toHighlightCandidateVerdict,
  toHighlightSelectedClip,
} from '../utilities/highlight-selected-clip.utility';
import { candidateOf, emptyTimeline, voteOf } from './support/highlight-selection-fixtures';

function inputOf(
  candidates: readonly HighlightStoredCandidate[],
  votes: readonly HighlightJurorVote[],
): HighlightRankingInput {
  return {
    candidates,
    votes,
    minJudges: 2,
    minMs: 20_000,
    maxMs: 60_000,
    timeline: emptyTimeline(),
    allowed: [HighlightCategory.FUNNY, HighlightCategory.CLUTCH],
  };
}

function panel(
  candidate: HighlightStoredCandidate,
  scores: readonly number[],
  overrides: Partial<HighlightJurorVote> = {},
): HighlightJurorVote[] {
  return scores.map((score, position) => voteOf(candidate, position, score, overrides));
}

function chosenOf(input: HighlightRankingInput, clipCount: number): string[] {
  const scored = scoreHighlightCandidates(input);
  return pickHighlightClips({
    eligible: scored.filter((item) => item.dropReason === null),
    clipCount,
    durationMs: 1_800_000,
  }).chosen.map((item) => item.candidate.candidateKey);
}

describe('panel scores', () => {
  it('ranks by agreement of the judges, not by one generous judge', () => {
    const [a, b] = [candidateOf(0), candidateOf(1)];
    // Judge 0 gives high numbers to everything; judges 1 and 2 both prefer b.
    const votes = [
      voteOf(a, 0, 10),
      voteOf(b, 0, 9),
      voteOf(a, 1, 6),
      voteOf(b, 1, 7),
      voteOf(a, 2, 6),
      voteOf(b, 2, 7),
    ];
    expect(chosenOf(inputOf([a, b], votes), 2)).toEqual(['c02', 'c01']);
  });

  it('takes the median with 3 judges and the trimmed mean with 4 and 5', () => {
    expect(highlightJuryValue([0.1, 0.5, 0.9])).toBe(0.5);
    expect(highlightJuryValue([0, 0.4, 0.6, 1])).toBeCloseTo(0.5);
    expect(highlightJuryValue([0, 0.2, 0.4, 0.6, 1])).toBeCloseTo(0.4);
  });

  it('treats a missing score as missing, and drops a candidate under the quorum', () => {
    const [a, b] = [candidateOf(0), candidateOf(1)];
    const scored = scoreHighlightCandidates(
      inputOf([a, b], [...panel(a, [8, 8, 8]), voteOf(b, 0, 10)]),
    );
    const lonely = scored.find((item) => item.candidate.candidateKey === 'c02');
    expect(lonely?.dropReason).toBe(HighlightDropReason.UNDER_QUORUM);
    const unscored = scoreHighlightCandidates(inputOf([a], []));
    expect(unscored[0]?.dropReason).toBe(HighlightDropReason.UNDER_QUORUM);
  });

  it('never pads: weak or unwanted candidates are dropped even when places stay empty', () => {
    const [good, weak, unwanted] = [candidateOf(0), candidateOf(1), candidateOf(2)];
    const votes = [
      ...panel(good, [8, 8, 8]),
      ...panel(weak, [5, 5, 5]),
      ...panel(unwanted, [8, 8, 8], { keep: false }),
    ];
    const input = inputOf([good, weak, unwanted], votes);
    expect(chosenOf(input, 10)).toEqual(['c01']);
    const reasons = scoreHighlightCandidates(input).map((item) => item.dropReason);
    expect(reasons).toContain(HighlightDropReason.LOW_QUALITY);
    expect(reasons).toContain(HighlightDropReason.NOT_RECOMMENDED);
    expect(chosenOf(inputOf([weak], panel(weak, [5, 5, 5])), 10)).toEqual([]);
  });

  it('penalises a flag only when two judges raise it, and keeps a sensitive one from one', () => {
    const a = candidateOf(0);
    const base = panel(a, [8, 8, 8]);
    const flagged = (count: number): HighlightJurorVote[] =>
      base.map((vote, index) =>
        index < count
          ? { ...vote, flags: [HighlightModerationFlag.AD_OR_SPONSOR] }
          : { ...vote, flags: index === 2 ? [HighlightModerationFlag.GRAPHIC] : [] },
      );
    const one = scoreHighlightCandidates(inputOf([a], flagged(1)))[0];
    const two = scoreHighlightCandidates(inputOf([a], flagged(2)))[0];
    expect(one?.flags).toEqual([HighlightModerationFlag.GRAPHIC]);
    expect(two?.flags).toEqual([
      HighlightModerationFlag.AD_OR_SPONSOR,
      HighlightModerationFlag.GRAPHIC,
    ]);
    expect((one?.finalScore ?? 0) - (two?.finalScore ?? 0)).toBeCloseTo(25);
  });

  it('checks the frames with the judges that saw an image only', () => {
    const a = candidateOf(0);
    const saw = (values: (boolean | null)[]): HighlightJurorVote[] =>
      values.map((framesSupport, position) => voteOf(a, position, 8, { framesSupport }));
    expect(highlightVerification(saw([true, true, null]))).toBe(HighlightVerificationStatus.PASS);
    expect(highlightVerification(saw([true, false, null]))).toBe(
      HighlightVerificationStatus.DISPUTED,
    );
    expect(highlightVerification(saw([true, null, null]))).toBe(
      HighlightVerificationStatus.UNAVAILABLE,
    );
    expect(highlightVerification(saw([false, false, true]))).toBeNull();
    const dropped = scoreHighlightCandidates(inputOf([a], saw([false, false, null])))[0];
    expect(dropped?.dropReason).toBe(HighlightDropReason.UNSUPPORTED);
  });

  it('moves an edge only when two judges agree within 3 seconds', () => {
    expect(highlightAgreedEdge([95_000])).toBeNull();
    expect(highlightAgreedEdge([95_000, 99_000])).toBeNull();
    expect(highlightAgreedEdge([95_000, 96_000, 120_000])).toBe(95_500);
    const a = candidateOf(1);
    const votes = panel(a, [8, 8, 8]).map((vote, index) => ({
      ...vote,
      betterStartMs: index < 2 ? 103_000 : null,
    }));
    const [scored] = scoreHighlightCandidates(inputOf([a], votes));
    expect(scored?.cut.startMs).toBe(103_000);
    expect(scored?.cut.boundary).toBe('HARD');
  });

  it('drops a moment half the panel or more calls an advert or a sign-off', () => {
    const a = candidateOf(0);
    const flagged = (count: number): HighlightJurorVote[] =>
      panel(a, [9, 9, 9]).map((vote, index) => ({
        ...vote,
        flags: index < count ? [HighlightModerationFlag.AD_OR_SPONSOR] : [],
      }));
    expect(scoreHighlightCandidates(inputOf([a], flagged(2)))[0]?.dropReason).toBe(
      HighlightDropReason.PROMOTIONAL,
    );
    expect(scoreHighlightCandidates(inputOf([a], flagged(1)))[0]?.dropReason).toBeNull();
  });

  it('keeps a whole short video that judges call an advert, and skips an advert inside a longer one', () => {
    const flagged = (candidate: HighlightStoredCandidate): HighlightJurorVote[] =>
      panel(candidate, [9, 9, 9]).map((vote) => ({
        ...vote,
        flags: [HighlightModerationFlag.AD_OR_SPONSOR],
      }));
    const whole = candidateOf(0, { startMs: 0, endMs: 27_334 });
    const wholeInput = {
      ...inputOf([whole], flagged(whole)),
      timeline: emptyTimeline(27_900),
    };
    // The same words, as a stretch of a 30-minute video: that is still an advert to skip.
    const inside = candidateOf(0, { startMs: 0, endMs: 27_334 });
    const insideInput = inputOf([inside], flagged(inside));

    expect(scoreHighlightCandidates(wholeInput)[0]?.dropReason).toBeNull();
    expect(chosenOf(wholeInput, 1)).toEqual(['c01']);
    expect(scoreHighlightCandidates(insideInput)[0]?.dropReason).toBe(
      HighlightDropReason.PROMOTIONAL,
    );
    // A judge who refuses it only as an advert, with middling scores: no penalty, and it stays.
    const refused = flagged(whole).map((vote) => ({ ...vote, keep: false }));
    const middling = panel(whole, [6, 6, 6]).map((vote, index) => ({
      ...vote,
      keep: false,
      flags: refused[index]?.flags ?? [],
    }));
    expect(
      scoreHighlightCandidates({ ...wholeInput, votes: middling }).map((scored) => [
        scored.dropReason,
        scored.flags,
      ]),
    ).toEqual([[null, []]]);
    // Whole video or not, a weak video is still refused: the quality floor is never relaxed.
    const weak = { ...inputOf([whole], panel(whole, [3, 3, 3])), timeline: emptyTimeline(27_900) };
    expect(scoreHighlightCandidates(weak)[0]?.dropReason).toBe(HighlightDropReason.LOW_QUALITY);
  });

  it('takes the category two judges named, with the best fit among those', () => {
    const a = candidateOf(0);
    const votes = [
      voteOf(a, 0, 8, { category: HighlightCategory.CLUTCH, categoryFit: 6 }),
      voteOf(a, 1, 8, { category: HighlightCategory.CLUTCH, categoryFit: 6 }),
      voteOf(a, 2, 8, { category: HighlightCategory.FUNNY, categoryFit: 10 }),
    ];
    expect(highlightPanelCategory(votes, HighlightCategory.COOL)).toBe(HighlightCategory.CLUTCH);
    expect(highlightPanelCategory([], HighlightCategory.COOL)).toBe(HighlightCategory.COOL);
  });
});

describe('the final pick', () => {
  it('never takes one moment twice, however high both score', () => {
    const first = candidateOf(0);
    const overlapping = candidateOf(1, { startMs: 10_000, endMs: 40_000, payoffMs: 25_000 });
    const story = 'The same long story about the missing trophy told once again';
    const told = candidateOf(5, { reason: story });
    const replay = candidateOf(9, { reason: story });
    const all = [first, overlapping, told, replay];
    const votes = all.flatMap((item) => panel(item, [9, 9, 9]));
    const keys = chosenOf(inputOf(all, votes), 10);
    expect(keys).toHaveLength(2);
    const scored = scoreHighlightCandidates(inputOf(all, votes));
    const pick = pickHighlightClips({ eligible: scored, clipCount: 10, durationMs: 1_800_000 });
    const verdicts = scored.map((item) => toHighlightCandidateVerdict(item, pick, null));
    expect(
      verdicts.filter((item) => item.details.dropReason === HighlightDropReason.DUPLICATE),
    ).toHaveLength(2);
  });

  it('ranks the chosen clips by score, even when variety picked them in another order', () => {
    // Three clips of one category near each other: variety takes a weaker far one second.
    const near = [0, 1].map((index) => candidateOf(index));
    const far = candidateOf(12, { category: HighlightCategory.CLUTCH });
    const all = [...near, far];
    const votes = [
      ...panel(near[0] ?? far, [10, 10, 10]),
      ...panel(near[1] ?? far, [9, 9, 9]),
      ...panel(far, [8, 8, 8]),
    ];
    const scored = scoreHighlightCandidates(inputOf(all, votes));
    const pick = pickHighlightClips({ eligible: scored, clipCount: 3, durationMs: 1_800_000 });
    const scores = pick.chosen.map((item) => item.finalScore);
    expect(scores).toHaveLength(3);
    expect(scores).toEqual([...scores].sort((first, second) => second - first));
  });

  it('drops a pair two judges call the same moment', () => {
    const [a, b] = [candidateOf(0), candidateOf(8)];
    const votes = [...panel(a, [9, 9, 9]), ...panel(b, [8, 8, 8])].map((vote) =>
      vote.candidateKey === 'c09' && vote.position < 2 ? { ...vote, duplicateOfKey: 'c01' } : vote,
    );
    expect(chosenOf(inputOf([a, b], votes), 5)).toEqual(['c01']);
  });

  it('prefers variety, then relaxes the caps rather than leave a place empty', () => {
    const funny = [0, 1, 2, 3].map((index) => candidateOf(index * 3));
    const clutch = candidateOf(14, { category: HighlightCategory.CLUTCH });
    const votes = [
      ...funny.flatMap((item) => panel(item, [9, 9, 9], { category: HighlightCategory.FUNNY })),
      ...panel(clutch, [7, 7, 7], { category: HighlightCategory.CLUTCH }),
    ];
    const input = inputOf([...funny, clutch], votes);
    // 3 places, at most ceil(3 x 0.4) = 2 of one category: the weaker CLUTCH one is let in.
    expect(chosenOf(input, 3)).toContain('c15');
    expect(chosenOf(input, 5)).toHaveLength(5);
  });
});

describe('what selection stores', () => {
  it('builds an explanation the jobs package accepts, with template text in place', () => {
    const a = candidateOf(0, { reason: 'Une action décisive en fin de partie' });
    const votes = panel(a, [8, 9, 7], {
      why: 'A clutch play wins the round',
      evidenceMs: [16_000],
    });
    const [scored] = scoreHighlightCandidates(inputOf([a], votes));
    const clip = toHighlightSelectedClip(scored!, 1, {
      language: Locale.EN,
      sourceTitle: 'Grand final',
      brief: null,
    });
    expect(highlightStoredExplanationSchema.safeParse(clip.explanation).success).toBe(true);
    expect(clip.explanation).toMatchObject({ proposedBy: 3, jurorCount: 3 });
    expect(clip.explanation.evidence.map((item) => item.atMs)).toEqual([15_000, 16_000]);
    expect(clip.title).toBe('A clutch play wins the round');
    expect(clip.tags).toContain('highlights');
    const pick = { chosen: [scored!], duplicates: new Set<string>() };
    const verdict = toHighlightCandidateVerdict(scored!, pick, 2);
    expect(highlightCandidateDetailsSchema.safeParse(verdict.details).success).toBe(true);
  });
});

describe('the judge quorum', () => {
  function units(position: number, total: number, failed: number): object[] {
    return Array.from({ length: total }, (_u, batch) => ({
      unitKey: `model:${String(position)}:batch:${String(batch)}`,
      failed: batch < failed,
      result: batch < failed ? null : {},
    }));
  }

  it('counts per pick over its own batches, not over all units', () => {
    // 8 batches: two lost is 75% done and more than one batch, so that pick does not qualify.
    const quorum = highlightQuorum([
      ...units(0, 8, 0),
      ...units(1, 8, 2),
      ...units(2, 8, 8),
    ] as never);
    expect(quorum.qualified).toEqual([0]);
    expect(quorum.viable).toEqual([0]);
  });

  it.each([2, 4, 8, 9])(
    'lets a pick of %i batches lose one, so one provider error does not fail a paid job',
    (total) => {
      const quorum = highlightQuorum(units(0, total, 1) as never);
      expect(quorum).toEqual({ qualified: [0], viable: [0] });
    },
  );

  it('lets a pick of twenty batches lose a tenth of them', () => {
    const quorum = highlightQuorum([...units(0, 20, 2), ...units(1, 20, 3)] as never);
    expect(quorum.qualified).toEqual([0]);
  });

  it('never counts a pick that judged nothing', () => {
    expect(highlightQuorum(units(0, 1, 1) as never)).toEqual({ qualified: [], viable: [] });
  });

  it('allows one lost batch of ten, and ignores units that are not judge batches', () => {
    const quorum = highlightQuorum([
      ...units(0, 10, 1),
      ...units(1, 10, 2),
      { unitKey: 'select', failed: true, result: null },
    ] as never);
    expect(quorum.qualified).toEqual([0]);
  });

  it('keeps an unfinished pick viable but not yet qualified', () => {
    const quorum = highlightQuorum([
      { unitKey: 'model:0:batch:0', failed: false, result: null },
      { unitKey: 'model:1:batch:0', failed: true, result: null },
    ]);
    expect(quorum).toEqual({ qualified: [], viable: [0] });
  });
});
