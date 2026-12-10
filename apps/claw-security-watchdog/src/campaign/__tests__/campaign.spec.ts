import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AlertDispatcher } from '../../alerting/alert-dispatcher';
import { FakeAlertMailer } from '../../alerting/__tests__/support/fake-alert-mailer';
import { WatchdogAlertStore } from '../../alerting/mongo/watchdog-alert-store';
import type {
  WatchdogAlertRecordDocument,
  WatchdogEvent,
} from '../../alerting/types/alerting.types';
import { toAlertSummary } from '../../alerting/utilities/alert-record-mapper.utility';
import { toEvidenceView } from '../../explorer/alert-detail';
import { buildAlertsPipeline } from '../../explorer/alerts-query';
import { parseAlertsQuery } from '../../explorer/query-params';
import { getCampaignWindowMs } from '../config';
import { FakeAlertsCollection } from './support/fake-alerts-collection';

const { getDatabaseMock } = vi.hoisted(() => ({ getDatabaseMock: vi.fn() }));
vi.mock('../../shared/mongo-client', () => ({
  getDatabase: getDatabaseMock,
  WATCHDOG_EVENTS_COLLECTION: 'watchdog_events',
}));

const START = Date.parse('2026-12-10T02:26:37.000Z');
const VITE = { id: 'vite-fs-read', name: 'Vite /@fs/ file read', cves: ['CVE-2025-30208'] };

interface Request {
  at?: number;
  source?: string;
  path?: string;
  outcome?: string;
  probeFamily?: typeof VITE;
}

let sequence = 0;

/** One access-log finding, `at` seconds after the start. */
function request(options: Request = {}): WatchdogEvent {
  const { at = 0, source = '192.0.2.7', path = '/@fs/etc/passwd' } = options;
  const outcome = options.outcome ?? 'refused-at-edge';
  const served = outcome === 'served';
  sequence += 1;
  return {
    id: `e-${String(sequence).padStart(6, '0')}`,
    domain: 'log',
    severity: served ? 'confirmed-threat' : 'suspicious',
    source,
    detectedAt: new Date(START + at * 1000).toISOString(),
    summary: `Path-traversal attempt: "GET ${path}"`,
    rawEvidence: {
      kind: served ? 'attack-served' : 'attack-signature',
      outcome,
      evidence: {
        method: 'GET',
        path,
        categories: ['path-traversal'],
        ...(options.probeFamily === undefined ? {} : { probeFamily: options.probeFamily }),
      },
    },
  };
}

let collection: FakeAlertsCollection;
let mailer: FakeAlertMailer;

async function feed(events: readonly WatchdogEvent[]): Promise<WatchdogAlertRecordDocument[]> {
  const dispatcher = new AlertDispatcher(new WatchdogAlertStore(), mailer);
  for (const event of events) {
    await dispatcher.handleEvent(event);
  }
  return collection.documents;
}

