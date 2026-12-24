import { vi } from 'vitest';
import { TokenUsageSource } from '@claw/shared-types';
import { calculateCostMicroUsd, toRawTokenBreakdown } from '@claw/shared-utilities';

import { MODEL_COST_SEED_ENTRIES } from '../constants/model-cost-seed.constants';
import { type ModelCostRepository } from '../repositories/model-cost.repository';
import { ModelCostService } from '../services/model-cost.service';

// The rate lookup auth-service makes for a settled Claude call, answered from the
// shipped seed rows under the ids chat-service sends.

// Columns a seed row leaves out are null in the database.
const EMPTY_ROW = {
  version: 1,
  currency: 'USD',
  effectiveFrom: new Date(0),
  lastVerifiedAt: null,
  ...Object.fromEntries(
    [
      'cachedInputPerMillion',
      'audioInputPerMillion',
      'cachedAudioInputPerMillion',
      'cacheWritePerMillion',
      'reasoningPerMillion',
      'imagePerUnit',
      'audioPerUnit',
      'videoPerUnit',
      'toolCallPerUnit',
      'searchCallPerUnit',
      'codeRunPerUnit',
      'ttsPerCharacter',
      'longContextInputPerMillion',
      'longContextCachedInputPerMillion',
      'longContextOutputPerMillion',
    ].map((column) => [`${column}MicroUsd`, null]),
  ),
  longContextThresholdTokens: null,
};

const findActive = vi.fn(async (provider: string, modelKey: string) => {
  const entry = MODEL_COST_SEED_ENTRIES.find(
    (row) => row.provider === provider && row.modelKey === modelKey,
  );
  return entry === undefined ? null : { ...EMPTY_ROW, ...entry };
});

const service = new ModelCostService({ findActive } as unknown as ModelCostRepository);

// 1,000 fresh + 8,000 read from the cache + 2,000 written to it, and 500 out.
const CALL = toRawTokenBreakdown({
  promptTokens: 11_000,
  completionTokens: 500,
  totalTokens: 11_500,
  cachedPromptTokens: 8_000,
  cacheCreationPromptTokens: 2_000,
  reasoningTokens: 0,
  estimated: false,
  source: TokenUsageSource.NATIVE,
});

describe('the price of a cached Claude call', () => {
  it.each([
    ['claude-sonnet-5-5', 12_800],
    ['claude-opus-5-5', 25_600],
    ['claude-sonnet-4-6', 20_400],
    ['claude-haiku-4-5-20251001', 6_800],
  ])('%s costs %i micro-USD', async (model, expected) => {
    const rate = await service.getSnapshot('ANTHROPIC', model);

    expect(rate.isPriced).toBe(true);
    expect(rate.isFallbackRate).toBe(false);
    expect(calculateCostMicroUsd(CALL, rate)).toBe(expected);
  });
});
