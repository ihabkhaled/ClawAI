import { ModelCostClass, type ModelCostRates, TokenUsageSource } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { clampOutputTokensToBalance, estimateInputCostMicroUsd } from '../affordability.utility';
import { ratesForHeldPrompt, ratesForPromptTokens } from '../long-context-rates.utility';
import { toRawTokenBreakdown } from '../raw-token-breakdown.utility';
import { calculateCostMicroUsd, estimateWeightedTokens } from '../weighted-tokens.utility';

// Google's card for gemini-3.1-pro-preview (read 2026-11-30): $2 / $12 / $0.20 per million up to
// 200,000 prompt tokens, $4 / $18 / $0.40 above.
const PRO: ModelCostRates = {
  provider: 'GEMINI',
  model: 'gemini-3.1-pro-preview',
  version: 2,
  currency: 'USD',
  inputPerMillionMicroUsd: 2_000_000,
  outputPerMillionMicroUsd: 12_000_000,
  cachedInputPerMillionMicroUsd: 200_000,
  cacheWritePerMillionMicroUsd: null,
  reasoningPerMillionMicroUsd: 12_000_000,
  imagePerUnitMicroUsd: null,
  audioPerUnitMicroUsd: null,
  videoPerUnitMicroUsd: null,
  toolCallPerUnitMicroUsd: null,
  searchCallPerUnitMicroUsd: null,
  ttsPerCharacterMicroUsd: null,
  longContextThresholdTokens: 200_000,
  longContextInputPerMillionMicroUsd: 4_000_000,
  longContextCachedInputPerMillionMicroUsd: 400_000,
  longContextOutputPerMillionMicroUsd: 18_000_000,
  costClass: ModelCostClass.PREMIUM,
  isAdminOverride: false,
  effectiveFrom: '2026-11-30T00:00:00.000Z',
  lastVerifiedAt: null,
  source: 'SEED',
};

const FLAT: ModelCostRates = {
  ...PRO,
  longContextThresholdTokens: null,
  longContextInputPerMillionMicroUsd: null,
  longContextCachedInputPerMillionMicroUsd: null,
  longContextOutputPerMillionMicroUsd: null,
};

function breakdown(promptTokens: number, completionTokens: number, cachedPromptTokens = 0) {
  return toRawTokenBreakdown({
    promptTokens,
    completionTokens,
    totalTokens: promptTokens + completionTokens,
    cachedPromptTokens,
    reasoningTokens: 0,
    estimated: false,
    source: TokenUsageSource.NATIVE,
  });
}

describe('long-prompt price tier: settlement', () => {
  it('bills a prompt at the threshold at the base rates', () => {
    expect(calculateCostMicroUsd(breakdown(200_000, 1_000), PRO)).toBe(400_000 + 12_000);
  });

  it('bills the WHOLE request at the tier rates once the prompt is over the threshold', () => {
    expect(calculateCostMicroUsd(breakdown(200_001, 1_000), PRO)).toBe(800_004 + 18_000);
  });

  it('counts cached tokens towards the prompt size and prices them at the tier cache rate', () => {
    // 150k fresh + 100k cached = 250k prompt tokens.
    expect(calculateCostMicroUsd(breakdown(250_000, 1_000, 100_000), PRO)).toBe(
      600_000 + 40_000 + 18_000,
    );
  });

  it('prices reasoning tokens at the tier output rate', () => {
    const raw = { ...breakdown(300_000, 0), reasoningTokens: 1_000 };
    expect(calculateCostMicroUsd(raw, PRO)).toBe(1_200_000 + 18_000);
  });

  it('changes nothing for a model with no tier, whatever the prompt size', () => {
    expect(calculateCostMicroUsd(breakdown(900_000, 1_000), FLAT)).toBe(1_800_000 + 12_000);
    const legacy: ModelCostRates = { ...FLAT };
    delete legacy.longContextThresholdTokens;
    delete legacy.longContextInputPerMillionMicroUsd;
    delete legacy.longContextCachedInputPerMillionMicroUsd;
    delete legacy.longContextOutputPerMillionMicroUsd;
    expect(calculateCostMicroUsd(breakdown(900_000, 1_000), legacy)).toBe(1_800_000 + 12_000);
  });

  it('never bills a tier below the base rate (a stale tier after a base price rise)', () => {
    const stale = { ...PRO, inputPerMillionMicroUsd: 5_000_000 };
    expect(ratesForPromptTokens(stale, 300_000).inputPerMillionMicroUsd).toBe(5_000_000);
  });

  it('charges the full tier input rate for cached tokens when the tier publishes no cache rate', () => {
    const noCache = { ...PRO, longContextCachedInputPerMillionMicroUsd: null };
    expect(ratesForPromptTokens(noCache, 300_000).cachedInputPerMillionMicroUsd).toBe(4_000_000);
  });

  it('scales cache write, audio and cached audio by the same step as their base rate', () => {
    // Claude Haiku 5.5 (Anthropic card, 2026-11-30): $0.10 / $0.125 write up to 100k, $0.50 / $0.625 above.
    const haiku: ModelCostRates = {
      ...PRO,
      inputPerMillionMicroUsd: 100_000,
      outputPerMillionMicroUsd: 500_000,
      reasoningPerMillionMicroUsd: null,
      cachedInputPerMillionMicroUsd: 10_000,
      cacheWritePerMillionMicroUsd: 125_000,
      audioInputPerMillionMicroUsd: 300_000,
      cachedAudioInputPerMillionMicroUsd: 30_000,
      longContextThresholdTokens: 100_000,
      longContextInputPerMillionMicroUsd: 500_000,
      longContextCachedInputPerMillionMicroUsd: 50_000,
      longContextOutputPerMillionMicroUsd: 2_500_000,
    };
    const effective = ratesForPromptTokens(haiku, 100_001);
    expect(effective.cacheWritePerMillionMicroUsd).toBe(625_000);
    expect(effective.audioInputPerMillionMicroUsd).toBe(1_500_000);
    expect(effective.cachedAudioInputPerMillionMicroUsd).toBe(150_000);
    expect(effective.longContextThresholdTokens).toBeNull();
  });
});

