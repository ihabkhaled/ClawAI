/** Alerts, triage records and the triage audit follow the same 90 days, archived before deletion. */
import { describe, expect, it, vi } from 'vitest';

import { createDefaultRetentionRepositories } from '../mongo-retention-repository';
import { runRetentionJob } from '../retention-job';

type Row = Record<string, unknown>;

const store = vi.hoisted(() => ({
  filters: new Map<string, unknown>(),
  rows: new Map<string, Record<string, unknown>[]>(),
  deleted: new Map<string, unknown>(),
}));

vi.mock('../../shared/mongo-client', () => ({
  getWatchdogEventsCollection: vi.fn(),
  getWatchdogFindingsCollection: vi.fn(),
  getWatchdogActionsCollection: vi.fn(),
  getDatabase: async () => ({
    collection: (name: string) => ({
      find: (filter: unknown) => {
        store.filters.set(name, filter);
        const cursor = {
          sort: () => cursor,
          limit: () => cursor,
          toArray: async (): Promise<Row[]> => store.rows.get(name) ?? [],
        };
        return cursor;
      },
      deleteMany: async (filter: unknown) => void store.deleted.set(name, filter),
    }),
  }),
}));

const NOW = new Date('2026-12-10T12:00:00.000Z');
const CUTOFF = new Date(NOW.getTime() - 90 * 24 * 60 * 60_000);

async function run(name: string, archive: 'ok' | 'fails'): Promise<string[]> {
  const archived: string[] = [];
  await runRetentionJob({
    repositories: createDefaultRetentionRepositories().filter((r) => r.collection === name),
    archiver: {
      archiveBatch: async (_collection, records) => {
        if (archive === 'fails') throw new Error('disk full');
        archived.push(...records.map((record) => record.id));
        return { location: 'fake://archive', recordCount: records.length, checksum: 'x' };
      },
    },
    config: { retentionDays: 90, batchSize: 10, intervalMs: 1, offsiteArchivePath: '/unused' },
    now: () => NOW,
  });
  return archived;
}

const expired = (input: unknown): unknown => ({
  $expr: {
    $lt: [{ $convert: { input, to: 'date', onError: CUTOFF, onNull: CUTOFF } }, CUTOFF],
  },
});

describe('retention of alerts and triage', () => {
  it.each([
    ['watchdog_alerts', { $ifNull: ['$lastSeenAt', '$createdAt'] }],
    [
      'watchdog_alert_triage',
      { $max: ['$resolution.at', '$snooze.at', '$snooze.until', { $max: '$notes.at' }] },
    ],
  ])('%s: ages by last activity and deletes by _id after archiving', async (name, lastActivity) => {
    store.rows.set(name, [{ _id: 'old-1' }]);
    expect(await run(name, 'ok')).toEqual(['old-1']);
    expect(store.filters.get(name)).toEqual(expired(lastActivity));
    expect(store.deleted.get(name)).toEqual({ _id: { $in: ['old-1'] } });
  });

  it('keeps everything when the archive write fails', async () => {
    store.deleted.clear();
    store.rows.set('watchdog_alerts', [{ _id: 'old-1' }]);
    await run('watchdog_alerts', 'fails');
    expect(store.deleted.size).toBe(0);
  });

  it('prunes the triage audit by when the change was made', async () => {
    store.rows.set('watchdog_triage_audit', [{ id: 'audit-1', at: new Date(0) }]);
    expect(await run('watchdog_triage_audit', 'ok')).toEqual(['audit-1']);
    expect(store.deleted.get('watchdog_triage_audit')).toEqual({ id: { $in: ['audit-1'] } });
  });
});
