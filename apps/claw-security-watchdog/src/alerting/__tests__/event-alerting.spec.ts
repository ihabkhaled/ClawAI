import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OwnPassActor } from '../../own-pass/own-pass.types';
import { AlertDispatcher } from '../alert-dispatcher';
import type { WatchdogEvent } from '../types/alerting.types';
import { FakeAlertMailer } from './support/fake-alert-mailer';
import { FakeAlertStore } from './support/fake-alert-store';

const { getEventsCollectionMock } = vi.hoisted(() => ({ getEventsCollectionMock: vi.fn() }));
vi.mock('../../shared/mongo-client', () => ({
  getWatchdogEventsCollection: getEventsCollectionMock,
  getWatchdogFindingsCollection: vi.fn(),
}));

function event(overrides: Partial<WatchdogEvent> = {}): WatchdogEvent {
  return {
    id: 'e-1',
    domain: 'network',
    severity: 'confirmed-threat',
    source: 'nginx',
    detectedAt: '2026-12-05T10:00:00.000Z',
    summary: 'same thing',
    rawEvidence: {},
    ...overrides,
  };
}

/** Minimal in-memory events collection. `_id` is the insert position, as Mongo assigns it. */
function fakeEventsCollection(events: WatchdogEvent[]) {
  return {
    find: (filter: Record<string, unknown>) => {
      const severities = (filter['severity'] as { $in: string[] }).$in;
      const floor = (filter['detectedAt'] as { $gte: string }).$gte;
      const after = (filter['_id'] as { $gt: number } | undefined)?.$gt ?? -1;
      let rows = events
        .map((e, index) => ({ ...e, _id: index }))
        .filter((e) => severities.includes(e.severity) && e.detectedAt >= floor && e._id > after);
      const chain = {
        sort: () => chain,
        limit: (n: number) => {
          rows = rows.slice(0, n);
          return chain;
        },
        toArray: async () => rows,
      };
      return chain;
    },
  };
}

