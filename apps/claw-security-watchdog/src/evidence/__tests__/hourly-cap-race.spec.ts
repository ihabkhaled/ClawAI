import { describe, expect, it } from 'vitest';
import type {
  WatchdogAlertRecordDocument,
  WatchdogEvent,
} from '../../alerting/types/alerting.types';
import { createEvidenceRequester } from '../evidence-request';
import { FakeEvidenceStore, LIMITS, NOW } from './support';

const event: WatchdogEvent = {
  id: 'event-1',
  domain: 'log',
  severity: 'confirmed-threat',
  source: '203.0.113.7',
  detectedAt: NOW.toISOString(),
  summary: 'probe',
  rawEvidence: {},
};

const created = { created: true, reopened: false };

describe('evidence hourly cap under concurrency', () => {
  it('never takes more than the cap when alerts arrive together', async () => {
    const store = new FakeEvidenceStore();
    const take = createEvidenceRequester(
      store,
      async () => ({ ...LIMITS, maxPerHour: 2 }),
      () => NOW,
    );
    await Promise.all(
      ['a', 'b', 'c', 'd', 'e'].map((id) =>
        take(
          { _id: id, severity: 'high', category: 'threat' } as WatchdogAlertRecordDocument,
          event,
          created,
        ),
      ),
    );
    const states = [...store.documents.values()].map((document) => document.state);
    expect(states.filter((state) => state === 'pending')).toHaveLength(2);
    expect(states.filter((state) => state === 'skipped')).toHaveLength(3);
  });
});
