import { describe, expect, it } from 'vitest';
import type {
  WatchdogAlertRecordDocument,
  WatchdogEvent,
} from '../../alerting/types/alerting.types';
import { HOUR_MS } from '../evidence.constants';
import { createEvidenceRequester } from '../evidence-request';
import { FakeEvidenceStore, LIMITS, NOW } from './support';

function alert(overrides: Partial<WatchdogAlertRecordDocument> = {}): WatchdogAlertRecordDocument {
  return {
    _id: 'alert-1',
    severity: 'high',
    category: 'threat',
    ...overrides,
  } as WatchdogAlertRecordDocument;
}

function event(overrides: Partial<WatchdogEvent> = {}): WatchdogEvent {
  return {
    id: 'event-1',
    domain: 'log',
    severity: 'confirmed-threat',
    source: '203.0.113.7',
    detectedAt: NOW.toISOString(),
    summary: 'probe',
    rawEvidence: { evidence: { requestId: 'a'.repeat(32), line: 'raw line' } },
    ...overrides,
  };
}

const requester = (store: FakeEvidenceStore, limits = LIMITS) =>
  createEvidenceRequester(
    store,
    async () => limits,
    () => NOW,
  );

/** The outcome `WatchdogAlertStore` returns for a first occurrence, a repeat or a reopen. */
const occurrence = (reopened: boolean, created = false) => ({ created, reopened });

const stored = (store: FakeEvidenceStore) =>
  store.documents.get('alert-1') as NonNullable<ReturnType<typeof store.documents.get>>;

