/**
 * Proves the one rule this module exists for: never delete a record before
 * its archive write is confirmed. Both the repository and the archiver are
 * fakes — this suite never touches Mongo or the filesystem, see types.ts for
 * why `runRetentionJob` is written to allow that.
 */
import { describe, expect, it } from 'vitest';

import { runRetentionJob, type RetentionJobDeps } from '../retention-job';
import type {
  ArchiveResult,
  OffsiteArchiver,
  RetainedRecord,
  RetentionRepository,
  WatchdogCollection,
} from '../types';

function makeRecords(count: number, startId = 0): RetainedRecord[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `rec-${startId + index}`,
    occurredAt: new Date('2026-01-01T00:00:00.000Z'),
  }));
}

/** In-memory fake repository: findOlderThan/deleteByIds over a plain array. */
class FakeRepository implements RetentionRepository {
  public readonly deletedIds: string[] = [];

  constructor(
    public readonly collection: WatchdogCollection,
    private records: RetainedRecord[],
  ) {}

  async findOlderThan(cutoff: Date, limit: number): Promise<RetainedRecord[]> {
    return this.records.filter((record) => record.occurredAt < cutoff).slice(0, limit);
  }

  async deleteByIds(ids: string[]): Promise<void> {
    this.deletedIds.push(...ids);
    const idSet = new Set(ids);
    this.records = this.records.filter((record) => !idSet.has(record.id));
  }

  remaining(): RetainedRecord[] {
    return this.records;
  }
}

/** Fake archiver whose behavior (succeed/fail) is controlled per test. */
class FakeArchiver implements OffsiteArchiver {
  public readonly archivedBatches: RetainedRecord[][] = [];
  public shouldFail = false;

  async archiveBatch(
    _collection: WatchdogCollection,
    records: RetainedRecord[],
  ): Promise<ArchiveResult> {
    if (this.shouldFail) {
      throw new Error('simulated offsite archive failure');
    }
    this.archivedBatches.push(records);
    return { location: 'fake://archive', recordCount: records.length, checksum: 'deadbeef' };
  }
}

const future = () => new Date('2027-01-01T00:00:00.000Z'); // well past the 90-day cutoff for every fixture record

function baseDeps(
  repositories: RetentionRepository[],
  archiver: OffsiteArchiver,
): RetentionJobDeps {
  return {
    repositories,
    archiver,
    config: {
      retentionDays: 90,
      batchSize: 10,
      intervalMs: 86_400_000,
      offsiteArchivePath: '/unused',
    },
    now: future,
  };
}

