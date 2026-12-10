import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MongoDashboardReader } from '../dashboard-reader';

const NOW = new Date('2026-12-10T12:00:00.000Z');
const TRIAGED = new Date('2026-12-10T10:00:00.000Z');
const BEFORE = new Date('2026-12-10T09:00:00.000Z');
const AFTER = new Date('2026-12-10T11:00:00.000Z');
const LATER = new Date('2026-12-11T00:00:00.000Z');

const mongo = vi.hoisted(() => ({
  triageFind: vi.fn(),
  alertPipelines: [] as Record<string, unknown>[][],
}));

vi.mock('../../explorer/mongo-explorer', () => ({ ensureExplorerIndexes: async () => {} }));
vi.mock('../../shared/mongo-client', () => {
  const empty = { toArray: async () => [] };
  const cursor = { sort: () => cursor, limit: () => cursor, maxTimeMS: () => cursor, ...empty };
  return {
    getWatchdogEventsCollection: async () => ({ aggregate: () => empty, find: () => cursor }),
    getDatabase: async () => ({
      collection: (name: string) =>
        name === 'watchdog_alert_triage'
          ? { find: mongo.triageFind }
          : {
              aggregate: (pipeline: Record<string, unknown>[]) => {
                mongo.alertPipelines.push(pipeline);
                return empty;
              },
            },
    }),
  };
});

const found = (documents: object[]): object => {
  const cursor = { limit: () => cursor, maxTimeMS: () => cursor, toArray: async () => documents };
  return cursor;
};

const resolved = { _id: 'a1', resolution: { at: TRIAGED } };
const snoozed = { _id: 'a1', snooze: { at: TRIAGED, until: LATER } };

type Alert = { _id: string; _seen: Date; outcome?: string };
type Clause = Record<string, unknown>;

/** Enough of Mongo's matching for the clauses that hide a triaged alert. */
function matches(alert: Alert, clause: Clause): boolean {
  return Object.entries(clause).every(([key, wanted]) => {
    if (key === '$or') return (wanted as Clause[]).some((inner) => matches(alert, inner));
    const actual = alert[key as keyof Alert];
    if (typeof wanted === 'string') return actual === wanted;
    const { $lte, $nin } = wanted as { $lte?: Date; $nin?: string[] };
    if ($lte !== undefined) return actual instanceof Date && actual <= $lte;
    return !($nin ?? []).includes(actual as string);
  });
}

const attentionPipeline = (): Clause[] =>
  mongo.alertPipelines.find((pipeline) => JSON.stringify(pipeline).includes('monitoring-gap')) ??
  [];

const hiddenClauses = (): Clause[] =>
  attentionPipeline().flatMap(
    (stage) => (stage['$match'] as { $nor?: Clause[] } | undefined)?.$nor ?? [],
  );

async function isHidden(document: object, alert: Omit<Alert, '_id'>): Promise<boolean> {
  mongo.triageFind.mockReturnValue(found([document]));
  mongo.alertPipelines.length = 0;
  await new MongoDashboardReader().read('24h', NOW);
  return hiddenClauses().some((clause) => matches({ _id: 'a1', ...alert }, clause));
}

describe('MongoDashboardReader needs-attention triage', () => {
  beforeEach(() => {
    mongo.triageFind.mockReset();
    mongo.alertPipelines.length = 0;
  });

  it('reads only resolutions and snoozes that have not expired', async () => {
    mongo.triageFind.mockReturnValue(found([]));
    await new MongoDashboardReader().read('24h', NOW);
    expect(mongo.triageFind.mock.calls[0]?.[0]).toEqual({
      $or: [{ resolution: { $exists: true } }, { 'snooze.until': { $gt: NOW } }],
    });
    expect(hiddenClauses()).toEqual([]);
  });

  it('hides a resolved alert until it is seen again, whatever the answer was', async () => {
    expect(await isHidden(resolved, { _seen: BEFORE, outcome: 'served' })).toBe(true);
    expect(await isHidden(resolved, { _seen: TRIAGED })).toBe(true);
    expect(await isHidden(resolved, { _seen: AFTER, outcome: 'served' })).toBe(false);
    expect(await isHidden(resolved, { _seen: AFTER, outcome: 'refused' })).toBe(false);
  });

  it('keeps a snoozed alert hidden through new activity that got nothing', async () => {
    expect(await isHidden(snoozed, { _seen: BEFORE, outcome: 'served' })).toBe(true);
    expect(await isHidden(snoozed, { _seen: AFTER, outcome: 'refused' })).toBe(true);
    expect(await isHidden(snoozed, { _seen: AFTER })).toBe(true);
  });

  it.each(['served', 'server-error', 'unknown'])(
    'brings a snoozed alert back on new activity that was %s',
    async (outcome) => {
      expect(await isHidden(snoozed, { _seen: AFTER, outcome })).toBe(false);
    },
  );

  it('ignores an expired snooze on a resolved alert that was seen again', async () => {
    const both = { ...resolved, snooze: { at: TRIAGED, until: BEFORE } };
    expect(await isHidden(both, { _seen: AFTER, outcome: 'refused' })).toBe(false);
  });

  it('applies the clauses before the list is cut to its limit', async () => {
    mongo.triageFind.mockReturnValue(found([resolved]));
    await new MongoDashboardReader().read('24h', NOW);
    const stages = attentionPipeline().map((stage) => JSON.stringify(stage));
    const hide = stages.findIndex((stage) => stage.includes('$nor'));
    expect(hide).toBeGreaterThan(stages.findIndex((stage) => stage.includes('$addFields')));
    expect(hide).toBeLessThan(stages.findIndex((stage) => stage.includes('$limit')));
  });

  it('hides nothing when the triage lookup fails', async () => {
    mongo.triageFind.mockImplementation(() => {
      throw new Error('mongo down');
    });
    await expect(new MongoDashboardReader().read('24h', NOW)).resolves.toBeDefined();
    expect(attentionPipeline().length).toBeGreaterThan(0);
    expect(hiddenClauses()).toEqual([]);
  });
});
