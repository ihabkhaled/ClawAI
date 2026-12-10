import { describe, expect, it } from 'vitest';
import { FakeSendOutbox } from '../../notify/__tests__/support/fake-send-outbox';
import { AlertDispatcher } from '../alert-dispatcher';
import type { WatchdogFindingDocument } from '../types/alerting.types';
import { FakeAlertMailer } from './support/fake-alert-mailer';
import { FakeAlertStore } from './support/fake-alert-store';

function finding(overrides: Partial<WatchdogFindingDocument> = {}): WatchdogFindingDocument {
  return {
    id: 'finding-1',
    domain: 'log',
    source: '203.0.113.7',
    recommendedAction: 'alert',
    confidence: 0.9,
    summary: 'Repeated auth failures from one IP.',
    detectedAt: new Date('2026-12-01T00:00:00.000Z'),
    evidence: { isLikelyRealThreat: true },
    ...overrides,
  };
}

describe('AlertDispatcher — email only fires for alert/auto-act, never none', () => {
  it('sends no email and records nothing for recommendedAction: none', async () => {
    const store = new FakeAlertStore();
    const mailer = new FakeAlertMailer();
    const dispatcher = new AlertDispatcher(store, mailer);

    await dispatcher.handleFinding(finding({ recommendedAction: 'none' }));

    expect(store.records.size).toBe(0);
    expect(mailer.immediateSends).toHaveLength(0);
  });

  it('sends an immediate email for a high-confidence alert', async () => {
    const store = new FakeAlertStore();
    const mailer = new FakeAlertMailer();
    const dispatcher = new AlertDispatcher(store, mailer);

    await dispatcher.handleFinding(finding({ recommendedAction: 'alert', confidence: 0.9 }));

    expect(mailer.immediateSends).toHaveLength(1);
    expect(mailer.immediateSends[0]?.findingId).toBe('finding-1');
  });

  it('sends an immediate email for auto-act regardless of confidence', async () => {
    const store = new FakeAlertStore();
    const mailer = new FakeAlertMailer();
    const dispatcher = new AlertDispatcher(store, mailer);

    await dispatcher.handleFinding(finding({ recommendedAction: 'auto-act', confidence: 0.1 }));

    expect(mailer.immediateSends).toHaveLength(1);
  });

  it('records a low-confidence alert but does NOT email it immediately', async () => {
    const store = new FakeAlertStore();
    const mailer = new FakeAlertMailer();
    const dispatcher = new AlertDispatcher(store, mailer);

    await dispatcher.handleFinding(finding({ recommendedAction: 'alert', confidence: 0.2 }));

    expect(mailer.immediateSends).toHaveLength(0);
    expect(store.records.size).toBe(1);
    expect([...store.records.values()][0]?.status).toBe('pending');
  });
});

describe('AlertDispatcher — dedupe (never more than one email per unique finding)', () => {
  it('ignores a repeated finding id and sends only one email', async () => {
    const store = new FakeAlertStore();
    const mailer = new FakeAlertMailer();
    const dispatcher = new AlertDispatcher(store, mailer);
    const theFinding = finding({ recommendedAction: 'alert', confidence: 0.9 });

    await dispatcher.handleFinding(theFinding);
    await dispatcher.handleFinding(theFinding); // e.g. a resumed change stream redelivering it

    expect(store.records.size).toBe(1);
    expect(mailer.immediateSends).toHaveLength(1);
  });

  it('never double-sends even if the mailer is asked to send twice for the same claimed alert', async () => {
    const store = new FakeAlertStore();
    const mailer = new FakeAlertMailer();
    const dispatcher = new AlertDispatcher(store, mailer);
    const theFinding = finding({ recommendedAction: 'alert', confidence: 0.9 });

    const created = await store.createIfNew({
      findingId: theFinding.id,
      recommendedAction: 'alert',
      severity: 'high',
      explanation: theFinding.summary,
      confidence: theFinding.confidence,
      isLikelyRealThreat: true,
      domain: theFinding.domain,
      source: theFinding.source,
      detectedAt: theFinding.detectedAt,
    });
    // Simulate the alert already having been claimed+emailed by a concurrent pass.
    if (created !== null) {
      await store.claimForImmediateEmail(created._id);
    }

    await dispatcher.handleFinding(theFinding);

    expect(mailer.immediateSends).toHaveLength(0);
  });

  it('marks the alert email-failed and queues one retry when the send itself throws', async () => {
    const store = new FakeAlertStore();
    const mailer = new FakeAlertMailer();
    mailer.failNextImmediateSend = true;
    const outbox = new FakeSendOutbox();
    const dispatcher = new AlertDispatcher(store, mailer, undefined, undefined, outbox);

    await dispatcher.handleFinding(finding({ recommendedAction: 'alert', confidence: 0.9 }));

    const [record] = [...store.records.values()];
    expect(record?.status).toBe('email-failed');

    expect(outbox.entries).toHaveLength(1);

    // A redelivery of the same finding must not send or queue a second time.
    await dispatcher.handleFinding(finding({ recommendedAction: 'alert', confidence: 0.9 }));
    expect(mailer.immediateSends).toHaveLength(0);
  });
});
