import type { ModelCostRates } from '@claw/shared-types';

/** A made-up model: 1 micro-USD per 1 000 prompt tokens, 10 per 1 000 answer tokens. */
export const modelRates = (over: Partial<ModelCostRates> = {}): ModelCostRates =>
  ({
    provider: 'GEMINI',
    model: 'writer-1',
    version: 1,
    currency: 'USD',
    inputPerMillionMicroUsd: 1000,
    outputPerMillionMicroUsd: 10_000,
    cachedInputPerMillionMicroUsd: 100,
    cacheWritePerMillionMicroUsd: null,
    reasoningPerMillionMicroUsd: null,
    imagePerUnitMicroUsd: null,
    audioPerUnitMicroUsd: null,
    videoPerUnitMicroUsd: null,
    toolCallPerUnitMicroUsd: null,
    searchCallPerUnitMicroUsd: null,
    ttsPerCharacterMicroUsd: null,
    costClass: 'CHEAP',
    isAdminOverride: false,
    effectiveFrom: '2026-01-01',
    lastVerifiedAt: null,
    source: 'test',
    ...over,
  }) as ModelCostRates;
