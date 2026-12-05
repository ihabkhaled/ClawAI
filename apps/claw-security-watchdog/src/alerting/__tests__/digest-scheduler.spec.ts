import { describe, expect, it } from 'vitest';
import { DigestScheduler } from '../digest-scheduler';
import type { WatchdogAlertRecordInput } from '../types/alerting.types';
import { FakeAlertMailer } from './support/fake-alert-mailer';
import { FakeAlertStore } from './support/fake-alert-store';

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
    const scheduler = new DigestScheduler(store, mailer);

    const count = await scheduler.runOnce();

    expect(count).toBe(0);
    expect(mailer.digestSends).toHaveLength(0);
  });

  it('sends exactly ONE email covering every pending low-severity alert', async () => {
    const store = new FakeAlertStore();
    const mailer = new FakeAlertMailer();
    const scheduler = new DigestScheduler(store, mailer);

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
    const scheduler = new DigestScheduler(store, mailer);

    await store.createIfNew(lowSeverityInput('low-1'));
    await store.createIfNew({ ...lowSeverityInput('high-1'), severity: 'high' });

    await scheduler.runOnce();

    expect(mailer.digestSends[0]).toHaveLength(1);
    expect(mailer.digestSends[0]?.[0]?.findingId).toBe('low-1');
  });

  it('marks every alert in the batch as digested after a successful send', async () => {
    const store = new FakeAlertStore();
    const mailer = new FakeAlertMailer();
    const scheduler = new DigestScheduler(store, mailer);

    await store.createIfNew(lowSeverityInput('f1'));
    await scheduler.runOnce();

    const [record] = [...store.records.values()];
    expect(record?.status).toBe('digested');
  });

  it('a second run never re-sends alerts already digested by the first run', async () => {
    const store = new FakeAlertStore();
    const mailer = new FakeAlertMailer();
    const scheduler = new DigestScheduler(store, mailer);

    await store.createIfNew(lowSeverityInput('f1'));
    await scheduler.runOnce();
    const secondRunCount = await scheduler.runOnce();

    expect(secondRunCount).toBe(0);
    expect(mailer.digestSends).toHaveLength(1);
  });

  it('leaves the batch in digesting (never reverted) when the digest send throws, and does not retry it', async () => {
    const store = new FakeAlertStore();
    const mailer = new FakeAlertMailer();
    mailer.failNextDigestSend = true;
    const scheduler = new DigestScheduler(store, mailer);

    await store.createIfNew(lowSeverityInput('f1'));

    await expect(scheduler.runOnce()).rejects.toThrow('simulated SMTP failure');

    const [record] = [...store.records.values()];
    expect(record?.status).toBe('digesting');

    const secondRunCount = await scheduler.runOnce();
    expect(secondRunCount).toBe(0); // still 'digesting', not 'pending' — never swept into a second batch
  });
});
