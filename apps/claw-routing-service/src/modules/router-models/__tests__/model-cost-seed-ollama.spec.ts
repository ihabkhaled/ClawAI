import { describe, expect, it } from 'vitest';

import { CLOUD_ROUTER_NON_ANSWERING_PROVIDERS } from '../../routing/constants/cloud-router-eligibility.constants';
import { LOCAL_COST_PROVIDERS } from '../constants/model-cost.constants';
import { MODEL_COST_SEED_ENTRIES } from '../constants/model-cost-seed.constants';
import { ModelCostService } from '../services/model-cost.service';

// Seed v24: Ollama cloud's published prices, so its use counts toward a plan's monthly money limit.

const cloud = MODEL_COST_SEED_ENTRIES.filter((entry) => entry.provider === 'OLLAMA_CLOUD');

describe('Ollama cloud price seed', () => {
  it('lists each published model once, with both rates above zero', () => {
    expect(cloud.length).toBeGreaterThan(20);
    expect(new Set(cloud.map((entry) => entry.modelKey)).size).toBe(cloud.length);
    for (const entry of cloud) {
      expect(entry.inputPerMillionMicroUsd).toBeGreaterThan(0);
      expect(entry.outputPerMillionMicroUsd).toBeGreaterThan(0);
    }
  });

  it('carries the published price', () => {
    expect(cloud.find((entry) => entry.modelKey === 'gpt-oss:120b')).toMatchObject({
      inputPerMillionMicroUsd: 150_000,
      outputPerMillionMicroUsd: 600_000,
      cachedInputPerMillionMicroUsd: 14_000,
    });
  });

  it('prices nothing for a model whose output price is not published', () => {
    expect(cloud.some((entry) => entry.modelKey.startsWith('clef'))).toBe(false);
  });

  it('gives an unlisted cloud model no stand-in rate, and leaves local models free', () => {
    expect(ModelCostService.isAggregatorProvider('OLLAMA_CLOUD')).toBe(true);
    expect(LOCAL_COST_PROVIDERS).toContain('OLLAMA');
    expect(MODEL_COST_SEED_ENTRIES.some((entry) => entry.provider === 'OLLAMA')).toBe(false);
  });

  it('opens no model to any plan: a priced provider that never answers a user', () => {
    // A price gives a cost class, and a plan is gated by class. AUTO leaves this provider out of its candidates.
    expect(CLOUD_ROUTER_NON_ANSWERING_PROVIDERS).toContain('OLLAMA_CLOUD');
  });
});
