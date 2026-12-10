import { beforeEach, describe, expect, it, vi } from 'vitest';
import { backfillAlertKinds } from '../alert-kind-backfill';
import { buildAlertRowsPipeline, buildAlertsPipeline } from '../alerts-query';
import { parseAlertsQuery } from '../query-params';

const db = vi.hoisted(() => ({
  done: null as unknown,
  alerts: [] as { _id: string; lastEventId: string }[],
  events: [] as Record<string, unknown>[],
  bulkWrite: vi.fn(),
  insertOne: vi.fn(),
}));

vi.mock('../../shared/mongo-client', () => ({
  WATCHDOG_EVENTS_COLLECTION: 'watchdog_events',
  getDatabase: async () => ({
    collection: (name: string) =>
      name === 'watchdog_alerts'
        ? {
            find: (filter: { _id: { $gt: string } }) => {
              const rows = db.alerts.filter((alert) => alert._id > filter._id.$gt);
              const chain = { sort: () => chain, limit: () => chain, toArray: async () => rows };
              return chain;
            },
            bulkWrite: db.bulkWrite,
          }
        : { findOne: async () => db.done, insertOne: db.insertOne },
  }),
  getWatchdogEventsCollection: async () => ({
    createIndex: async () => 'ok',
    find: () => ({ toArray: async () => db.events }),
  }),
}));

const query = (text: string) => parseAlertsQuery(new URLSearchParams(text));

describe('the alerts search pages before it looks up events', () => {
  it.each(['', 'verdict=attack', 'q=passwd', 'sort=severity&page=3'])(
    'runs no lookup over every matching alert (%s)',
    (text) => {
      const pipeline = buildAlertsPipeline(query(text));
      const facet = pipeline.at(-1)?.['$facet'] as Record<string, Record<string, unknown>[]>;

      expect(JSON.stringify(pipeline.slice(0, -1))).not.toContain('$lookup');
      const { items = [], ...others } = facet;
      expect(JSON.stringify(others)).not.toContain('$lookup');
      const stages = items.map((stage) => Object.keys(stage)[0]);
      expect(stages.indexOf('$limit')).toBeLessThan(stages.indexOf('$lookup'));
    },
  );

  it('limits an export before the lookup too', () => {
    const stages = buildAlertRowsPipeline(query(''), 5).map((stage) => Object.keys(stage)[0]);
    expect(stages.indexOf('$limit')).toBeLessThan(stages.indexOf('$lookup'));
  });
});

describe('backfillAlertKinds', () => {
  beforeEach(() => {
    db.done = null;
    db.alerts = [
      { _id: 'a1', lastEventId: 'e1' },
      { _id: 'a2', lastEventId: 'e2' },
      { _id: 'a3', lastEventId: 'gone' },
    ];
    db.events = [
      {
        id: 'e1',
        rawEvidence: {
          kind: 'attack-signature',
          evidence: { probeFamily: { id: 'vite', name: 'Vite', cves: [] } },
        },
      },
      { id: 'e2', rawEvidence: { detectorKind: 'denied-burst' } },
    ];
    db.bulkWrite.mockReset();
    db.bulkWrite.mockResolvedValue({ modifiedCount: 2 });
    db.insertOne.mockReset();
  });

  it('copies kind and probe family from the last event, then records that it ran', async () => {
    expect(await backfillAlertKinds()).toBe(2);
    expect(db.bulkWrite).toHaveBeenCalledWith([
      {
        updateOne: {
          filter: { _id: 'a1' },
          update: {
            $set: {
              kind: 'attack-signature',
              probeFamily: { id: 'vite', name: 'Vite', cves: [] },
            },
          },
        },
      },
      { updateOne: { filter: { _id: 'a2' }, update: { $set: { kind: 'denied-burst' } } } },
    ]);
    expect(db.insertOne).toHaveBeenCalledWith({ _id: 'alert-kind-backfill' });
  });

  it('does nothing once it has run', async () => {
    db.done = { _id: 'alert-kind-backfill' };
    expect(await backfillAlertKinds()).toBe(0);
    expect(db.bulkWrite).not.toHaveBeenCalled();
  });
});
