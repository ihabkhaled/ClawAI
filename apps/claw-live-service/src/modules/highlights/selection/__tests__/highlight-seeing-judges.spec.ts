// Owner decision 2026-12-01: a job may start with any picks. No pick has to read images. These are
// the rules that must hold with 0, 1 and 2 seeing judges: admission, scoring, the frame check, the
// panel quorum and the price estimate.
import { createRequire } from 'node:module';

import {
  HighlightAspect,
  HighlightCategory,
  HighlightErrorCode,
  type HighlightModelAdmissionView,
  type HighlightPlanPolicy,
  type HighlightPolicyConfig,
  HighlightVerificationStatus,
  ModelCostClass,
} from '@claw/shared-types';

import { highlightEstimate } from '../../billing/utilities/highlight-estimate.utility';
import type { HighlightEstimateInput } from '../../contracts/types/highlight-charge.types';
import type { HighlightModelRate } from '../../contracts/types/highlight-pricing.types';
import { highlightAdmissionError } from '../../jobs/utilities/highlight-picks.utility';
import { HIGHLIGHT_POLICY_BOUNDS } from '../../policy/constants/highlight-policy-bounds.constants';
import { highlightPolicySchema } from '../../policy/schemas/highlight-policy.schema';
import type { HighlightJurorVote } from '../types/highlight-selection.types';
import {
  highlightQuorum,
  planHighlightJudgeUnits,
} from '../utilities/highlight-judge-plan.utility';
import { highlightVerification } from '../utilities/highlight-juror-score.utility';
import { scoreHighlightCandidates } from '../utilities/highlight-ranking.utility';
import { candidateOf, emptyTimeline, voteOf } from './support/highlight-selection-fixtures';

const require = createRequire(import.meta.url);
const seeder = require('../../../../../prisma/seeders/highlight-policy.seeder.cjs') as {
  DEFAULT_POLICY_CONFIG: Record<string, unknown>;
};

const SEEING_COUNTS = [0, 1, 2] as const;

const admissions = (seeing: number): HighlightModelAdmissionView[] =>
  [0, 1, 2].map((position) => ({
    provider: 'P',
    model: `m${String(position)}`,
    supportsVision: position < seeing,
    refusal: null,
  }));

describe('the policy for seeing picks', () => {
  it('seeds no minimum, and lets an administrator choose any from 0 to 5', () => {
    expect(seeder.DEFAULT_POLICY_CONFIG['minVisionModels']).toBe(0);
    expect(HIGHLIGHT_POLICY_BOUNDS.global.minVisionModels).toEqual({ min: 0, max: 5 });
    for (const minVisionModels of [0, 1, 2, 3]) {
      const parsed = highlightPolicySchema.safeParse({
        ...seeder.DEFAULT_POLICY_CONFIG,
        minVisionModels,
      });
      expect(parsed.success).toBe(true);
    }
  });

  it.each([-1, 4, 1.5])('refuses %s (negative, above the fewest picks, or a fraction)', (value) => {
    const parsed = highlightPolicySchema.safeParse({
      ...seeder.DEFAULT_POLICY_CONFIG,
      minVisionModels: value,
    });
    expect(parsed.success).toBe(false);
  });

  it.each(SEEING_COUNTS)('admits %i seeing picks when the policy asks for none', (seeing) => {
    const policy = { minVisionModels: 0 } as HighlightPolicyConfig;
    expect(highlightAdmissionError(admissions(seeing), policy)).toBeNull();
  });

  it("still enforces an administrator's own minimum", () => {
    const policy = { minVisionModels: 2 } as HighlightPolicyConfig;
    for (const seeing of [0, 1]) {
      expect(highlightAdmissionError(admissions(seeing), policy)).toBe(
        HighlightErrorCode.HIGHLIGHT_MODEL_NOT_VISION,
      );
    }
    expect(highlightAdmissionError(admissions(2), policy)).toBeNull();
  });
});

