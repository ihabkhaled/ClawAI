import { describe, expect, it } from 'vitest';
import type {
  WatchdogAlertRecordDocument,
  WatchdogEvent,
} from '../../alerting/types/alerting.types';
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

describe('evidence request', () => {
  it('stores ids and times only, due after the window and the delay', async () => {
    const store = new FakeEvidenceStore();
    await requester(store)(alert(), event());
    const saved = store.documents.get('alert-1');
    expect(saved).toMatchObject({
      state: 'pending',
      requestId: 'a'.repeat(32),
      source: '203.0.113.7',
      database: null,
      rows: [],
    });
    expect(saved?.dueAt.getTime()).toBe(NOW.getTime() + 120_000);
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
    await requester(store)(document, event());
    expect(store.documents.size).toBe(0);
  });

  it('takes nothing while the setting is off', async () => {
    const store = new FakeEvidenceStore();
    await requester(store, { ...LIMITS, enabled: false })(alert(), event());
    expect(store.documents.size).toBe(0);
  });

  it('skips an old event and says why', async () => {
    const store = new FakeEvidenceStore();
    await requester(store)(alert(), event({ detectedAt: '2026-12-29T09:00:00.000Z' }));
    expect(store.documents.get('alert-1')).toMatchObject({ state: 'skipped', reason: 'too-old' });
  });

  it('skips past the hourly cap and says why', async () => {
    const store = new FakeEvidenceStore();
    const take = requester(store, { ...LIMITS, maxPerHour: 1 });
    await take(alert(), event());
    await take(alert({ _id: 'alert-2' }), event());
    expect(store.documents.get('alert-2')).toMatchObject({
      state: 'skipped',
      reason: 'hourly-cap',
    });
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
    );
    expect(store.documents.get('alert-1')).toMatchObject({
      database: 'pg-file-generations',
      source: null,
      requestId: null,
    });
  });
});
