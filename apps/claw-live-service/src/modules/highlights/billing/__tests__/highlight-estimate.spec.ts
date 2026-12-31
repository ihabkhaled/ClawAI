import {
  HighlightAspect,
  HighlightErrorCode,
  type HighlightModelAdmissionView,
  type HighlightPlanPolicy,
  type HighlightPolicyConfig,
  type HighlightPolicySettings,
  ModelCostClass,
} from '@claw/shared-types';
import { clampOutputTokensToBalance } from '@claw/shared-utilities';
import { describe, expect, it } from 'vitest';

import {
  HIGHLIGHT_TOKEN_CHARS_PER_PROMPT_TOKEN,
  HIGHLIGHT_TOKEN_IMAGE_PROMPT_TOKENS,
} from '../../contracts/constants/highlight-token-quota.constants';
import {
  HIGHLIGHT_CANDIDATES_PER_BATCH,
  HIGHLIGHT_CAPTION_CORRECTION_CALL_MAX_OUTPUT_TOKENS,
  HIGHLIGHT_CAPTION_CORRECTION_CALL_MAX_PROMPT_CHARS,
  HIGHLIGHT_CLIP_RESEARCH_CALL_MAX_OUTPUT_TOKENS,
  HIGHLIGHT_CLIP_RESEARCH_CALL_MAX_PROMPT_CHARS,
  HIGHLIGHT_JUDGE_CALL_MAX_IMAGES,
  HIGHLIGHT_JUDGE_IMAGES_PER_CANDIDATE,
  HIGHLIGHT_OBSERVE_CALL_MAX_OUTPUT_TOKENS,
  HIGHLIGHT_OBSERVE_CALL_MAX_PROMPT_CHARS,
  HIGHLIGHT_OBSERVE_CALL_SHEETS,
  HIGHLIGHT_REHEAR_CALL_MAX_OUTPUT_TOKENS,
  HIGHLIGHT_REHEAR_CALL_MAX_PROMPT_CHARS,
} from '../../contracts/constants/highlight-model-call.constants';
import {
  HIGHLIGHT_CLIP_COUNT_CEILING,
  HIGHLIGHT_MODEL_MAX_IMAGES,
} from '../../contracts/constants/highlight-limits.constants';
import { highlightShortlistSize } from '../../contracts/utilities/highlight-shortlist.utility';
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
import { HIGHLIGHT_NO_PLATFORM_RATES } from '../constants/highlight-platform-estimate.constants';
import {
  highlightPlatformLines,
  sumHighlightPlatformLines,
} from '../utilities/highlight-platform-estimate.utility';
import type {
  HighlightModelRate,
  HighlightPlatformRates,
} from '../../contracts/types/highlight-pricing.types';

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
  platformModelChains: { vision: [], text: [] },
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

// Per call at these rates, from the estimate constants (36 000 chars = 12 000 tokens, 16 images (a
// sweep sheet and a close look for each of 8 candidates) = 32 000 tokens, 4 096 output; copy 4 000
// tokens in, 1 536 out).
const JUDGE_VISION = 132_000n + 61_440n;
const JUDGE_TEXT = 12_000n + 4_096n;
const COPY = 12_000n + 23_040n;
const FIXED = 30n * 12_000n + 20n * 30_000n;

it('quotes the thinking room of a pick that cannot turn thinking off (ADR-357)', () => {
  const pro = { ...pick('gemini-3.1-pro-preview', true), provider: 'GEMINI' };
  const plain = highlightEstimate({ ...INPUT, picks: [INPUT.picks[0] ?? pro] }, [
    RATES[0] ?? rate(1, 1),
  ]);
  const thinking = highlightEstimate({ ...INPUT, picks: [pro] }, [RATES[0] ?? rate(1, 1)]);
  // 2,048 more output tokens at $15 per million on each of 2 judge batches and 10 clip texts.
  expect(thinking.lowMicroUsd - plain.lowMicroUsd).toBe(30_720n * 12n);
  expect(thinking.dailyTokens).toBeGreaterThan(plain.dailyTokens);
});

