import { beforeEach, describe, expect, it } from 'vitest';
import { FakeAlertMailer } from '../../alerting/__tests__/support/fake-alert-mailer';
import { FakeAlertStore } from '../../alerting/__tests__/support/fake-alert-store';
import { AlertDispatcher } from '../../alerting/alert-dispatcher';
import type { WatchdogEvent } from '../../alerting/types/alerting.types';
import { clearSuppressionCache, suppressesEvent } from '../suppression';
import { FakeTriageRepository } from './support/fake-triage-repository';

function event(outcome: string, severity: WatchdogEvent['severity']): WatchdogEvent {
  return {
    id: `event-${outcome}-${severity}`,
    domain: 'log',
    source: '192.0.2.10',
    severity,
    summary: `request ${outcome}`,
    rawEvidence: {
      kind: 'attack-signature',
      outcome,
      evidence: { method: 'GET', path: '/search?q=1' },
    },
    detectedAt: new Date().toISOString(),
  };
}

describe('a suppression rule in the alert pipeline', () => {
  let repository: FakeTriageRepository;
  let store: FakeAlertStore;
  let mailer: FakeAlertMailer;
  let dispatcher: AlertDispatcher;

  beforeEach(async () => {
    clearSuppressionCache();
    repository = new FakeTriageRepository();
    store = new FakeAlertStore();
    mailer = new FakeAlertMailer();
    dispatcher = new AlertDispatcher(store, mailer, (seen) => suppressesEvent(seen, repository));
    await repository.insertSuppression({
      id: 'rule-1',
      kind: 'attack-signature',
      source: null,
      pathPrefix: '/search',
      reason: 'test',
      authorId: 'admin-1',
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 3_600_000),
      revokedAt: null,
      revokedBy: null,
      hits: 0,
    });
  });

  it.each(['confirmed-threat', 'suspicious'] as const)(
    'stores a covered %s alert, sends nothing and counts the hit',
    async (severity) => {
      await dispatcher.handleEvent(event('refused', severity));

      expect([...store.records.values()].map((record) => record.status)).toEqual(['stored']);
      expect(mailer.immediateSends).toHaveLength(0);
      expect(repository.rules.get('rule-1')?.hits).toBe(1);
    },
  );

  it.each(['served', 'server-error', 'unknown', 'a-new-value'])(
    'still sends a %s request',
    async (outcome) => {
      await dispatcher.handleEvent(event(outcome, 'confirmed-threat'));

      expect(mailer.immediateSends).toHaveLength(1);
      expect(repository.rules.get('rule-1')?.hits).toBe(0);
    },
  );

  it('still sends when the rules cannot be read', async () => {
    repository.failReads = true;

    await dispatcher.handleEvent(event('refused', 'confirmed-threat'));

    expect(mailer.immediateSends).toHaveLength(1);
  });
});