describe('long-prompt price tier: the hold', () => {
  it('holds a long prompt at the tier rate', () => {
    expect(estimateInputCostMicroUsd(300_000, 0, PRO)).toBe(1_200_000);
  });

  it('already holds at the tier rate within the margin under the threshold', () => {
    // The prompt count is an estimate (about one token per four characters): 170k may be over 200k.
    expect(estimateInputCostMicroUsd(170_000, 0, PRO)).toBe(680_000);
    expect(estimateInputCostMicroUsd(160_000, 0, PRO)).toBe(320_000);
  });

  it('keeps the base rates for a short prompt', () => {
    expect(ratesForHeldPrompt(PRO, 10_000).outputPerMillionMicroUsd).toBe(12_000_000);
  });

  it('is never smaller than the charge for the same counts, on both sides of the threshold', () => {
    const sizes = [1, 1_000, 159_999, 160_001, 199_999, 200_000, 200_001, 750_000];
    for (const promptTokens of sizes) {
      for (const cached of [0, Math.floor(promptTokens / 3)]) {
        const clamp = clampOutputTokensToBalance({
          rates: PRO,
          balanceMicroUsd: 100_000_000,
          promptTokens,
          cachedPromptTokens: cached,
          requestedMaxOutputTokens: 8_000,
          minViableOutputTokens: 100,
        });
        expect(clamp.status).toBe('AFFORDABLE');
        if (clamp.status !== 'AFFORDABLE') continue;
        const charge = calculateCostMicroUsd(
          breakdown(promptTokens, clamp.maxOutputTokens, cached),
          PRO,
        );
        expect(clamp.worstCaseCostMicroUsd).toBeGreaterThanOrEqual(charge);
      }
    }
  });

  it('shortens the answer so the tier hold still fits the balance', () => {
    const clamp = clampOutputTokensToBalance({
      rates: PRO,
      balanceMicroUsd: 1_218_000,
      promptTokens: 300_000,
      cachedPromptTokens: 0,
      requestedMaxOutputTokens: 8_000,
      minViableOutputTokens: 100,
    });
    expect(clamp).toMatchObject({ status: 'AFFORDABLE', maxOutputTokens: 1_000 });
  });

  it('refuses a long prompt the base rate would have let through', () => {
    const clamp = clampOutputTokensToBalance({
      rates: PRO,
      balanceMicroUsd: 900_000,
      promptTokens: 300_000,
      cachedPromptTokens: 0,
      requestedMaxOutputTokens: 8_000,
      minViableOutputTokens: 100,
    });
    expect(clamp).toEqual({ status: 'PROMPT_UNAFFORDABLE', promptCostMicroUsd: 1_200_000 });
  });

  it('applies the tier to the pre-flight estimate too', () => {
    expect(estimateWeightedTokens(300_000, 1_000, PRO)).toBe(1_200_000 + 18_000);
  });
});
