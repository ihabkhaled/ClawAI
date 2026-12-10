import { beforeEach, describe, expect, it, vi } from 'vitest';

import { emitWatchdogEvent } from '../../../shared/event-bus';
import { FakePostgresMetadataDataSource } from '../data-source';
import { DbPostgresWatcher } from '../watcher';

// Mock the shared event bus so these are true unit tests: no Mongo connection, no background
// persistence loop — just an assertion on what the watcher asked to be emitted. `vi.mock` calls
// are hoisted above these imports by vitest's transform regardless of where they're written.
vi.mock('../../../shared/event-bus', () => ({
  emitWatchdogEvent: vi.fn(),
}));

const emitMock = emitWatchdogEvent as unknown as ReturnType<typeof vi.fn>;

function makeWatcher(overrides: Partial<ConstructorParameters<typeof DbPostgresWatcher>[0]> = {}) {
  const dataSource = new FakePostgresMetadataDataSource();
  const watcher = new DbPostgresWatcher({
    dataSource,
    now: () => new Date('2026-01-01T00:00:00.000Z'),
    idGenerator: () => 'fixed-id',
    connectionSpikeThresholds: {
      minBaselineSamples: 2,
      spikeMultiplier: 2,
      minAbsoluteJump: 5,
      historySize: 10,
    },
    authFailureThresholds: {
      windowMs: 60_000,
      maxFailures: 3,
    },
    ...overrides,
  });
  return { watcher, dataSource };
}

beforeEach(() => {
  emitMock.mockClear();
});

describe('DbPostgresWatcher: connection-spike', () => {
  it('emits a db-postgres event once a database connection count spikes above baseline', async () => {
    const { watcher, dataSource } = makeWatcher();

    // Build a baseline first (two ticks of steady counts).
    dataSource.queueConnectionSnapshots([
      { timestamp: new Date(), database: 'pg-auth', activeConnections: 10 },
    ]);
    await watcher.tick();
    dataSource.queueConnectionSnapshots([
      { timestamp: new Date(), database: 'pg-auth', activeConnections: 10 },
    ]);
    await watcher.tick();

    expect(emitMock).not.toHaveBeenCalled();

    // Spike: 25 >= 10 * 2 (multiplier) and >= 5 (floor).
    dataSource.queueConnectionSnapshots([
      { timestamp: new Date(), database: 'pg-auth', activeConnections: 25 },
    ]);
    await watcher.tick();

    expect(emitMock).toHaveBeenCalledTimes(1);
    expect(emitMock).toHaveBeenCalledWith(
      expect.objectContaining({
        domain: 'db-postgres',
        severity: 'suspicious',
        source: 'db-postgres:pg-auth',
      }),
    );
  });

  it('does not emit for steady, unremarkable connection counts', async () => {
    const { watcher, dataSource } = makeWatcher();
    for (const count of [10, 11, 9, 10]) {
      dataSource.queueConnectionSnapshots([
        { timestamp: new Date(), database: 'pg-chat', activeConnections: count },
      ]);
      await watcher.tick();
    }
    expect(emitMock).not.toHaveBeenCalled();
  });
});

describe('DbPostgresWatcher: repeated-auth-failure', () => {
  it('emits once failures for the same user/source reach the threshold within the window', async () => {
    const { watcher, dataSource } = makeWatcher();

    for (let i = 0; i < 3; i += 1) {
      dataSource.queueAuthFailures([
        {
          timestamp: new Date('2026-01-01T00:00:00.000Z'),
          database: 'pg-auth',
          username: 'app_user',
          remoteAddress: '10.0.0.5',
        },
      ]);
      await watcher.tick();
    }

    const authFailureCalls = emitMock.mock.calls.filter(([event]) =>
      event.summary.includes('Repeated authentication failures'),
    );
    expect(authFailureCalls).toHaveLength(1);
    expect(authFailureCalls[0]?.[0]).toEqual(
      expect.objectContaining({
        domain: 'db-postgres',
        severity: 'suspicious',
        source: 'db-postgres:pg-auth',
        rawEvidence: expect.objectContaining({ outcome: 'refused' }),
      }),
    );
  });

  it('does not emit when failures stay below the threshold', async () => {
    const { watcher, dataSource } = makeWatcher();
    for (let i = 0; i < 2; i += 1) {
      dataSource.queueAuthFailures([
        {
          timestamp: new Date('2026-01-01T00:00:00.000Z'),
          database: 'pg-auth',
          username: 'app_user',
        },
      ]);
      await watcher.tick();
    }
    expect(emitMock).not.toHaveBeenCalled();
  });
});

