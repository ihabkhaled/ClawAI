import { vi } from 'vitest';

import {
  VideoProjectKind,
  VideoProjectStatus,
  VideoProjectStep,
  VideoShotStatus,
} from '../../../../generated/prisma';
import { VIDEO_PROJECT_LEASABLE_STATUSES } from '../../constants/video-project.constants';
import { VideoProjectRepository } from '../video-project.repository';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

const NOW = new Date('2026-12-24T12:00:00.000Z');

function build() {
  // A lookup that names the id is a unique one to the double and a find-first without it: one mock.
  const findOne = vi.fn();
  const videoProject = {
    findUnique: findOne,
    findFirst: findOne,
    findMany: vi.fn().mockResolvedValue([]),
    count: vi.fn().mockResolvedValue(0),
    create: vi.fn(),
    update: vi.fn().mockResolvedValue({ id: 'p1' }),
    updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    deleteMany: vi.fn(async (args: { where: { id: { in: string[] } } }) => ({
      count: args.where.id.in.length,
    })),
  };
  const videoShot = {
    updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    findMany: vi.fn().mockResolvedValue([]),
  };
  const prisma = {
    videoProject,
    videoShot,
    $transaction: vi.fn(async (fn: (tx: unknown) => unknown) =>
      fn({ videoProject, videoShot, $queryRaw: vi.fn() }),
    ),
  };
  return { repository: new VideoProjectRepository(prismaDouble(prisma)), videoProject, videoShot };
}

describe('lease', () => {
  it('claims only when free, expired or already mine, and only for a leasable project', async () => {
    const { repository, videoProject } = build();
    await expect(repository.claimLease('p1', 'w1', NOW, 60)).resolves.toBe(true);
    const first = videoProject.updateMany.mock.calls[0]?.[0];
    expect(first.where).toEqual({
      id: 'p1',
      status: { in: [...VIDEO_PROJECT_LEASABLE_STATUSES] },
      OR: [{ leaseOwner: null }, { leaseExpiresAt: { lte: NOW } }, { leaseOwner: 'w1' }],
    });
    expect(first.data.leaseExpiresAt).toEqual(new Date(NOW.getTime() + 60_000));
    expect(first.data.status).toBe(VideoProjectStatus.RUNNING);
  });

  it('reports a lost race without writing the start time', async () => {
    const { repository, videoProject } = build();
    videoProject.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(repository.claimLease('p1', 'w2', NOW, 60)).resolves.toBe(false);
    expect(videoProject.updateMany).toHaveBeenCalledTimes(1);
  });

  it('renews only a live lease of the same owner', async () => {
    const { repository, videoProject } = build();
    await repository.renewLease('p1', 'w1', NOW, 60);
    expect(videoProject.updateMany.mock.calls[0]?.[0].where).toEqual({
      id: 'p1',
      leaseOwner: 'w1',
      leaseExpiresAt: { gt: NOW },
    });
  });

  it('saves a step only for the live holder and only forward from the step it was on', async () => {
    const { repository, videoProject } = build();
    await repository.advanceStep('p1', 'w1', NOW, VideoProjectStep.SHOTS, VideoProjectStep.VOICE);
    expect(videoProject.updateMany.mock.calls[0]?.[0]).toEqual({
      where: {
        id: 'p1',
        leaseOwner: 'w1',
        leaseExpiresAt: { gt: NOW },
        step: VideoProjectStep.SHOTS,
      },
      data: { step: VideoProjectStep.VOICE },
    });
  });

  it('finishes only a running project of the owner and frees the lease', async () => {
    const { repository, videoProject } = build();
    await repository.finish('p1', 'w1', NOW, { status: 'COMPLETED', outputFileId: 'f' });
    const call = videoProject.updateMany.mock.calls[0]?.[0];
    expect(call.where).toEqual({ id: 'p1', leaseOwner: 'w1', status: VideoProjectStatus.RUNNING });
    expect(call.data.leaseOwner).toBeNull();
    expect(call.data.completedAt).toBe(NOW);
  });
});