// The platform-paid calls of the 2026-12-13 quality wave, each at the contract's size. With no platform
// rate given, every line is priced at the lead pick (RATES[0]), which is what these tests use unless
// they pass platform rates.
const sizeOf = (promptChars: number, imageCount: number, maxOutputTokens: number) => ({
  promptChars,
  imageCount,
  maxOutputTokens,
});
const RESEARCH_SIZE = sizeOf(
  HIGHLIGHT_CLIP_RESEARCH_CALL_MAX_PROMPT_CHARS,
  0,
  HIGHLIGHT_CLIP_RESEARCH_CALL_MAX_OUTPUT_TOKENS,
);
const CORRECTION_SIZE = sizeOf(
  HIGHLIGHT_CAPTION_CORRECTION_CALL_MAX_PROMPT_CHARS,
  0,
  HIGHLIGHT_CAPTION_CORRECTION_CALL_MAX_OUTPUT_TOKENS,
);
const REHEAR_SIZE = sizeOf(
  HIGHLIGHT_REHEAR_CALL_MAX_PROMPT_CHARS,
  0,
  HIGHLIGHT_REHEAR_CALL_MAX_OUTPUT_TOKENS,
);
const SWEEP_SIZE = sizeOf(
  HIGHLIGHT_OBSERVE_CALL_MAX_PROMPT_CHARS,
  HIGHLIGHT_OBSERVE_CALL_SHEETS,
  HIGHLIGHT_OBSERVE_CALL_MAX_OUTPUT_TOKENS,
);
const callOf = (priced: HighlightModelRate, size: ReturnType<typeof sizeOf>): bigint =>
  highlightCallMaxMicroUsd(priced, size);
/** The four lines for counts written out by hand in each test, all at one rate. */
function platformLines(
  priced: HighlightModelRate,
  counts: { research: number; correction: number; rehear: number; sweep: number },
): bigint {
  return (
    callOf(priced, RESEARCH_SIZE) * BigInt(counts.research) +
    callOf(priced, CORRECTION_SIZE) * BigInt(counts.correction) +
    callOf(priced, REHEAR_SIZE) * BigInt(counts.rehear) +
    callOf(priced, SWEEP_SIZE) * BigInt(counts.sweep)
  );
}
const LEAD = RATES[0] as HighlightModelRate;
// INPUT: 10 clips, 29 min of source (1,741 s), no clip lengths (15 s to 180 s). Low: 10 research, 10
// correction (1 batch of 8 lines), 10 x 2 re-hear pieces, 14 sweep requests (109 added sheets, 8 each).
// High: 13 research, 10 clips x 2 batches (90 lines) x 2 tries, 10 x 23 pieces + 58 repairs, 14 + 4.
const PLATFORM_LOW_INPUT = platformLines(LEAD, {
  research: 10,
  correction: 10,
  rehear: 20,
  sweep: 14,
});
const PLATFORM_HIGH_INPUT = platformLines(LEAD, {
  research: 13,
  correction: 40,
  rehear: 288,
  sweep: 18,
});

