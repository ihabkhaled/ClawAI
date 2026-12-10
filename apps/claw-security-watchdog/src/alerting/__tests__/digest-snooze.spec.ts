import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeAlertsCollection } from '../../campaign/__tests__/support/fake-alerts-collection';
import { MongoNotifyStore } from '../../notify/mongo-notify-store';
import { WatchdogAlertStore } from '../mongo/watchdog-alert-store';
import { renderDigestEmail } from '../utilities/alert-email-copy.utility';
import type { AttackOutcome } from '../../outcome/attack-outcome.constants';

const mongo = vi.hoisted(() => ({ getDatabase: vi.fn() }));
vi.mock('../../shared/mongo-client', () => ({
  getDatabase: mongo.getDatabase,
  getWatchdogEventsCollection: vi.fn(),
}));

const HOUR = 3_600_000;
let alerts: FakeAlertsCollection;
let triage: FakeAlertsCollection;

beforeEach(() => {
  alerts = new FakeAlertsCollection();
  triage = new FakeAlertsCollection();
  mongo.getDatabase.mockResolvedValue({
    collection: (name: string) => (name === 'watchdog_alert_triage' ? triage : alerts),
  });
});

/** A pending low alert, snoozed an hour ago until `untilMs` from now, last seen at `seenMs` from now. */
async function snoozed(
  id: string,
  outcome: AttackOutcome,
  seenMs: number,
  untilMs = HOUR,
): Promise<void> {
  const now = Date.now();
  await alerts.insertOne({
    _id: id,
    findingId: id,
    severity: 'low',
    status: 'pending',
    outcome,
    lastSeenAt: new Date(now + seenMs),
    createdAt: new Date(now - 3 * HOUR),
  } as never);
  await triage.insertOne({
    _id: id,
    findingId: id,
    snooze: { at: new Date(now - HOUR), until: new Date(now + untilMs) },
  } as never);
}

const claimed = async (): Promise<string[]> =>
  (await new WatchdogAlertStore().claimLowSeverityDigestBatch('batch')).map((a) => a._id).sort();

describe('snooze and the digest', () => {
  it('keeps a snoozed alert out, including later activity that got nothing back', async () => {
    await snoozed('before', 'not-found', -2 * HOUR);
    await snoozed('later-refused', 'refused', 0);
    expect(await claimed()).toEqual([]);
    expect(alerts.documents.map((a) => a.status)).toEqual(['pending', 'pending']);
  });

  it('never hides newer activity that was served, failed or is unknown', async () => {
    await snoozed('served', 'served', 0);
    await snoozed('server-error', 'server-error', 0);
    await snoozed('unknown', 'unknown', 0);
    expect(await claimed()).toEqual(['served', 'server-error', 'unknown']);
  });

  it('stays one query clause however many alerts are snoozed', async () => {
    for (let i = 0; i < 500; i += 1) await snoozed(`s${i}`, 'refused', 0);
    await snoozed('served', 'served', 0);
    const find = vi.spyOn(alerts, 'find');
    expect(await claimed()).toEqual(['served']);
    expect(JSON.stringify(find.mock.calls)).not.toMatch(/\$nor|\$expr/);
  });

  it('includes it again once the snooze ends', async () => {
    await snoozed('ended', 'not-found', -2 * HOUR, -1);
    expect(await claimed()).toEqual(['ended']);
  });

  it('a snoozed served alert does not trigger the early flush; a new one does', async () => {
    await snoozed('seen', 'served', -2 * HOUR);
    expect(await new MongoNotifyStore().hasPendingServedAlert()).toBe(false);
    await snoozed('fresh', 'served', 0);
    expect(await new MongoNotifyStore().hasPendingServedAlert()).toBe(true);
  });
});

describe('digest subject', () => {
  const row = (outcome: AttackOutcome): Parameters<typeof renderDigestEmail>[0][number] => ({
    findingId: 'f',
    confidence: 0.5,
    explanation: 'x',
    domain: 'log',
    source: '192.0.2.1',
    detectedAt: null,
    outcome,
  });

  it('says how many were served, and only then', () => {
    expect(renderDigestEmail([row('served'), row('refused')], 'https://x.test').subject).toContain(
      '2 findings, 1 served',
    );
    expect(renderDigestEmail([row('refused')], 'https://x.test').subject).not.toContain('served');
  });
});
