import { describe, expect, it } from 'vitest';
import { collectDueEvidence, type CollectorDependencies } from '../evidence-collector';
import { selectRows } from '../evidence-select';
import type { AlertEvidenceDocument, LogRow, WindowQuery } from '../evidence.types';
import { EvidenceReadError } from '../server-logs-window.client';
import { FakeEvidenceStore, LIMITS, NOW } from './support';

const row = (overrides: Partial<LogRow> = {}): LogRow => ({
  time: '2026-12-29T09:59:30.000Z',
  service: 'nginx',
  level: 'INFO',
  ...overrides,
});

function pending(overrides: Partial<AlertEvidenceDocument> = {}): AlertEvidenceDocument {
  return {
    _id: 'alert-1',
    state: 'pending',
    reason: null,
    take: 1,
    takenAt: [new Date(NOW.getTime() - 180_000)],
    eventAt: new Date(NOW.getTime() - 180_000),
    dueAt: new Date(NOW.getTime() - 1),
    createdAt: new Date(NOW.getTime() - 180_000),
    claimedAt: null,
    collectedAt: null,
    requestId: 'req-1',
    source: '203.0.113.7',
    database: null,
    attempts: 0,
    rows: [],
    truncated: false,
    ...overrides,
  };
}

async function run(
  read: CollectorDependencies['read'],
  document = pending(),
): Promise<{ saved: AlertEvidenceDocument; queries: WindowQuery[] }> {
  const store = new FakeEvidenceStore();
  await store.insert(document);
  const queries: WindowQuery[] = [];
  await collectDueEvidence({
    store,
    limits: async () => LIMITS,
    now: () => NOW,
    read:
      read === null
        ? null
        : async (query, timeoutMs) => {
            queries.push(query);
            return read(query, timeoutMs);
          },
  });
  return { saved: store.documents.get(document._id) as AlertEvidenceDocument, queries };
}

describe('evidence collector', () => {
  it('reads by request id, then each involved service, and keeps matching rows only', async () => {
    const { saved, queries } = await run(async (query) => {
      if (query.requestId !== undefined) {
        return { rows: [row({ service: 'auth-service', requestId: 'req-1' })], truncated: false };
      }
      return query.services[0] === 'nginx'
        ? { rows: [row({ ip: '203.0.113.7' }), row({ ip: '198.51.100.1' })], truncated: false }
        : {
            rows: [row({ service: 'auth-service', level: 'ERROR' })],
            truncated: false,
          };
    });
    expect(queries.map((query) => query.services[0] === 'nginx' || query.services[0])).toEqual([
      expect.anything(),
      true,
      'auth-service',
    ]);
    expect(saved.state).toBe('collected');
    expect(saved.rows.map((entry) => entry.match)).toEqual([
      'request-id',
      'source-address',
      'service-error',
    ]);
  });

  it('keeps an empty result as collected', async () => {
    const { saved } = await run(async () => ({ rows: [], truncated: false }));
    expect(saved).toMatchObject({ state: 'collected', rows: [], collectedAt: NOW });
  });

  it('is partial when one read fails or a read was cut', async () => {
    const failing = await run(async (query) => {
      if (query.requestId !== undefined) throw new EvidenceReadError('timeout');
      return { rows: [], truncated: false };
    });
    expect(failing.saved).toMatchObject({ state: 'partial', reason: 'timeout' });
    const cut = await run(async () => ({ rows: [], truncated: true }));
    expect(cut.saved).toMatchObject({ state: 'partial', truncated: true });
  });

  it('is unavailable when every read fails', async () => {
    const { saved } = await run(async () => {
      throw new EvidenceReadError('service-unreachable');
    });
    expect(saved).toMatchObject({ state: 'unavailable', reason: 'service-unreachable' });
  });

  it('is unavailable when the log service is not configured', async () => {
    const { saved } = await run(null);
    expect(saved).toMatchObject({ state: 'unavailable', reason: 'not-configured' });
  });

  it('reclaims a stuck row and gives up after the last attempt', async () => {
    const old = new Date(NOW.getTime() - 600_000);
    const reclaimed = await run(
      async () => ({ rows: [], truncated: false }),
      pending({ state: 'collecting', claimedAt: old, attempts: 1 }),
    );
    expect(reclaimed.saved).toMatchObject({ state: 'collected', attempts: 2 });
    const exhausted = await run(
      async () => ({ rows: [], truncated: false }),
      pending({ state: 'collecting', claimedAt: old, attempts: 3 }),
    );
    expect(exhausted.saved.state).toBe('unavailable');
    expect(exhausted.queries).toEqual([]);
  });

  it('orders, removes duplicates and applies the row and byte caps', () => {
    const first = { ...row({ requestId: 'req-1' }), match: 'request-id' as const };
    const other = { ...row({ ip: '203.0.113.7' }), match: 'source-address' as const };
    expect(selectRows([other, first, first], 10, 10_000)).toEqual({
      rows: [first, other],
      truncated: false,
    });
    expect(selectRows([first, other], 1, 10_000)).toEqual({ rows: [first], truncated: true });
    expect(selectRows([first, other], 10, 10)).toEqual({ rows: [], truncated: true });
  });
});
