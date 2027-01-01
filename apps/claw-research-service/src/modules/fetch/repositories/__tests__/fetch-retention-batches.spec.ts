import { describe, expect, it, vi } from 'vitest';

import { FetchJobRepository } from '../fetch-job.repository';
import { PageCacheRepository } from '../page-cache.repository';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

const CUTOFF = new Date('2026-12-01T00:00:00Z');

describe('retention batch deletes', () => {
  it('page cache: picks at most `limit` expired keys, oldest first, and deletes only those', async () => {
    const prisma = {
      pageCache: {
        findMany: vi.fn(async () => [{ key: 'a' }, { key: 'b' }]),
        deleteMany: vi.fn(async () => ({ count: 2 })),
      },
    };
    const repo = new PageCacheRepository(prismaDouble(prisma));
    await expect(repo.deleteExpiredBatch(CUTOFF, 2)).resolves.toBe(2);
    expect(prisma.pageCache.findMany).toHaveBeenCalledWith({
      where: { expiresAt: { lt: CUTOFF } },
      select: { key: true },
      orderBy: { expiresAt: 'asc' },
      take: 2,
    });
    expect(prisma.pageCache.deleteMany).toHaveBeenCalledWith({
      where: { key: { in: ['a', 'b'] } },
    });
  });

  it('fetch jobs: picks at most `limit` old ids and deletes only those', async () => {
    const prisma = {
      fetchJob: {
        findMany: vi.fn(async () => [{ id: 'j1' }]),
        deleteMany: vi.fn(async () => ({ count: 1 })),
      },
    };
    const repo = new FetchJobRepository(prismaDouble(prisma));
    await expect(repo.deleteStartedBeforeBatch(CUTOFF, 10)).resolves.toBe(1);
    expect(prisma.fetchJob.findMany).toHaveBeenCalledWith({
      where: { startedAt: { lt: CUTOFF } },
      select: { id: true },
      orderBy: { startedAt: 'asc' },
      take: 10,
    });
    expect(prisma.fetchJob.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ['j1'] } } });
  });

  it('deletes nothing and skips the delete call when no row is old enough', async () => {
    const prisma = {
      pageCache: { findMany: vi.fn(async () => []), deleteMany: vi.fn() },
      fetchJob: { findMany: vi.fn(async () => []), deleteMany: vi.fn() },
    };
    await expect(
      new PageCacheRepository(prismaDouble(prisma)).deleteExpiredBatch(CUTOFF, 5),
    ).resolves.toBe(0);
    await expect(
      new FetchJobRepository(prismaDouble(prisma)).deleteStartedBeforeBatch(CUTOFF, 5),
    ).resolves.toBe(0);
    expect(prisma.pageCache.deleteMany).not.toHaveBeenCalled();
    expect(prisma.fetchJob.deleteMany).not.toHaveBeenCalled();
  });
});