beforeEach(() => {
  collection = new FakeAlertsCollection();
  mailer = new FakeAlertMailer();
  getDatabaseMock.mockResolvedValue({ collection: () => collection });
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(START + 60_000));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const run = (): WatchdogEvent[] => [
  request({ at: 0, path: '/@fs/etc/passwd?import&raw??' }),
  request({ at: 0, path: '/@fs/etc/passwd?raw' }),
  request({ at: 0, path: '/@fs/etc/passwd?raw??' }),
  request({ at: 8, path: '/@fs/etc/passwd' }),
];

describe('one attack run, one alert', () => {
  it('reads the four requests of one scanner run as one sentence', async () => {
    const alerts = await feed(run());
    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.explanation).toBe(
      'Path-traversal scan from 192.0.2.7: 4 requests in 8 seconds, all refused at the edge. Nothing was served.',
    );
    expect(alerts[0]).toMatchObject({
      occurrenceCount: 4,
      outcomeCounts: { 'refused-at-edge': 4 },
      severity: 'low',
      status: 'pending',
      campaign: { family: 'attack-signature', requests: 4, sourceCount: 1, noise: true },
    });
    expect(alerts[0]?.campaign?.paths).toHaveLength(4);
    expect(mailer.immediateSends).toHaveLength(0);
  });

  it('counts nothing twice when a restart re-reads the backlog', async () => {
    const events = [...run(), request({ at: 3600 })];
    await feed(events);
    const before = structuredClone(collection.documents);
    await feed(events);
    expect(collection.documents).toEqual(before);
    expect(before.map((alert) => alert.occurrenceCount)).toEqual([4, 1]);
  });

  it('slides the window: exactly 10 minutes joins, one second more starts a new campaign', async () => {
    const alerts = await feed([
      request({ at: 0 }),
      request({ at: 600 }),
      request({ at: 1200 }),
      request({ at: 1801 }),
    ]);
    expect(alerts.map((alert) => alert.campaign?.requests)).toEqual([3, 1]);
  });

  it('takes the window from WATCHDOG_CAMPAIGN_WINDOW_MINUTES, and the default for nonsense', async () => {
    vi.stubEnv('WATCHDOG_CAMPAIGN_WINDOW_MINUTES', '1');
    expect(await feed([request({ at: 0 }), request({ at: 61 })])).toHaveLength(2);
    vi.stubEnv('WATCHDOG_CAMPAIGN_WINDOW_MINUTES', '-5');
    expect(getCampaignWindowMs()).toBe(600_000);
  });

  it('keeps two addresses with different paths and no known family apart', async () => {
    const alerts = await feed([
      request({ source: '192.0.2.7', path: '/..%2Fetc%2Fpasswd' }),
      request({ at: 1, source: '192.0.2.8', path: '/..%2F..%2Fwin.ini' }),
    ]);
    expect(alerts).toHaveLength(2);
  });

  it('keeps two families from one address apart', async () => {
    const alerts = await feed([request(), request({ at: 1, probeFamily: VITE })]);
    expect(alerts.map((alert) => alert.campaign?.family)).toEqual([
      'attack-signature',
      'vite-fs-read',
    ]);
  });

  it.each([
    ['the same path', {}],
    ['the same probe family', { probeFamily: VITE }],
  ])('reads %s from many addresses as one campaign', async (_name, extra) => {
    const alerts = await feed(
      Array.from({ length: 50 }, (_, i) =>
        request({
          at: i,
          source: `192.0.2.${i}`,
          ...extra,
          ...('probeFamily' in extra ? { path: `/@fs/${i}` } : {}),
        }),
      ),
    );
    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.campaign).toMatchObject({ requests: 50, sourceCount: 50 });
    expect(alerts[0]?.explanation).toContain('from 50 addresses');
    const shown = toAlertSummary(alerts[0] as WatchdogAlertRecordDocument).campaign;
    expect(shown?.sources).toHaveLength(20);
    expect(shown?.sourceCount).toBe(50);
  });

  it.each(['served', 'server-error', 'unknown'])(
    'breaks a %s request out of the group at once',
    async (outcome) => {
      const alerts = await feed([request(), request({ at: 1, outcome }), request({ at: 2 })]);
      expect(alerts).toHaveLength(2);
      expect(alerts[0]?.campaign).toMatchObject({ requests: 2, noise: true });
      expect(alerts[1]?.outcome).toBe(outcome);
      expect(alerts[1]).not.toHaveProperty('campaign');
    },
  );

  it('emails a served request immediately even in the middle of a scan', async () => {
    await feed([request(), request({ at: 1, outcome: 'served' })]);
    expect(mailer.immediateSends).toHaveLength(1);
  });

  it('stops being noise for good once one request got further than the edge', async () => {
    const alerts = await feed([
      request(),
      request({ at: 1, outcome: 'not-found' }),
      request({ at: 2 }),
    ]);
    expect(alerts[0]?.campaign?.noise).toBe(false);
    expect(alerts[0]?.explanation).toContain('2 refused at the edge, 1 not found');
  });

  it('reopens an acknowledged campaign when the run continues', async () => {
    const [first, second] = [request(), request({ at: 5 })];
    await feed([first]);
    await new WatchdogAlertStore().acknowledge(collection.documents[0]?._id ?? '', 'admin-1');
    await feed([second]);
    expect(collection.documents[0]).toMatchObject({ acknowledged: false, status: 'pending' });
  });

  it('does not count again a request that an alert from before campaigns already holds', async () => {
    const event = request();
    await feed([event]);
    const old = collection.documents[0] as WatchdogAlertRecordDocument;
    delete old.campaign;
    delete old.campaignLabel;
    await feed([event]);
    expect(collection.documents).toHaveLength(1);
    expect(toAlertSummary(old)).not.toHaveProperty('campaign');
  });

  it('holds a flood in one bounded alert', async () => {
    const events = Array.from({ length: 1500 }, (_, i) =>
      request({ at: i / 100, source: `s-${i}`, probeFamily: VITE, path: `/@fs/${i}` }),
    );
    const alerts = await feed(events);
    // A campaign remembers 1000 addresses; the rest start the next one.
    expect(alerts.map((alert) => alert.campaign?.sources.length)).toEqual([1000, 500]);
    expect(alerts[0]?.campaign?.paths).toHaveLength(20);
    await feed(events);
    expect(alerts.map((alert) => alert.occurrenceCount)).toEqual([1000, 500]);
  });
});

