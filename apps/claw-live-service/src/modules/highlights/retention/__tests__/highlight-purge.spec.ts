import { describe, expect, it, vi } from 'vitest';

import { HighlightLeaseLostError } from '../../contracts/errors/highlight-lease-lost.error';
import { FakeHighlightPrisma } from '../../jobs/__tests__/fixtures/highlight-fake-prisma.fixture';
import { HighlightPurgeRepository } from '../repositories/highlight-purge.repository';
import { HighlightJobPurgeService } from '../services/highlight-job-purge.service';
import { HighlightUserPurgeService } from '../services/highlight-user-purge.service';

function build() {
  const prisma = new FakeHighlightPrisma();
  const steps: string[] = [];
  const publications = {
    cancelForJob: vi.fn(async () => {
      steps.push('cancel uploads');
    }),
    purgeUser: vi.fn(async () => {
      steps.push('revoke');
    }),
  };
  const store = {
    delete: vi.fn(async (path: string) => {
      steps.push(`clip file ${path}`);
    }),
  };
  const workspace = {
    removeJobFiles: vi.fn(async () => {
      steps.push('job files');
    }),
  };
  const events = {
    discard: vi.fn(async () => {
      steps.push('replay');
    }),
  };
  const repository = new HighlightPurgeRepository(prisma as never);
  const purge = new HighlightJobPurgeService(
    repository,
    publications as never,
    store as never,
    workspace as never,
    events as never,
  );
  const users = new HighlightUserPurgeService(repository, purge, publications as never);
  const remove = prisma.highlightJob.delete;
  prisma.highlightJob.delete = async (args) => {
    steps.push('delete rows');
    return remove(args);
  };
  const seed = (id: string, userId: string, status: string): void => {
    prisma.highlightJob.add({ id, userId, status, generation: 4 });
    prisma.highlightAsset.add({
      jobId: id,
      kind: 'CLIP_VIDEO',
      relativePath: `clips/${id}/a.mp4`,
    });
    prisma.highlightAsset.add({ jobId: id, kind: 'SOURCE', relativePath: `work/${id}/s.mp4` });
    prisma.highlightRightsAttestation.add({ userId, jobId: id });
  };
  const ids = (): unknown[] => prisma.highlightJob.rows.map((row) => row['id']);
  return { prisma, publications, store, workspace, events, purge, users, steps, seed, ids };
}

const lease = (jobId: string, generation = 4) => ({ jobId, generation, owner: 'worker' });

