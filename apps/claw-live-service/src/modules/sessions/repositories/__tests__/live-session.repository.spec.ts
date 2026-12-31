import { LiveSessionState } from '../../../../generated/prisma';
import { LiveCoverageRepository } from '../live-coverage.repository';
import { LiveSessionRepository } from '../live-session.repository';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

function prisma() {
  return {
    liveViewerSession: {
      create: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    liveProcessingRun: { findUnique: vi.fn() },
    liveSessionCoverage: {
      findFirst: vi.fn(),
      update: vi.fn().mockResolvedValue({ id: 'c1' }),
      create: vi.fn(),
    },
  };
}

describe('LiveSessionRepository', () => {
  it.each([
    [2, null],
    [1, { id: 's9' }],
  ])(
    'with %i open of 2 allowed, counts under the user’s lock before it writes',
    async (count, expected) => {
      const order: string[] = [];
      const tx = {
        $executeRaw: vi.fn(async () => order.push('lock')),
        liveViewerSession: {
          count: vi.fn(async () => {
            order.push('count');
            return count;
          }),
          create: vi.fn(async () => {
            order.push('create');
            return { id: 's9' };
          }),
        },
      };
      const db = { $transaction: vi.fn((work: (client: unknown) => unknown) => work(tx)) };
      await expect(
        new LiveSessionRepository(prismaDouble(db)).createWithinLimit({ userId: 'u1' } as never, 2),
      ).resolves.toEqual(expected);
      expect(order).toEqual(expected === null ? ['lock', 'count'] : ['lock', 'count', 'create']);
      expect(JSON.stringify(tx.$executeRaw.mock.calls)).toContain('live:sessions:user:u1');
      expect(tx.liveViewerSession.count).toHaveBeenCalledWith({
        where: { userId: 'u1', state: { in: expect.arrayContaining([LiveSessionState.ACTIVE]) } },
      });
    },
  );

  it('scopes owned reads by user', async () => {
    const db = prisma();
    await new LiveSessionRepository(prismaDouble(db)).findOwned('s1', 'u1');
    expect(db.liveViewerSession.findUnique).toHaveBeenCalledWith({
      where: { id: 's1', userId: 'u1' },
    });
  });

  it('fences the heartbeat write on the expected state and increments pending atomically', async () => {
    const db = prisma();
    const at = new Date();
    const applied = await new LiveSessionRepository(prismaDouble(db)).recordHeartbeat('s1', {
      expectedState: LiveSessionState.ACTIVE,
      state: LiveSessionState.ACTIVE,
      lastHeartbeatAt: at,
      lastPlaybackAt: 5n,
      pendingIncrement: 10,
    });
    expect(applied).toBe(true);
    expect(db.liveViewerSession.updateMany).toHaveBeenCalledWith({
      where: { id: 's1', state: LiveSessionState.ACTIVE },
      data: {
        state: LiveSessionState.ACTIVE,
        lastHeartbeatAt: at,
        lastPlaybackAt: 5n,
        pendingSeconds: { increment: 10 },
      },
    });
  });

  it('detaches once and finds stale open sessions with a run', async () => {
    const db = prisma();
    const repository = new LiveSessionRepository(prismaDouble(db));
    await expect(repository.markDetached('s1', new Date())).resolves.toBe(true);
    const before = new Date();
    await repository.findStale(before, 100);
    expect(db.liveViewerSession.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          runId: { not: null },
          OR: [
            { lastHeartbeatAt: { lt: before } },
            { lastHeartbeatAt: null, startedAt: { lt: before } },
          ],
        }),
        take: 100,
      }),
    );
  });

  it('counts only open sessions toward the concurrency limit', async () => {
    const db = prisma();
    await new LiveSessionRepository(prismaDouble(db)).countOpen('u1');
    const where = db.liveViewerSession.count.mock.calls[0]?.[0].where;
    expect(where.state.in).not.toContain(LiveSessionState.DETACHED);
    expect(where.state.in).not.toContain(LiveSessionState.UNSUPPORTED);
  });
});

describe('LiveCoverageRepository', () => {
  it('reads the latest interval of the session on the run and writes intervals', async () => {
    const db = prisma();
    const repository = new LiveCoverageRepository(prismaDouble(db));
    await repository.latest('s1', 'r1');
    expect(db.liveSessionCoverage.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { sessionId: 's1', runId: 'r1' } }),
    );
    await repository.open('s1', 'r1', 9n);
    expect(db.liveSessionCoverage.create).toHaveBeenCalledWith({
      data: { sessionId: 's1', runId: 'r1', fromAt: 9n, toAt: 9n },
    });
    await repository.extend('c1', 12n);
    await repository.markGap('c1');
    expect(db.liveSessionCoverage.update).toHaveBeenLastCalledWith({
      where: { id: 'c1' },
      data: { endsInGap: true },
    });
  });
});
