import { cpus } from 'node:os';
import { describe, expect, it, vi } from 'vitest';

import { ResearchJobStatus } from '../../../generated/prisma';
import { DeepJobEndManager } from '../managers/deep-job-end.manager';
import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import { DeepWorkerHostGate } from '../services/deep-worker-host-gate.service';
import { hostKeyOf } from '../utilities/deep-job-host.utility';
import { DeepJobFinalizeManager } from '../managers/deep-job-finalize.manager';
import { coverageOf, endStatusOf } from '../utilities/deep-job-coverage.utility';
import { stopReasonBeforeSlice } from '../utilities/deep-job-limits.utility';
import { deepJobBoundsOf } from '../utilities/deep-job-bounds.utility';
import { readDeepDiscoveryTunables } from '../utilities/deep-discovery-tunables.utility';
import { toJobView } from '../utilities/deep-job-view.utility';
import {
  bandwidthPauseMs,
  DEFAULT_DEEP_WORKER_LIMITS,
  isUnderLoadPressure,
} from '../utilities/deep-worker-limits.utility';
import { DeepResearchJobOutcome } from '../../metrics/enums/research-metric-outcome.enum';
import { DEEP_JOB_DEFAULT_SETTINGS } from '../constants/deep-research.constants';
import { makeJob } from './deep-research-harness';

const ENABLED = { ...DEEP_JOB_DEFAULT_SETTINGS, enabled: true };

describe('host load pauses new work', () => {
  it('pauses at the setting, as a percent of the cores, and never on a system with no load average', () => {
    const limits = { loadPausePercent: 150 };
    expect(isUnderLoadPressure(limits, 6, 4)).toBe(true);
    expect(isUnderLoadPressure(limits, 5.9, 4)).toBe(false);
    expect(isUnderLoadPressure(limits, 0, 4)).toBe(false);
    expect(isUnderLoadPressure(limits, 3, 0)).toBe(true);
  });

  it('divides the host load by the host cores, not by the worker container CPU limit', () => {
    const limits = { loadPausePercent: 150 };
    const hostCores = cpus().length;

    expect(isUnderLoadPressure(limits, hostCores * 1.4)).toBe(false);
    expect(isUnderLoadPressure(limits, hostCores * 1.6)).toBe(true);
  });
});

describe('a bandwidth cap slows a job down', () => {
  it('waits only for the time the bytes should have taken beyond the time they did take', () => {
    // 4 MB at 4096 KB/s is one second.
    expect(bandwidthPauseMs(4 * 1024 * 1024, 400, 4096)).toBe(600);
    expect(bandwidthPauseMs(4 * 1024 * 1024, 1500, 4096)).toBe(0);
    expect(bandwidthPauseMs(0, 0, 4096)).toBe(0);
    expect(bandwidthPauseMs(10_000_000, 0, 0)).toBe(0);
  });
});