describe('HighlightJobPurgeService.purgeJob', () => {
  it('cancels uploads, writes the tombstone and rows, then removes files and replay', async () => {
    const world = build();
    world.seed('job1', 'alice', 'DELETING');
    await world.purge.purgeJob(lease('job1'));
    expect(world.steps).toEqual([
      'cancel uploads',
      'delete rows',
      'clip file clips/job1/a.mp4',
      'job files',
      'replay',
    ]);
    expect(world.ids()).toEqual([]);
    expect(world.prisma.highlightTombstone.rows).toEqual([
      expect.objectContaining({ jobId: 'job1', userId: 'alice', jobCreatedAt: expect.any(Date) }),
    ]);
    // The immutable rows stay.
    expect(world.prisma.highlightRightsAttestation.rows).toHaveLength(1);
    // Idempotent: a job already gone is done.
    await expect(world.purge.purgeJob(lease('job1'))).resolves.toBeUndefined();
  });

  it.each(['HIGHLIGHT_MODEL_QUORUM', null])(
    'keeps the failure code %s in the tombstone, for the monthly limit',
    async (failureCode) => {
      const world = build();
      world.seed('job1', 'alice', 'DELETING');
      world.prisma.highlightJob.rows[0]!['failureCode'] = failureCode;

      await world.purge.purgeJob(lease('job1'));

      expect(world.prisma.highlightTombstone.rows).toEqual([
        expect.objectContaining({ jobId: 'job1', failureCode }),
      ]);
    },
  );

  it.each([
    ['another generation', 'DELETING', 3],
    ['a job that is not being deleted', 'RUNNING', 4],
  ])('removes nothing for %s', async (_name, status, generation) => {
    const world = build();
    world.seed('job1', 'alice', status);
    await expect(world.purge.purgeJob(lease('job1', generation))).rejects.toThrow(
      HighlightLeaseLostError,
    );
    expect(world.ids()).toEqual(['job1']);
    expect(world.prisma.highlightTombstone.rows).toEqual([]);
    expect(world.store.delete).not.toHaveBeenCalled();
    expect(world.publications.cancelForJob).not.toHaveBeenCalled();
  });

  it('still deletes the rows when uploads, files and replay all fail', async () => {
    const world = build();
    world.seed('job1', 'alice', 'DELETING');
    world.publications.cancelForJob.mockRejectedValue(new Error('x'));
    world.store.delete.mockRejectedValue(new Error('x'));
    world.workspace.removeJobFiles.mockRejectedValue(new Error('x'));
    world.events.discard.mockRejectedValue(new Error('x'));
    await world.purge.purgeJob(lease('job1'));
    expect(world.ids()).toEqual([]);
  });

  it('works with no other package present', async () => {
    const prisma = new FakeHighlightPrisma();
    prisma.highlightJob.add({ id: 'job1', userId: 'alice', status: 'DELETING', generation: 4 });
    const purge = new HighlightJobPurgeService(new HighlightPurgeRepository(prisma as never));
    await purge.purgeJob(lease('job1'));
    expect(prisma.highlightJob.rows).toEqual([]);
  });
});

describe('HighlightUserPurgeService', () => {
  function accountWorld() {
    const world = build();
    world.seed('a1', 'alice', 'RUNNING');
    world.seed('a2', 'alice', 'COMPLETED');
    world.seed('b1', 'bob', 'COMPLETED');
    for (const userId of ['alice', 'bob']) {
      world.prisma.highlightYoutubeAccount.add({ userId });
      world.prisma.highlightOauthState.add({ userId });
      world.prisma.highlightYoutubeUserQuotaDay.add({ userId, day: '2026-11-29' });
    }
    const owners = (): unknown[] =>
      [
        ...world.prisma.highlightYoutubeAccount.rows,
        ...world.prisma.highlightOauthState.rows,
        ...world.prisma.highlightYoutubeUserQuotaDay.rows,
      ].map((row) => row['userId']);
    return { ...world, owners };
  }

  it('erases every job of that account only, in any status, and its YouTube rows', async () => {
    const world = accountWorld();
    await world.users.purgeUser('alice');
    expect(world.ids()).toEqual(['b1']);
    expect(world.owners()).toEqual(['bob', 'bob', 'bob']);
    expect(world.publications.purgeUser).toHaveBeenCalledWith('alice');
    expect(world.prisma.highlightTombstone.rows).toHaveLength(2);
    // A redelivered event finds nothing left.
    await expect(world.users.purgeUser('alice')).resolves.toBeUndefined();
    expect(world.ids()).toEqual(['b1']);
  });

  it('keeps the grant rows and fails the event when the revoke fails', async () => {
    const world = accountWorld();
    world.publications.purgeUser.mockRejectedValue(new Error('google'));
    await expect(world.users.purgeUser('alice')).rejects.toThrow('HIGHLIGHT_USER_PURGE_INCOMPLETE');
    expect(world.ids()).toEqual(['b1']);
    expect(world.owners()).toHaveLength(6);
  });

  it('erases the other jobs and fails the event when one job cannot be erased', async () => {
    const world = accountWorld();
    const remove = world.prisma.highlightJob.delete;
    world.prisma.highlightJob.delete = async (args) => {
      if (args.where?.['id'] === 'a1') throw new Error('locked');
      return remove(args);
    };
    await expect(world.users.purgeUser('alice')).rejects.toThrow('HIGHLIGHT_USER_PURGE_INCOMPLETE');
    expect(world.ids()).toEqual(['a1', 'b1']);
  });
});
