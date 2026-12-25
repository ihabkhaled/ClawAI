import { describe, expect, it, vi } from 'vitest';
import { ModelCostClass, type ModelCostRates } from '@claw/shared-types';

import { type ModelRateClient } from '../../../credit/clients/model-rate.client';
import { type PaygRateSnapshot } from '../../../credit/types/credit.types';
import { SettledUsagePricingService } from '../settled-usage-pricing.service';

const RATES: ModelCostRates = {
  provider: 'ANTHROPIC',
  model: 'claude-sonnet',
  version: 1,
  currency: 'USD',
  inputPerMillionMicroUsd: 3_000_000,
  outputPerMillionMicroUsd: 15_000_000,
  cachedInputPerMillionMicroUsd: 300_000,
  cacheWritePerMillionMicroUsd: 3_750_000,
  reasoningPerMillionMicroUsd: null,
  imagePerUnitMicroUsd: null,
  audioPerUnitMicroUsd: null,
  videoPerUnitMicroUsd: null,
  toolCallPerUnitMicroUsd: null,
  searchCallPerUnitMicroUsd: null,
  ttsPerCharacterMicroUsd: null,
  costClass: ModelCostClass.PREMIUM,
  isAdminOverride: false,
  effectiveFrom: '2026-01-01T00:00:00.000Z',
  lastVerifiedAt: null,
  source: 'test',
};

function snapshot(over: Partial<PaygRateSnapshot> = {}): PaygRateSnapshot {
  return {
    rates: RATES,
    isPriced: true,
    isLocalComputeFallback: false,
    isFallbackRate: false,
    ...over,
  };
}

function build(rate: PaygRateSnapshot | null | Error): SettledUsagePricingService {
  const findRate = vi.fn(async () => {
    if (rate instanceof Error) {
      throw rate;
    }
    return rate;
  });
  return new SettledUsagePricingService({ findRate } as unknown as ModelRateClient);
}

const CALL = {
  provider: 'ANTHROPIC',
  model: 'claude-sonnet',
  inputTokens: 1000,
  outputTokens: 200,
};

describe('SettledUsagePricingService', () => {
  it('records a per-second model as unknown, never as 0, when only tokens arrive', async () => {
    const video = snapshot({
      rates: {
        ...RATES,
        inputPerMillionMicroUsd: null,
        outputPerMillionMicroUsd: null,
        videoPerUnitMicroUsd: 50_000,
      },
    });
    const service = build(video);
    const warn = vi.spyOn(service['logger'], 'warn');

    await expect(
      service.price({
        provider: 'VIDEO_GROK',
        model: 'grok-video',
        inputTokens: 0,
        outputTokens: 0,
      }),
    ).resolves.toBeNull();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('VIDEO_GROK/grok-video'));
  });

  it('prices fresh input, output and the cache slices at their own rates', async () => {
    const cost = await build(snapshot()).price({
      ...CALL,
      cachedTokens: 600,
      cacheWriteTokens: 100,
    });
    // 300 fresh at 3 + 600 read at 0.3 + 100 written at 3.75 + 200 out at 15, per million tokens
    expect(cost).toBe(900n + 180n + 375n + 3_000n);
  });

  it('prices a call with no cache figures as plain input and output', async () => {
    expect(await build(snapshot()).price(CALL)).toBe(6_000n);
  });

  it('answers null, never zero, for a model with no usable price', async () => {
    expect(await build(null).price(CALL)).toBeNull();
    expect(await build(snapshot({ isPriced: false })).price(CALL)).toBeNull();
    expect(await build(snapshot({ isLocalComputeFallback: true })).price(CALL)).toBeNull();
  });

  it('answers null when the rate lookup fails', async () => {
    expect(await build(new Error('routing down')).price(CALL)).toBeNull();
  });
});
