import { describe, expect, it, vi } from 'vitest';

import {
  THREAD_MEMORY_MAX_SOURCES,
  THREAD_MEMORY_WINDOW_MS,
} from '../../../../common/constants/research-engine.constants';
import { MS_PER_DAY } from '../../../governance/constants/research-governance.constants';
import {
  createDefaultSettingsReader,
  createLoadedSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { ResearchWorkflowKind } from '../../../../common/enums/research-workflow-kind.enum';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';
import { ResearchSourceRepository } from '../../repositories/research-source.repository';
import { ResearchEvidenceStoreService } from '../research-evidence-store.service';
import { ResearchSourceRetentionService } from '../research-source-retention.service';
import type { PersistSourcesInput } from '../../types/research-engine.types';

const NOW = new Date('2026-11-28T12:00:00.000Z');

const input = (items: PersistSourcesInput['items']): PersistSourcesInput => ({
  runId: 'run-1',
  userId: 'u1',
  threadId: 't1',
  round: 1,
  workflow: ResearchWorkflowKind.SEARCH_THEN_FETCH,
  items,
  directKeys: new Set(),
  now: NOW,
});

const anItem = {
  id: 'i',
  title: 'T',
  url: 'https://a.example/p',
  snippet: 'body',
  source: 'fetch' as const,
  providerKind: null,
  publishedAt: null,
  fetchedAt: null,
  confidence: 0.7,
};

describe('ResearchEvidenceStoreService', () => {
  it('writes one row per item', async () => {
    const createMany = vi.fn().mockResolvedValue(2);
    const store = new ResearchEvidenceStoreService({ createMany } as never);

    await expect(
      store.persist(input([anItem, { ...anItem, url: 'https://b.example/q' }])),
    ).resolves.toBe(2);
    expect(createMany).toHaveBeenCalledWith([
      expect.objectContaining({ runId: 'run-1', canonicalKey: 'a.example/p', threadId: 't1' }),
      expect.objectContaining({ canonicalKey: 'b.example/q' }),
    ]);
  });

  it('writes nothing for an empty bundle', async () => {
    const createMany = vi.fn();
    const store = new ResearchEvidenceStoreService({ createMany } as never);

    await expect(store.persist(input([]))).resolves.toBe(0);
    expect(createMany).not.toHaveBeenCalled();
  });

  it('a failed write is logged and resolves 0, never rejects', async () => {
    const store = new ResearchEvidenceStoreService({
      createMany: vi.fn().mockRejectedValue(new Error('db down')),
    } as never);
    const warn = vi.spyOn((store as unknown as { logger: { warn: () => void } }).logger, 'warn');

    await expect(store.persist(input([anItem]))).resolves.toBe(0);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('research.sources.persist_failed'));
  });

  it('persistInBackground returns at once and swallows a failure', async () => {
    const createMany = vi.fn().mockRejectedValue(new Error('db down'));
    const store = new ResearchEvidenceStoreService({ createMany } as never);

    expect(store.persistInBackground(input([anItem]))).toBeUndefined();
    await vi.waitFor(() => expect(createMany).toHaveBeenCalledTimes(1));
  });

  it('loads this user + thread for the last 24 h, cap 50', async () => {
    const findRecentByThread = vi.fn().mockResolvedValue([{ id: 's1' }]);
    const store = new ResearchEvidenceStoreService({ findRecentByThread } as never);

    await expect(store.loadThreadSources('u1', 't1', NOW)).resolves.toEqual([{ id: 's1' }]);
    expect(findRecentByThread).toHaveBeenCalledWith(
      'u1',
      't1',
      new Date(NOW.getTime() - THREAD_MEMORY_WINDOW_MS),
      THREAD_MEMORY_MAX_SOURCES,
    );
  });

  it('a failed load is an empty memory', async () => {
    const store = new ResearchEvidenceStoreService({
      findRecentByThread: vi.fn().mockRejectedValue(new Error('db down')),
    } as never);

    await expect(store.loadThreadSources('u1', 't1', NOW)).resolves.toEqual([]);
  });
});