describe('start and stop', () => {
  const limits = { perUserAtOnce: 1, freePerMonth: 1, freeSince: new Date(0) };
  const draft = {
    id: 'p1',
    userId: 'u1',
    status: VideoProjectStatus.DRAFT,
    quoteExpiresAt: { gt: NOW },
  };

  it('starts a draft only while its quote is valid', async () => {
    const { repository, videoProject } = build();
    videoProject.findFirst.mockResolvedValue({ payer: 'CREDIT' });
    await expect(repository.confirmStart('p1', 'u1', NOW, limits)).resolves.toBe('started');
    expect(videoProject.updateMany.mock.calls[0]?.[0].where).toEqual(draft);
  });

  it.each([
    ['unchanged', null, 0],
    ['busy', { payer: 'CREDIT' }, 1],
    ['freeUsed', { payer: 'PLAN_FREE_COUNT' }, 0],
  ])('answers %s and writes nothing', async (outcome, found, active) => {
    const { repository, videoProject } = build();
    videoProject.findFirst.mockResolvedValue(found);
    videoProject.count.mockResolvedValueOnce(active).mockResolvedValueOnce(1);
    await expect(repository.confirmStart('p1', 'u1', NOW, limits)).resolves.toBe(outcome);
    expect(videoProject.updateMany).not.toHaveBeenCalled();
  });

  it('stops a draft at once', async () => {
    const { repository, videoProject } = build();
    await expect(repository.requestStop('p1', 'u1', NOW)).resolves.toBe(true);
    expect(videoProject.updateMany).toHaveBeenCalledTimes(1);
    expect(videoProject.updateMany.mock.calls[0]?.[0].data.status).toBe(VideoProjectStatus.STOPPED);
  });

  it('asks a running project to stop, and a second ask still answers true', async () => {
    const { repository, videoProject } = build();
    videoProject.updateMany.mockResolvedValueOnce({ count: 0 }).mockResolvedValueOnce({ count: 0 });
    videoProject.findFirst.mockResolvedValueOnce({ id: 'p1' });
    await expect(repository.requestStop('p1', 'u1', NOW)).resolves.toBe(true);
  });

  it('answers false for another user or a finished project', async () => {
    const { repository, videoProject } = build();
    videoProject.updateMany.mockResolvedValue({ count: 0 });
    videoProject.findFirst.mockResolvedValue(null);
    await expect(repository.requestStop('p1', 'stranger', NOW)).resolves.toBe(false);
  });

  it('reads a stranger project as missing', async () => {
    const { repository, videoProject } = build();
    videoProject.findFirst.mockResolvedValue(null);
    await expect(repository.findByIdForUser('p1', 'stranger')).resolves.toBeNull();
    expect(videoProject.findFirst.mock.calls[0]?.[0].where).toEqual({
      id: 'p1',
      userId: 'stranger',
    });
  });
});

describe('create', () => {
  const data = {
    userId: 'u1',
    idempotencyKey: 'k1',
    kind: VideoProjectKind.DRAWN,
    spec: { version: 1 },
    shape: '16:9',
    height: 720,
    fps: 30,
    targetSeconds: 15,
    quotedMicroUsd: 0,
    quoteExpiresAt: NOW,
    shots: [],
  };

  it('returns the first project when the same key comes twice', async () => {
    const { repository, videoProject } = build();
    videoProject.findUnique.mockResolvedValue({ id: 'first' });
    await expect(repository.create(data)).resolves.toEqual({ id: 'first' });
    expect(videoProject.create).not.toHaveBeenCalled();
  });

  it('returns the winner when two creates race on the same key', async () => {
    const { repository, videoProject } = build();
    videoProject.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'winner' });
    videoProject.create.mockRejectedValue(new Error('unique'));
    await expect(repository.create(data)).resolves.toEqual({ id: 'winner' });
  });

  it('throws when the create fails and no row won', async () => {
    const { repository, videoProject } = build();
    videoProject.findUnique.mockResolvedValue(null);
    videoProject.create.mockRejectedValue(new Error('db down'));
    await expect(repository.create(data)).rejects.toThrow('db down');
  });
});

