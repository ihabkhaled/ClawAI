import {
  HighlightAspect,
  HighlightErrorCode,
  type HighlightModelAdmissionView,
  type HighlightPlanPolicy,
  type HighlightPolicyConfig,
  ModelCostClass,
} from '@claw/shared-types';
import { clampOutputTokensToBalance } from '@claw/shared-utilities';
import { describe, expect, it } from 'vitest';

import {
  HIGHLIGHT_TOKEN_CHARS_PER_PROMPT_TOKEN,
  HIGHLIGHT_TOKEN_IMAGE_PROMPT_TOKENS,
} from '../../contracts/constants/highlight-token-quota.constants';
import type { HighlightEstimateInput } from '../../contracts/types/highlight-charge.types';
import {
  HIGHLIGHT_CHARS_PER_PROMPT_TOKEN,
  HIGHLIGHT_IMAGE_PROMPT_TOKENS,
} from '../constants/highlight-pricing.constants';
import type { HighlightCallPricingService } from '../services/highlight-call-pricing.service';
import { HighlightEstimateService } from '../services/highlight-estimate.service';
import {
  highlightCallMaxMicroUsd,
  highlightPromptTokenBound,
} from '../utilities/highlight-call-cost.utility';
import { highlightEstimate } from '../utilities/highlight-estimate.utility';
import type { HighlightModelRate } from '../../contracts/types/highlight-pricing.types';