describe('scoring with 0, 1 and 2 seeing judges', () => {
  const candidate = candidateOf(0);
  // A judge that saw no image says nothing about the frames (`framesSupport: null`).
  const panel = (seeing: number, claim: boolean): HighlightJurorVote[] =>
    [0, 1, 2].map((position) =>
      voteOf(candidate, position, 8, { framesSupport: position < seeing ? claim : null }),
    );
  const score = (votes: HighlightJurorVote[]) =>
    scoreHighlightCandidates({
      candidates: [candidate],
      votes,
      timeline: emptyTimeline(),
      minMs: 20_000,
      maxMs: 60_000,
      minJudges: 2,
      allowed: [HighlightCategory.FUNNY, HighlightCategory.CLUTCH],
    })[0];

  it.each([
    [0, HighlightVerificationStatus.UNAVAILABLE],
    [1, HighlightVerificationStatus.UNAVAILABLE],
    [2, HighlightVerificationStatus.PASS],
  ] as const)('keeps the candidate with %i seeing judges: frame check %s', (seeing, expected) => {
    const scored = score(panel(seeing, true));
    expect(highlightVerification(panel(seeing, true))).toBe(expected);
    expect(scored?.verification).toBe(expected);
    expect(scored?.dropReason).toBeNull();
    expect(scored?.keeps).toBe(3);
  });

  it('gives the same score whatever the number of seeing judges', () => {
    const scores = SEEING_COUNTS.map((seeing) => score(panel(seeing, true))?.finalScore);
    expect(new Set(scores).size).toBe(1);
  });

  it('never drops a clip on one rejection: it needs two judges that saw the frames', () => {
    expect(score(panel(1, false))?.dropReason).toBeNull();
    expect(score(panel(2, false))?.dropReason).not.toBeNull();
  });

  it('counts the panel quorum by finished batches, never by who can see', () => {
    const keys = Array.from({ length: 16 }, (_unused, index) => `c${String(index)}`);
    const units = planHighlightJudgeUnits('job-1', [0, 1, 2], keys).map((unit) => ({
      unitKey: unit.unitKey,
      failed: false,
      result: {},
    }));
    expect(highlightQuorum(units)).toEqual({ qualified: [0, 1, 2], viable: [0, 1, 2] });
  });
});

describe('the price estimate with 0, 1 and 2 seeing judges', () => {
  const rate = {
    rates: {
      provider: 'P',
      model: 'm',
      version: 1,
      currency: 'USD',
      inputPerMillionMicroUsd: 1_000_000,
      outputPerMillionMicroUsd: 1_000_000,
      cachedInputPerMillionMicroUsd: null,
      cacheWritePerMillionMicroUsd: null,
      reasoningPerMillionMicroUsd: null,
      imagePerUnitMicroUsd: null,
      audioPerUnitMicroUsd: null,
      videoPerUnitMicroUsd: null,
      toolCallPerUnitMicroUsd: null,
      searchCallPerUnitMicroUsd: null,
      ttsPerCharacterMicroUsd: null,
      costClass: ModelCostClass.STANDARD,
      isAdminOverride: false,
      effectiveFrom: '2026-01-01T00:00:00.000Z',
      lastVerifiedAt: null,
      source: 'SEED',
    },
    isPriced: true,
    isFallbackRate: false,
  } satisfies HighlightModelRate;
  const plan = {
    priceMicroUsdPerSourceMinute: 12_000,
    priceMicroUsdPerRendition: 30_000,
  } as HighlightPlanPolicy;
  const estimate = (seeing: number) => {
    const input: HighlightEstimateInput = {
      userId: 'u',
      planSlug: 'pro',
      policy: { plans: { pro: plan }, defaultPlan: plan } as unknown as HighlightPolicyConfig,
      sourceDurationMs: 600_000,
      clipCount: 8,
      aspect: HighlightAspect.PORTRAIT,
      picks: admissions(seeing),
    };
    return highlightEstimate(input, [rate, rate, rate]);
  };

  it('prices images only for the judges that will be sent them', () => {
    // One batch of 8 candidates at the low end: 16 images (each candidate's sweep sheet and its close look)
    // of 2 000 tokens at 1 micro-USD each.
    const perSeeingJudge = 32_000n;
    expect(estimate(1).lowMicroUsd - estimate(0).lowMicroUsd).toBe(perSeeingJudge);
    expect(estimate(2).lowMicroUsd - estimate(1).lowMicroUsd).toBe(perSeeingJudge);
  });

  it.each(SEEING_COUNTS)('is a whole, ordered range with %i seeing judges', (seeing) => {
    const result = estimate(seeing);
    expect(result.lowMicroUsd).toBeGreaterThan(0n);
    expect(result.highMicroUsd).toBeGreaterThanOrEqual(result.lowMicroUsd);
  });
});
