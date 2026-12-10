/**
 * Events store `detectedAt` as an ISO string, findings and actions store a
 * Date. Mongo's `$lt` never matches across types, so a Date-only filter never
 * deleted a single event. The fake collection below keeps that rule.
 */
import { describe, expect, it, vi } from 'vitest';

import { createDefaultRetentionRepositories } from '../mongo-retention-repository';
import { runRetentionJob } from '../retention-job';

type Row = Record<string, unknown>;
interface ExpiredFilter {
  $or: Record<string, { $lt: Date | string }>[];
  $expr: { $lt: [{ $convert: { input: string; onError: Date; onNull: Date } }, Date] };
}

const store = vi.hoisted(() => ({ rows: new Map<string, Record<string, unknown>[]>() }));

/** Mongo's type bracketing: a Date bound matches only Dates, a string bound only strings. */
function lessThan(value: unknown, bound: Date | string): boolean {
  if (bound instanceof Date) return value instanceof Date && value < bound;
  return typeof value === 'string' && value < bound;
}

function matches(row: Row, filter: ExpiredFilter): boolean {
  const typed = filter.$or.some((branch) =>
    Object.entries(branch).every(([field, condition]) => lessThan(row[field], condition.$lt)),
  );
  const [{ $convert }, cutoff] = filter.$expr.$lt;
  const raw = row[$convert.input.slice(1)];
  const converted = raw instanceof Date ? raw : new Date(String(raw));
  const instant = Number.isNaN(converted.getTime()) ? $convert.onError : converted;
  return typed && instant < cutoff;
}

function fakeCollection(name: string): unknown {
  const rows = (): Row[] => store.rows.get(name) ?? [];
  return {
    find: (filter: ExpiredFilter) => ({
      sort: () => ({
        limit: (limit: number) => ({
          toArray: async () =>
            rows()
              .filter((row) => matches(row, filter))
              .slice(0, limit),
        }),
      }),
    }),
    deleteMany: async (filter: { id: { $in: string[] } }) => {
      store.rows.set(
        name,
        rows().filter((row) => !filter.id.$in.includes(String(row['id']))),
      );
    },
  };
}

vi.mock('../../shared/mongo-client', () => ({
  getWatchdogEventsCollection: async () => fakeCollection('watchdog_events'),
  getWatchdogFindingsCollection: async () => fakeCollection('watchdog_findings'),
  getWatchdogActionsCollection: async () => fakeCollection('watchdog_actions'),
}));

const NOW = new Date('2026-12-10T12:00:00.000Z');
const CUTOFF_MS = NOW.getTime() - 90 * 24 * 60 * 60_000;
const at = (offsetMs: number): Date => new Date(CUTOFF_MS + offsetMs);

/** One row per boundary case, in both stored types. */
function boundaryRows(field: string): Row[] {
  return [
    { id: 'old-date', [field]: at(-1) },
    { id: 'old-string', [field]: at(-1).toISOString() },
    { id: 'edge-date', [field]: at(0) },
    { id: 'edge-string', [field]: at(0).toISOString() },
    { id: 'young-date', [field]: at(1) },
    { id: 'young-string', [field]: at(1).toISOString() },
    // One hour younger than the cutoff, but its text sorts before it.
    {
      id: 'young-offset',
      [field]: `${at(-60 * 60_000)
        .toISOString()
        .slice(0, -1)}-02:00`,
    },
    { id: 'unreadable', [field]: '1 not a date' },
    { id: 'no-timestamp' },
  ];
}

describe('retention against the stored timestamp types', () => {
  it.each([
    ['watchdog_events', 'detectedAt'],
    ['watchdog_findings', 'detectedAt'],
    ['watchdog_actions', 'decidedAt'],
  ])('%s: deletes only rows older than 90 days, Date or string', async (name, field) => {
    store.rows.set(name, boundaryRows(field));
    const archived: string[] = [];

    await runRetentionJob({
      repositories: createDefaultRetentionRepositories().filter((r) => r.collection === name),
      archiver: {
        archiveBatch: async (_collection, records) => {
          archived.push(...records.map((record) => record.id));
          return { location: 'fake://archive', recordCount: records.length, checksum: 'x' };
        },
      },
      config: { retentionDays: 90, batchSize: 10, intervalMs: 1, offsiteArchivePath: '/unused' },
      now: () => NOW,
    });

    expect(archived.sort()).toEqual(['old-date', 'old-string']);
    expect((store.rows.get(name) ?? []).map((row) => row['id'])).toEqual([
      'edge-date',
      'edge-string',
      'young-date',
      'young-string',
      'young-offset',
      'unreadable',
      'no-timestamp',
    ]);
  });
});
