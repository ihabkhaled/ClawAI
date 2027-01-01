import { LiveRunStatus } from '../../../../generated/prisma';
import { DeletionRepository } from '../deletion.repository';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

type Run = { status: LiveRunStatus; coverageLeft: number };

/** An in-memory transaction client that records every model it touches. */
function build(options: {
  sessions: { id: string; runId: string | null }[];
  coverageRuns: string[];
  runs: Record<string, Run>;
  skipped?: number;
}) {
  const touched = new Set<string>();
  const calls: string[] = [];
  const handlers: Record<string, Record<string, unknown>> = {
    liveViewerSession: {
      findMany: vi.fn().mockResolvedValue(options.sessions),
      count: vi.fn().mockResolvedValue(options.skipped ?? 0),
      deleteMany: vi.fn().mockImplementation(async () => {
        calls.push('sessions.deleteMany');
        return { count: options.sessions.length };
      }),
    },
    liveSessionCoverage: {
      findMany: vi.fn().mockResolvedValue(options.coverageRuns.map((runId) => ({ runId }))),
      count: vi
        .fn()
        .mockImplementation(
          async ({ where }: { where: { runId: string } }) =>
            options.runs[where.runId]?.coverageLeft ?? 0,
        ),
    },
    liveProcessingRun: {
      updateMany: vi
        .fn()
        .mockImplementation(
          async ({
            where,
            data,
          }: {
            where: { id: string; status: { notIn: string[] } };
            data: unknown;
          }) => {
            const run = options.runs[where.id];
            if (!run || where.status.notIn.includes(run.status)) return { count: 0 };
            calls.push(`run.claim:${where.id}:${JSON.stringify(data)}`);
            return { count: 1 };
          },
        ),
    },
    liveTranslation: { deleteMany: vi.fn() },
    liveFeedEvent: { deleteMany: vi.fn() },
    liveTranscriptSegment: { deleteMany: vi.fn() },
    liveMemorySnapshot: { deleteMany: vi.fn() },
    liveRunTombstone: { createMany: vi.fn() },
    liveBillingState: { deleteMany: vi.fn() },
    liveOwedCharge: { updateMany: vi.fn() },
  };
  const tx = new Proxy(
    {},
    {
      get: (_target, name: string) => {
        touched.add(name);
        return handlers[name];
      },
    },
  );
  const prisma = { $transaction: vi.fn((fn: (client: unknown) => unknown) => fn(tx)) };
  return { repository: new DeletionRepository(prismaDouble(prisma)), handlers, touched, calls };
}

const scope = { userId: 'u1', includeActive: false, purgeBillingState: false };