describe('evidence request', () => {
  it('stores ids and times only, due after the window and the delay', async () => {
    const store = new FakeEvidenceStore();
    await requester(store)(alert(), event(), occurrence(true, true));
    const saved = store.documents.get('alert-1');
    expect(saved).toMatchObject({
      state: 'pending',
      take: 1,
      requestId: 'a'.repeat(32),
      source: '203.0.113.7',
      database: null,
      rows: [],
    });
    expect(saved?.dueAt.getTime()).toBe(NOW.getTime() + 120_000);
    expect(saved?.takenAt?.map((at) => at.getTime())).toEqual([NOW.getTime()]);
    expect(JSON.stringify(saved)).not.toContain('raw line');
  });

  it.each([
    ['low severity', alert({ severity: 'low' })],
    ['a monitoring gap', alert({ category: 'monitoring-gap' })],
    ['a noise campaign', alert({ campaign: { noise: true } as never })],
    ['our own work', alert({ ownWorkActor: 'owner' as never })],
    ['a suppressed alert', alert({ suppressed: true })],
  ])('takes nothing for %s', async (_name, document) => {
    const store = new FakeEvidenceStore();
    await requester(store)(document, event(), occurrence(true, true));
    expect(store.documents.size).toBe(0);
  });

  it('takes nothing while the setting is off', async () => {
    const store = new FakeEvidenceStore();
    await requester(store, { ...LIMITS, enabled: false })(alert(), event(), occurrence(true, true));
    expect(store.documents.size).toBe(0);
  });

  it('skips an old event and says why', async () => {
    const store = new FakeEvidenceStore();
    await requester(store)(
      alert(),
      event({ detectedAt: '2026-12-29T09:00:00.000Z' }),
      occurrence(true, true),
    );
    expect(store.documents.get('alert-1')).toMatchObject({ state: 'skipped', reason: 'too-old' });
  });

  it('skips past the hourly cap and says why', async () => {
    const store = new FakeEvidenceStore();
    const take = requester(store, { ...LIMITS, maxPerHour: 1 });
    await take(alert(), event(), occurrence(true, true));
    await take(alert({ _id: 'alert-2' }), event(), occurrence(true, true));
    expect(store.documents.get('alert-2')).toMatchObject({
      state: 'skipped',
      reason: 'hourly-cap',
    });
  });

  it('queues a fresh snapshot when a reopened alert sees the event again', async () => {
    const store = new FakeEvidenceStore();
    const take = requester(store);
    await take(alert(), event(), occurrence(true, true));
    expect(stored(store)).toMatchObject({ take: 1, state: 'pending', attempts: 0 });
    // The first snapshot was collected an hour ago: the reopen must keep neither its rows nor its time.
    Object.assign(stored(store), {
      state: 'collected',
      rows: [
        {
          time: '2026-12-29T09:59:00.000Z',
          service: 'nginx',
          level: 'INFO',
          match: 'source-address',
        },
      ],
      collectedAt: new Date(NOW.getTime() - HOUR_MS),
    });
    const laterEvent = event({
      id: 'event-2',
      detectedAt: new Date(NOW.getTime() + 60_000).toISOString(),
    });
    await take(alert(), laterEvent, occurrence(true));
    expect(stored(store)).toMatchObject({
      take: 2,
      state: 'pending',
      reason: null,
      attempts: 0,
      rows: [],
      truncated: false,
      collectedAt: null,
      claimedAt: null,
    });
    expect(stored(store).eventAt.getTime()).toBe(NOW.getTime() + 60_000);
    expect(stored(store).dueAt.getTime()).toBe(NOW.getTime() + 60_000 + 120_000);
  });

  it('adds no snapshot for a plain duplicate of an open alert', async () => {
    const store = new FakeEvidenceStore();
    const take = requester(store);
    await take(alert(), event(), occurrence(true, true));
    const before = { ...stored(store) };
    await take(alert(), event({ id: 'event-2' }), occurrence(false));
    expect(stored(store)).toEqual(before);
  });

  it('counts every take of one alert against the hourly cap', async () => {
    const store = new FakeEvidenceStore();
    const take = requester(store, { ...LIMITS, maxPerHour: 2 });
    await take(alert(), event(), occurrence(true, true));
    await take(alert(), event({ id: 'event-2' }), occurrence(true));
    // Two takes of one alert already fill the cap: the next take of another alert is skipped.
    await take(alert({ _id: 'alert-2' }), event(), occurrence(true, true));
    expect(store.documents.get('alert-2')).toMatchObject({
      state: 'skipped',
      reason: 'hourly-cap',
    });
  });

  it.each([
    ['past the hourly cap', NOW.toISOString()],
    ['of an old event', '2026-12-29T09:00:00.000Z'],
  ])('keeps the collected rows when a reopen is refused %s', async (_name, detectedAt) => {
    const store = new FakeEvidenceStore();
    const take = requester(store, { ...LIMITS, maxPerHour: 1 });
    await take(alert(), event(), occurrence(true, true));
    Object.assign(stored(store), {
      state: 'collected',
      rows: [{ time: NOW.toISOString(), service: 'nginx', level: 'ERROR', match: 'service-error' }],
      collectedAt: NOW,
    });
    const before = structuredClone(stored(store));
    await take(alert(), event({ id: 'event-2', detectedAt }), occurrence(true));
    expect(stored(store)).toEqual(before);
  });

  it('keeps a queued snapshot when a reopen is refused', async () => {
    const store = new FakeEvidenceStore();
    const take = requester(store, { ...LIMITS, maxPerHour: 1 });
    await take(alert(), event(), occurrence(true, true));
    const before = structuredClone(stored(store));
    await take(alert(), event({ id: 'event-2' }), occurrence(true));
    expect(stored(store)).toEqual(before);
  });

  it('replaces a skipped row, which holds nothing, when a reopen is refused again', async () => {
    const store = new FakeEvidenceStore();
    const take = requester(store, { ...LIMITS, maxPerHour: 0 });
    await take(alert(), event(), occurrence(true, true));
    await take(alert(), event({ id: 'event-2' }), occurrence(true));
    expect(stored(store)).toMatchObject({ state: 'skipped', reason: 'hourly-cap', take: 2 });
  });

  it('replaces the row of a reopened alert that has no row yet', async () => {
    const store = new FakeEvidenceStore();
    await requester(store)(alert(), event(), occurrence(true));
    expect(stored(store)).toMatchObject({ take: 1, state: 'pending', claimedAt: null });
  });

  it('replaces a collection in progress, and its late finish is dropped', async () => {
    const store = new FakeEvidenceStore();
    const take = requester(store);
    await take(alert(), event(), occurrence(true, true));
    const dueLater = new Date(NOW.getTime() + 180_000);
    const claim = await store.claimDue(
      dueLater,
      new Date(dueLater.getTime() - 60_000),
      LIMITS.maxAttempts,
    );
    expect(claim?.claimedAt).toEqual(dueLater);
    await take(alert(), event({ id: 'event-2' }), occurrence(true));
    expect(stored(store)).toMatchObject({
      take: 2,
      state: 'pending',
      claimedAt: null,
      attempts: 0,
    });
    await store.finish('alert-1', dueLater, { state: 'collected', rows: [] });
    expect(stored(store)).toMatchObject({ take: 2, state: 'pending', rows: [] });
  });

  it('names the database of a database alert and drops a source that is no address', async () => {
    const store = new FakeEvidenceStore();
    await requester(store)(
      alert(),
      event({
        domain: 'db-postgres',
        source: 'db-watcher',
        rawEvidence: { database: 'pg-host/claw_file_generations' },
      }),
      occurrence(true, true),
    );
    expect(store.documents.get('alert-1')).toMatchObject({
      database: 'pg-file-generations',
      source: null,
      requestId: null,
    });
  });
});
