import { describe, expect, it } from 'vitest';

import { DeepWorkerLimitsService } from '../services/deep-worker-limits.service';
import { DEFAULT_DEEP_WORKER_LIMITS } from '../utilities/deep-worker-limits.utility';

describe('DeepWorkerLimitsService', () => {
  it('serves the seeded defaults when no registry reader is wired', () => {
    expect(new DeepWorkerLimitsService().current()).toEqual(DEFAULT_DEEP_WORKER_LIMITS);
  });

  it('reads the registry through the reader and keeps the longest back-off at least the first', () => {
    const reader = {
      get: (definition: { key: string; default: number }) =>
        definition.key === 'research.deepWorker.jobsAtOnce' ? 3 : definition.default,
    };
    const limits = new DeepWorkerLimitsService(reader as never).current();
    expect(limits.jobsAtOnce).toBe(3);
    expect(limits.backoffMaxMs).toBeGreaterThanOrEqual(limits.backoffBaseMs);
  });

  it('reports memory pressure from the limits it is given, or its own', () => {
    const service = new DeepWorkerLimitsService();
    expect(service.underMemoryPressure({ ...DEFAULT_DEEP_WORKER_LIMITS, memoryPauseMb: 1 })).toBe(
      true,
    );
    expect(
      service.underMemoryPressure({ ...DEFAULT_DEEP_WORKER_LIMITS, memoryPauseMb: 1_000_000 }),
    ).toBe(false);
    expect(typeof service.underMemoryPressure()).toBe('boolean');
  });
});
