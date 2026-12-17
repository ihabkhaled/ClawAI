import { afterEach, describe, expect, it, vi } from 'vitest';

import type { CachedSettingsReader } from '@claw/shared-settings';

import { MS_PER_DAY } from '../../../governance/constants/research-governance.constants';
import { researchSettingsRegistry } from '../../../tunable-settings/settings/research.settings';
import type { FetchJobRepository } from '../../repositories/fetch-job.repository';
import type { PageCacheRepository } from '../../repositories/page-cache.repository';
import { FetchRetentionService } from '../fetch-retention.service';

const { settings } = researchSettingsRegistry;

function build(
  values: Record<string, number> = {},
  batches: { pages: number[]; jobs: number[] } = { pages: [], jobs: [] },
) {
  const pageQueue = [...batches.pages];
  const jobQueue = [...batches.jobs];
  const pageCache = { deleteExpiredBatch: vi.fn(async () => pageQueue.shift() ?? 0) };
  const fetchJobs = { deleteStartedBeforeBatch: vi.fn(async () => jobQueue.shift() ?? 0) };
  const reader = {
    get: (definition: { key: string; default: number }) =>
      values[definition.key] ?? definition.default,
  };
  const service = new FetchRetentionService(
    pageCache as unknown as PageCacheRepository,
    fetchJobs as unknown as FetchJobRepository,
    reader as unknown as CachedSettingsReader,
  );
  return { service, pageCache, fetchJobs };
}

describe('FetchRetentionService', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it('uses the registry cutoffs: 7 days after expiry for pages, 30 days for fetch records', async () => {
    const { service, pageCache, fetchJobs } = build();
    const now = new Date('2026-12-17T12:00:00Z');
    await service.sweep(now);
    expect(pageCache.deleteExpiredBatch).toHaveBeenCalledWith(
      new Date(now.getTime() - 7 * MS_PER_DAY),
      500,
    );
    expect(fetchJobs.deleteStartedBeforeBatch).toHaveBeenCalledWith(
      new Date(now.getTime() - 30 * MS_PER_DAY),
      500,
    );
  });

  it('works in small batches and stops at the first short one', async () => {
    const { service, pageCache } = build(
      { [settings.fetchRetentionBatchSize.key]: 50 },
      { pages: [50, 50, 7], jobs: [] },
    );
    const result = await service.sweep();
    expect(result).toEqual({ pageCacheDeleted: 107, fetchJobsDeleted: 0 });
    expect(pageCache.deleteExpiredBatch).toHaveBeenCalledTimes(3);
  });

  it('stops at the per-run cap even when full batches keep coming', async () => {
    const { service, pageCache } = build(
      {
        [settings.fetchRetentionBatchSize.key]: 50,
        [settings.fetchRetentionMaxRowsPerSweep.key]: 120,
      },
      { pages: [50, 50, 20, 50], jobs: [] },
    );
    const result = await service.sweep();
    expect(result.pageCacheDeleted).toBe(120);
    // the last step asks for only what is left under the cap
    expect(pageCache.deleteExpiredBatch).toHaveBeenLastCalledWith(expect.any(Date), 20);
    expect(pageCache.deleteExpiredBatch).toHaveBeenCalledTimes(3);
  });

  it('does not start a timer in the worker role', () => {
    vi.stubEnv('RESEARCH_ROLE', 'worker');
    vi.useFakeTimers();
    const { service, pageCache } = build();
    service.onModuleInit();
    vi.advanceTimersByTime(10_000);
    expect(pageCache.deleteExpiredBatch).not.toHaveBeenCalled();
  });

  it('sweeps once after boot in the api role, then waits the configured interval, and stops on shutdown', async () => {
    vi.stubEnv('RESEARCH_ROLE', 'api');
    vi.useFakeTimers();
    const { service, pageCache } = build({ [settings.fetchRetentionIntervalMs.key]: 60_000 });
    service.onModuleInit();
    await vi.advanceTimersByTimeAsync(1);
    expect(pageCache.deleteExpiredBatch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(pageCache.deleteExpiredBatch).toHaveBeenCalledTimes(2);
    service.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(300_000);
    expect(pageCache.deleteExpiredBatch).toHaveBeenCalledTimes(2);
  });

  it('survives a failed sweep and tries again at the next interval', async () => {
    vi.stubEnv('RESEARCH_ROLE', 'api');
    vi.useFakeTimers();
    const { service, pageCache } = build({ [settings.fetchRetentionIntervalMs.key]: 60_000 });
    pageCache.deleteExpiredBatch.mockRejectedValueOnce(new Error('db down'));
    service.onModuleInit();
    await vi.advanceTimersByTimeAsync(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(pageCache.deleteExpiredBatch).toHaveBeenCalledTimes(2);
    service.onModuleDestroy();
  });
});