describe('ResearchSourceRepository', () => {
  it('scopes thread reads by user AND thread, newest first', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const repo = new ResearchSourceRepository(prismaDouble({ researchSource: { findMany } }));
    const since = new Date(0);

    await repo.findRecentByThread('u1', 't1', since, 50);

    expect(findMany).toHaveBeenCalledWith({
      where: { userId: 'u1', threadId: 't1', createdAt: { gte: since } },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  });

  it('creates many and deletes by age, returning counts', async () => {
    const createMany = vi.fn().mockResolvedValue({ count: 3 });
    const deleteMany = vi.fn().mockResolvedValue({ count: 4 });
    const repo = new ResearchSourceRepository(
      prismaDouble({
        researchSource: { createMany, deleteMany },
      }),
    );
    const cutoff = new Date(1);

    await expect(repo.createMany([])).resolves.toBe(3);
    await expect(repo.deleteOlderThan(cutoff)).resolves.toBe(4);
    expect(deleteMany).toHaveBeenCalledWith({ where: { createdAt: { lt: cutoff } } });
  });
});

describe('ResearchSourceRetentionService', () => {
  it('sweep deletes rows older than 30 days and logs the count', async () => {
    const deleteOlderThan = vi.fn().mockResolvedValue(5);
    const service = new ResearchSourceRetentionService(
      { deleteOlderThan } as never,
      createDefaultSettingsReader(),
    );
    const log = vi.spyOn((service as unknown as { logger: { log: () => void } }).logger, 'log');

    await expect(service.sweep(NOW)).resolves.toBe(5);
    expect(deleteOlderThan).toHaveBeenCalledWith(new Date(NOW.getTime() - 30 * MS_PER_DAY));
    expect(MS_PER_DAY).toBe(24 * 60 * 60 * 1000);
    expect(log).toHaveBeenCalledWith('research.sources.swept deleted=5 retentionDays=30');
  });

  it('starts an unref-ed hourly timer on init, sweeps at boot, and clears it on destroy', async () => {
    vi.useFakeTimers();
    try {
      const deleteOlderThan = vi.fn().mockResolvedValue(0);
      const service = new ResearchSourceRetentionService(
        { deleteOlderThan } as never,
        createDefaultSettingsReader(),
      );

      service.onModuleInit();
      await vi.advanceTimersByTimeAsync(0);
      expect(deleteOlderThan).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
      expect(deleteOlderThan).toHaveBeenCalledTimes(2);

      service.onModuleDestroy();
      await vi.advanceTimersByTimeAsync(2 * 60 * 60 * 1000);
      expect(deleteOlderThan).toHaveBeenCalledTimes(2);
      service.onModuleDestroy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('a failed sweep is logged, never thrown out of the timer', async () => {
    vi.useFakeTimers();
    try {
      const service = new ResearchSourceRetentionService(
        { deleteOlderThan: vi.fn().mockRejectedValue(new Error('db down')) } as never,
        createDefaultSettingsReader(),
      );
      const warn = vi.spyOn(
        (service as unknown as { logger: { warn: () => void } }).logger,
        'warn',
      );

      service.onModuleInit();
      await vi.advanceTimersByTimeAsync(0);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('research.sources.sweep_failed'));
      service.onModuleDestroy();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('ResearchSourceRetentionService retention is raise-only (research.sourceRetentionDays)', () => {
  async function cutoffFor(stored: string | null): Promise<Date> {
    const deleteOlderThan = vi.fn().mockResolvedValue(0);
    const deleteClaims = vi.fn().mockResolvedValue(0);
    const reader = await createLoadedSettingsReader(async () =>
      stored === null ? [] : [storedRow('research.sourceRetentionDays', stored)],
    );
    const service = new ResearchSourceRetentionService({ deleteOlderThan } as never, reader, {
      deleteOlderThan: deleteClaims,
    } as never);
    await service.sweep(NOW);
    expect(deleteClaims).toHaveBeenCalledWith(deleteOlderThan.mock.calls[0]?.[0]);
    return deleteOlderThan.mock.calls[0]?.[0] as Date;
  }

  const daysAgo = (days: number): Date => new Date(NOW.getTime() - days * MS_PER_DAY);

  it('keeps 30 days with no stored row (a deleted key or a reset)', async () => {
    await expect(cutoffFor(null)).resolves.toEqual(daysAgo(30));
  });

  it('keeps evidence longer when an admin raised it, up to 90 days', async () => {
    await expect(cutoffFor('60')).resolves.toEqual(daysAgo(60));
    await expect(cutoffFor('90')).resolves.toEqual(daysAgo(90));
  });

  it('never deletes more than the default: a stored value below 30 or above 90 serves 30', async () => {
    for (const stored of ['29', '7', '0', '-5', '91', '3650']) {
      await expect(cutoffFor(stored)).resolves.toEqual(daysAgo(30));
    }
  });

  it('never uses less than the key minimum even if the reader answered with less', async () => {
    const deleteOlderThan = vi.fn().mockResolvedValue(0);
    const service = new ResearchSourceRetentionService(
      { deleteOlderThan } as never,
      {
        get: () => 7,
      } as never,
    );

    await service.sweep(NOW);

    expect(deleteOlderThan).toHaveBeenCalledWith(daysAgo(30));
  });

  it('logs the days it used', async () => {
    const service = new ResearchSourceRetentionService(
      { deleteOlderThan: vi.fn().mockResolvedValue(2) } as never,
      await createLoadedSettingsReader(async () => [
        storedRow('research.sourceRetentionDays', '45'),
      ]),
    );
    const log = vi.spyOn((service as unknown as { logger: { log: () => void } }).logger, 'log');

    await service.sweep(NOW);

    expect(log).toHaveBeenCalledWith('research.sources.swept deleted=2 retentionDays=45');
  });
});
