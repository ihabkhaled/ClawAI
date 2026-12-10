import { afterEach, describe, expect, it, vi } from 'vitest';

import { AlertDispatcher } from '../../alerting/alert-dispatcher';
import { DigestScheduler } from '../../alerting/digest-scheduler';
import { FakeAlertMailer } from '../../alerting/__tests__/support/fake-alert-mailer';
import { FakeAlertStore } from '../../alerting/__tests__/support/fake-alert-store';
import { checkSelfTest } from '../self-test-alarm';
import { RETRY_DELAYS_MS } from '../send-outbox';
import { SendRetrier } from '../send-retrier';
import { FakeNotifyStore } from './support/fake-notify-store';
import { FakeSendOutbox } from './support/fake-send-outbox';
import type { WatchdogAlertRecordInput } from '../../alerting/types/alerting.types';

const input = (severity: 'high' | 'low'): WatchdogAlertRecordInput => ({
  findingId: severity,
  recommendedAction: 'alert',
  severity,
  explanation: 'x',
  confidence: 1,
  isLikelyRealThreat: null,
  domain: 'log',
  source: '192.0.2.1',
  detectedAt: new Date(),
});

function sender() {
  return {
    sendImmediateAlert: vi.fn().mockResolvedValue(true),
    sendReminder: vi.fn().mockResolvedValue(true),
    sendDigest: vi.fn().mockResolvedValue(true),
    sendReport: vi.fn().mockResolvedValue(true),
  };
}

const later = (ms: number): Date => new Date(Date.now() + ms);
const FAR = 24 * 60 * 60 * 1000;

describe('a failed message is sent again', () => {
  it('delivers a failed high alert on a later run, once', async () => {
    const store = new FakeAlertStore();
    const mailer = new FakeAlertMailer();
    mailer.failNextImmediateSend = true;
    const outbox = new FakeSendOutbox();
    await new AlertDispatcher(store, mailer, undefined, undefined, outbox).handleFinding({
      id: 'f',
      domain: 'log',
      source: '192.0.2.1',
      recommendedAction: 'alert',
      confidence: 1,
      summary: 'x',
      detectedAt: new Date(),
      evidence: {},
    });
    const send = sender();
    const retrier = new SendRetrier(outbox, send, store);

    await retrier.run(new Date());
    expect(send.sendImmediateAlert).not.toHaveBeenCalled();
    await retrier.run(later(FAR));
    await retrier.run(later(2 * FAR));

    expect(send.sendImmediateAlert).toHaveBeenCalledTimes(1);
    expect(outbox.sentAlerts).toEqual([[...store.records.keys()][0]]);
    expect(outbox.entries).toHaveLength(0);
  });

  it('delivers a failed digest and marks its alerts digested', async () => {
    const store = new FakeAlertStore();
    await store.createIfNew(input('low'));
    const mailer = new FakeAlertMailer();
    mailer.failNextDigestSend = true;
    const outbox = new FakeSendOutbox();
    await new DigestScheduler(store, mailer, new FakeNotifyStore(), outbox).runOnce();
    const send = sender();

    await new SendRetrier(outbox, send, store).run(later(FAR));

    expect(send.sendDigest).toHaveBeenCalledTimes(1);
    expect([...store.records.values()][0]?.status).toBe('digested');
  });

  it('gives up after a bounded number of tries with growing gaps, leaving nothing digesting', async () => {
    const store = new FakeAlertStore();
    await store.createIfNew(input('low'));
    const mailer = new FakeAlertMailer();
    mailer.failNextDigestSend = true;
    const outbox = new FakeSendOutbox();
    await new DigestScheduler(store, mailer, new FakeNotifyStore(), outbox).runOnce();
    const send = sender();
    send.sendDigest.mockRejectedValue(new Error('smtp down'));
    const retrier = new SendRetrier(outbox, send, store);
    const gaps: number[] = [];

    let now = new Date();
    for (let i = 0; i < 20 && outbox.entries[0] !== undefined; i += 1) {
      const next = outbox.entries[0].nextAttemptAt;
      gaps.push(next.getTime() - now.getTime());
      now = next;
      await retrier.run(now);
    }

    expect(send.sendDigest).toHaveBeenCalledTimes(RETRY_DELAYS_MS.length);
    expect(gaps.slice(1)).toEqual(RETRY_DELAYS_MS.slice(1));
    expect([...store.records.values()][0]?.status).toBe('stored');
  });

  it('keeps the over-budget summary for a retry', async () => {
    const store = new FakeAlertStore();
    const created = await store.createIfNew(input('high'));
    await store.holdForSummary(created?._id ?? '');
    const mailer = new FakeAlertMailer();
    mailer.sendReport = () => Promise.reject(new Error('smtp down'));
    const outbox = new FakeSendOutbox();

    await new AlertDispatcher(store, mailer, undefined, undefined, outbox).sweepPending();
    await new SendRetrier(outbox, sender(), store).run(later(FAR));

    expect([...store.records.values()][0]?.status).toBe('digested');
  });
});

describe('a self-test that keeps failing', () => {
  afterEach(() => {
    delete process.env['WATCHDOG_SELF_TEST_URL'];
  });

  it('sends one message at the third failure, and again only after a recovery', async () => {
    process.env['WATCHDOG_SELF_TEST_URL'] = 'https://nginx';
    const store = new FakeNotifyStore();
    const send = sender();
    const check = (failures: number): Promise<boolean> => {
      store.selfTestFailures = failures;
      return checkSelfTest(store, send, new FakeSendOutbox(), new Date());
    };

    await check(2);
    expect(send.sendReport).not.toHaveBeenCalled();
    await check(3);
    await check(3);
    await check(2);
    await check(3);
    expect(send.sendReport).toHaveBeenCalledTimes(1);
    await check(0);
    await check(3);
    expect(send.sendReport).toHaveBeenCalledTimes(2);
  });

  it('is quiet when the self-test is off', async () => {
    const store = new FakeNotifyStore();
    store.selfTestFailures = 9;
    expect(await checkSelfTest(store, sender(), new FakeSendOutbox(), new Date())).toBe(false);
  });
});