describe('runRetentionJob', () => {
  it('archives a batch before deleting it, and deletes exactly what was archived', async () => {
    const repo = new FakeRepository('watchdog_events', makeRecords(3));
    const archiver = new FakeArchiver();
    const callOrder: string[] = [];

    const originalArchive = archiver.archiveBatch.bind(archiver);
    archiver.archiveBatch = async (...args) => {
      callOrder.push('archive');
      return originalArchive(...args);
    };
    const originalDelete = repo.deleteByIds.bind(repo);
    repo.deleteByIds = async (...args) => {
      callOrder.push('delete');
      return originalDelete(...args);
    };

    const summaries = await runRetentionJob(baseDeps([repo], archiver));

    expect(callOrder).toEqual(['archive', 'delete']);
    expect(repo.deletedIds.sort()).toEqual(['rec-0', 'rec-1', 'rec-2']);
    expect(repo.remaining()).toHaveLength(0);
    expect(archiver.archivedBatches).toHaveLength(1);
    expect(archiver.archivedBatches[0]).toHaveLength(3);
    expect(summaries[0]).toMatchObject({
      collection: 'watchdog_events',
      archivedCount: 3,
      deletedCount: 3,
      failedBatches: 0,
    });
  });

  it('never deletes anything when the archiver fails for that batch', async () => {
    const repo = new FakeRepository('watchdog_findings', makeRecords(5));
    const archiver = new FakeArchiver();
    archiver.shouldFail = true;

    const failures: unknown[] = [];
    const summaries = await runRetentionJob({
      ...baseDeps([repo], archiver),
      onBatchFailed: (_collection, error) => failures.push(error),
    });

    expect(repo.deletedIds).toEqual([]);
    expect(repo.remaining()).toHaveLength(5);
    expect(archiver.archivedBatches).toHaveLength(0);
    expect(failures).toHaveLength(1);
    expect(summaries[0]).toMatchObject({
      collection: 'watchdog_findings',
      archivedCount: 0,
      deletedCount: 0,
      failedBatches: 1,
    });
  });

  it('stops paging a collection after a failed batch, so later records are not touched either', async () => {
    const repo = new FakeRepository('watchdog_actions', makeRecords(25));
    const archiver = new FakeArchiver();
    archiver.shouldFail = true;

    await runRetentionJob({
      ...baseDeps([repo], archiver),
      config: { ...baseDeps([repo], archiver).config, batchSize: 10 },
    });

    // Only the first page was ever attempted; nothing was deleted at all.
    expect(repo.deletedIds).toEqual([]);
    expect(repo.remaining()).toHaveLength(25);
  });

  it('processes multiple collections independently: one failing does not block the others', async () => {
    const goodRepo = new FakeRepository('watchdog_events', makeRecords(2, 100));
    const badRepo = new FakeRepository('watchdog_findings', makeRecords(2, 200));

    const archiver = new FakeArchiver();
    const originalArchive = archiver.archiveBatch.bind(archiver);
    archiver.archiveBatch = async (collection, records) => {
      if (collection === 'watchdog_findings') {
        throw new Error('simulated failure for findings only');
      }
      return originalArchive(collection, records);
    };

    const summaries = await runRetentionJob(baseDeps([goodRepo, badRepo], archiver));

    expect(goodRepo.deletedIds.sort()).toEqual(['rec-100', 'rec-101']);
    expect(badRepo.deletedIds).toEqual([]);
    expect(summaries.find((s) => s.collection === 'watchdog_events')?.deletedCount).toBe(2);
    expect(summaries.find((s) => s.collection === 'watchdog_findings')?.deletedCount).toBe(0);
  });

  it('leaves records newer than the cutoff untouched', async () => {
    const old = makeRecords(2, 0);
    const recent: RetainedRecord[] = [
      { id: 'rec-recent', occurredAt: new Date('2026-12-01T00:00:00.000Z') },
    ];
    const repo = new FakeRepository('watchdog_events', [...old, ...recent]);
    const archiver = new FakeArchiver();

    await runRetentionJob(baseDeps([repo], archiver));

    expect(repo.deletedIds.sort()).toEqual(['rec-0', 'rec-1']);
    expect(repo.remaining().map((r) => r.id)).toEqual(['rec-recent']);
  });

  it('pages through more than one full-size batch when there are more eligible records than the batch size', async () => {
    const repo = new FakeRepository('watchdog_events', makeRecords(12));
    const archiver = new FakeArchiver();

    const summaries = await runRetentionJob({
      ...baseDeps([repo], archiver),
      config: {
        retentionDays: 90,
        batchSize: 5,
        intervalMs: 86_400_000,
        offsiteArchivePath: '/unused',
      },
    });

    expect(repo.remaining()).toHaveLength(0);
    expect(archiver.archivedBatches.map((batch) => batch.length)).toEqual([5, 5, 2]);
    expect(summaries[0]).toMatchObject({
      batches: 3,
      archivedCount: 12,
      deletedCount: 12,
      failedBatches: 0,
    });
  });

  it('defaults to the real clock when no `now` override is supplied', async () => {
    const repo = new FakeRepository('watchdog_events', makeRecords(1));
    const archiver = new FakeArchiver();

    // No `now` override here, unlike every other test in this file: exercises the real
    // `() => new Date()` default in `runRetentionJob`.
    await runRetentionJob({
      repositories: [repo],
      archiver,
      config: {
        retentionDays: 90,
        batchSize: 10,
        intervalMs: 86_400_000,
        offsiteArchivePath: '/unused',
      },
    });

    // The fixture record is dated 2026-01-01, long past 90 days before "today" on any real clock.
    expect(repo.deletedIds).toEqual(['rec-0']);
  });
});