describe('DbPostgresWatcher: injection-shaped-query-pattern', () => {
  it('emits when a query matches a known injection shape', async () => {
    const { watcher, dataSource } = makeWatcher();
    dataSource.queueQueryEvents([
      {
        timestamp: new Date(),
        database: 'pg-chat',
        queryId: 'q-1',
        normalizedQuery: "SELECT * FROM chat_messages WHERE id = '1' OR '1'='1'",
      },
    ]);

    await watcher.tick();

    expect(emitMock).toHaveBeenCalledWith(
      expect.objectContaining({
        domain: 'db-postgres',
        source: 'db-postgres:pg-chat',
        severity: 'confirmed-threat',
      }),
    );
    const [event] = emitMock.mock.calls[0] as [{ rawEvidence: Record<string, unknown> }];
    expect(event.rawEvidence['queryId']).toBe('q-1');
  });

  it('does not emit for an ordinary query', async () => {
    const { watcher, dataSource } = makeWatcher();
    dataSource.queueQueryEvents([
      {
        timestamp: new Date(),
        database: 'pg-chat',
        normalizedQuery: 'SELECT id FROM chat_messages WHERE id = $1',
      },
    ]);
    await watcher.tick();
    expect(emitMock).not.toHaveBeenCalled();
  });
});

describe('DbPostgresWatcher: sensitive-table-access row-level flagging gate', () => {
  const sensitiveQuery = {
    timestamp: new Date(),
    database: 'pg-auth',
    queryId: 'q-2',
    normalizedQuery: 'SELECT password_hash FROM users WHERE id = $1',
    columnsTouched: ['password_hash'],
  };

  it('never flags sensitive-table-access when the flag is left at its default (off)', async () => {
    const { watcher, dataSource } = makeWatcher({ isRowLevelFlaggingEnabled: () => false });
    dataSource.queueQueryEvents([sensitiveQuery]);
    await watcher.tick();
    expect(emitMock).not.toHaveBeenCalled();
  });

  it('never flags sensitive-table-access when no override is given at all (uses the real admin flag, default false)', async () => {
    // No isRowLevelFlaggingEnabled override -> watcher falls back to the real
    // WATCHDOG_POSTGRES_ROW_LEVEL_FLAGGING_ENABLED flag, which defaults to false
    // unless an operator has explicitly set the env var to 'true'.
    const { watcher, dataSource } = makeWatcher();
    dataSource.queueQueryEvents([sensitiveQuery]);
    await watcher.tick();
    expect(emitMock).not.toHaveBeenCalled();
  });

  it('flags the fact of sensitive-table-access only when the flag is explicitly true, and never includes row contents', async () => {
    const { watcher, dataSource } = makeWatcher({ isRowLevelFlaggingEnabled: () => true });
    dataSource.queueQueryEvents([sensitiveQuery]);
    await watcher.tick();

    expect(emitMock).toHaveBeenCalledWith(
      expect.objectContaining({
        domain: 'db-postgres',
        source: 'db-postgres:pg-auth',
        severity: 'suspicious',
      }),
    );
    const [event] = emitMock.mock.calls[0] as [{ rawEvidence: Record<string, unknown> }];
    expect(event.rawEvidence['matchedIdentifiers']).toEqual(['password_hash']);
    // Fact-of-access only: no row value / literal content ever leaves the watcher.
    expect(event.rawEvidence).not.toHaveProperty('value');
    expect(event.rawEvidence).not.toHaveProperty('rowValue');
    expect(event.rawEvidence).not.toHaveProperty('normalizedQuery');
  });
});
