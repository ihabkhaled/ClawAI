import { SettingFailMode, validateValue } from '@claw/shared-settings';
import { describe, expect, it } from 'vitest';

import { researchSettingsRegistry } from '../../tunable-settings/settings/research.settings';
import { DeepWorkerFetchGate } from '../services/deep-worker-fetch-gate.service';
import {
  DEFAULT_DEEP_WORKER_LIMITS,
  headlessPageAllowance,
  isUnderMemoryPressure,
  readDeepWorkerLimits,
} from '../utilities/deep-worker-limits.utility';
import { backoffDelayMs, leaseUntilFor } from '../utilities/deep-job-limits.utility';

const { settings } = researchSettingsRegistry;

describe('deep worker settings', () => {
  it('seeds what the code used before the keys existed', () => {
    expect(DEFAULT_DEEP_WORKER_LIMITS).toMatchObject({
      jobsAtOnce: 1,
      fetchesPerJob: 6, // EVIDENCE_FETCH_CONCURRENCY
      fetchesTotal: 6,
      headlessPageSharePercent: 10,
      loadPausePercent: 150,
      loadWaitMs: 15_000,
      bandwidthKbPerSecPerJob: 4096,
      perSiteConcurrency: 2,
      perSiteDelayMs: 500,
      memoryPauseMb: 1536,
      memoryWaitMs: 15_000,
      tickMs: 5000, // DEEP_JOB_TICK_MS
      leaseMs: 120_000, // DEEP_JOB_LEASE_MS
      sweepIntervalMs: 3_600_000, // DEEP_JOB_SWEEP_INTERVAL_MS
      backoffBaseMs: 30_000, // DEEP_JOB_BACKOFF_BASE_MS
      backoffMaxMs: 600_000, // DEEP_JOB_BACKOFF_MAX_MS
    });
  });

  it('bounds every key, refuses a value outside and falls back to the default on a bad read', () => {
    for (const definition of Object.values(settings).filter((item) =>
      item.key.startsWith('research.deepWorker.'),
    )) {
      expect(definition.failMode).toBe(SettingFailMode.Default);
      expect(validateValue(definition, definition.default).ok).toBe(true);
      expect(validateValue(definition, Number(definition.max) + 1).ok).toBe(false);
      expect(validateValue(definition, Number(definition.min) - 1).ok).toBe(false);
    }
    const broken = {
      get: () => {
        throw new Error('table blinked');
      },
    };
    expect(readDeepWorkerLimits(broken as never)).toEqual(DEFAULT_DEEP_WORKER_LIMITS);
  });

  it('takes a stored value, and never lets the longest back-off be shorter than the first', () => {
    const stored: Record<string, number> = {
      'research.deepWorker.jobsAtOnce': 3,
      'research.deepWorker.backoffBaseMs': 90_000,
      'research.deepWorker.backoffMaxMs': 60_000,
    };
    const reader = {
      get: (definition: { key: string; default: number }) =>
        stored[definition.key] ?? definition.default,
    };
    const limits = readDeepWorkerLimits(reader as never);
    expect(limits.jobsAtOnce).toBe(3);
    expect(limits.backoffMaxMs).toBe(90_000);
  });

  it('applies the limits to the lease and the back-off', () => {
    const now = new Date(0);
    expect(leaseUntilFor(2000, now).getTime()).toBe(122_000);
    expect(leaseUntilFor(2000, now, { leaseMs: 30_000, jobsAtOnce: 3 }).getTime()).toBe(36_000);
    expect(backoffDelayMs(1)).toBe(30_000);
    expect(backoffDelayMs(3)).toBe(120_000);
    expect(backoffDelayMs(10)).toBe(600_000);
    expect(backoffDelayMs(2, { backoffBaseMs: 5000, backoffMaxMs: 8000 })).toBe(8000);
  });

  it('pauses at the memory threshold and not below it', () => {
    const limits = { memoryPauseMb: 100 };
    expect(isUnderMemoryPressure(limits, 100 * 1024 * 1024 - 1)).toBe(false);
    expect(isUnderMemoryPressure(limits, 100 * 1024 * 1024)).toBe(true);
  });

  it.each([
    [10, 100, 10],
    [10, 0, 0],
    [10, 25, 3],
    [1, 10, 1],
    [0, 50, 0],
  ])('lets %i pages at %i %% try the browser for %i of them', (pages, share, expected) => {
    expect(headlessPageAllowance(pages, share)).toBe(expected);
  });
});

describe('the worker-wide fetch gate', () => {
  it('never runs more than the total at once and finishes every page', async () => {
    const gate = new DeepWorkerFetchGate();
    let open = 0;
    let peak = 0;
    const page = async (): Promise<number> => {
      open += 1;
      peak = Math.max(peak, open);
      await new Promise((resolve) => setTimeout(resolve, 5));
      open -= 1;
      return 1;
    };

    const done = await Promise.all(Array.from({ length: 12 }, () => gate.run(3, page)));

    expect(done).toHaveLength(12);
    expect(peak).toBe(3);
    expect(gate.active).toBe(0);
  });

  it('frees its slot when a page throws', async () => {
    const gate = new DeepWorkerFetchGate();
    await expect(gate.run(1, () => Promise.reject(new Error('refused')))).rejects.toThrow(
      'refused',
    );
    await expect(gate.run(1, async () => 'next')).resolves.toBe('next');
  });
});