describe('events become alerts (poller + dispatcher)', () => {
  beforeEach(() => {
    getEventsCollectionMock.mockReset();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-05T10:10:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  async function run(events: WatchdogEvent[], store: FakeAlertStore, mailer: FakeAlertMailer) {
    getEventsCollectionMock.mockResolvedValue(fakeEventsCollection(events));
    const { WatchdogEventsPoller } = await import('../mongo/watchdog-events-poller');
    const dispatcher = new AlertDispatcher(store, mailer);
    const poller = new WatchdogEventsPoller(
      (e) => dispatcher.handleEvent(e),
      90,
      () => new Date('2026-12-06T00:00:00.000Z'),
    );
    await poller.pollOnce();
    return poller;
  }

  it('collapses 320 identical confirmed-threat events into ONE alert with a count and one email', async () => {
    const events = Array.from({ length: 320 }, (_, i) =>
      event({
        id: `e-${String(i).padStart(4, '0')}`,
        detectedAt: new Date(Date.UTC(2026, 11, 5, 10, 0, i)).toISOString(),
      }),
    );
    const store = new FakeAlertStore();
    const mailer = new FakeAlertMailer();
    const poller = await run(events, store, mailer);

    expect(store.records.size).toBe(1);
    const alert = [...store.records.values()][0];
    expect(alert?.occurrenceCount).toBe(320);
    expect(alert?.severity).toBe('high');
    expect(alert?.lastSeenAt?.toISOString()).toBe(events[319]?.detectedAt);
    expect(mailer.immediateSends).toHaveLength(1);

    // Restart: a fresh poller re-reads the whole backlog; nothing is counted twice.
    await run(events, store, mailer);
    await poller.pollOnce();
    expect([...store.records.values()][0]?.occurrenceCount).toBe(320);
    expect(mailer.immediateSends).toHaveLength(1);
  });

  it('suspicious goes to the digest (no email), info and pre-retention events are ignored', async () => {
    const store = new FakeAlertStore();
    const mailer = new FakeAlertMailer();
    await run(
      [
        event({ id: 'a', severity: 'suspicious', summary: 'config-source-unavailable' }),
        event({ id: 'b', severity: 'info', summary: 'noise' }),
        event({ id: 'c', detectedAt: '2025-01-01T00:00:00.000Z', summary: 'ancient' }),
      ],
      store,
      mailer,
    );
    expect(store.records.size).toBe(1);
    const alert = [...store.records.values()][0];
    expect(alert?.severity).toBe('low');
    expect(alert?.status).toBe('pending');
    expect(mailer.immediateSends).toHaveLength(0);
  });

  it('handles events inserted behind ones already read: same millisecond, or an older log time', async () => {
    const at = '2026-12-05T10:00:05.000Z';
    const events = [event({ id: 'ffff', summary: 'first', detectedAt: at })];
    getEventsCollectionMock.mockResolvedValue(fakeEventsCollection(events));
    const { WatchdogEventsPoller } = await import('../mongo/watchdog-events-poller');
    const seen: string[] = [];
    const poller = new WatchdogEventsPoller(async (e) => void seen.push(e.id), 90);
    await poller.pollOnce();
    events.push(event({ id: '0000', summary: 'same ms', detectedAt: at }));
    await poller.pollOnce();
    events.push(event({ id: 'ban', summary: 'log time', detectedAt: '2026-12-05T10:00:01.000Z' }));
    await poller.pollOnce();
    await poller.pollOnce();
    expect(seen).toEqual(['ffff', '0000', 'ban']);
  });

  it('a restart re-reading out-of-order events counts and emails nothing twice', async () => {
    const events = [
      event({ id: 'b', detectedAt: '2026-12-05T10:09:00.000Z' }),
      event({ id: 'a', detectedAt: '2026-12-05T10:08:00.000Z' }),
      event({ id: 'c', summary: 'other', detectedAt: '2026-12-05T10:07:00.000Z' }),
    ];
    const store = new FakeAlertStore();
    const mailer = new FakeAlertMailer();
    await run(events, store, mailer);
    const counts = [...store.records.values()].map((r) => r.occurrenceCount);
    await run(events, store, mailer);
    expect([...store.records.values()].map((r) => r.occurrenceCount)).toEqual(counts);
    expect(mailer.immediateSends).toHaveLength(2);
  });

  it('different summaries stay separate alerts', async () => {
    const store = new FakeAlertStore();
    await run(
      [event({ id: 'a', summary: 'one' }), event({ id: 'b', summary: 'two' })],
      store,
      new FakeAlertMailer(),
    );
    expect(store.records.size).toBe(2);
  });

  it('does not claim emailed when email is disabled, or when the send throws', async () => {
    const disabledStore = new FakeAlertStore();
    const disabled = new FakeAlertMailer();
    disabled.emailDisabled = true;
    await run([event()], disabledStore, disabled);
    const stored = [...disabledStore.records.values()][0];
    expect(stored?.status).toBe('stored');
    expect(stored?.emailSentAt).toBeNull();

    const failStore = new FakeAlertStore();
    const failing = new FakeAlertMailer();
    failing.failNextImmediateSend = true;
    await run([event()], failStore, failing);
    expect([...failStore.records.values()][0]?.status).toBe('email-failed');
  });

  it('digest with email disabled leaves alerts stored, not digested', async () => {
    const store = new FakeAlertStore();
    await run([event({ severity: 'suspicious' })], store, new FakeAlertMailer());
    const { DigestScheduler } = await import('../digest-scheduler');
    const mailer = new FakeAlertMailer();
    mailer.emailDisabled = true;
    await new DigestScheduler(store, mailer).runOnce();
    expect([...store.records.values()][0]?.status).toBe('stored');
  });
});

describe('monitoring-gap auto-resolve', () => {
  const NOW = new Date('2026-12-06T00:00:00.000Z');

  async function seed(events: WatchdogEvent[]): Promise<FakeAlertStore> {
    const store = new FakeAlertStore();
    const dispatcher = new AlertDispatcher(store, new FakeAlertMailer());
    for (const e of events) {
      await dispatcher.handleEvent(e);
    }
    return store;
  }

  it('classifies only declared gap kinds as gaps; tamper signals are threats', async () => {
    const store = await seed([
      event({ id: 'a', source: 'nginx', summary: 'gap', rawEvidence: { kind: 'monitoring-gap' } }),
      event({ id: 'b', source: 'watchdog-self-protection', summary: 'silenced' }),
      event({ id: 'c', source: 'nginx', summary: 'real', rawEvidence: { kind: 'config-drift' } }),
    ]);
    const byExplanation = new Map(
      [...store.records.values()].map((r) => [r.explanation, r.category]),
    );
    expect(byExplanation.get('gap')).toBe('monitoring-gap');
    expect(byExplanation.get('silenced')).toBe('threat');
    expect(byExplanation.get('real')).toBe('threat');
  });

  it('closes quiet gaps after 6h as system, never closes threats, and a recurrence reopens', async () => {
    const old = '2026-12-05T10:00:00.000Z';
    const store = await seed([
      event({
        id: 'g',
        source: 'nginx',
        summary: 'gap',
        detectedAt: old,
        rawEvidence: { kind: 'monitoring-gap' },
      }),
      event({ id: 't', source: 'nginx', summary: 'threat', detectedAt: old }),
    ]);
    const { AlertResolutionSweeper } = await import('../alert-resolution-sweeper');
    const sweeper = new AlertResolutionSweeper(store, () => NOW);
    expect(await sweeper.runOnce()).toBe(1);
    const rows = [...store.records.values()];
    const gap = rows.find((r) => r.explanation === 'gap');
    const threat = rows.find((r) => r.explanation === 'threat');
    expect(gap).toMatchObject({
      acknowledged: true,
      acknowledgedByUserId: 'system',
      resolvedReason: 'not-seen-for-6h',
    });
    expect(threat?.acknowledged).toBe(false);

    // Backlog re-read does not reopen; a genuinely newer event does and clears the reason.
    const dispatcher = new AlertDispatcher(store, new FakeAlertMailer());
    await dispatcher.handleEvent(
      event({
        id: 'g',
        source: 'nginx',
        summary: 'gap',
        detectedAt: old,
        rawEvidence: { kind: 'monitoring-gap' },
      }),
    );
    expect(store.records.get(gap?._id ?? '')?.acknowledged).toBe(true);
    await dispatcher.handleEvent(
      event({
        id: 'g2',
        source: 'nginx',
        summary: 'gap',
        detectedAt: '2026-12-05T23:59:00.000Z',
        rawEvidence: { kind: 'monitoring-gap' },
      }),
    );
    expect(store.records.get(gap?._id ?? '')).toMatchObject({
      acknowledged: false,
      resolvedReason: null,
    });
  });

  it('keeps a gap seen within 6h active', async () => {
    const store = await seed([
      event({
        id: 'g',
        source: 'nginx',
        summary: 'gap',
        detectedAt: '2026-12-05T20:00:00.000Z',
        rawEvidence: { kind: 'monitoring-gap' },
      }),
    ]);
    const { AlertResolutionSweeper } = await import('../alert-resolution-sweeper');
    expect(await new AlertResolutionSweeper(store, () => NOW).runOnce()).toBe(0);
  });
});

describe('tamper signals and recurrences after an acknowledgement', () => {
  it('emails a fresh confirmed-threat from self-protection and never auto-closes it', async () => {
    const store = new FakeAlertStore();
    const mailer = new FakeAlertMailer();
    await new AlertDispatcher(store, mailer).handleEvent(
      event({
        id: 'chain',
        source: 'watchdog-self-protection',
        summary: 'chain broken',
        detectedAt: new Date().toISOString(),
      }),
    );
    expect(mailer.immediateSends).toHaveLength(1);
    const { AlertResolutionSweeper } = await import('../alert-resolution-sweeper');
    const later = new Date(Date.now() + 24 * 60 * 60 * 1000);
    expect(await new AlertResolutionSweeper(store, () => later).runOnce()).toBe(0);
  });

  it('emails again when a recurrence reopens an acknowledged threat, but not for a plain repeat', async () => {
    const store = new FakeAlertStore();
    const mailer = new FakeAlertMailer();
    const dispatcher = new AlertDispatcher(store, mailer);
    const at = (offsetMs: number): string => new Date(Date.now() + offsetMs).toISOString();
    await dispatcher.handleEvent(event({ id: 'a', summary: 'probe', detectedAt: at(-3000) }));
    await dispatcher.handleEvent(event({ id: 'b', summary: 'probe', detectedAt: at(-2000) }));
    expect(mailer.immediateSends).toHaveLength(1);
    const alert = [...store.records.values()][0];
    await store.acknowledge(alert?._id ?? '', 'admin-1');
    await dispatcher.handleEvent(event({ id: 'c', summary: 'probe', detectedAt: at(-1000) }));
    expect(mailer.immediateSends).toHaveLength(2);
  });

  it('does not email when a quiet monitoring gap recurs after being closed', async () => {
    const store = new FakeAlertStore();
    const mailer = new FakeAlertMailer();
    const dispatcher = new AlertDispatcher(store, mailer);
    const gap = (id: string, offsetMs: number): WatchdogEvent =>
      event({
        id,
        source: 'nginx',
        summary: 'gap',
        detectedAt: new Date(Date.now() + offsetMs).toISOString(),
        rawEvidence: { kind: 'monitoring-gap' },
      });
    await dispatcher.handleEvent(gap('g1', -2000));
    await store.acknowledge([...store.records.values()][0]?._id ?? '', 'system');
    await dispatcher.handleEvent(gap('g2', -1000));
    expect(mailer.immediateSends).toHaveLength(0);
  });
});

describe('no email for monitoring gaps or stale backlog', () => {
  it('sends zero emails for old confirmed-threat self-protection events and a fresh gap', async () => {
    const store = new FakeAlertStore();
    const mailer = new FakeAlertMailer();
    const dispatcher = new AlertDispatcher(store, mailer);
    await dispatcher.handleEvent(
      event({
        id: 'old',
        source: 'watchdog-self-protection',
        detectedAt: '2026-01-01T00:00:00.000Z',
      }),
    );
    await dispatcher.handleEvent(
      event({
        id: 'fresh-gap',
        source: 'nginx',
        summary: 'gap',
        detectedAt: new Date().toISOString(),
        rawEvidence: { kind: 'monitoring-gap' },
      }),
    );
    expect(mailer.immediateSends).toHaveLength(0);
    expect([...store.records.values()].map((r) => r.status)).toEqual(['stored', 'stored']);
  });
});

describe('alerts for our own work', () => {
  // Close to the events, so they are fresh enough to be sent.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-05T10:10:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const request = (id: string, second: number): WatchdogEvent =>
    event({
      id,
      domain: 'log',
      source: '198.51.100.7',
      detectedAt: new Date(Date.UTC(2026, 11, 5, 10, 0, second)).toISOString(),
    });

  function build(ours: (e: WatchdogEvent) => boolean) {
    const store = new FakeAlertStore();
    const mailer = new FakeAlertMailer();
    const dispatcher = new AlertDispatcher(
      store,
      mailer,
      async () => false,
      async () => null,
      { enqueue: vi.fn() } as never,
      { prepare: vi.fn(async () => undefined) },
      async (e) => (ours(e) ? OwnPassActor.Claude : null),
    );
    return { store, mailer, dispatcher };
  }

  it('keeps the alert with the label and sends nothing, not even a digest or a sweep', async () => {
    const { store, mailer, dispatcher } = build(() => true);
    await dispatcher.handleEvent(request('e-1', 1));
    await dispatcher.handleEvent({ ...request('e-2', 2), severity: 'suspicious', summary: 'low' });
    await dispatcher.sweepPending();

    const alerts = [...store.records.values()];
    expect(alerts.map((a) => [a.ownWorkActor, a.status])).toEqual([
      ['claude', 'stored'],
      ['claude', 'stored'],
    ]);
    expect(mailer.immediateSends).toHaveLength(0);
    expect(await store.claimLowSeverityDigestBatch('batch')).toHaveLength(0);
    expect(await store.listUnread(10)).toHaveLength(2);
  });

  it('stays unsent when an acknowledged own-work alert recurs', async () => {
    const { store, mailer, dispatcher } = build(() => true);
    await dispatcher.handleEvent(request('e-1', 1));
    await store.acknowledge([...store.records.keys()][0] ?? '', 'admin');
    await dispatcher.handleEvent(request('e-2', 2));

    expect([...store.records.values()][0]?.status).toBe('stored');
    expect(mailer.immediateSends).toHaveLength(0);
  });

  it('emails the same event once no pass covers it, in an alert of its own', async () => {
    const { store, mailer, dispatcher } = build((e) => e.id === 'e-1');
    await dispatcher.handleEvent(request('e-1', 1));
    await dispatcher.handleEvent(request('e-2', 2));

    expect(store.records.size).toBe(2);
    expect(mailer.immediateSends).toHaveLength(1);
  });
});
