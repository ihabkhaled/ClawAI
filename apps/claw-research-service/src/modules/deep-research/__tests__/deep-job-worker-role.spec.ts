import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DeepJobWorkerManager } from '../managers/deep-job-worker.manager';
import { DEFAULT_DEEP_WORKER_LIMITS } from '../utilities/deep-worker-limits.utility';
import { makeJob } from './deep-research-harness';
import type { DeepWorkerLimits } from '../types/deep-research.types';

type Fixture = ReturnType<typeof build>;

/** A worker over fakes: what matters here is when it claims, waits and lets go, not what a job does. */
function build(
  overrides: Partial<DeepWorkerLimits> = {},
  pressed = false,
  loaded = false,
  extras: { redis?: unknown; probeRuns?: unknown } = {},
) {
  const limits: DeepWorkerLimits = { ...DEFAULT_DEEP_WORKER_LIMITS, ...overrides };
  let next = 0;
  const jobs = {
    claimNext: vi.fn(async () => makeJob({ id: `job-${String(++next)}` })),
    release: vi.fn(async (..._args: [string, string, Date, boolean]) => true),
    releaseTokens: vi.fn(async (_tokens: string[]) => {}),
    emptyExpired: vi.fn(async () => 0),
    stampReportExpiry: vi.fn(async () => 0),
    deleteSettledOfGoneAccounts: vi.fn(async () => 0),
    findById: vi.fn(async () => null),
  };
  const run = vi.fn(() => new Promise<never>(() => {}));
  const handover = { sweep: vi.fn(async () => {}) };
  const limitsService = {
    current: () => limits,
    underMemoryPressure: vi.fn(() => pressed),
    underLoadPressure: vi.fn(() => loaded),
  };
  const worker = new DeepJobWorkerManager(
    jobs as never,
    {
      current: async () => ({ settings: { enabled: true, searchIntervalMs: 0 }, plans: [] }),
    } as never,
    { current: async () => ({ settings: { unitCosts: {} }, plans: [] }) } as never,
    { run } as never,
    { finalize: vi.fn() } as never,
    handover as never,
    limitsService as never,
    undefined,
    extras.redis as never,
    extras.probeRuns as never,
  );
  return { worker, jobs, run, limitsService, limits, handover };
}

