import { ModelCostClass, type ModelCostRates, PaygSurface } from '@claw/shared-types';

import {
  chargeWithMediaMargin,
  isMediaMarginCall,
  ratesWithMediaMargin,
} from '../media-margin.utility';

const RATES: ModelCostRates = {
  provider: 'GEMINI',
  model: 'm',
  version: 1,
  currency: 'USD',
  inputPerMillionMicroUsd: 1_000_000,
  outputPerMillionMicroUsd: 2_000_000,
  cachedInputPerMillionMicroUsd: null,
  cacheWritePerMillionMicroUsd: null,
  reasoningPerMillionMicroUsd: null,
  imagePerUnitMicroUsd: 40_001,
  audioPerUnitMicroUsd: null,
  videoPerUnitMicroUsd: 69_504,
  toolCallPerUnitMicroUsd: null,
  searchCallPerUnitMicroUsd: null,
  ttsPerCharacterMicroUsd: 15,
  longContextThresholdTokens: 200_000,
  costClass: ModelCostClass.STANDARD,
  isAdminOverride: false,
  effectiveFrom: '2026-12-24T00:00:00.000Z',
  lastVerifiedAt: null,
  source: 'SEED',
};

describe('chargeWithMediaMargin', () => {
  it('adds the margin and rounds up to a whole micro-dollar', () => {
    expect(chargeWithMediaMargin(556_032n, 2000)).toBe(667_239n);
    expect(chargeWithMediaMargin(1n, 2000)).toBe(2n);
    expect(chargeWithMediaMargin(5n, 2000)).toBe(6n);
    expect(chargeWithMediaMargin(10n, 2000)).toBe(12n);
  });

  it('sells at cost for a margin of 0, and for a margin that is not a whole non-negative number', () => {
    for (const bad of [0, -1, 0.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(chargeWithMediaMargin(1_000n, bad)).toBe(1_000n);
    }
  });

  it('never goes negative and never loses precision on a large amount', () => {
    expect(chargeWithMediaMargin(-5n, 2000)).toBe(0n);
    const big = 9_007_199_254_740_993n;
    expect(chargeWithMediaMargin(big, 2000)).toBe((big * 12_000n + 9_999n) / 10_000n);
  });

  it('is never below the vendor cost', () => {
    for (let vendor = 0n; vendor < 500n; vendor += 7n) {
      expect(chargeWithMediaMargin(vendor, 2000) >= vendor).toBe(true);
    }
  });
});

describe('isMediaMarginCall', () => {
  it('is true for a picture or video surface and for a counted picture, song or video second', () => {
    expect(isMediaMarginCall({ surface: PaygSurface.IMAGE })).toBe(true);
    expect(isMediaMarginCall({ surface: PaygSurface.VIDEO })).toBe(true);
    // Music is metered as one imageUnits item on the speech surface.
    expect(isMediaMarginCall({ surface: PaygSurface.TTS, imageUnits: 1 })).toBe(true);
    expect(isMediaMarginCall({ surface: null, videoSeconds: 8 })).toBe(true);
  });

  it('is false for chat, voice and transcription', () => {
    expect(isMediaMarginCall({ surface: PaygSurface.CHAT })).toBe(false);
    expect(isMediaMarginCall({ surface: PaygSurface.TTS, imageUnits: 0 })).toBe(false);
    expect(isMediaMarginCall({ surface: PaygSurface.TRANSCRIPTION })).toBe(false);
    expect(isMediaMarginCall({})).toBe(false);
  });
});

describe('ratesWithMediaMargin', () => {
  it('raises every money rate, rounded up, and leaves thresholds and nulls alone', () => {
    const raised = ratesWithMediaMargin(RATES, 2000);

    expect(raised.videoPerUnitMicroUsd).toBe(83_405);
    expect(raised.imagePerUnitMicroUsd).toBe(48_002);
    expect(raised.inputPerMillionMicroUsd).toBe(1_200_000);
    expect(raised.ttsPerCharacterMicroUsd).toBe(18);
    expect(raised.audioPerUnitMicroUsd).toBeNull();
    expect(raised.longContextThresholdTokens).toBe(200_000);
    expect(raised.version).toBe(1);
  });

  it('returns the same card for a margin of 0', () => {
    expect(ratesWithMediaMargin(RATES, 0)).toBe(RATES);
  });

  it('holds at least what the charge will be, for any number of units', () => {
    const raised = ratesWithMediaMargin(RATES, 2000);
    for (let seconds = 1; seconds <= 300; seconds += 1) {
      const held = BigInt(raised.videoPerUnitMicroUsd ?? 0) * BigInt(seconds);
      const charged = chargeWithMediaMargin(
        BigInt(RATES.videoPerUnitMicroUsd ?? 0) * BigInt(seconds),
        2000,
      );
      expect(held >= charged, String(seconds)).toBe(true);
    }
  });
});
