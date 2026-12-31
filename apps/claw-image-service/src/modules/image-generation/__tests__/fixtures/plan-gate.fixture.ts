import { type Mock, vi } from 'vitest';

import type { ImageModelRef } from '../../types/image-generation.types';

/** A plan that allows pictures and every picture model. */
export function openPlanGateStub(): Record<
  'assertCanGenerate' | 'assertCanUseModel' | 'firstAllowedModel',
  Mock
> {
  return {
    assertCanGenerate: vi.fn().mockResolvedValue(undefined),
    assertCanUseModel: vi.fn().mockResolvedValue(undefined),
    firstAllowedModel: vi.fn(async (_userId: string, models: ImageModelRef[]) => models[0]),
  };
}
