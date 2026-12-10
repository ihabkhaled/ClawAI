// Owner decision 2026-12-10: waiting is free, billing starts when the work starts. The bug: a run
// counted as billable from the moment a worker claimed it, while it was still downloading, waiting
// for the safety scan, or (after a restart) waiting for any worker at all, because the lease renewal
// stamped `lastCommitAt` every 2 s. The real heartbeat and presence managers run here; only Redis
// and the session rows are faked.

import { LiveHeartbeatState } from '../../../../common/enums/live-heartbeat-state.enum';
import { LiveSettleOutcome } from '../../../../common/enums/live-settle-outcome.enum';
import { LiveRunStatus, LiveSessionState } from '../../../../generated/prisma';
import { LiveHeartbeatManager } from '../live-heartbeat.manager';
import { LivePresenceManager } from '../live-presence.manager';

const NOW = new Date('2026-12-10T12:00:00.000Z').getTime();
const ago = (ms: number): Date => new Date(NOW - ms);
const ahead = (ms: number): Date => new Date(NOW + ms);

function fakeRedis() {
  const values = new Map<string, string>();
  return {
    zadd: vi.fn().mockResolvedValue(1),
    expire: vi.fn().mockResolvedValue(1),
    get: vi.fn(async (key: string) => values.get(key) ?? null),
    eval: vi.fn(async (_script: string, _keys: number, key: string, _old: string, next: string) => {
      values.set(key, next);
      return 1;
    }),
  };
}

async function accruedFor(run: Record<string, unknown>): Promise<number> {
  const session = {
    id: 'sess1',
    userId: 'user1',
    runId: 'run1',
    state: LiveSessionState.ACTIVE,
    summary: false,
    accruedMediaSeconds: 0,
    lastHeartbeatAt: ago(10_000),
    pendingSeconds: 0,
  };
  const sessions = {
    findRun: vi.fn().mockResolvedValue({
      failureCode: null,
      startedAt: ago(120_000),
      processedMediaSeconds: 0,
      ...run,
    }),
    recordHeartbeat: vi.fn().mockResolvedValue(true),
    touch: vi.fn(),
    findById: vi.fn().mockResolvedValue(session),
  };
  const billing = {
    settleBlock: vi.fn().mockResolvedValue({ outcome: LiveSettleOutcome.FREE }),
    expireGraceIfDue: vi.fn(),
  };
  const manager = new LiveHeartbeatManager(
    sessions as never,
    new LivePresenceManager(fakeRedis() as never),
    { record: vi.fn() } as never,
    billing as never,
    { usage: vi.fn().mockResolvedValue({}) } as never,
  );
  await manager.beat(session as never, {
    state: LiveHeartbeatState.PLAYING,
    playbackAt: 1000,
    atLiveEdge: true,
  });
  const write = sessions.recordHeartbeat.mock.calls[0]?.[1] as { pendingIncrement: number };
  return write.pendingIncrement;
}

describe('waiting in the Live queue is free', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('bills nothing while the run is queued for a worker (PENDING)', async () => {
    await expect(
      accruedFor({
        status: LiveRunStatus.PENDING,
        lastCommitAt: null,
        lastWorkAt: null,
        workingSince: null,
        leaseExpiresAt: null,
      }),
    ).resolves.toBe(0);
  });

  it('bills nothing after a worker claimed the run but before its first result (download, scan)', async () => {
    for (const status of [LiveRunStatus.ACTIVE, LiveRunStatus.DELAYED]) {
      await expect(
        accruedFor({
          status,
          lastCommitAt: ago(1000),
          lastWorkAt: null,
          workingSince: null,
          leaseExpiresAt: ahead(14_000),
        }),
      ).resolves.toBe(0);
    }
  });

  it('bills nothing while a started run waits for a new worker after a restart', async () => {
    await expect(
      accruedFor({
        status: LiveRunStatus.ACTIVE,
        lastCommitAt: ago(60_000),
        lastWorkAt: ago(60_000),
        workingSince: ago(600_000),
        leaseExpiresAt: ago(45_000),
      }),
    ).resolves.toBe(0);
  });

  it('bills nothing while the worker is alive but has produced nothing for over 20 s', async () => {
    await expect(
      accruedFor({
        status: LiveRunStatus.DELAYED,
        lastCommitAt: ago(1000),
        lastWorkAt: ago(21_000),
        workingSince: ago(600_000),
        leaseExpiresAt: ahead(14_000),
      }),
    ).resolves.toBe(0);
  });

  it('bills only from the moment the work started, not the wait before it', async () => {
    await expect(
      accruedFor({
        status: LiveRunStatus.ACTIVE,
        lastCommitAt: ago(1000),
        lastWorkAt: ago(1000),
        workingSince: ago(4000),
        leaseExpiresAt: ahead(14_000),
      }),
    ).resolves.toBe(4);
  });

  it('bills the whole interval of a run that has been working all along', async () => {
    await expect(
      accruedFor({
        status: LiveRunStatus.ACTIVE,
        lastCommitAt: ago(1000),
        lastWorkAt: ago(2000),
        workingSince: ago(600_000),
        leaseExpiresAt: ahead(14_000),
      }),
    ).resolves.toBe(10);
  });
});
