/** Delivery guarantees against the real store: nothing high is lost, doubled or sent without limit. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeAlertsCollection } from '../../campaign/__tests__/support/fake-alerts-collection';
import { AlertDispatcher } from '../alert-dispatcher';
import { WATCHDOG_IMMEDIATE_ALERTS_PER_HOUR } from '../constants/alerting.constants';
import { WatchdogAlertStore } from '../mongo/watchdog-alert-store';
import type { WatchdogEvent } from '../types/alerting.types';
import { FakeAlertMailer } from './support/fake-alert-mailer';

const mongo = vi.hoisted(() => ({ getDatabase: vi.fn() }));
vi.mock('../../shared/mongo-client', () => ({
  getDatabase: mongo.getDatabase,
  getWatchdogEventsCollection: vi.fn(),
}));

let alerts: FakeAlertsCollection;
let store: WatchdogAlertStore;
let mailer: FakeAlertMailer;
let count = 0;

beforeEach(() => {
  alerts = new FakeAlertsCollection();
  mongo.getDatabase.mockResolvedValue({ collection: () => alerts });
  store = new WatchdogAlertStore();
  mailer = new FakeAlertMailer();
});

function event(overrides: Partial<WatchdogEvent> = {}): WatchdogEvent {
  count += 1;
  return {
    id: `e-${String(count).padStart(5, '0')}`,
    domain: 'log',
    severity: 'confirmed-threat',
    source: '192.0.2.7',
    detectedAt: new Date(Date.now() - 60_000 + count).toISOString(),
    summary: 'attack',
    rawEvidence: {},
    ...overrides,
  };
}

const dispatcher = (suppressed: (e: WatchdogEvent) => boolean = () => false): AlertDispatcher =>
  new AlertDispatcher(
    store,
    mailer,
    async (e) => suppressed(e),
    async () => null,
  );

describe('a high alert survives a failure between insert and send', () => {
  it('is sent by the sweep, exactly once, when the claim failed', async () => {
    const subject = dispatcher();
    vi.spyOn(store, 'claimForImmediateEmail').mockRejectedValueOnce(new Error('mongo blip'));
    const one = event();
    await expect(subject.handleEvent(one)).rejects.toThrow('mongo blip');
    await subject.handleEvent(one);
    expect(mailer.immediateSends).toHaveLength(0);

    await subject.sweepPending();
    await subject.sweepPending();
    await subject.handleEvent(one);
    expect(mailer.immediateSends).toHaveLength(1);
    expect(alerts.documents[0]?.status).toBe('emailed');
  });

  it('reopens an acknowledged alert in one write, so a failed claim is still picked up', async () => {
    const subject = dispatcher();
    await subject.handleEvent(event());
    await alerts.updateOne({}, { $set: { acknowledged: true } });
    vi.spyOn(store, 'claimForImmediateEmail').mockRejectedValueOnce(new Error('mongo blip'));
    const separateWrite = vi.spyOn(alerts, 'updateOne');

    await expect(subject.handleEvent(event())).rejects.toThrow('mongo blip');
    expect(separateWrite).not.toHaveBeenCalled();
    expect(alerts.documents[0]).toMatchObject({ status: 'pending', acknowledged: false });
    await subject.sweepPending();
    expect(mailer.immediateSends).toHaveLength(2);
  });

  it('does not send a pending alert a suppression rule covers', async () => {
    vi.spyOn(store, 'markSuppressed').mockRejectedValueOnce(new Error('mongo blip'));
    const one = event();
    const subject = new AlertDispatcher(
      store,
      mailer,
      async () => true,
      async () => one,
    );
    await expect(subject.handleEvent(one)).rejects.toThrow('mongo blip');
    await subject.sweepPending();
    expect(mailer.immediateSends).toHaveLength(0);
    expect(alerts.documents[0]).toMatchObject({ status: 'stored', suppressed: true });
  });
});

describe('the hourly budget', () => {
  it('sends only the first ones at once and rolls the rest into one summary', async () => {
    const subject = dispatcher();
    for (let i = 0; i < 300; i += 1) {
      await subject.handleEvent(event({ summary: `attack ${i}` }));
    }
    expect(mailer.immediateSends).toHaveLength(WATCHDOG_IMMEDIATE_ALERTS_PER_HOUR);
    expect(alerts.documents).toHaveLength(300);

    await subject.sweepPending();
    await subject.sweepPending();
    expect(mailer.immediateSends).toHaveLength(WATCHDOG_IMMEDIATE_ALERTS_PER_HOUR);
    expect(mailer.reportSends).toHaveLength(1);
    expect(mailer.reportSends[0]?.subject).toContain('280 more high alerts');
    expect(alerts.documents.filter((a) => a.status === 'digested')).toHaveLength(280);
  });

  it('holds later overflow for the next hour, not for another message at once', async () => {
    const subject = dispatcher();
    const start = new Date();
    for (let i = 0; i <= WATCHDOG_IMMEDIATE_ALERTS_PER_HOUR; i += 1) {
      await subject.handleEvent(event({ summary: `attack ${i}` }));
    }
    await subject.sweepPending(start);
    await subject.handleEvent(event({ summary: 'late' }));
    await subject.sweepPending(new Date(start.getTime() + 60_000));
    expect(mailer.reportSends).toHaveLength(1);
    await subject.sweepPending(new Date(start.getTime() + 3_600_000));
    expect(mailer.reportSends).toHaveLength(2);
  });
});

describe('a suppressed address that starts a campaign', () => {
  const probe = (source: string): WatchdogEvent =>
    event({
      source,
      severity: 'suspicious',
      rawEvidence: {
        kind: 'attack-signature',
        outcome: 'not-found',
        evidence: { method: 'GET', path: '/x' },
      },
    });

  it('does not mute the addresses no rule covers', async () => {
    const subject = dispatcher((e) => e.source === '192.0.2.1');
    await subject.handleEvent(probe('192.0.2.1'));
    expect(alerts.documents[0]?.status).toBe('stored');
    await subject.handleEvent(probe('192.0.2.2'));
    expect(alerts.documents).toHaveLength(1);
    expect(alerts.documents[0]?.status).toBe('pending');
  });

  it('stays quiet while only covered addresses send', async () => {
    const subject = dispatcher(() => true);
    await subject.handleEvent(probe('192.0.2.1'));
    await subject.handleEvent(probe('192.0.2.2'));
    expect(alerts.documents[0]?.status).toBe('stored');
  });
});