describe('DeletionRepository.deleteForScope', () => {
  it('tombstones a finished run no one else has coverage on, and clears its content', async () => {
    const { repository, handlers, calls } = build({
      sessions: [{ id: 's1', runId: 'r1' }],
      coverageRuns: ['r1'],
      runs: { r1: { status: LiveRunStatus.ENDED, coverageLeft: 0 } },
    });
    const result = await repository.deleteForScope(scope);
    expect(result).toEqual({ sessionsDeleted: 1, skippedActive: 0, tombstonedRunIds: ['r1'] });
    expect(calls).toContain('run.claim:r1:{"status":"DELETED","activeKey":null}');
    for (const model of [
      'liveTranslation',
      'liveFeedEvent',
      'liveTranscriptSegment',
      'liveMemorySnapshot',
    ]) {
      expect(handlers[model]?.['deleteMany']).toHaveBeenCalledWith({ where: { runId: 'r1' } });
    }
    expect(handlers['liveRunTombstone']?.['createMany']).toHaveBeenCalledWith({
      data: [{ runId: 'r1' }],
      skipDuplicates: true,
    });
    // sessions go before the run content is judged
    expect(calls[0]).toBe('sessions.deleteMany');
  });

  it('keeps a shared run while another viewer still has coverage on it', async () => {
    const { repository, handlers } = build({
      sessions: [{ id: 's1', runId: 'r1' }],
      coverageRuns: ['r1'],
      runs: { r1: { status: LiveRunStatus.ENDED, coverageLeft: 2 } },
    });
    const result = await repository.deleteForScope(scope);
    expect(result.tombstonedRunIds).toEqual([]);
    expect(handlers['liveFeedEvent']?.['deleteMany']).not.toHaveBeenCalled();
    expect(handlers['liveRunTombstone']?.['createMany']).not.toHaveBeenCalled();
  });

  it.each([
    LiveRunStatus.ACTIVE,
    LiveRunStatus.DELAYED,
    LiveRunStatus.PENDING,
    LiveRunStatus.STOPPING,
  ])('leaves a %s run untouched', async (status) => {
    const { repository, handlers } = build({
      sessions: [{ id: 's1', runId: 'r1' }],
      coverageRuns: [],
      runs: { r1: { status, coverageLeft: 0 } },
    });
    const result = await repository.deleteForScope(scope);
    expect(result.tombstonedRunIds).toEqual([]);
    expect(handlers['liveFeedEvent']?.['deleteMany']).not.toHaveBeenCalled();
  });

  it('does not tombstone a run twice', async () => {
    const { repository } = build({
      sessions: [{ id: 's1', runId: 'r1' }],
      coverageRuns: [],
      runs: { r1: { status: LiveRunStatus.DELETED, coverageLeft: 0 } },
    });
    expect((await repository.deleteForScope(scope)).tombstonedRunIds).toEqual([]);
  });

  it('never touches the financial tables', async () => {
    const { repository, touched } = build({
      sessions: [{ id: 's1', runId: 'r1' }],
      coverageRuns: ['r1'],
      runs: { r1: { status: LiveRunStatus.STOPPED, coverageLeft: 0 } },
    });
    await repository.deleteForScope({ ...scope, includeActive: true, purgeBillingState: true });
    expect(touched.has('liveUsageCharge')).toBe(false);
    expect(touched.has('liveUsageMonth')).toBe(false);
    expect(touched.has('liveProviderCost')).toBe(false);
    expect(touched.has('liveBillingState')).toBe(true);
  });

  it('closes what a deleted account still owed, and keeps it when only history is deleted', async () => {
    const options = { sessions: [], coverageRuns: [], runs: {} };
    const history = build(options);
    await history.repository.deleteForScope(scope);
    expect(history.touched.has('liveOwedCharge')).toBe(false);

    const account = build(options);
    await account.repository.deleteForScope({ ...scope, purgeBillingState: true });
    expect(account.handlers['liveOwedCharge']?.['updateMany']).toHaveBeenCalledWith({
      where: { userId: 'u1', settledAt: null },
      data: { settledAt: expect.any(Date), outcome: 'WAIVED' },
    });
  });

  it('reports the sessions it skipped because a viewer is still attached', async () => {
    const { repository } = build({ sessions: [], coverageRuns: [], runs: {}, skipped: 2 });
    expect(await repository.deleteForScope(scope)).toEqual({
      sessionsDeleted: 0,
      skippedActive: 2,
      tombstonedRunIds: [],
    });
  });

  it('looks up one owned session', async () => {
    const prisma = {
      liveViewerSession: { findFirst: vi.fn().mockResolvedValue({ id: 's1', state: 'DETACHED' }) },
    };
    const repository = new DeletionRepository(prismaDouble(prisma));
    await expect(repository.findOwnedSession('u1', 's1')).resolves.toEqual({
      id: 's1',
      state: 'DETACHED',
    });
    expect(prisma.liveViewerSession.findFirst).toHaveBeenCalledWith({
      where: { id: 's1', userId: 'u1' },
      select: { id: true, state: true },
    });
  });
});

