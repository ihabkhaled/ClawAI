import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DiscoveryRunStatus, DiscoverySourceType } from '../../../../generated/prisma';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { DiscoveryRunRepository } from '../discovery-run.repository';
import { DiscoverySourceRepository } from '../discovery-source.repository';

describe.skipIf(!specDatabaseUrl)('Discovery source and run repositories on PostgreSQL', () => {
  let runs: DiscoveryRunRepository;
  let sources: DiscoverySourceRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    runs = new DiscoveryRunRepository(database.prisma);
    sources = new DiscoverySourceRepository(database.prisma);
    close = database.close;
  });

  afterAll(async () => close());

  const source = (
    name: string = randomUUID(),
    isEnabled = true,
  ): ReturnType<DiscoverySourceRepository['create']> =>
    sources.create({
      name,
      isEnabled,
      type: DiscoverySourceType.MANUAL,
      baseUrl: 'http://source.test',
      categories: ['coding'],
    });

  it('keeps a source with its lists and a unique name', async () => {
    const created = await source();

    expect(await sources.findById(created.id)).toEqual(created);
    expect(await sources.findByName(created.name)).toEqual(created);
    expect(created).toMatchObject({ categories: ['coding'], maxResults: 50, lastRunAt: null });
    await expect(source(created.name)).rejects.toThrow(/duplicate|unique/i);
  });

  it('lists enabled sources first, each group by name', async () => {
    const tag = randomUUID();
    await source(`${tag}-c`);
    await source(`${tag}-a-off`, false);
    await source(`${tag}-b`);
    const own = async (rows: Promise<{ name: string }[]>): Promise<string[]> =>
      (await rows).map((row) => row.name).filter((name) => name.startsWith(tag));

    expect(await own(sources.findAll())).toEqual([`${tag}-b`, `${tag}-c`, `${tag}-a-off`]);
    expect(await own(sources.findEnabled())).toEqual([`${tag}-b`, `${tag}-c`]);
  });

  it('updates, stamps the last run and deletes a source', async () => {
    const { id } = await source();
    const at = new Date('2026-03-04T05:06:07.000Z');

    expect((await sources.update(id, { maxResults: 7 })).maxResults).toBe(7);
    await sources.updateLastRun(id, at);
    expect((await sources.findById(id))?.lastRunAt).toEqual(at);
    await sources.delete(id);
    expect(await sources.findById(id)).toBeNull();
    await expect(sources.delete(id)).rejects.toThrow('DiscoverySource');
    await expect(sources.update(id, { maxResults: 1 })).rejects.toThrow('DiscoverySource');
    await expect(sources.updateLastRun(id, at)).rejects.toThrow('DiscoverySource');
  });

  it('pages the runs of one source newest first, with the source', async () => {
    const owner = await source();
    const older = await runs.create({ sourceId: owner.id, startedAt: new Date('2020-01-01') });
    const newer = await runs.create({ sourceId: owner.id, startedAt: new Date('2021-01-01') });
    await runs.create({ sourceId: (await source()).id });

    const first = await runs.findAll({ sourceId: owner.id, page: 1, pageSize: 1 });
    expect(first).toMatchObject({ total: 2, data: [{ id: newer.id, source: { id: owner.id } }] });
    expect((await runs.findAll({ sourceId: owner.id, page: 2, pageSize: 1 })).data[0]?.id).toBe(
      older.id,
    );
    const failed = { sourceId: owner.id, status: DiscoveryRunStatus.FAILED, page: 1, pageSize: 5 };
    expect(await runs.findAll(failed)).toMatchObject({ total: 0, data: [] });
    expect((await runs.findById(older.id))?.source.name).toBe(owner.name);
  });

  it('moves a run through its states and finds the latest completed one', async () => {
    const owner = await source();
    const first = await runs.create({ sourceId: owner.id });
    const second = await runs.create({ sourceId: owner.id });
    const counts = { discovered: 4, imported: 3, skipped: 2, failed: 1 };

    expect(await runs.findLatestCompleted(owner.id)).toBeNull();
    expect(
      await runs.updateStatus(first.id, DiscoveryRunStatus.RUNNING, { isDryRun: true }),
    ).toMatchObject({ status: DiscoveryRunStatus.RUNNING, isDryRun: true });
    const done = await runs.markCompleted(first.id, counts);
    expect(done).toMatchObject({
      discoveredCount: 4,
      importedCount: 3,
      skippedCount: 2,
      failedCount: 1,
    });
    expect(done.completedAt).toBeInstanceOf(Date);
    expect(await runs.markFailed(second.id, 'boom')).toMatchObject({
      status: DiscoveryRunStatus.FAILED,
      errorMessage: 'boom',
    });
    expect((await runs.findLatestCompleted(owner.id))?.id).toBe(first.id);
    await expect(runs.markFailed('missing', 'x')).rejects.toThrow('ModelDiscoveryRun');
  });
});
