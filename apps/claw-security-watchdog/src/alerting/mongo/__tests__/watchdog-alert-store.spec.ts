import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OwnPassActor } from '../../../own-pass/own-pass.types';
import { CAMPAIGN_MAX_DURATION_MS } from '../../../campaign/campaign.constants';
import { FakeAlertsCollection } from '../../../campaign/__tests__/support/fake-alerts-collection';
import { toEventAlertInput } from '../../utilities/alert-record-mapper.utility';
import { WatchdogAlertStore } from '../watchdog-alert-store';

const { getDatabaseMock, backfillMock } = vi.hoisted(() => ({
  getDatabaseMock: vi.fn(),
  backfillMock: vi.fn(async () => 0),
}));
vi.mock('../../../shared/mongo-client', () => ({
  getDatabase: getDatabaseMock,
  WATCHDOG_EVENTS_COLLECTION: 'watchdog_events',
}));
vi.mock('../../../explorer/alert-kind-backfill', () => ({ backfillAlertKinds: backfillMock }));

const START = Date.parse('2026-12-01T00:00:00.000Z');
const WINDOW_MS = 10 * 60_000;

function input(atMs: number, id: string) {
  const alert = toEventAlertInput({
    id,
    domain: 'log',
    severity: 'suspicious',
    source: '192.0.2.7',
    detectedAt: new Date(atMs).toISOString(),
    summary: 'attempt',
    rawEvidence: {
      kind: 'attack-signature',
      outcome: 'refused-at-edge',
      evidence: { method: 'GET', path: '/x', categories: [] },
    },
  });
  if (alert === null) throw new Error('not an alert');
  return alert;
}

describe('WatchdogAlertStore under load', () => {
  let collection: FakeAlertsCollection;

  beforeEach(() => {
    collection = new FakeAlertsCollection();
    getDatabaseMock.mockResolvedValue({ collection: () => collection });
  });

  it('bounds the campaign search on both sides of the event', async () => {
    const find = vi.spyOn(collection, 'find');
    await new WatchdogAlertStore(WINDOW_MS).recordEventOccurrence(input(START, 'e1'));

    expect(find.mock.calls[0]?.[0]).toMatchObject({
      firstSeenAt: {
        $gte: new Date(START - CAMPAIGN_MAX_DURATION_MS),
        $lte: new Date(START),
      },
      lastSeenAt: {
        $gte: new Date(START - WINDOW_MS),
        $lte: new Date(START + CAMPAIGN_MAX_DURATION_MS),
      },
    });
  });

  it('starts a new campaign after a day, and a replay of both counts nothing twice', async () => {
    const store = new WatchdogAlertStore(WINDOW_MS);
    // One request every 10 minutes for 25 hours.
    const run = Array.from({ length: 151 }, (_, i) =>
      input(START + i * WINDOW_MS, `e${String(i).padStart(4, '0')}`),
    );
    for (const event of run) await store.recordEventOccurrence(event);
    expect(collection.documents.map((alert) => alert.occurrenceCount)).toEqual([145, 6]);

    for (const event of run) expect(await store.recordEventOccurrence(event)).toBeNull();
    expect(collection.documents.map((alert) => alert.occurrenceCount)).toEqual([145, 6]);
  });

  it('stores our own work as `stored`, outside any campaign and apart from the unlabelled alert', async () => {
    const store = new WatchdogAlertStore(WINDOW_MS);
    const event = {
      id: 'e1',
      domain: 'log' as const,
      severity: 'suspicious' as const,
      source: '192.0.2.7',
      detectedAt: new Date(START).toISOString(),
      summary: 'attempt',
      rawEvidence: { kind: 'attack-signature', outcome: 'refused-at-edge' },
    };
    const ours = toEventAlertInput(event, OwnPassActor.Claude);
    const theirs = toEventAlertInput(event);
    if (ours === null || theirs === null) throw new Error('not an alert');
    expect(ours.campaign).toBeUndefined();
    expect(ours.dedupeKey).not.toBe(theirs.dedupeKey);

    await store.recordEventOccurrence(ours);
    expect(collection.documents[0]).toMatchObject({ status: 'stored', ownWorkActor: 'claude' });
  });

  it('indexes the three campaign lookups and alerts by source, then starts the backfill', async () => {
    const createIndex = vi.fn(async () => 'ok');
    getDatabaseMock.mockResolvedValue({ collection: () => ({ createIndex }) });

    await new WatchdogAlertStore().ensureIndexes();

    const keys = createIndex.mock.calls.map((call) =>
      Object.keys((call as unknown[])[0] as object).join(),
    );
    expect(keys).toEqual(
      expect.arrayContaining([
        'campaign.family,domain,lastSeenAt',
        'campaign.sources,campaign.family,lastSeenAt',
        'campaign.paths,campaign.family,lastSeenAt',
        'source,lastSeenAt',
      ]),
    );
    expect(backfillMock).toHaveBeenCalledTimes(1);
  });
});
