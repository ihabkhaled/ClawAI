import { ModelCostClass } from '@claw/shared-types';
import { describe, expect, it, vi } from 'vitest';

import { RoutingMode } from '../../../../generated/prisma';
import { PickedModelSubstituteManager } from '../picked-model-substitute.manager';

describe('PickedModelSubstituteManager with an Ollama connector pick', () => {
  // The connector is OLLAMA, its prices are listed as OLLAMA_CLOUD (2026-12-30: GLM 5.3 Flash
  // looked unpriced, so a cheaper Gemini model was labelled costlier).
  it('reads the pick price from the cloud list, so a same-class model is not called costlier', async () => {
    const eligibility = {
      resolveEligibleDeployments: vi
        .fn()
        .mockResolvedValue([{ provider: 'GEMINI', providerModelId: 'gemini-2.5-flash-lite' }]),
    };
    const costs = {
      listActive: vi.fn().mockResolvedValue([
        { provider: 'OLLAMA_CLOUD', model: 'glm-5.3-flash', costClass: ModelCostClass.CHEAP },
        { provider: 'GEMINI', model: 'gemini-2.5-flash-lite', costClass: ModelCostClass.CHEAP },
      ]),
    };
    const manager = new PickedModelSubstituteManager(eligibility as never, costs as never);

    const substitutes = await manager.resolve(
      {
        routingMode: RoutingMode.MANUAL_MODEL,
        selectedProvider: 'OLLAMA',
        selectedModel: 'glm-5.3-flash',
      } as never,
      {} as never,
    );

    expect(substitutes).toEqual([
      expect.objectContaining({ model: 'gemini-2.5-flash-lite', costlier: false }),
    ]);
  });
});