describe('the deep job worker and its role', () => {
  const previous = process.env['RESEARCH_ROLE'];

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    if (previous === undefined) {
      delete process.env['RESEARCH_ROLE'];
    } else {
      process.env['RESEARCH_ROLE'] = previous;
    }
  });

  it('starts no timer in the api role, so the API never runs a job', () => {
    process.env['RESEARCH_ROLE'] = 'api';
    const { worker } = build();

    worker.onApplicationBootstrap();

    expect(vi.getTimerCount()).toBe(0);
  });

  // The slice manager is the only caller of the planner, the notes and the gap step, and only the worker's tick calls it.
  it('never reaches the slice manager (planner, notes, gaps) or the hand-over sweep in the api role', async () => {
    process.env['RESEARCH_ROLE'] = 'api';
    const { worker, run, handover, jobs } = build();

    worker.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(10 * DEFAULT_DEEP_WORKER_LIMITS.tickMs);

    expect(jobs.claimNext).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
    expect(handover.sweep).not.toHaveBeenCalled();
  });

  it.each(['worker', 'all'])(
    'runs the slice manager and the hand-over sweep in the %s role',
    async (role) => {
      process.env['RESEARCH_ROLE'] = role;
      const { worker, run, handover } = build();

      worker.onApplicationBootstrap();
      await vi.advanceTimersByTimeAsync(DEFAULT_DEEP_WORKER_LIMITS.tickMs + 1);

      expect(handover.sweep).toHaveBeenCalled();
      expect(run).toHaveBeenCalled();
    },
  );

  it.each(['worker', 'all'])('starts the claim loop and the sweep in the %s role', (role) => {
    process.env['RESEARCH_ROLE'] = role;
    const { worker } = build();

    worker.onApplicationBootstrap();

    expect(vi.getTimerCount()).toBe(2);
  });

  it('starts the loop when the role is unset (a plain local run)', () => {
    delete process.env['RESEARCH_ROLE'];
    const { worker } = build();

    worker.onApplicationBootstrap();

    expect(vi.getTimerCount()).toBe(2);
  });

  it('reads the tick again every round, so a changed interval applies', async () => {
    process.env['RESEARCH_ROLE'] = 'worker';
    const fixture = build({ tickMs: 1000 });
    fixture.jobs.claimNext.mockResolvedValue(null as never);

    fixture.worker.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(3100);

    expect(fixture.jobs.claimNext).toHaveBeenCalledTimes(3);
    await fixture.worker.onModuleDestroy();
  });

  it('runs at most the jobs-at-once limit in this container', async () => {
    const fixture: Fixture = build({ jobsAtOnce: 2 });

    await fixture.worker.tick();
    await vi.advanceTimersByTimeAsync(0);

    expect(fixture.jobs.claimNext).toHaveBeenCalledTimes(2);
    expect(fixture.run).toHaveBeenCalledTimes(2);
  });

  it('claims nothing while the worker holds too much memory', async () => {
    const fixture = build({ jobsAtOnce: 2 }, true);

    await fixture.worker.tick();

    expect(fixture.jobs.claimNext).not.toHaveBeenCalled();
  });

  it('gives a job back to wait, instead of starting a slice, when memory is high', async () => {
    const fixture = build({ memoryWaitMs: 7000 }, true);

    await fixture.worker.processNext();

    expect(fixture.run).not.toHaveBeenCalled();
    const [jobId, , nextRunAt, failed] = fixture.jobs.release.mock.calls[0] ?? [];
    expect(jobId).toBe('job-1');
    expect((nextRunAt as Date).getTime() - Date.now()).toBe(7000);
    expect(failed).toBe(false);
  });

  it('claims nothing while the host is too busy', async () => {
    const fixture = build({ jobsAtOnce: 2 }, false, true);

    await fixture.worker.tick();

    expect(fixture.jobs.claimNext).not.toHaveBeenCalled();
  });

  it('gives a job back to wait, never as a failure, when the host load is high', async () => {
    const fixture = build({ loadWaitMs: 9000 }, false, true);

    await fixture.worker.processNext();

    expect(fixture.run).not.toHaveBeenCalled();
    const [jobId, , nextRunAt, failed] = fixture.jobs.release.mock.calls[0] ?? [];
    expect(jobId).toBe('job-1');
    expect((nextRunAt as Date).getTime() - Date.now()).toBe(9000);
    expect(failed).toBe(false);
  });

  it('gives every held job back at once when the module is destroyed (a deploy)', async () => {
    const fixture = build();
    await fixture.worker.tick();

    await fixture.worker.onModuleDestroy();

    expect(fixture.jobs.releaseTokens).toHaveBeenCalledOnce();
    expect(fixture.jobs.releaseTokens.mock.calls[0]?.[0]).toHaveLength(1);
    await fixture.worker.tick();
    expect(fixture.jobs.claimNext).toHaveBeenCalledTimes(1);
  });

  it('uses the seeded back-off for a slice that throws', async () => {
    const fixture = build({ backoffBaseMs: 45_000 });
    fixture.run.mockImplementationOnce(() => Promise.reject(new Error('boom')) as never);

    await fixture.worker.processNext();

    const nextRunAt = fixture.jobs.release.mock.calls[0]?.[2] as Date;
    expect(nextRunAt.getTime() - Date.now()).toBe(45_000);
  });
});