describe('shot steps', () => {
  it('moves a shot only from the states the rules allow', async () => {
    const { repository, videoShot } = build();
    await repository.markStored('s1', {
      outputFileId: 'f',
      outputBytes: 10,
      outputMs: 5000,
      keepUntil: NOW,
      vendorCostMicroUsd: 300,
    });
    expect(videoShot.updateMany.mock.calls[0]?.[0].where).toEqual({
      id: 's1',
      status: { in: [VideoShotStatus.RUNNING] },
    });
    await repository.takeHold('s1', 'r1', NOW, 100);
    expect(videoShot.updateMany.mock.calls[1]?.[0].where.status).toEqual({
      in: [VideoShotStatus.PENDING],
    });
  });

  it('writes vendorCalledAt with the move to RUNNING', async () => {
    const { repository, videoShot } = build();
    await repository.markRunning('s1', NOW);
    const data = videoShot.updateMany.mock.calls[0]?.[0].data;
    expect(data.vendorCalledAt).toBe(NOW);
    expect(data.status).toBe(VideoShotStatus.RUNNING);
  });

  it('remakes below the cap only', async () => {
    const { repository, videoShot } = build();
    await repository.remake('s1', 1);
    expect(videoShot.updateMany.mock.calls[0]?.[0].where).toEqual({
      id: 's1',
      status: VideoShotStatus.FAILED,
      remakes: { lt: 1 },
    });
  });

  it('books a settle once: the same step twice adds nothing the second time', async () => {
    const { repository, videoProject, videoShot } = build();
    videoShot.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    await expect(repository.settleShot('s1', 'p1', 400, 300)).resolves.toBe(true);
    await expect(repository.settleShot('s1', 'p1', 400, 300)).resolves.toBe(false);
    expect(videoProject.update).toHaveBeenCalledTimes(1);
    expect(videoProject.update.mock.calls[0]?.[0].data).toEqual({
      chargedMicroUsd: { increment: 400 },
    });
    expect(videoShot.updateMany.mock.calls[0]?.[0].where).toEqual({
      id: 's1',
      projectId: 'p1',
      status: VideoShotStatus.STORED,
    });
  });

  it('books a refund once', async () => {
    const { repository, videoProject } = build();
    await repository.recordRefund('p1', 800, 'NO_VIDEO');
    expect(videoProject.updateMany.mock.calls[0]?.[0].where).toEqual({
      id: 'p1',
      refundReason: null,
    });
  });
});

describe('user data', () => {
  it('deletes every project of the user in batches, scoped by the user id', async () => {
    const { repository, videoProject } = build();
    videoProject.findMany.mockResolvedValueOnce([{ id: 'a' }, { id: 'b' }]);
    const outcome = await repository.deleteAllForUser('u1');
    expect(outcome).toEqual({ removed: 2, exhausted: false });
    expect(videoProject.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'u1', id: { in: ['a', 'b'] } },
    });
  });

  it('exports a page for one user and gives the cursor for the next page', async () => {
    const { repository, videoProject } = build();
    videoProject.findMany.mockResolvedValue([
      {
        id: 'p1',
        status: VideoProjectStatus.COMPLETED,
        step: VideoProjectStep.DELIVER,
        kind: VideoProjectKind.DRAWN,
        spec: {},
        shape: '16:9',
        height: 720,
        fps: 30,
        targetSeconds: 15,
        language: null,
        quotedMicroUsd: 0,
        chargedMicroUsd: 0,
        refundedMicroUsd: 0,
        outputFileId: null,
        outputMs: null,
        createdAt: NOW,
        completedAt: null,
        shots: [],
      },
    ]);
    const page = await repository.exportPageForUser('u1', 1, NOW);
    expect(page.nextAfterId).toBe('p1');
    expect(page.data.projects).toHaveLength(1);
    expect(videoProject.findMany.mock.calls[0]?.[0].where).toEqual({ userId: 'u1' });
  });

  it('finds expired kept shots and forgets their files after the purge', async () => {
    const { repository, videoShot } = build();
    await repository.findKeptShotsExpired(NOW, 10);
    expect(videoShot.findMany.mock.calls[0]?.[0].where.keepUntil).toEqual({ lte: NOW });
    await repository.forgetPurgedShots(['s1']);
    expect(videoShot.updateMany.mock.calls[0]?.[0].data).toEqual({
      outputFileId: null,
      keepUntil: null,
    });
  });
});
