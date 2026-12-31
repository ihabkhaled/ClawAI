import { vi } from 'vitest';

import { ResearchCatalogProbeRunStatus } from '../../../../generated/prisma';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';
import { CatalogProbeRunRepository } from '../catalog-probe-run.repository';

function build(count = 1) {
  const table = {
    create: vi.fn(() => Promise.resolve({ id: 'r1' })),
    findUnique: vi.fn(() => Promise.resolve({ id: 'r1' })),
    findFirst: vi.fn(() => Promise.resolve(null)),
    findMany: vi.fn(() => Promise.resolve([])),
    updateMany: vi.fn(() => Promise.resolve({ count })),
  };
  const repository = new CatalogProbeRunRepository(
    prismaDouble({
      researchCatalogProbeRun: table,
    }),
  );
  return { table, repository };
}

describe('CatalogProbeRunRepository', () => {
  it('reads runs: by id, the oldest active one, the recent ones, a nightly day', async () => {
    const { table, repository } = build();

    await repository.create({ kind: 'MANUAL' } as never);
    await repository.findById('r1');
    await repository.findActive();
    await repository.recent(5);

    expect(table.findFirst).toHaveBeenCalledWith({
      where: { status: { in: ['QUEUED', 'RUNNING'] } },
      orderBy: { createdAt: 'asc' },
    });
    expect(table.findMany).toHaveBeenCalledWith({ orderBy: { createdAt: 'desc' }, take: 5 });
    expect(await repository.hasNightlyFor('2026-12-18')).toBe(true);
  });

  it('claims only a run whose lease is free or expired, and reports whether it won', async () => {
    const won = build(1);
    const lost = build(0);
    const now = new Date('2026-12-18T03:00:00Z');
    const until = new Date('2026-12-18T03:05:00Z');

    expect(await won.repository.claim('r1', 'tok', now, until)).toBe(true);
    expect(await lost.repository.claim('r1', 'tok', now, until)).toBe(false);
    expect(won.table.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: ResearchCatalogProbeRunStatus.RUNNING }),
      }),
    );
  });

  it('adds progress only for the lease holder, finishes and releases by token', async () => {
    const { table, repository } = build();

    expect(
      await repository.addProgress('r1', 'tok', { done: 2, readable: 1, failed: 1 }, new Date()),
    ).toBe(true);
    await repository.finish('r1', 'tok', ResearchCatalogProbeRunStatus.COMPLETED, null);
    await repository.release('r1', 'tok');

    expect(table.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'r1', leaseToken: 'tok' } }),
    );
    expect(table.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ done: { increment: 2 }, failed: { increment: 1 } }),
      }),
    );
  });

  it('cancels a queued run at once and flags a running one', async () => {
    const { table, repository } = build();

    await repository.requestCancel('r1');

    expect(table.updateMany).toHaveBeenCalledWith({
      where: { id: 'r1', status: ResearchCatalogProbeRunStatus.QUEUED },
      data: expect.objectContaining({ status: ResearchCatalogProbeRunStatus.CANCELLED }),
    });
    expect(table.updateMany).toHaveBeenCalledWith({
      where: { id: 'r1', status: ResearchCatalogProbeRunStatus.RUNNING },
      data: { cancelRequested: true },
    });
  });
});