describe('the deep job worker timers and limits', () => {
  const previous = process.env['RESEARCH_ROLE'];

  beforeEach(() => {
    vi.useFakeTimers();
    process.env['RESEARCH_ROLE'] = 'worker';
  });

  afterEach(() => {
    vi.useRealTimers();
    if (previous === undefined) {
      delete process.env['RESEARCH_ROLE'];
    } else {
      process.env['RESEARCH_ROLE'] = previous;
    }
  });

  it('repeats a sweep step while it handles a full batch, and stops at the first short one', async () => {
    const fixture = build();
    fixture.jobs.emptyExpired.mockResolvedValueOnce(25).mockResolvedValueOnce(3);
    fixture.jobs.deleteSettledOfGoneAccounts.mockResolvedValueOnce(25);

    await fixture.worker.sweep();

    expect(fixture.jobs.emptyExpired).toHaveBeenCalledTimes(2);
    expect(fixture.jobs.deleteSettledOfGoneAccounts).toHaveBeenCalledTimes(2);
  });

  it('sweeps finished jobs every sweep interval, and reads the interval again each round', async () => {
    const fixture = build({ tickMs: 1_000_000, sweepIntervalMs: 5000 });
    fixture.worker.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(10_100);
    expect(fixture.jobs.emptyExpired).toHaveBeenCalledTimes(2);
    await fixture.worker.onModuleDestroy();
  });

  it('schedules no further round once it is stopping', async () => {
    const fixture = build({ tickMs: 1000, sweepIntervalMs: 1000 });
    fixture.jobs.claimNext.mockResolvedValue(null as never);
    fixture.worker.onApplicationBootstrap();
    await fixture.worker.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(5000);
    expect(fixture.jobs.claimNext).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('falls back to the seeded limits when no limits service is wired (a hand-built worker)', async () => {
    const jobs = {
      claimNext: vi.fn(async () => null),
      emptyExpired: vi.fn(async () => 0),
      stampReportExpiry: vi.fn(async () => 0),
      deleteSettledOfGoneAccounts: vi.fn(async () => 0),
      releaseTokens: vi.fn(async () => {}),
    };
    const worker = new DeepJobWorkerManager(
      jobs as never,
      {
        current: async () => ({ settings: { enabled: true, searchIntervalMs: 0 }, plans: [] }),
      } as never,
      { current: async () => ({ settings: { unitCosts: {} }, plans: [] }) } as never,
      {} as never,
      {} as never,
      { sweep: async () => {} } as never,
    );
    worker.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(DEFAULT_DEEP_WORKER_LIMITS.tickMs + 1);
    expect(jobs.claimNext).toHaveBeenCalled();
    await worker.onModuleDestroy();
  });
});

describe('the deep job worker heartbeat signal', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('is not ticking before the first tick, is after a good one, and stops after three missed intervals', async () => {
    const fixture = build({ tickMs: 1000 });
    fixture.jobs.claimNext.mockResolvedValue(null as never);
    expect(fixture.worker.isTicking()).toBe(false);

    await fixture.worker.tick();
    expect(fixture.worker.isTicking()).toBe(true);

    vi.advanceTimersByTime(3000);
    expect(fixture.worker.isTicking()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(fixture.worker.isTicking()).toBe(false);
  });

  it('does not count a tick whose claim failed', async () => {
    const fixture = build({ tickMs: 1000 });
    fixture.jobs.claimNext.mockRejectedValue(new Error('database down'));

    await fixture.worker.tick();

    expect(fixture.worker.isTicking()).toBe(false);
  });
});

describe('the worker beat and the catalogue probe tick', () => {
  const previous = process.env['RESEARCH_ROLE'];

  beforeEach(() => {
    vi.useFakeTimers();
    process.env['RESEARCH_ROLE'] = 'worker';
  });

  afterEach(() => {
    vi.useRealTimers();
    if (previous === undefined) {
      delete process.env['RESEARCH_ROLE'];
    } else {
      process.env['RESEARCH_ROLE'] = previous;
    }
  });

  it('writes the alive beat and ticks the probe runs after a good tick, and stops them on shutdown', async () => {
    const redis = { setBounded: vi.fn(async () => {}) };
    const probeRuns = { tick: vi.fn(async () => {}), stop: vi.fn() };
    const { worker } = build({}, false, false, { redis, probeRuns });

    worker.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(2 * DEFAULT_DEEP_WORKER_LIMITS.tickMs);

    expect(redis.setBounded).toHaveBeenCalled();
    expect(probeRuns.tick).toHaveBeenCalled();
    worker.onModuleDestroy();
    expect(probeRuns.stop).toHaveBeenCalled();
  });

  it('does not tick the probe runs while memory is short, and a Redis failure costs only the beat', async () => {
    const redis = { setBounded: vi.fn(async () => Promise.reject(new Error('redis down'))) };
    const probeRuns = { tick: vi.fn(async () => {}), stop: vi.fn() };
    const { worker } = build({}, true, false, { redis, probeRuns });

    worker.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(2 * DEFAULT_DEEP_WORKER_LIMITS.tickMs);

    expect(probeRuns.tick).not.toHaveBeenCalled();
    worker.onModuleDestroy();
  });
});