describe('one website is read gently', () => {
  const rule = { concurrency: 2, delayMs: 500 };

  it('reads the host of an address, lower case', () => {
    expect(hostKeyOf('https://News.Example.com/a?b=1')).toBe('news.example.com');
    expect(hostKeyOf('not a url')).toBe('');
  });

  it('starts two reads of one host at least the delay apart and delays, never drops', async () => {
    let now = 0;
    const slept: number[] = [];
    const gate = new DeepWorkerHostGate(
      () => now,
      async (ms) => {
        slept.push(ms);
        now += ms;
      },
    );
    const started: number[] = [];
    const work = async (): Promise<string> => {
      started.push(now);
      return 'read';
    };
    const results = await Promise.all([
      gate.run('a.example', rule, work),
      gate.run('a.example', rule, work),
      gate.run('a.example', rule, work),
    ]);
    expect(results).toEqual(['read', 'read', 'read']);
    expect(started).toEqual([0, 500, 1000]);
    expect(slept).toEqual([500, 500]);
  });

  it('never runs more than the concurrency of one host at once, and lets other hosts through', async () => {
    const gate = new DeepWorkerHostGate(Date.now, async () => {});
    let active = 0;
    let peak = 0;
    const release: Array<() => void> = [];
    const slow = (): Promise<void> => {
      active += 1;
      peak = Math.max(peak, active);
      return new Promise<void>((resolve) => {
        release.push(() => {
          active -= 1;
          resolve();
        });
      });
    };
    const zero = { concurrency: 2, delayMs: 0 };
    const jobs = [1, 2, 3, 4].map(() => gate.run('busy.example', zero, slow));
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(peak).toBe(2);
    const other = gate.run('quiet.example', zero, async () => 'ok');
    await expect(other).resolves.toBe('ok');
    while (release.length > 0) {
      release.shift()?.();
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
    await Promise.all(jobs);
    expect(peak).toBe(2);
    expect(gate.tracked).toBe(0);
  });

  it('keeps the seeded rule of two pages and half a second', () => {
    expect(DEFAULT_DEEP_WORKER_LIMITS.perSiteConcurrency).toBe(2);
    expect(DEFAULT_DEEP_WORKER_LIMITS.perSiteDelayMs).toBe(500);
  });
});

describe('an admin cap really stops the job, and the view shows the true number', () => {
  const tunables = readDeepDiscoveryTunables();
  const job = makeJob({ maxQueries: 300, maxPages: 500, maxMinutes: 30 });

  it('stops at the lowered page cap of the size even when the job saved a higher one', () => {
    const lowered = { ...tunables, standardMaxPages: 80 };
    const bounds = deepJobBoundsOf(job, lowered);
    const used = makeJob({ pagesUsed: 80, maxPages: 500 });
    expect(stopReasonBeforeSlice(used, ENABLED, Date.now(), bounds)).toBe(
      DeepJobStopReason.PAGE_CAP,
    );
    expect(stopReasonBeforeSlice(used, ENABLED, Date.now(), deepJobBoundsOf(used, tunables))).toBe(
      null,
    );
  });

  it('stops at the lowered time cap and query cap too', () => {
    const lowered = { ...tunables, standardMaxMinutes: 5, standardMaxQueries: 10 };
    const slow = makeJob({ activeMs: 5 * 60_000 });
    expect(stopReasonBeforeSlice(slow, ENABLED, Date.now(), deepJobBoundsOf(slow, lowered))).toBe(
      DeepJobStopReason.TIME_CAP,
    );
    const asked = makeJob({ queriesUsed: 10 });
    expect(stopReasonBeforeSlice(asked, ENABLED, Date.now(), deepJobBoundsOf(asked, lowered))).toBe(
      DeepJobStopReason.QUERY_CAP,
    );
  });

  it('shows the cap the worker enforces, and the honest page counts', () => {
    const counted = makeJob({
      maxPages: 500,
      pagesUsed: 60,
      pagesAttempted: 50,
      pagesRead: 40,
      pagesReplaced: 6,
      pagesBlocked: 10,
    });
    const view = toJobView(counted, new Date(), null, { ...tunables, standardMaxPages: 80 });
    expect(view.caps.maxPages).toBe(80);
    expect(view).toMatchObject({
      pagesAttempted: 50,
      pagesRead: 40,
      pagesReplaced: 6,
      pagesBlocked: 10,
      pagesFailed: 10,
    });
    expect(toJobView(counted, new Date()).caps.maxPages).toBe(500);
  });
});

describe('a job at its limit still writes its report', () => {
  const coverage = coverageOf(makeJob({ pagesAttempted: 10, pagesRead: 10 }));

  it.each([
    DeepJobStopReason.TIME_CAP,
    DeepJobStopReason.PAGE_CAP,
    DeepJobStopReason.QUERY_CAP,
    DeepJobStopReason.COST_CAP,
  ])('delivers what it found when it stops on %s', (reason) => {
    const status = endStatusOf(reason, true, coverage);
    expect([ResearchJobStatus.COMPLETED, ResearchJobStatus.COMPLETED_PARTIAL]).toContain(status);
  });

  it('hands a job that hit the time limit to the report writer', async () => {
    const handOver = vi.fn(async (..._args: unknown[]) => true);
    const finalizer = new DeepJobFinalizeManager(
      { finalize: vi.fn(async () => true) } as never,
      { forBundle: async () => [] } as never,
      { persistInBackground: vi.fn() } as never,
      { enabled: () => true, handOver, publish: vi.fn(async () => true) } as never,
      { notifyInBackground: vi.fn() } as never,
    );
    vi.spyOn(
      finalizer as never as { bundleOf: () => Promise<unknown> },
      'bundleOf',
    ).mockResolvedValue({ items: [{}] });
    const job = makeJob({ pagesRead: 12, sourcesFound: 30, activeMs: 31 * 60_000 });
    await finalizer.finalize(job, 'lease', DeepJobStopReason.TIME_CAP);
    expect(handOver).toHaveBeenCalledOnce();
    expect(handOver.mock.calls[0]?.[2]).toBe(DeepJobStopReason.TIME_CAP);
  });
});

describe('K3 counts every way a job can end, once', () => {
  const finished = makeJob({ status: ResearchJobStatus.COMPLETED_PARTIAL });
  const build = () => {
    const metrics = { recordDeepJob: vi.fn() };
    const events = { finished: vi.fn() };
    const settlement = { settle: vi.fn(async () => {}) };
    const ends = new DeepJobEndManager(
      { findById: vi.fn(async () => finished) } as never,
      settlement as never,
      events as never,
      metrics as never,
    );
    return { ends, metrics, events, settlement };
  };

  it('counts the outcome and settles', async () => {
    const { ends, metrics, events, settlement } = build();
    await ends.ended('job-1');
    expect(metrics.recordDeepJob).toHaveBeenCalledWith(DeepResearchJobOutcome.PARTIAL);
    expect(events.finished).toHaveBeenCalledOnce();
    expect(settlement.settle).toHaveBeenCalledWith('job-1');
  });

  it('does not count or audit a late report again, but still settles', async () => {
    const { ends, metrics, events, settlement } = build();
    await ends.ended('job-1', false);
    expect(metrics.recordDeepJob).not.toHaveBeenCalled();
    expect(events.finished).not.toHaveBeenCalled();
    expect(settlement.settle).toHaveBeenCalledOnce();
  });
});