describe('the noise filter and the probe family in the API', () => {
  const stagesOf = (search: string): string =>
    JSON.stringify(buildAlertsPipeline(parseAlertsQuery(new URLSearchParams(search))));

  it('hides noise by default, shows it alone or mixed in on request', () => {
    expect(stagesOf('')).toContain('"campaign.noise":{"$ne":true}');
    expect(stagesOf('noise=only')).toContain('"campaign.noise":true');
    expect(stagesOf('noise=all')).not.toContain('campaign.noise');
    expect(() => stagesOf('noise=$where')).toThrow();
  });

  it('carries the probe family on the evidence, and drops a malformed one', () => {
    const view = toEvidenceView(request({ probeFamily: VITE }).rawEvidence);
    expect(view?.probeFamily).toEqual(VITE);
    expect(toEvidenceView({ evidence: { path: '/x', probeFamily: 'vite' } })).not.toHaveProperty(
      'probeFamily',
    );
  });
});

describe('a suppression rule and a campaign', () => {
  /** Feeds the events with a rule that covers `covered` only; returns the sources the rule was asked about. */
  async function feedWithRule(
    events: readonly WatchdogEvent[],
    covered: string,
  ): Promise<string[]> {
    const hits: string[] = [];
    const dispatcher = new AlertDispatcher(new WatchdogAlertStore(), mailer, async (event) => {
      const match = event.source === covered;
      if (match) hits.push(event.source);
      return match;
    });
    for (const event of events) {
      await dispatcher.handleEvent(event);
    }
    return hits;
  }

  it('counts a covered address that joins an existing campaign, once, and leaves the alert as it was', async () => {
    const events = [
      request({ source: '192.0.2.7', probeFamily: VITE }),
      request({ at: 1, source: '192.0.2.8', probeFamily: VITE }),
      request({ at: 2, source: '192.0.2.8', probeFamily: VITE }),
    ];

    expect(await feedWithRule(events, '192.0.2.8')).toEqual(['192.0.2.8']);
    expect(collection.documents).toHaveLength(1);
    expect(collection.documents[0]?.status).toBe('pending');
  });

  it('counts nothing again when the backlog is re-read', async () => {
    const events = [
      request({ source: '192.0.2.7', probeFamily: VITE }),
      request({ at: 1, source: '192.0.2.8', probeFamily: VITE }),
    ];
    await feedWithRule(events, '192.0.2.8');

    expect(await feedWithRule(events, '192.0.2.8')).toEqual([]);
  });
});
