import { ModelCostClass, type ModelCostRates, TokenUsageSource } from '@claw/shared-types';

import { extractGeminiUsage } from '../../token-usage/extract-gemini-usage.utility';
import { estimateInputCostMicroUsd } from '../affordability.utility';
import { toRawTokenBreakdown } from '../raw-token-breakdown.utility';
import { calculateCostMicroUsd } from '../weighted-tokens.utility';

/**
 * Some Gemini models charge audio apart from text (2.5 Flash-Lite: $0.30 vs $0.10 per million).
 * Pinned: the audio slice is disjoint from fresh input, billed at the audio rate when published and
 * at the input rate when not, and the hold covers it because settlement is capped at the hold.
 */
function flashLite(overrides: Partial<ModelCostRates> = {}): ModelCostRates {
  return {
    provider: 'GEMINI',
    model: 'gemini-2.5-flash-lite',
    version: 1,
    currency: 'USD',
    inputPerMillionMicroUsd: 100_000,
    audioInputPerMillionMicroUsd: 300_000,
    outputPerMillionMicroUsd: 400_000,
    cachedInputPerMillionMicroUsd: 10_000,
    cacheWritePerMillionMicroUsd: null,
    reasoningPerMillionMicroUsd: 400_000,
    imagePerUnitMicroUsd: null,
    audioPerUnitMicroUsd: null,
    videoPerUnitMicroUsd: null,
    toolCallPerUnitMicroUsd: null,
    searchCallPerUnitMicroUsd: null,
    ttsPerCharacterMicroUsd: null,
    costClass: ModelCostClass.CHEAP,
    isAdminOverride: false,
    effectiveFrom: new Date(0).toISOString(),
    lastVerifiedAt: null,
    source: 'SEED',
    ...overrides,
  };
}

// One hour of audio at 32 tokens/s plus a 128-token instruction.
const HOUR = {
  usageMetadata: {
    promptTokenCount: 115_328,
    candidatesTokenCount: 12_000,
    promptTokensDetails: [
      { modality: 'TEXT', tokenCount: 128 },
      { modality: 'AUDIO', tokenCount: 115_200 },
    ],
  },
};

describe('Gemini audio input billing', () => {
  it('reads the AUDIO modality from promptTokensDetails', () => {
    expect(extractGeminiUsage(HOUR).audioPromptTokens).toBe(115_200);
  });

  it('omits audio when Gemini reports none', () => {
    const usage = extractGeminiUsage({
      usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 },
    });
    expect(usage).not.toHaveProperty('audioPromptTokens');
  });

  it('bills the audio slice at the audio rate, disjoint from text', () => {
    const raw = toRawTokenBreakdown(extractGeminiUsage(HOUR));
    expect(raw).toMatchObject({ inputTokens: 128, audioInputTokens: 115_200 });
    // 128 @ $0.10 (13) + 115,200 @ $0.30 (34,560) + 12,000 @ $0.40 (4,800)
    expect(calculateCostMicroUsd(raw, flashLite())).toBe(13 + 34_560 + 4_800);
  });

  it.each([null, undefined])('bills audio as ordinary input when the rate is %s', (rate) => {
    const raw = toRawTokenBreakdown(extractGeminiUsage(HOUR));
    const rates = flashLite({ audioInputPerMillionMicroUsd: rate });
    expect(calculateCostMicroUsd(raw, rates)).toBe(13 + 11_520 + 4_800);
  });

  it('never counts cached tokens twice as audio', () => {
    const raw = toRawTokenBreakdown({
      promptTokens: 1_000,
      completionTokens: 0,
      totalTokens: 1_000,
      cachedPromptTokens: 600,
      audioPromptTokens: 900,
      reasoningTokens: 0,
      estimated: false,
      source: TokenUsageSource.NATIVE,
    });
    expect(raw).toMatchObject({ inputTokens: 0, cachedInputTokens: 600, audioInputTokens: 400 });
  });

  it('holds enough for the settle, so the audio premium is never absorbed', () => {
    const held = estimateInputCostMicroUsd(115_328, 0, flashLite(), 0, 115_200);
    const raw = toRawTokenBreakdown({ ...extractGeminiUsage(HOUR), completionTokens: 0 });
    expect(held).toBeGreaterThanOrEqual(
      calculateCostMicroUsd({ ...raw, outputTokens: 0 }, flashLite()),
    );
  });
});