describe('highlightEstimate', () => {
  it('is the fixed fees plus every call at its reserved maximum, and the platform calls', () => {
    const estimate = highlightEstimate(INPUT, RATES);
    expect(estimate.sourceMinutes).toBe(30);
    expect(estimate.renditionCount).toBe(20);
    // Low: 10 candidates = 2 batches a pick, 10 copy calls.
    expect(estimate.lowMicroUsd).toBe(
      FIXED + (JUDGE_VISION * 2n + JUDGE_TEXT) * 2n + COPY * 10n + PLATFORM_LOW_INPUT,
    );
    // High: 50 candidates (5 a clip) = 7 batches + 2 retries, 10 copy calls + 3.
    expect(estimate.highMicroUsd).toBe(
      FIXED + (JUDGE_VISION * 2n + JUDGE_TEXT) * 9n + COPY * 13n + PLATFORM_HIGH_INPUT,
    );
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
  // Per call: a judge sheet batch 12 000 + 32 000 (16 images) + 4 096 out, a text judge 12 000 + 4 096,
  // a copy 4 000 + 1 536. High: 50 candidates = 7 batches + 2 retries, 10 copy calls + 3.
  const JUDGE_VISION_TOKENS = 12_000 + 32_000 + 4_096;
  const JUDGE_TEXT_TOKENS = 12_000 + 4_096;
  const COPY_TOKENS = 4_000 + 1_536;
  const EXPECTED = (JUDGE_VISION_TOKENS * 2 + JUDGE_TEXT_TOKENS) * 9 + COPY_TOKENS * 13;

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

// ADR-237 amendment 2026-12-13: five candidates a clip up to 150, and two images (sweep sheet and close
// look) for each candidate a seeing judge reads. The production job that motivated it: 98.6 minutes, 30 clips.
describe('highlightEstimate: the call plan of 30 clips on a 98-minute video', () => {
  const NINETY_EIGHT: HighlightEstimateInput = {
    ...INPUT,
    sourceDurationMs: 5_914_000,
    clipCount: 30,
    aspect: HighlightAspect.PORTRAIT,
  };
  const FIXED_98 = 99n * 12_000n + 30n * 30_000n;
  // One of each pick (two seeing, one text) judging one batch of 8, at the contract's sizes.
  const PER_BATCH = JUDGE_VISION * 2n + JUDGE_TEXT;
  const retries = (calls: bigint): bigint => calls + (calls + 3n) / 4n;
  // 5,914 s of source: 740 sweep sheets now, 370 before, 370 added = 47 requests of 8. 30 clips, no clip
  // lengths given (15 s to 180 s). Low: 30 research, 30 correction, 60 re-hear, 47 sweep. High: 38
  // research, 30 x 2 batches x 2 tries = 120 correction, 30 x 23 = 690 pieces + 173 repairs = 863
  // re-hear, 47 + 12 = 59 sweep.
  const PLATFORM_LOW_98 = platformLines(LEAD, {
    research: 30,
    correction: 30,
    rehear: 60,
    sweep: 47,
  });
  const PLATFORM_HIGH_98 = platformLines(LEAD, {
    research: 38,
    correction: 120,
    rehear: 863,
    sweep: 59,
  });

  it('is judge calls = picks x ceil(150 / 8) = 19 batches, plus the copy and platform calls', () => {
    const estimate = highlightEstimate(NINETY_EIGHT, RATES);
    // Low: the fewest calls, 30 clips = 4 batches a pick, 30 copy calls.
    expect(estimate.lowMicroUsd).toBe(FIXED_98 + PER_BATCH * 4n + COPY * 30n + PLATFORM_LOW_98);
    // High: a full shortlist of 150 = 19 batches, one retry in four on top, and the copy calls with theirs.
    expect(highlightShortlistSize(30)).toBe(150);
    expect(estimate.highMicroUsd).toBe(
      FIXED_98 + PER_BATCH * retries(19n) + COPY * retries(30n) + PLATFORM_HIGH_98,
    );
  });

  it("keeps the picks' part at the earlier figures, so the platform lines are the whole change", () => {
    // 4,751,104 and 13,090,944 were this job's low and high before the platform lines were added.
    const estimate = highlightEstimate(NINETY_EIGHT, RATES);
    expect(estimate.lowMicroUsd - PLATFORM_LOW_98).toBe(4_751_104n);
    expect(estimate.highMicroUsd - PLATFORM_HIGH_98).toBe(13_090_944n);
  });

  it('prices the old shortlist (60) when a policy version asks for it', () => {
    const old = { ...POLICY, candidatesPerClip: 3, maxCandidates: 60 } as HighlightPolicySettings;
    const estimate = highlightEstimate({ ...NINETY_EIGHT, policy: old }, RATES);
    expect(highlightShortlistSize(30, old)).toBe(60);
    expect(estimate.highMicroUsd).toBe(
      FIXED_98 + PER_BATCH * retries(8n) + COPY * retries(30n) + PLATFORM_HIGH_98,
    );
  });

  it('moves with the two settings and never prices fewer calls than the shortlist needs', () => {
    const wide = {
      ...POLICY,
      candidatesPerClip: 10,
      maxCandidates: 300,
    } as HighlightPolicySettings;
    const estimate = highlightEstimate({ ...NINETY_EIGHT, policy: wide }, RATES);
    expect(highlightShortlistSize(30, wide)).toBe(300);
    expect(estimate.highMicroUsd).toBe(
      FIXED_98 + PER_BATCH * retries(38n) + COPY * retries(30n) + PLATFORM_HIGH_98,
    );
  });

  it('sizes a seeing judge call at 16 images and the shortlist batch at 8 candidates', () => {
    expect(HIGHLIGHT_JUDGE_CALL_MAX_IMAGES).toBe(
      HIGHLIGHT_CANDIDATES_PER_BATCH * HIGHLIGHT_JUDGE_IMAGES_PER_CANDIDATE,
    );
    expect(HIGHLIGHT_JUDGE_CALL_MAX_IMAGES).toBeLessThanOrEqual(HIGHLIGHT_MODEL_MAX_IMAGES);
  });
});

// The platform-paid calls (owner decision: their cost is in the user's estimate), each line on its own.
describe('highlightEstimate: the platform lines', () => {
  const TEXT = rate(100_000, 400_000);
  const VISION = rate(300_000, 2_500_000);
  const SPEECH = rate(1_000_000, 2_000_000);
  const PLATFORM: HighlightPlatformRates = { text: TEXT, vision: VISION, speech: SPEECH };
  const retries = (calls: number): number => calls + Math.ceil(calls / 4);
  /** A job with an empty platform price list: only the lines' own cost, no pick or fee in it. */
  const lines = (input: Partial<HighlightEstimateInput>, platform = PLATFORM) =>
    highlightPlatformLines({ ...INPUT, ...input }, LEAD, platform, retries);

  it('prices each line at its own chain model: text, vision and speech apart', () => {
    const clips = 30;
    const result = lines({ clipCount: clips, sourceDurationMs: 5_914_000 });
    expect(result.research.lowMicroUsd).toBe(callOf(TEXT, RESEARCH_SIZE) * 30n);
    expect(result.research.highMicroUsd).toBe(callOf(TEXT, RESEARCH_SIZE) * 38n);
    expect(result.captionCorrection.lowMicroUsd).toBe(callOf(TEXT, CORRECTION_SIZE) * 30n);
    expect(result.captionCorrection.highMicroUsd).toBe(callOf(TEXT, CORRECTION_SIZE) * 120n);
    expect(result.clipRehear.lowMicroUsd).toBe(callOf(SPEECH, REHEAR_SIZE) * 60n);
    expect(result.clipRehear.highMicroUsd).toBe(callOf(SPEECH, REHEAR_SIZE) * 863n);
    expect(result.sweep.lowMicroUsd).toBe(callOf(VISION, SWEEP_SIZE) * 47n);
    expect(result.sweep.highMicroUsd).toBe(callOf(VISION, SWEEP_SIZE) * 59n);
  });

  it('prices a line at the lead pick where its platform chain has no honest price', () => {
    const none = lines({ clipCount: 4 }, HIGHLIGHT_NO_PLATFORM_RATES);
    expect(none.research.lowMicroUsd).toBe(callOf(LEAD, RESEARCH_SIZE) * 4n);
    expect(none.sweep.lowMicroUsd).toBe(callOf(LEAD, SWEEP_SIZE) * BigInt(14));
    // Speech falls back to the text chain's rate before the lead pick's.
    const textOnly = lines({ clipCount: 4 }, { ...HIGHLIGHT_NO_PLATFORM_RATES, text: TEXT });
    expect(textOnly.clipRehear.lowMicroUsd).toBe(callOf(TEXT, REHEAR_SIZE) * 8n);
  });

  it('sizes the re-hear and the correction by the clip lengths the user chose', () => {
    // 30 s to 60 s: 4 and 8 pieces; 15 and 30 lines, one batch either way, tried twice at most.
    const short = lines({ clipCount: 10, clipMinMs: 30_000, clipMaxMs: 60_000 });
    expect(short.clipRehear.lowMicroUsd).toBe(callOf(SPEECH, REHEAR_SIZE) * 40n);
    expect(short.clipRehear.highMicroUsd).toBe(callOf(SPEECH, REHEAR_SIZE) * BigInt(retries(80)));
    expect(short.captionCorrection.lowMicroUsd).toBe(callOf(TEXT, CORRECTION_SIZE) * 10n);
    expect(short.captionCorrection.highMicroUsd).toBe(callOf(TEXT, CORRECTION_SIZE) * 20n);
    // A 180 s clip has 90 lines, which is a second batch.
    const long = lines({ clipCount: 10, clipMinMs: 180_000, clipMaxMs: 180_000 });
    expect(long.captionCorrection.lowMicroUsd).toBe(callOf(TEXT, CORRECTION_SIZE) * 20n);
    expect(long.captionCorrection.highMicroUsd).toBe(callOf(TEXT, CORRECTION_SIZE) * 40n);
  });

  it('researches every clip up to the plan ceiling: the count is the clip count at 1, at maxClips and at 50', () => {
    for (const clipCount of [1, PLAN.maxClips, 30, HIGHLIGHT_CLIP_COUNT_CEILING]) {
      const result = lines({ clipCount });
      expect(result.research.lowMicroUsd).toBe(callOf(TEXT, RESEARCH_SIZE) * BigInt(clipCount));
      expect(result.research.highMicroUsd).toBe(
        callOf(TEXT, RESEARCH_SIZE) * BigInt(retries(clipCount)),
      );
    }
  });

  it('keeps low at or below high on every line, and the total grows with the clips', () => {
    let previous = 0n;
    for (const clipCount of [1, 5, PLAN.maxClips, 50]) {
      const estimate = highlightEstimate({ ...INPUT, clipCount }, RATES, PLATFORM);
      expect(estimate.lowMicroUsd).toBeLessThanOrEqual(estimate.highMicroUsd);
      expect(estimate.highMicroUsd).toBeGreaterThan(previous);
      previous = estimate.highMicroUsd;
    }
    const all = lines({ clipCount: 30, sourceDurationMs: 5_914_000 });
    for (const one of [all.research, all.captionCorrection, all.clipRehear, all.sweep]) {
      expect(one.lowMicroUsd).toBeLessThanOrEqual(one.highMicroUsd);
    }
  });

  it('adds the same platform lines whether or not any pick sees images', () => {
    const blind = { ...INPUT, picks: [pick('a', false), pick('b', false), pick('c', false)] };
    const seeing = highlightEstimate(INPUT, RATES, PLATFORM);
    const none = highlightEstimate(blind, RATES, PLATFORM);
    // The two seeing picks cost 16 images x 2,000 tokens x 3 micro-USD more a judge call; nothing else
    // differs, so the platform lines are the same in both quotes.
    const images = BigInt(HIGHLIGHT_JUDGE_CALL_MAX_IMAGES) * 2000n * 3n;
    const judgeCalls = BigInt(retries(Math.ceil(highlightShortlistSize(10) / 8)));
    expect(seeing.highMicroUsd - none.highMicroUsd).toBe(images * 2n * judgeCalls);
    expect(none.lowMicroUsd).toBeLessThanOrEqual(none.highMicroUsd);
    expect(lines({ picks: blind.picks })).toEqual(lines({}));
    expect(sumHighlightPlatformLines(lines({})).highMicroUsd).toBeGreaterThan(0n);
  });

  it('asks a Free user for none of it, and a job with no source for no sweep calls', () => {
    const free = highlightEstimate({ ...INPUT, planSlug: 'free' }, RATES, PLATFORM);
    expect(free.lowMicroUsd).toBe(0n);
    expect(free.highMicroUsd).toBe(0n);
    expect(lines({ sourceDurationMs: 0 }).sweep.highMicroUsd).toBe(0n);
  });

  it('adds exactly the platform lines to the picks and the fees', () => {
    const withPlatform = highlightEstimate(INPUT, RATES, PLATFORM);
    const atLead = highlightEstimate(INPUT, RATES);
    const cheap = sumHighlightPlatformLines(lines({}));
    const atLeadLines = sumHighlightPlatformLines(lines({}, HIGHLIGHT_NO_PLATFORM_RATES));
    expect(withPlatform.lowMicroUsd - atLead.lowMicroUsd).toBe(
      cheap.lowMicroUsd - atLeadLines.lowMicroUsd,
    );
    expect(withPlatform.highMicroUsd - atLead.highMicroUsd).toBe(
      cheap.highMicroUsd - atLeadLines.highMicroUsd,
    );
    // The platform's own cheaper models give a lower quote than the lead pick's rate would.
    expect(withPlatform.highMicroUsd).toBeLessThan(atLead.highMicroUsd);
  });
});

describe('HighlightEstimateService: the platform chains', () => {
  const rateOf = (model: string): HighlightModelRate | null =>
    ({
      'text-m': rate(100_000, 400_000),
      'vision-m': rate(300_000, 2_500_000),
      'clip-m': rate(1_000_000, 2_000_000),
      'speech-m': rate(9_000_000, 9_000_000),
      'unpriced-m': rate(1, 1, { isPriced: false }),
      'stand-in-m': rate(1, 1, { isFallbackRate: true }),
    })[model] ?? null;
  const ref = (model: string) => ({ connector: 'C', model, style: 'OPENAI' as const });
  const seen: string[] = [];
  const service = new HighlightEstimateService({
    rateFor: async (_provider: string, model: string) => {
      seen.push(model);
      // The three picks of INPUT, at the prices RATES gives them.
      if (model === 'a' || model === 'b') return rate(3_000_000, 15_000_000);
      return model === 'c' ? rate(1_000_000, 1_000_000) : rateOf(model);
    },
  } as unknown as HighlightCallPricingService);
  const policy = (chains: Record<string, unknown>) =>
    ({ ...POLICY, platformModelChains: chains }) as unknown as HighlightPolicyConfig;

  it('prices the first model of each chain, the clip chain before the whole-video one', async () => {
    seen.length = 0;
    const chained = policy({
      text: [ref('text-m'), ref('second')],
      vision: [ref('vision-m')],
      speech: [ref('speech-m')],
      speechClip: [ref('clip-m')],
    });
    const estimate = await service.estimate({ ...INPUT, policy: chained });
    expect(seen).toEqual(expect.arrayContaining(['text-m', 'vision-m', 'clip-m']));
    expect(seen).not.toContain('speech-m');
    expect(seen).not.toContain('second');
    const expected = highlightEstimate(INPUT, RATES, {
      text: rate(100_000, 400_000),
      vision: rate(300_000, 2_500_000),
      speech: rate(1_000_000, 2_000_000),
    });
    expect(estimate.highMicroUsd).toBe(expected.highMicroUsd);
    expect(estimate.lowMicroUsd).toBe(expected.lowMicroUsd);
  });

  it('falls back to the whole-video speech chain, then to the lead pick, never to free', async () => {
    const wholeVideo = await service.estimate({
      ...INPUT,
      policy: policy({ text: [], vision: [], speech: [ref('clip-m')] }),
    });
    const fallback = await service.estimate({
      ...INPUT,
      policy: policy({ text: [ref('unpriced-m')], vision: [ref('stand-in-m')] }),
    });
    expect(wholeVideo.highMicroUsd).toBe(
      highlightEstimate(INPUT, RATES, {
        text: null,
        vision: null,
        speech: rate(1_000_000, 2_000_000),
      }).highMicroUsd,
    );
    // An unpriced or stand-in platform model is priced at the lead pick: the same as no chain at all.
    expect(fallback.highMicroUsd).toBe(highlightEstimate(INPUT, RATES).highMicroUsd);
    expect(fallback.highMicroUsd).toBeGreaterThan(0n);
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
    ['an unreachable price list', null, 'HIGHLIGHT_MODEL_CHECK_UNAVAILABLE'],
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
