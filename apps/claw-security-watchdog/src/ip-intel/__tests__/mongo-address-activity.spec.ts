import type { Document } from 'mongodb';
import { describe, expect, it, vi } from 'vitest';

import { MongoAddressActivityReader } from '../mongo-address-activity';

const state: { rows: Document[]; outcomes: Document[]; kinds: Document[]; limits: number[] } = {
  rows: [],
  outcomes: [],
  kinds: [],
  limits: [],
};

vi.mock('../../explorer/mongo-explorer', () => ({ ensureExplorerIndexes: async () => {} }));
vi.mock('../../shared/mongo-client', () => {
  const cursor = (rows: () => Document[]) => {
    const chain = {
      sort: () => chain,
      limit: (n: number) => {
        state.limits.push(n);
        return chain;
      },
      toArray: async () => rows(),
    };
    return chain;
  };
  return {
    getWatchdogEventsCollection: async () => ({
      countDocuments: async () => state.rows.length,
      find: () => cursor(() => state.rows),
      aggregate: () => cursor(() => state.outcomes),
    }),
    getDatabase: async () => ({
      collection: () => ({ aggregate: () => cursor(() => state.kinds) }),
    }),
  };
});

describe('MongoAddressActivityReader', () => {
  it('answers empty for an address we never saw', async () => {
    expect(await new MongoAddressActivityReader().addressActivity(['192.0.2.1'])).toEqual({
      firstSeenAt: null,
      lastSeenAt: null,
      events: 0,
      alertsByKind: [],
      outcomes: [],
      bans: [],
      recent: [],
    });
  });

  it('redacts and caps stored text, and never reads a strange outcome as safe', async () => {
    state.rows = [
      {
        id: 'e1',
        detectedAt: '2026-01-01T00:00:00.000Z',
        summary: `GET /x?token=abc123 ${'a'.repeat(1_000)}`,
        rawEvidence: { kind: 'attack-signature', outcome: 'weird', jail: 'sshd' },
      },
    ];
    state.outcomes = [
      { _id: 'refused', count: 3 },
      { _id: 'weird', count: 1 },
      { _id: 'unknown', count: 4 },
    ];
    state.kinds = [{ _id: null, count: 2 }];

    const activity = await new MongoAddressActivityReader().addressActivity(['192.0.2.1']);

    expect(activity.recent[0]?.summary).toContain('token=[REDACTED]');
    expect(activity.recent[0]?.summary.length).toBe(300);
    expect(activity.recent[0]?.outcome).toBe('unknown');
    expect(activity.outcomes).toEqual([
      { value: 'unknown', count: 5 },
      { value: 'refused', count: 3 },
    ]);
    expect(activity.alertsByKind).toEqual([{ value: 'unknown', count: 2 }]);
    expect(activity.bans).toEqual([{ at: '2026-01-01T00:00:00.000Z', jail: 'sshd' }]);
    expect(state.limits).toContain(20);
  });
});
