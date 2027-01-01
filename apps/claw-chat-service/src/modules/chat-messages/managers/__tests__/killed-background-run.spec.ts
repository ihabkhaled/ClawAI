import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  BACKGROUND_RUN_GIVE_UP_MS,
  BACKGROUND_RUN_SWEEP_BATCH,
  RUN_INTERRUPTED_MESSAGE,
} from '../../constants/background-run.constants';
import { BackgroundRunRepository } from '../../repositories/background-run.repository';
import {
  takeRunningRuns,
  trackBackgroundRun,
  useBackgroundRunJournal,
} from '../../utilities/background-run.utility';
import { InterruptedRunManager } from '../interrupted-run.manager';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

/** SIGKILL runs no shutdown hook: only another process can say that the run is gone. */
type Row = { id: string; threadId: string; heartbeatAt: Date; createdAt: Date };
type IdFilter = string | { in?: string[]; notIn?: string[] };
type Where = { id?: IdFilter; heartbeatAt?: { lt: Date } };

const rows = new Map<string, Row>();

function matches(row: Row, where: Where): boolean {
  const { id, heartbeatAt } = where;
  const idMatches =
    id === undefined ||
    (typeof id === 'string'
      ? row.id === id
      : (id.in?.includes(row.id) ?? true) && !(id.notIn?.includes(row.id) ?? false));
  return idMatches && (heartbeatAt === undefined || row.heartbeatAt < heartbeatAt.lt);
}

const select = (where: Where): Row[] => [...rows.values()].filter((row) => matches(row, where));

const prisma = {
  backgroundRun: {
    create: async ({ data }: { data: Omit<Row, 'createdAt'> }) => {
      rows.set(data.id, { ...data, createdAt: new Date() });
    },
    deleteMany: async ({ where }: { where: Where }) => {
      const found = select(where);
      for (const row of found) rows.delete(row.id);
      return { count: found.length };
    },
    updateMany: async ({ where, data }: { where: Where; data: Partial<Row> }) => {
      const found = select(where);
      for (const row of found) Object.assign(row, data);
      return { count: found.length };
    },
    findMany: async ({ where, take }: { where: Where; take: number }) =>
      select(where)
        .slice(0, take)
        .map((row) => ({ ...row })),
  },
};

const never = (): Promise<never> => new Promise<never>(() => {});
const MINUTES = 60_000;

describe('a lab run whose process was killed', () => {
  const create = vi.fn();
  const emitError = vi.fn();
  const runs = new BackgroundRunRepository(prismaDouble(prisma));
  let replicas: InterruptedRunManager[] = [];

  const startReplica = (): InterruptedRunManager => {
    const replica = new InterruptedRunManager({ create } as never, { emitError } as never, runs);
    replicas.push(replica);
    replica.onModuleInit();
    return replica;
  };

  /** A run started by a process that then dies: its memory is gone, its row stays. */
  const killedRun = async (threadId: string): Promise<void> => {
    useBackgroundRunJournal(runs);
    void trackBackgroundRun(threadId, never);
    await vi.advanceTimersByTimeAsync(0);
    takeRunningRuns();
  };

  const toldThreads = (): string[] =>
    create.mock.calls.map(([row]) => (row as { threadId: string }).threadId);

  beforeEach(() => {
    vi.useFakeTimers();
    rows.clear();
    replicas = [];
    create.mockReset().mockResolvedValue({ id: 'row' });
    emitError.mockReset();
  });

  afterEach(async () => {
    takeRunningRuns();
    await Promise.all(replicas.map((replica) => replica.onModuleDestroy()));
    useBackgroundRunJournal(undefined);
    vi.useRealTimers();
  });

  it('is reported as interrupted by the process that comes after it', async () => {
    await killedRun('thread-killed');
    startReplica();

    await vi.advanceTimersByTimeAsync(10 * MINUTES);

    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        threadId: 'thread-killed',
        content: RUN_INTERRUPTED_MESSAGE,
        metadata: { error: true, runInterrupted: true },
      }),
    );
    expect(emitError).toHaveBeenCalledWith('thread-killed', RUN_INTERRUPTED_MESSAGE);
    expect(rows.size).toBe(0);
  });

  it('is reported once when four replicas sweep together', async () => {
    await killedRun('thread-killed');
    for (let replica = 0; replica < 4; replica += 1) startReplica();

    await vi.advanceTimersByTimeAsync(10 * MINUTES);

    expect(create).toHaveBeenCalledTimes(1);
  });

  it('is left alone while its process is alive, however long it takes', async () => {
    startReplica();
    void trackBackgroundRun('thread-slow', never);

    await vi.advanceTimersByTimeAsync(60 * MINUTES);

    expect(create).not.toHaveBeenCalled();
    expect(rows.size).toBe(1);
  });

  it('leaves no row when it finishes or fails', async () => {
    startReplica();

    await trackBackgroundRun('thread-ok', async () => {});
    await expect(
      trackBackgroundRun('thread-bad', () => Promise.reject(new Error('x'))),
    ).rejects.toThrow('x');

    expect(rows.size).toBe(0);
  });

  it('is not reported a second time after a clean shutdown reported it', async () => {
    const stopping = startReplica();
    void trackBackgroundRun('thread-redeploy', never);
    await vi.advanceTimersByTimeAsync(0);

    await stopping.onModuleDestroy();
    startReplica();
    await vi.advanceTimersByTimeAsync(10 * MINUTES);

    expect(toldThreads()).toEqual(['thread-redeploy']);
    expect(rows.size).toBe(0);
  });

  it('is tried again when the thread could not be written', async () => {
    await killedRun('thread-killed');
    create.mockRejectedValueOnce(new Error('database restarting'));
    startReplica();

    await vi.advanceTimersByTimeAsync(10 * MINUTES);

    expect(create).toHaveBeenCalledTimes(2);
    expect(rows.size).toBe(0);
  });

  it('is given up on after a day of failed writes', async () => {
    await killedRun('thread-broken');
    create.mockRejectedValue(new Error('cannot write'));
    startReplica();

    await vi.advanceTimersByTimeAsync(BACKGROUND_RUN_GIVE_UP_MS + 10 * MINUTES);

    expect(rows.size).toBe(0);
  });

  it('is reported in bounded batches', async () => {
    for (let index = 0; index <= BACKGROUND_RUN_SWEEP_BATCH; index += 1) {
      await killedRun(`thread-${String(index)}`);
    }
    await vi.advanceTimersByTimeAsync(3 * MINUTES);

    startReplica();
    await vi.advanceTimersByTimeAsync(0);

    expect(create).toHaveBeenCalledTimes(BACKGROUND_RUN_SWEEP_BATCH);
  });
});