function rate(input: number, output: number, overrides: Partial<HighlightModelRate> = {}) {
  return {
    rates: {
      provider: 'P',
      model: 'm',
      version: 1,
      currency: 'USD',
      inputPerMillionMicroUsd: input,
      outputPerMillionMicroUsd: output,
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
    ...overrides,
  } satisfies HighlightModelRate;
}

const PLAN: HighlightPlanPolicy = {
  enabled: true,
  jobsPerMonth: 15,
  jobsPerDay: 3,
  concurrentJobs: 1,
  maxSourceSeconds: 7200,
  maxClips: 20,
  maxOutputHeight: 1080,
  priceMicroUsdPerSourceMinute: 12_000,
  priceMicroUsdPerRendition: 30_000,
  maxStoredBytes: 1,
};
const FREE: HighlightPlanPolicy = {
  ...PLAN,
  priceMicroUsdPerSourceMinute: 0,
  priceMicroUsdPerRendition: 0,
};
const POLICY = {
  plans: { pro: PLAN, free: FREE },
  defaultPlan: { ...PLAN, enabled: false },
} as unknown as HighlightPolicyConfig;

const pick = (model: string, supportsVision: boolean): HighlightModelAdmissionView => ({
  provider: 'P',
  model,
  supportsVision,
  refusal: null,
});

const INPUT: HighlightEstimateInput = {
  userId: 'u',
  planSlug: 'pro',
  policy: POLICY,
  sourceDurationMs: 29 * 60_000 + 1,
  clipCount: 10,
  aspect: HighlightAspect.BOTH,
  picks: [pick('a', true), pick('b', true), pick('c', false)],
};
const RATES = [
  rate(3_000_000, 15_000_000),
  rate(3_000_000, 15_000_000),
  rate(1_000_000, 1_000_000),
];

// Per call at these rates, from the estimate constants (36 000 chars = 12 000 tokens, 8 images =
// 16 000 tokens, 4 096 output; copy 4 000 tokens in, 1 536 out).
const JUDGE_VISION = 84_000n + 61_440n;
const JUDGE_TEXT = 12_000n + 4_096n;
const COPY = 12_000n + 23_040n;
const FIXED = 30n * 12_000n + 20n * 30_000n;

describe('highlightEstimate', () => {
  it('is the fixed fees plus every call at its reserved maximum', () => {
    const estimate = highlightEstimate(INPUT, RATES);
    expect(estimate.sourceMinutes).toBe(30);
    expect(estimate.renditionCount).toBe(20);
    // Low: 10 candidates = 2 batches a pick, 10 copy calls.
    expect(estimate.lowMicroUsd).toBe(FIXED + (JUDGE_VISION * 2n + JUDGE_TEXT) * 2n + COPY * 10n);
    // High: 30 candidates = 4 batches + 1 retry, 10 copy calls + 3.
    expect(estimate.highMicroUsd).toBe(FIXED + (JUDGE_VISION * 2n + JUDGE_TEXT) * 5n + COPY * 13n);
  });

  // Owner decision 2026-11-30: ClawAI pays the picks of a Free job.
  it('asks a Free user for nothing: no fixed fee and no model cost', () => {
    const free = highlightEstimate({ ...INPUT, planSlug: 'free' }, RATES);

    expect(free.lowMicroUsd).toBe(0n);
    expect(free.highMicroUsd).toBe(0n);
    expect(free).toMatchObject({ sourceMinutes: 30, renditionCount: 20 });
  });

  it('still shows a Free user the fixed fees if an administrator ever prices them', () => {
    const policy = { ...POLICY, plans: { pro: PLAN, free: PLAN } } as HighlightPolicyConfig;

    const priced = highlightEstimate({ ...INPUT, planSlug: 'free', policy }, RATES);

    expect(priced.lowMicroUsd).toBe(FIXED);
    expect(priced.highMicroUsd).toBe(FIXED);
  });

  it('uses the default row for a plan with no row, never a prototype key', () => {
    const estimate = highlightEstimate({ ...INPUT, planSlug: 'constructor' }, RATES);
    expect(estimate.highMicroUsd).toBe(highlightEstimate(INPUT, RATES).highMicroUsd);
  });

  it('keeps low at or below high for one clip and for the ceiling', () => {
    for (const clipCount of [1, 8, 9, 50]) {
      const estimate = highlightEstimate({ ...INPUT, clipCount }, RATES);
      expect(estimate.lowMicroUsd).toBeLessThanOrEqual(estimate.highMicroUsd);
    }
  });
});

// ADR-257: the figure shown beside the price is tokens, from the same call plan, for every plan.
describe('highlightEstimate: daily tokens', () => {
  // Per call: a judge sheet batch 12 000 + 16 000 (8 images) + 4 096 out, a text judge 12 000 + 4 096,
  // a copy 4 000 + 1 536. High: 30 candidates = 4 batches + 1 retry, 10 copy calls + 3.
  const JUDGE_VISION_TOKENS = 12_000 + 16_000 + 4_096;
  const JUDGE_TEXT_TOKENS = 12_000 + 4_096;
  const COPY_TOKENS = 4_000 + 1_536;
  const EXPECTED = (JUDGE_VISION_TOKENS * 2 + JUDGE_TEXT_TOKENS) * 5 + COPY_TOKENS * 13;

  it('is every pick at every batch plus the copy calls, repairs included', () => {
    expect(highlightEstimate(INPUT, RATES).dailyTokens).toBe(EXPECTED);
  });

  it('is the same for a Free job: ClawAI pays the provider, the user still uses tokens', () => {
    expect(highlightEstimate({ ...INPUT, planSlug: 'free' }, RATES).dailyTokens).toBe(EXPECTED);
  });

  it('grows with the clips and is a whole number', () => {
    const one = highlightEstimate({ ...INPUT, clipCount: 1 }, RATES).dailyTokens;
    expect(Number.isInteger(one)).toBe(true);
    expect(one).toBeLessThan(EXPECTED);
  });

  it('sizes a call like the money sizing does (3 characters a token, 2000 a sheet)', () => {
    expect(HIGHLIGHT_TOKEN_CHARS_PER_PROMPT_TOKEN).toBe(HIGHLIGHT_CHARS_PER_PROMPT_TOKEN);
    expect(HIGHLIGHT_TOKEN_IMAGE_PROMPT_TOKENS).toBe(HIGHLIGHT_IMAGE_PROMPT_TOKENS);
  });
});

describe('highlightCallMaxMicroUsd', () => {
  it('is never below the hold auth takes for the same call, so a charge stays inside it', () => {
    const dear = rate(2_999_999, 9_999_999);
    dear.rates.reasoningPerMillionMicroUsd = 12_000_001;
    for (const promptChars of [1, 7, 4001, 210_001]) {
      const size = { promptChars, imageCount: 12, maxOutputTokens: 32_768 };
      // chat holds ceil(chars / 4) plus the same per-image figure.
      const hold = clampOutputTokensToBalance({
        rates: dear.rates,
        balanceMicroUsd: Number.MAX_SAFE_INTEGER,
        promptTokens: Math.ceil(promptChars / 4) + 12 * 2000,
        cachedPromptTokens: 0,
        requestedMaxOutputTokens: size.maxOutputTokens,
        minViableOutputTokens: 1,
      });
      if (hold.status !== 'AFFORDABLE') throw new Error('unaffordable');
      expect(highlightCallMaxMicroUsd(dear, size)).toBeGreaterThanOrEqual(
        BigInt(hold.worstCaseCostMicroUsd),
      );
    }
  });

  it('counts images as prompt tokens', () => {
    expect(highlightPromptTokenBound(3000, 0)).toBe(1000);
    expect(highlightPromptTokenBound(3000, 2)).toBe(5000);
  });
});

describe('HighlightEstimateService', () => {
  const service = (answer: HighlightModelRate | null): HighlightEstimateService =>
    new HighlightEstimateService({
      rateFor: async () => answer,
    } as unknown as HighlightCallPricingService);

  it.each([
    ['an unpriced pick', rate(1, 1, { isPriced: false }), 'HIGHLIGHT_MODEL_NOT_PRICED'],
    ['a stand-in price', rate(1, 1, { isFallbackRate: true }), 'HIGHLIGHT_MODEL_NOT_PRICED'],
    ['an unreachable price list', null, 'HIGHLIGHT_MODEL_UNAVAILABLE'],
  ])('refuses %s instead of estimating it as free', async (_label, answer, code) => {
    await expect(service(answer).estimate(INPUT)).rejects.toThrow(code);
  });

  it('refuses a pick admission refused', async () => {
    const refused = {
      ...INPUT,
      picks: [{ ...pick('a', true), refusal: HighlightErrorCode.HIGHLIGHT_MODEL_NOT_ALLOWED }],
    };
    await expect(service(rate(1, 1)).estimate(refused)).rejects.toThrow(
      'HIGHLIGHT_MODEL_NOT_ALLOWED',
    );
  });

  it('returns amounts only', async () => {
    const estimate = await service(rate(1_000_000, 1_000_000)).estimate(INPUT);
    expect(Object.keys(estimate).sort()).toEqual([
      'dailyTokens',
      'highMicroUsd',
      'lowMicroUsd',
      'renditionCount',
      'sourceMinutes',
    ]);
  });
});
