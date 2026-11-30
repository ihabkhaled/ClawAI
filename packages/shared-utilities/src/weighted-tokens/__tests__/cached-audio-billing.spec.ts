import { ModelCostClass, type ModelCostRates } from '@claw/shared-types';

import { extractGeminiUsage } from '../../token-usage/extract-gemini-usage.utility';
import { toRawTokenBreakdown } from '../raw-token-breakdown.utility';
import { calculateCostMicroUsd } from '../weighted-tokens.utility';

// Gemini 2.5 Flash-Lite, per million: text $0.10, audio $0.30, cached text
// $0.01, cached audio $0.03 (https://ai.google.dev/gemini-api/docs/pricing,
// read 2026-11-30).
const flashLite = (overrides: Partial<ModelCostRates> = {}): ModelCostRates => ({
  provider: 'GEMINI',
  model: 'gemini-2.5-flash-lite',
  version: 1,
  currency: 'USD',
  inputPerMillionMicroUsd: 100_000,
  outputPerMillionMicroUsd: 400_000,
  cachedInputPerMillionMicroUsd: 10_000,
  audioInputPerMillionMicroUsd: 300_000,
  cachedAudioInputPerMillionMicroUsd: 30_000,
  cacheWritePerMillionMicroUsd: null,
  reasoningPerMillionMicroUsd: null,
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
});

// 100k text + 1M audio in the prompt; 900k of the AUDIO came from the cache.
// `promptTokensDetails` covers the whole prompt (promptTokenCount includes the
// cached part) and `cacheTokensDetails` covers the cached part.
const CACHED_AUDIO_RESPONSE = {
  usageMetadata: {
    promptTokenCount: 1_100_000,
    candidatesTokenCount: 0,
    cachedContentTokenCount: 900_000,
    promptTokensDetails: [
      { modality: 'TEXT', tokenCount: 100_000 },
      { modality: 'AUDIO', tokenCount: 1_000_000 },
    ],
    cacheTokensDetails: [{ modality: 'AUDIO', tokenCount: 900_000 }],
  },
};

const price = (response: unknown, rates: ModelCostRates): number =>
  calculateCostMicroUsd(toRawTokenBreakdown(extractGeminiUsage(response)), rates);

describe('cached audio input', () => {
  it('reads the cached AUDIO count from cacheTokensDetails', () => {
    expect(extractGeminiUsage(CACHED_AUDIO_RESPONSE).cachedAudioPromptTokens).toBe(900_000);
  });

  it('splits the prompt into four disjoint buckets that add up to it', () => {
    const raw = toRawTokenBreakdown(extractGeminiUsage(CACHED_AUDIO_RESPONSE));

    expect(raw).toMatchObject({
      inputTokens: 100_000,
      audioInputTokens: 100_000,
      cachedInputTokens: 0,
      cachedAudioInputTokens: 900_000,
    });
  });

  it('prices cached audio at its own rate', () => {
    // 100k text 10,000 + 100k audio 30,000 + 900k cached audio 27,000.
    expect(price(CACHED_AUDIO_RESPONSE, flashLite())).toBe(67_000);
  });

  // Without the column the cached audio keeps the cached rate. The fresh TEXT
  // must still not be billed as audio: the cached audio was counted twice, once
  // as cached and again by filling the fresh audio bucket from the text tokens.
  it.each([null, undefined])(
    'with no cached audio rate (%s) bills it at the cached rate and no text as audio',
    (rate) => {
      // 10,000 text + 30,000 fresh audio + 900k cached at 9,000.
      expect(
        price(CACHED_AUDIO_RESPONSE, flashLite({ cachedAudioInputPerMillionMicroUsd: rate })),
      ).toBe(49_000);
    },
  );

  it('falls back to the input rate when no cached rate at all is published', () => {
    const rates = flashLite({
      cachedInputPerMillionMicroUsd: null,
      cachedAudioInputPerMillionMicroUsd: null,
    });

    // 10,000 text + 30,000 fresh audio + 900k cached at the input rate 90,000.
    expect(price(CACHED_AUDIO_RESPONSE, rates)).toBe(130_000);
  });

  it('prices a call with no cacheTokensDetails exactly as before', () => {
    const response = {
      usageMetadata: {
        promptTokenCount: 1_000,
        candidatesTokenCount: 0,
        cachedContentTokenCount: 600,
        promptTokensDetails: [{ modality: 'AUDIO', tokenCount: 1_000 }],
      },
    };
    const usage = extractGeminiUsage(response);

    expect(usage).not.toHaveProperty('cachedAudioPromptTokens');
    expect(toRawTokenBreakdown(usage)).toMatchObject({
      inputTokens: 0,
      cachedInputTokens: 600,
      audioInputTokens: 400,
    });
    expect(toRawTokenBreakdown(usage)).not.toHaveProperty('cachedAudioInputTokens');
  });

  it('never lets a malformed count exceed the cached or the audio total', () => {
    const raw = toRawTokenBreakdown(
      extractGeminiUsage({
        usageMetadata: {
          promptTokenCount: 1_000,
          cachedContentTokenCount: 200,
          promptTokensDetails: [{ modality: 'AUDIO', tokenCount: 500 }],
          cacheTokensDetails: [{ modality: 'AUDIO', tokenCount: 9_999 }],
        },
      }),
    );

    expect(raw).toMatchObject({
      inputTokens: 500,
      audioInputTokens: 300,
      cachedInputTokens: 0,
      cachedAudioInputTokens: 200,
    });
  });
});
