import { beforeEach, describe, expect, it, vi } from 'vitest';

import { emitWatchdogEvent } from '../../../shared/event-bus';
import { loadConnectionSpikeThresholds } from '../config';
import { FakePostgresMetadataDataSource } from '../data-source';
import { DbPostgresWatcher } from '../watcher';

vi.mock('../../../shared/event-bus', () => ({
  emitWatchdogEvent: vi.fn(),
}));

const emitMock = vi.mocked(emitWatchdogEvent);

function setup(): {
  clock: { now: number };
  sample: (activeConnections: number, database?: string) => Promise<void>;
} {
  const dataSource = new FakePostgresMetadataDataSource();
  const clock = { now: Date.parse('2026-12-07T00:00:00Z') };
  const watcher = new DbPostgresWatcher({ dataSource, now: () => new Date(clock.now) });
  const sample = async (activeConnections: number, database = 'pg-auth'): Promise<void> => {
    dataSource.queueConnectionSnapshots([
      { timestamp: new Date(clock.now), database, activeConnections },
    ]);
    await watcher.tick();
  };
  return { clock, sample };
}

beforeEach(() => {
  emitMock.mockClear();
});

describe('connection spike floor', () => {
  it('ignores a Prisma pool filling from 1 to 7, and anything under 40', async () => {
    const { sample } = setup();
    for (const count of [1, 1, 1, 7, 39]) await sample(count);
    expect(emitMock).not.toHaveBeenCalled();
  });

  it('reports a real spike once per database per 6 hours, with its kind', async () => {
    const { clock, sample } = setup();
    for (const count of [5, 5, 5]) await sample(count);
    await sample(60);
    await sample(90);
    expect(emitMock).toHaveBeenCalledTimes(1);
    expect(emitMock.mock.calls[0]?.[0].rawEvidence).toMatchObject({ kind: 'connection-spike' });

    for (const count of [5, 5, 5]) await sample(count, 'pg-chat');
    await sample(60, 'pg-chat');
    expect(emitMock).toHaveBeenCalledTimes(2);

    clock.now += 6 * 60 * 60 * 1000;
    await sample(400);
    expect(emitMock).toHaveBeenCalledTimes(3);
  });

  it('also needs the multiplier: a steady 50 is not a spike', async () => {
    const { sample } = setup();
    for (const count of [50, 50, 50, 55]) await sample(count);
    expect(emitMock).not.toHaveBeenCalled();
  });

  it('reads the floor from the environment and falls back to 40', () => {
    expect(
      loadConnectionSpikeThresholds({ WATCHDOG_POSTGRES_SPIKE_MIN_CONNECTIONS: '80' })
        .minAbsoluteJump,
    ).toBe(80);
    for (const value of [undefined, '', '0', '-3', 'many']) {
      expect(
        loadConnectionSpikeThresholds({ WATCHDOG_POSTGRES_SPIKE_MIN_CONNECTIONS: value })
          .minAbsoluteJump,
      ).toBe(40);
    }
  });

  it('puts a kind on authentication, injection and sensitive-access events', async () => {
    const dataSource = new FakePostgresMetadataDataSource();
    const at = new Date('2026-12-07T00:00:00Z');
    const watcher = new DbPostgresWatcher({
      dataSource,
      now: () => at,
      authFailureThresholds: { windowMs: 60_000, maxFailures: 1 },
      isRowLevelFlaggingEnabled: () => true,
    });
    dataSource.queueAuthFailures([{ timestamp: at, database: 'pg-auth', username: 'app' }]);
    dataSource.queueQueryEvents([
      {
        timestamp: at,
        database: 'pg-auth',
        normalizedQuery: 'SELECT a FROM t UNION SELECT b FROM u',
        tablesTouched: ['password_resets'],
      },
    ]);
    await watcher.tick();
    expect(emitMock.mock.calls.map(([event]) => event.rawEvidence['kind']).sort()).toEqual([
      'injection-shaped-query',
      'repeated-auth-failure',
      'sensitive-table-access',
    ]);
  });
});
