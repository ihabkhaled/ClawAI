import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MongoExplorerReader } from '../mongo-explorer';
import { MongoSearchReader } from '../mongo-search';
import {
  parseActionsQuery,
  parseAlertsQuery,
  parseEventsQuery,
  parseHistoryQuery,
} from '../query-params';

const rows: Record<string, unknown[] | undefined> = {};
const textFind = vi.fn();
const pipelines: string[] = [];

function collection(name: string): Record<string, unknown> {
  return {
    createIndex: vi.fn(async () => 'ok'),
    insertMany: vi.fn(async () => ({})),
    countDocuments: vi.fn(async () => 4),
    find: (...args: unknown[]) => {
      textFind(...args);
      const chain = {
        limit: () => chain,
        maxTimeMS: () => chain,
        toArray: async () => [{ id: 'e1' }, { id: 5 }],
      };
      return chain;
    },
    aggregate: (pipeline: unknown) => {
      pipelines.push(JSON.stringify(pipeline));
      return { toArray: async () => rows[name] ?? [] };
    },
  };
}

vi.mock('../../shared/mongo-client', () => ({
  WATCHDOG_EVENTS_COLLECTION: 'watchdog_events',
  getDatabase: async () => ({ collection, command: async () => ({}) }),
  getWatchdogEventsCollection: async () => collection('events'),
  getWatchdogActionsCollection: async () => collection('actions'),
}));

const none = new URLSearchParams();
const alert = {
  _id: 'a1',
  findingId: 'f',
  severity: 'high',
  explanation: 'x',
  status: 'stored',
  createdAt: new Date(0),
  _verdict: 'incident',
  _kind: null,
};
const action = {
  id: 'x1',
  domain: 'network',
  actionType: 'fail2ban-ban',
  justification: 'j',
  dryRun: false,
  status: 'executed',
  decidedAt: new Date(0),
  actionSource: 'fail2ban',
  target: '1.2.3.4',
};
const history = {
  _id: 'h1',
  at: new Date(0),
  domain: 'log',
  state: 'idle',
  reason: null,
  message: 'm',
  severity: 'low',
};
const facetCounts = [{ value: null, count: 2 }];

describe('MongoSearchReader', () => {
  const reader = new MongoSearchReader();
  beforeEach(() => {
    for (const key of Object.keys(rows)) rows[key] = undefined;
    pipelines.length = 0;
    textFind.mockClear();
  });

  it('gives search items the probe family, from the alert or from its last event', async () => {
    const family = { id: 'vite-fs', name: 'Vite file read', cves: ['CVE-2025-30208'] };
    rows['watchdog_alerts'] = [
      {
        items: [
          { ...alert, probeFamily: family },
          { ...alert, _id: 'a2', _probeFamily: family },
          { ...alert, _id: 'a3', _probeFamily: 'junk' },
        ],
        total: [{ n: 3 }],
      },
    ];
    const { items } = await reader.searchAlerts(parseAlertsQuery(none));
    expect(items.map((item) => item.evidence)).toEqual([
      { probeFamily: family },
      { probeFamily: family },
      undefined,
    ]);
    expect(pipelines[0]).toContain('$_event.rawEvidence.evidence.probeFamily');
  });

  it('maps an alerts page and its facets', async () => {
    rows['watchdog_alerts'] = [{ items: [alert], total: [{ n: 26 }], verdict: facetCounts }];
    const result = await reader.searchAlerts(parseAlertsQuery(none));
    expect(result).toMatchObject({ total: 26, totalPages: 2 });
    expect(result.items[0]).toMatchObject({ id: 'a1', verdict: 'incident', kind: null });
    expect(result.facets.verdict).toEqual([{ value: '', count: 2 }]);
    expect(result.facets.status).toEqual([]);
    expect((await reader.alertRows(parseAlertsQuery(none), 5)).length).toBe(1);
  });

  it('maps actions exactly like the existing actions list', async () => {
    rows['actions'] = [{ items: [action], total: [{ n: 1 }], domain: [], outcome: facetCounts }];
    const result = await reader.searchActions(parseActionsQuery(none));
    expect(result.items[0]).toMatchObject({
      id: 'x1',
      outcome: 'SUCCEEDED',
      source: 'fail2ban',
      description: 'j',
      target: '1.2.3.4',
    });
    rows['actions'] = [action];
    expect((await reader.actionRows(parseActionsQuery(none), 5))[0]?.id).toBe('x1');
  });

  it('answers empty pages when the aggregation returns nothing', async () => {
    expect(await reader.searchAlerts(parseAlertsQuery(none))).toMatchObject({
      total: 0,
      items: [],
      facets: { severity: [], domain: [] },
    });
    expect(await reader.searchActions(parseActionsQuery(none))).toMatchObject({
      total: 0,
      facets: { domain: [], outcome: [] },
    });
    expect(await reader.report(parseEventsQuery(none), 3, 2)).toMatchObject({
      totals: { events: 0, byVerdict: [] },
      topSources: [],
      openAlerts: 4,
    });
  });

  it('reads export rows without $facet, using the text index for one term', async () => {
    rows['events'] = [{ id: 'e1' }];
    expect(await reader.eventRows(parseEventsQuery(new URLSearchParams('q=ssh')), 7)).toHaveLength(
      1,
    );
    expect(textFind).toHaveBeenCalledTimes(1);
    expect(pipelines[0]).not.toContain('$facet');
    expect(pipelines[0]).toContain('{"$limit":7}');
    expect(pipelines[0]).toContain('"$in":["e1"]');
    rows['watchdog_heartbeat_history'] = [history];
    const exported = await reader.historyRows(
      parseHistoryQuery(new URLSearchParams('sort=severity')),
      9,
    );
    expect(exported[0]).toMatchObject({ id: 'h1', at: '1970-01-01T00:00:00.000Z' });
  });

  it('assembles the report', async () => {
    rows['events'] = [{ total: [{ n: 9 }], verdict: facetCounts, source: facetCounts }];
    const report = await reader.report(parseEventsQuery(none), 3, 2);
    expect(report.totals).toMatchObject({ events: 9, byDomain: [] });
    expect(report.topSources).toHaveLength(1);
    expect(pipelines[1]).toContain('"_verdict":{"$in":["incident"]}');
    expect(pipelines[2]).toContain('"_verdict":{"$in":["attack"]}');
  });

  it('serves the explorer pages through the same helpers', async () => {
    const explorer = new MongoExplorerReader();
    rows['events'] = [{ items: [], total: [{ n: 1 }], verdict: facetCounts }];
    const events = await explorer.searchEvents(parseEventsQuery(new URLSearchParams('q=a+b')));
    expect(events.facets.verdict).toHaveLength(1);
    expect(textFind).not.toHaveBeenCalled();
    rows['watchdog_heartbeat_history'] = [{ items: [history], total: [{ n: 1 }] }];
    expect((await explorer.searchHistory(parseHistoryQuery(none))).items[0]?.id).toBe('h1');
  });
});
