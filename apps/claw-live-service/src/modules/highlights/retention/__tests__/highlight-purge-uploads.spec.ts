// ADR-254: a deleted job and a deleted account take the video files users uploaded with them.

import { describe, expect, it, vi } from 'vitest';

import { FakeHighlightPrisma } from '../../jobs/__tests__/fixtures/highlight-fake-prisma.fixture';
import { HighlightPurgeRepository } from '../repositories/highlight-purge.repository';
import { HighlightJobPurgeService } from '../services/highlight-job-purge.service';
import { HighlightUserPurgeService } from '../services/highlight-user-purge.service';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

function build() {
  const prisma = new FakeHighlightPrisma();
  const steps: string[] = [];
  const uploads = {
    uploadOfJob: vi.fn(async (jobId: string) => (jobId === 'job1' ? 'upl1' : null)),
    remove: vi.fn(async (id: string) => {
      steps.push(`remove upload ${id}`);
    }),
    purgeUser: vi.fn(async (userId: string) => {
      steps.push(`purge uploads of ${userId}`);
    }),
    isUsable: vi.fn(),
  };
  const workspace = { removeJobFiles: vi.fn(() => Promise.resolve()) };
  const repository = new HighlightPurgeRepository(prismaDouble(prisma));
  const purge = new HighlightJobPurgeService(
    repository,
    undefined,
    undefined,
    workspace as never,
    undefined,
    uploads as never,
  );
  const users = new HighlightUserPurgeService(repository, purge, undefined, uploads as never);
  const remove = prisma.highlightJob.delete;
  prisma.highlightJob.delete = async (args) => {
    steps.push('delete rows');
    return remove(args);
  };
  const seed = (id: string, userId: string, status: string): void => {
    prisma.highlightJob.add({ id, userId, status, generation: 4 });
  };
  return { prisma, uploads, purge, users, steps, seed };
}

const lease = { jobId: 'job1', generation: 4, owner: 'worker' };

describe('a deleted job and its uploaded file', () => {
  it('names the upload before the rows go and removes it after them', async () => {
    const world = build();
    world.seed('job1', 'alice', 'DELETING');
    await world.purge.purgeJob(lease);
    expect(world.uploads.uploadOfJob).toHaveBeenCalledWith('job1');
    expect(world.steps).toEqual(['delete rows', 'remove upload upl1']);
  });

  it('removes nothing for a job from a link', async () => {
    const world = build();
    world.seed('job2', 'alice', 'DELETING');
    await world.purge.purgeJob({ ...lease, jobId: 'job2' });
    expect(world.uploads.remove).not.toHaveBeenCalled();
  });

  it('keeps the file when the job was not deleted (another generation)', async () => {
    const world = build();
    world.seed('job1', 'alice', 'RUNNING');
    await expect(world.purge.purgeJob(lease)).rejects.toThrow();
    expect(world.uploads.remove).not.toHaveBeenCalled();
  });

  it('still deletes the job when the upload cannot be named or removed', async () => {
    const world = build();
    world.seed('job1', 'alice', 'DELETING');
    world.uploads.uploadOfJob.mockRejectedValue(new Error('x'));
    await world.purge.purgeJob(lease);
    expect(world.prisma.highlightJob.rows).toHaveLength(0);

    const second = build();
    second.seed('job1', 'alice', 'DELETING');
    second.uploads.remove.mockRejectedValue(new Error('x'));
    await second.purge.purgeJob(lease);
    expect(second.prisma.highlightJob.rows).toHaveLength(0);
  });
});

describe('a deleted account and its uploaded files', () => {
  it('removes every upload of the account, after its jobs', async () => {
    const world = build();
    await world.users.purgeUser('alice');
    expect(world.uploads.purgeUser).toHaveBeenCalledWith('alice');
  });

  it('fails the purge, so the broker delivers it again, when an upload could not be removed', async () => {
    const world = build();
    world.uploads.purgeUser.mockRejectedValue(new Error('x'));
    await expect(world.users.purgeUser('alice')).rejects.toThrow('HIGHLIGHT_USER_PURGE_INCOMPLETE');
  });

  it('works where there is no upload package (the worker role)', async () => {
    const prisma = new FakeHighlightPrisma();
    const repository = new HighlightPurgeRepository(prismaDouble(prisma));
    const purge = new HighlightJobPurgeService(repository);
    const users = new HighlightUserPurgeService(repository, purge);
    await expect(users.purgeUser('alice')).resolves.toBeUndefined();
  });
});
