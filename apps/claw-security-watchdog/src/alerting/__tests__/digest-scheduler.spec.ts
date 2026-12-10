import { describe, expect, it } from 'vitest';
import { DigestScheduler } from '../digest-scheduler';
import type { WatchdogAlertRecordInput } from '../types/alerting.types';
import { FakeAlertMailer } from './support/fake-alert-mailer';
import { FakeAlertStore } from './support/fake-alert-store';
import { FakeNotifyStore } from '../../notify/__tests__/support/fake-notify-store';
import { FakeSendOutbox } from '../../notify/__tests__/support/fake-send-outbox';

function lowSeverityInput(findingId: string): WatchdogAlertRecordInput {
  return {
    findingId,
    recommendedAction: 'alert',
    severity: 'low',
    explanation: `Explanation for ${findingId}`,
    confidence: 0.3,
    isLikelyRealThreat: false,
    domain: 'network',
    source: '203.0.113.9',
    detectedAt: new Date('2026-12-01T00:00:00.000Z'),
  };
}

describe('DigestScheduler — batches low-severity findings into one periodic email', () => {
  it('does nothing when there is no pending low-severity alert', async () => {
    const store = new FakeAlertStore();
    const mailer = new FakeAlertMailer();
    const scheduler = new DigestScheduler(store, mailer, new FakeNotifyStore());

    const count = await scheduler.runOnce();

    expect(count).toBe(0);
    expect(mailer.digestSends).toHaveLength(0);
  });

  it('sends exactly ONE email covering every pending low-severity alert', async () => {
    const store = new FakeAlertStore();
    const mailer = new FakeAlertMailer();
    const scheduler = new DigestScheduler(store, mailer, new FakeNotifyStore());

    await store.createIfNew(lowSeverityInput('f1'));
    await store.createIfNew(lowSeverityInput('f2'));
    await store.createIfNew(lowSeverityInput('f3'));

    const count = await scheduler.runOnce();

    expect(count).toBe(3);
    expect(mailer.digestSends).toHaveLength(1);
    expect(mailer.digestSends[0]).toHaveLength(3);
  });

  it('never includes a HIGH severity alert in the digest', async () => {
    const store = new FakeAlertStore();
    const mailer = new FakeAlertMailer();
    const scheduler = new DigestScheduler(store, mailer, new FakeNotifyStore());

    await store.createIfNew(lowSeverityInput('low-1'));
    await store.createIfNew({ ...lowSeverityInput('high-1'), severity: 'high' });

    await scheduler.runOnce();

    expect(mailer.digestSends[0]).toHaveLength(1);
    expect(mailer.digestSends[0]?.[0]?.findingId).toBe('low-1');
  });

  it('marks every alert in the batch as digested after a successful send', async () => {
    const store = new FakeAlertStore();
    const mailer = new FakeAlertMailer();
    const scheduler = new DigestScheduler(store, mailer, new FakeNotifyStore());

    await store.createIfNew(lowSeverityInput('f1'));
    await scheduler.runOnce();

    const [record] = [...store.records.values()];
    expect(record?.status).toBe('digested');
  });

  it('a second run never re-sends alerts already digested by the first run', async () => {
    const store = new FakeAlertStore();
    const mailer = new FakeAlertMailer();
    const scheduler = new DigestScheduler(store, mailer, new FakeNotifyStore());

    await store.createIfNew(lowSeverityInput('f1'));
    await scheduler.runOnce();
    const secondRunCount = await scheduler.runOnce();

    expect(secondRunCount).toBe(0);
    expect(mailer.digestSends).toHaveLength(1);
  });

  it('queues a retry when the send throws, and never claims the batch a second time', async () => {
    const store = new FakeAlertStore();
    const mailer = new FakeAlertMailer();
    mailer.failNextDigestSend = true;
    const outbox = new FakeSendOutbox();
    const scheduler = new DigestScheduler(store, mailer, new FakeNotifyStore(), outbox);

    await store.createIfNew(lowSeverityInput('f1'));
    await scheduler.runOnce();

    expect([...store.records.values()][0]?.status).toBe('digesting');
    expect(outbox.entries[0]?.message.type).toBe('digest');
    expect(await scheduler.runOnce()).toBe(0);
  });

  it('does not leave the batch digesting when it cannot be kept for a retry', async () => {
    const store = new FakeAlertStore();
    const mailer = new FakeAlertMailer();
    mailer.failNextDigestSend = true;
    const outbox = new FakeSendOutbox();
    outbox.down = true;

    await store.createIfNew(lowSeverityInput('f1'));
    await new DigestScheduler(store, mailer, new FakeNotifyStore(), outbox).runOnce();

    expect([...store.records.values()][0]?.status).toBe('stored');
  });

  it('counts the totals over the same period it names: since the last digest', async () => {
    const store = new FakeAlertStore();
    const notify = new FakeNotifyStore();
    const last = new Date('2026-12-08T12:00:00Z');
    const now = new Date('2026-12-10T12:00:00Z');
    notify.clocks.set('digest', last);
    await store.createIfNew(lowSeverityInput('f1'));

    await new DigestScheduler(store, new FakeAlertMailer(), notify, new FakeSendOutbox()).tick(now);

    expect(notify.periods).toEqual([{ from: last, to: now }]);
  });
});
