import { describe, expect, it, vi } from 'vitest';

import { HighlightLeaseLostError } from '../../contracts/errors/highlight-lease-lost.error';
import { FakeHighlightPrisma } from '../../jobs/__tests__/fixtures/highlight-fake-prisma.fixture';
import { HighlightPurgeRepository } from '../repositories/highlight-purge.repository';
import { HighlightJobPurgeService } from '../services/highlight-job-purge.service';
import { HighlightUserPurgeService } from '../services/highlight-user-purge.service';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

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
  const tiktok = {
    cancelForJob: vi.fn(async () => {
      steps.push('cancel tiktok');
    }),
    cancelForClip: vi.fn(async () => {}),
    purgeUser: vi.fn(async () => {}),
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
  const repository = new HighlightPurgeRepository(prismaDouble(prisma));
  const purge = new HighlightJobPurgeService(
    repository,
    publications as never,
    store as never,
    workspace as never,
    events as never,
    undefined,
    tiktok as never,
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
  return { prisma, publications, tiktok, store, workspace, events, purge, users, steps, seed, ids };
}

const lease = (jobId: string, generation = 4) => ({ jobId, generation, owner: 'worker' });

describe('HighlightJobPurgeService.purgeJob', () => {
  it('cancels uploads, writes the tombstone and rows, then removes files and replay', async () => {
    const world = build();
    world.seed('job1', 'alice', 'DELETING');
    await world.purge.purgeJob(lease('job1'));
    expect(world.steps).toEqual([
      'cancel uploads',
      'cancel tiktok',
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

  it('cancels the job’s waiting TikTok posts before its rows go', async () => {
    const world = build();
    world.seed('job1', 'alice', 'DELETING');

    await world.purge.purgeJob(lease('job1'));

    expect(world.tiktok.cancelForJob).toHaveBeenCalledWith('job1');
    expect(world.steps.indexOf('cancel tiktok')).toBeLessThan(world.steps.indexOf('delete rows'));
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
    const purge = new HighlightJobPurgeService(new HighlightPurgeRepository(prismaDouble(prisma)));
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
      world.prisma.highlightJobContinue.add({ userId, jobId: `${userId}-job` });
    }
    const owners = (): unknown[] =>
      [
        ...world.prisma.highlightYoutubeAccount.rows,
        ...world.prisma.highlightOauthState.rows,
        ...world.prisma.highlightYoutubeUserQuotaDay.rows,
        ...world.prisma.highlightJobContinue.rows,
      ].map((row) => row['userId']);
    return { ...world, owners };
  }

  it('erases every job of that account only, in any status, and its YouTube rows', async () => {
    const world = accountWorld();
    await world.users.purgeUser('alice');
    expect(world.ids()).toEqual(['b1']);
    // The continue counters go too (ADR-270 amendment).
    expect(world.owners()).toEqual(['bob', 'bob', 'bob', 'bob']);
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
    // Both accounts' YouTube rows stay; only Alice's continue counter is gone.
    expect(world.owners()).toHaveLength(7);
    expect(world.prisma.highlightJobContinue.rows.map((row) => row['userId'])).toEqual(['bob']);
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

describe('HighlightUserPurgeService keeps metering without the user', () => {
  function meteredWorld() {
    const world = build();
    world.seed('a1', 'alice', 'COMPLETED');
    world.seed('b1', 'bob', 'COMPLETED');
    for (const userId of ['alice', 'bob']) {
      world.prisma.highlightUsageCharge.add({ userId, jobId: `${userId}-job`, microUsd: 5n });
      world.prisma.highlightJobRefund.add({ userId, jobId: `${userId}-job` });
      world.prisma.highlightTokenHold.add({ userId, jobId: `${userId}-job` });
      world.prisma.highlightProviderCost.add({ absorbedUserId: userId, costMicroUsd: 7n });
      world.prisma.highlightPolicyVersion.add({ createdBy: userId, version: 1 });
      world.prisma.highlightYoutubeAppConfig.add({ updatedBy: userId });
    }
    for (const row of world.prisma.highlightRightsAttestation.rows) {
      row['ipHash'] = 'ip';
      row['locale'] = 'en';
      row['sourceHash'] = 'src';
    }
    return world;
  }

  it('deletes refunds and token holds, and anonymises the ledgers, for that user only', async () => {
    const world = meteredWorld();
    await world.users.purgeUser('alice');
    const { prisma } = world;
    expect(prisma.highlightJobRefund.rows.map((row) => row['userId'])).toEqual(['bob']);
    expect(prisma.highlightTokenHold.rows.map((row) => row['userId'])).toEqual(['bob']);
    const charges = prisma.highlightUsageCharge.rows;
    expect(charges).toHaveLength(2);
    expect(charges.find((row) => row['jobId'] === 'alice-job')?.['userId']).toMatch(/^deleted:/u);
    expect(charges.find((row) => row['jobId'] === 'bob-job')?.['userId']).toBe('bob');
    expect(charges.find((row) => row['jobId'] === 'alice-job')?.['microUsd']).toBe(5n);
    const owners = [
      ...prisma.highlightUsageCharge.rows,
      ...prisma.highlightRightsAttestation.rows,
      ...prisma.highlightTombstone.rows,
    ].map((row) => row['userId']);
    expect(owners).not.toContain('alice');
    expect(owners).toContain('bob');
    const attestation = prisma.highlightRightsAttestation.rows.find((row) =>
      String(row['userId']).startsWith('deleted:'),
    );
    expect(attestation).toMatchObject({ ipHash: null, locale: null });
    expect(attestation?.['sourceHash']).toMatch(/^deleted:/u);
    expect(prisma.highlightProviderCost.rows.map((row) => row['absorbedUserId'])).not.toContain(
      'alice',
    );
    expect(prisma.highlightPolicyVersion.rows.map((row) => row['createdBy'])).toEqual([
      null,
      'bob',
    ]);
    expect(prisma.highlightYoutubeAppConfig.rows.map((row) => row['updatedBy'])).toEqual([
      null,
      'bob',
    ]);
  });

  it('uses one placeholder per deletion and a different one for the next', async () => {
    const world = meteredWorld();
    await world.users.purgeUser('alice');
    const first = world.prisma.highlightUsageCharge.rows.find(
      (row) => row['jobId'] === 'alice-job',
    )?.['userId'];
    world.seed('c1', 'carol', 'COMPLETED');
    world.prisma.highlightUsageCharge.add({ userId: 'carol', jobId: 'carol-job' });
    await world.users.purgeUser('carol');
    const second = world.prisma.highlightUsageCharge.rows.find(
      (row) => row['jobId'] === 'carol-job',
    )?.['userId'];
    expect(first).not.toBe(second);
  });

  it('is a no-op the second time (a redelivered event)', async () => {
    const world = meteredWorld();
    await world.users.purgeUser('alice');
    const before = JSON.stringify(world.prisma.highlightUsageCharge.rows, (_k, v) =>
      typeof v === 'bigint' ? String(v) : v,
    );
    await expect(world.users.purgeUser('alice')).resolves.toBeUndefined();
    const after = JSON.stringify(world.prisma.highlightUsageCharge.rows, (_k, v) =>
      typeof v === 'bigint' ? String(v) : v,
    );
    expect(after).toBe(before);
  });

  it('anonymises even when a step failed, and still fails the event', async () => {
    const world = meteredWorld();
    world.publications.purgeUser.mockRejectedValue(new Error('google'));
    await expect(world.users.purgeUser('alice')).rejects.toThrow('HIGHLIGHT_USER_PURGE_INCOMPLETE');
    expect(
      world.prisma.highlightUsageCharge.rows.find((row) => row['jobId'] === 'alice-job')?.[
        'userId'
      ],
    ).toMatch(/^deleted:/u);
  });

  it('lets a database failure of the anonymisation reach the broker', async () => {
    const world = meteredWorld();
    world.prisma.highlightUsageCharge.updateMany = async () => {
      throw new Error('db down');
    };
    await expect(world.users.purgeUser('alice')).rejects.toThrow('db down');
  });
});