describe('DeletionRepository.anonymiseAccountRecords', () => {
  const buildRepo = () => {
    const tx = {
      liveUsageMonth: { deleteMany: vi.fn() },
      liveBillingState: { deleteMany: vi.fn() },
      liveUsageCharge: { updateMany: vi.fn() },
      liveOwedCharge: { updateMany: vi.fn() },
      livePolicyVersion: { updateMany: vi.fn() },
      tunableSetting: { updateMany: vi.fn() },
      tunableSettingHistory: { updateMany: vi.fn() },
    };
    const prisma = { $transaction: vi.fn((fn: (client: unknown) => unknown) => fn(tx)) };
    return { repository: new DeletionRepository(prismaDouble(prisma)), tx };
  };

  it('deletes the counters and keeps the ledgers under a placeholder, scoped to that user only', async () => {
    const { repository, tx } = buildRepo();
    await repository.anonymiseAccountRecords('u1', 'deleted:abc');
    expect(tx.liveUsageMonth.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u1' } });
    expect(tx.liveBillingState.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u1' } });
    expect(tx.liveUsageCharge.updateMany).toHaveBeenCalledWith({
      where: { userId: 'u1' },
      data: { userId: 'deleted:abc', sessionId: null },
    });
    expect(tx.liveOwedCharge.updateMany).toHaveBeenCalledWith({
      where: { userId: 'u1' },
      data: { userId: 'deleted:abc', sessionId: null },
    });
    expect(tx.livePolicyVersion.updateMany).toHaveBeenCalledWith({
      where: { createdBy: 'u1' },
      data: { createdBy: null },
    });
  });

  it('takes a deleted admin off the settings and their history, and keeps the change', async () => {
    const { repository, tx } = buildRepo();
    await repository.anonymiseAccountRecords('u1', 'deleted:abc');
    expect(tx.tunableSetting.updateMany).toHaveBeenCalledWith({
      where: { updatedByUserId: 'u1' },
      data: { updatedByUserId: null },
    });
    expect(tx.tunableSettingHistory.updateMany).toHaveBeenCalledWith({
      where: { actorUserId: 'u1' },
      data: { actorUserId: null },
    });
  });

  it('never deletes a ledger row, and lets a database failure propagate', async () => {
    const { repository, tx } = buildRepo();
    tx.liveOwedCharge.updateMany.mockRejectedValue(new Error('db down'));
    await expect(repository.anonymiseAccountRecords('u1', 'deleted:abc')).rejects.toThrow(
      'db down',
    );
    expect('deleteMany' in tx.liveUsageCharge).toBe(false);
    expect('deleteMany' in tx.liveOwedCharge).toBe(false);
  });
});

describe('DeletionRepository.deleteOwnStreams', () => {
  const buildRepo = (streams: { id: string; runs: { id: string }[] }[]) => {
    const tx = {
      liveStream: {
        findMany: vi.fn().mockResolvedValue(streams),
        deleteMany: vi.fn().mockResolvedValue({ count: streams.length }),
      },
      liveTranslation: { deleteMany: vi.fn() },
      liveRunTombstone: { createMany: vi.fn() },
    };
    const prisma = { $transaction: vi.fn((fn: (client: unknown) => unknown) => fn(tx)) };
    return { repository: new DeletionRepository(prismaDouble(prisma)), tx };
  };

  it('asks only for this user private and summary streams that no viewer or worker holds', async () => {
    const { repository, tx } = buildRepo([{ id: 'st1', runs: [{ id: 'r1' }, { id: 'r2' }] }]);
    await expect(repository.deleteOwnStreams('u1', 100)).resolves.toBe(1);
    const call = tx.liveStream.findMany.mock.calls[0]?.[0] as {
      where: {
        accessScope: { in: string[] };
        sessions: unknown;
        runs: { none: { status: { in: string[] } } };
      };
      take: number;
    };
    expect(call.where.accessScope.in).toEqual(['PRIVATE:u1', 'SUMMARY:u1']);
    expect(call.where.sessions).toEqual({ none: {} });
    expect(call.where.runs.none.status.in).toEqual(['PENDING', 'ACTIVE', 'DELAYED', 'STOPPING']);
    expect(call.take).toBe(100);
    expect(tx.liveTranslation.deleteMany).toHaveBeenCalledWith({
      where: { runId: { in: ['r1', 'r2'] } },
    });
    expect(tx.liveStream.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ['st1'] } } });
  });

  it('writes the run tombstones before the rows go, so a late worker cannot recreate anything', async () => {
    const { repository, tx } = buildRepo([{ id: 'st1', runs: [{ id: 'r1' }] }]);
    await repository.deleteOwnStreams('u1', 10);
    expect(tx.liveRunTombstone.createMany).toHaveBeenCalledWith({
      data: [{ runId: 'r1' }],
      skipDuplicates: true,
    });
    expect(tx.liveRunTombstone.createMany.mock.invocationCallOrder[0]).toBeLessThan(
      tx.liveStream.deleteMany.mock.invocationCallOrder[0]!,
    );
  });

  it('does nothing when none is left, so a repeated event is a no-op', async () => {
    const { repository, tx } = buildRepo([]);
    await expect(repository.deleteOwnStreams('u1', 100)).resolves.toBe(0);
    expect(tx.liveStream.deleteMany).not.toHaveBeenCalled();
    expect(tx.liveTranslation.deleteMany).not.toHaveBeenCalled();
  });
});
