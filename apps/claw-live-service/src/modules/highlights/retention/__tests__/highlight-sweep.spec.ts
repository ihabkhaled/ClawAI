import { describe, expect, it, vi } from 'vitest';

import { seededPolicy } from '../../jobs/__tests__/fixtures/highlight-world.fixture';
import { FakeHighlightPrisma } from '../../jobs/__tests__/fixtures/highlight-fake-prisma.fixture';
import { HighlightSweepRepository } from '../repositories/highlight-sweep.repository';
import { HighlightDirectorySweepService } from '../services/highlight-directory-sweep.service';
import { HighlightRedisSweepLockService } from '../services/highlight-redis-sweep-lock.service';
import { HighlightRowSweeperService } from '../services/highlight-row-sweeper.service';
import { HighlightSweepRunnerService } from '../services/highlight-sweep-runner.service';
import { HighlightWorkSweeperService } from '../services/highlight-work-sweeper.service';
import { highlightRetentionCutoffs } from '../utilities/highlight-cutoffs.utility';

vi.mock('../../../../common/utilities/live-role.utility', () => ({
  currentRoleRunsHighlightEngine: () => false,
  currentRoleRunsHighlightPublishing: () => false,
}));

const NOW = new Date('2026-11-29T12:00:00Z');
const HOUR = 3_600_000;
const at = (hours: number): Date => new Date(NOW.getTime() + hours * HOUR);
const cutoffs = highlightRetentionCutoffs(NOW, seededPolicy());

type JobFacts = Record<string, unknown>;

function ended(overrides: JobFacts = {}): JobFacts {
  return {
    status: 'COMPLETED',
    finishedAt: at(-200),
    sourceExpiresAt: at(-1),
    clipsExpireAt: at(-1),
    publications: [],
    ...overrides,
  };
}

function dueIds(rows: { id: string }[]): string[] {
  return rows.map((row) => row.id).sort();
}

describe('HighlightSweepRepository: what is due', () => {
  function world(kind: string) {
    const prisma = new FakeHighlightPrisma();
    const asset = (id: string, job: JobFacts, expiresAt: Date | null = null): void => {
      prisma.highlightAsset.add({ id, jobId: id, kind, relativePath: id, job, expiresAt });
    };
    const repository = new HighlightSweepRepository(prisma as never);
    return { prisma, asset, repository };
  }

  it('takes clip files of ended jobs past retention, and files marked due', async () => {
    const { asset, repository } = world('CLIP_VIDEO');
    asset('old', ended());
    asset('fresh', ended({ clipsExpireAt: at(24) }));
    asset('running', { status: 'RUNNING', clipsExpireAt: at(-1), publications: [] });
    asset('deleted-clip', { status: 'RUNNING', publications: [] }, at(-1));
    asset('uploading', ended({ publications: [{ status: 'UPLOADING' }] }));
    asset('uploaded', ended({ publications: [{ status: 'PUBLISHED' }] }));
    asset(
      'pinned-too-long',
      ended({ clipsExpireAt: at(-73), publications: [{ status: 'QUEUED' }] }),
    );
    asset('no-expiry', ended({ clipsExpireAt: null }));
    await expect(repository.findDueClipAssets(cutoffs, 100).then(dueIds)).resolves.toEqual([
      'deleted-clip',
      'no-expiry',
      'old',
      'pinned-too-long',
      'uploaded',
    ]);
  });

  it('never takes the source of a job that has not ended', async () => {
    const { asset, repository } = world('SOURCE');
    asset('done', ended());
    asset('paused', { status: 'PAUSED_CREDITS', sourceExpiresAt: at(-1) });
    asset('running', { status: 'RUNNING', sourceExpiresAt: null, finishedAt: null }, at(-1));
    asset('recent', ended({ sourceExpiresAt: at(1) }));
    await expect(repository.findDueWorkAssets(cutoffs, 100).then(dueIds)).resolves.toEqual([
      'done',
    ]);
  });

  it('guesses nothing when the policy cannot be read', async () => {
    const { asset, repository } = world('CLIP_VIDEO');
    asset('no-expiry', ended({ clipsExpireAt: null }));
    asset('old', ended());
    const blind = highlightRetentionCutoffs(NOW, null);
    await expect(repository.findDueClipAssets(blind, 100).then(dueIds)).resolves.toEqual(['old']);
  });
});

describe('HighlightDirectorySweepService', () => {
  function build(names: string[]) {
    const volume = {
      listJobDirectories: vi.fn().mockResolvedValue(names),
      removeJobDirectory: vi.fn().mockResolvedValue(true),
      removeStalePartials: vi.fn().mockResolvedValue(1),
    };
    const repository = {
      directoryFacts: vi.fn().mockResolvedValue({
        tombstonedIds: ['deleted'],
        sourceExpiredIds: ['expired'],
        activeGenerations: new Map([['live', 7]]),
      }),
    };
    return {
      volume,
      repository,
      sweep: new HighlightDirectorySweepService(volume as never, repository as never),
    };
  }

  it('removes only directories the database says are dead: unknown names stay', async () => {
    const { sweep, volume } = build(['deleted', 'expired', 'live', 'somebody-else']);
    await expect(sweep.removeTombstoned('clips', cutoffs, NOW)).resolves.toBe(1);
    expect(volume.removeJobDirectory.mock.calls).toEqual([['clips', 'deleted']]);
    volume.removeJobDirectory.mockClear();
    await expect(sweep.removeDeadWork('work', cutoffs, NOW)).resolves.toBe(2);
    expect(volume.removeJobDirectory.mock.calls).toEqual([
      ['work', 'deleted'],
      ['work', 'expired'],
    ]);
  });

  it('cleans partials of older generations in live jobs only, in bounded questions', async () => {
    const names = Array.from({ length: 450 }, (_value, index) => `job${String(index)}`);
    const { sweep, volume, repository } = build(names);
    await sweep.removeStalePartials('work', cutoffs, NOW);
    expect(repository.directoryFacts).toHaveBeenCalledTimes(3);
    expect(volume.removeStalePartials).toHaveBeenCalledWith('live', 7, NOW);
    expect(volume.removeJobDirectory).not.toHaveBeenCalled();
  });
});

describe('the sweepers', () => {
  function runner(lock: string | null = 'OK', config: unknown = seededPolicy()) {
    const redis = { set: vi.fn().mockResolvedValue(lock), eval: vi.fn().mockResolvedValue(1) };
    const policy = {
      active: vi.fn(async () => {
        if (config === null) throw new Error('no policy');
        return { version: 1, config };
      }),
    };
    const sweepLock = new HighlightRedisSweepLockService(redis as never);
    return { redis, service: new HighlightSweepRunnerService(sweepLock, policy as never) };
  }

  function rowRepository() {
    return {
      expireClips: vi.fn().mockRejectedValue(new Error('one step fails')),
      findDueClipAssets: vi.fn().mockResolvedValue([
        { id: 'a1', jobId: 'j', relativePath: 'clips/j/1' },
        { id: 'a2', jobId: 'j', relativePath: 'clips/j/2' },
      ]),
      markAssetsDeleted: vi.fn(),
      findJobsPastRetention: vi.fn().mockResolvedValue(['old']),
      retiredJobs: vi.fn().mockReturnValue({ fence: 'retired' }),
      findStuckDeletes: vi.fn().mockResolvedValue(['stuck']),
      stuckDeletes: vi.fn().mockReturnValue({ fence: 'stuck' }),
      deleteOauthStates: vi.fn().mockResolvedValue(0),
      deleteUserQuotaDays: vi.fn().mockResolvedValue(0),
    };
  }

  function rows(lock: string | null = 'OK', config: unknown = seededPolicy()) {
    const repository = rowRepository();
    const purge = { erase: vi.fn().mockResolvedValue(true) };
    const directories = { removeTombstoned: vi.fn().mockResolvedValue(0) };
    const store = { delete: vi.fn().mockResolvedValue(undefined) };
    store.delete.mockRejectedValueOnce(new Error('busy'));
    const base = runner(lock, config);
    const sweeper = new HighlightRowSweeperService(
      base.service,
      repository as never,
      purge as never,
      directories as never,
      store as never,
    );
    return { repository, purge, directories, store, sweeper, redis: base.redis };
  }

  it('runs every step under one lock even when one fails', async () => {
    const { sweeper, repository, purge, directories, redis } = rows();
    await sweeper.tick(NOW);
    // The file that could not be removed stays due; the other one is marked.
    expect(repository.markAssetsDeleted.mock.calls).toEqual([[['a2'], NOW]]);
    expect(purge.erase.mock.calls).toEqual([
      ['old', { fence: 'retired' }],
      ['stuck', { fence: 'stuck' }],
    ]);
    expect(repository.deleteUserQuotaDays).toHaveBeenCalledWith('2026-11-22');
    expect(directories.removeTombstoned).toHaveBeenCalledWith('clips', expect.anything(), at(-1));
    expect(redis.eval).toHaveBeenCalledTimes(1);
  });

  it('removes no job on a guess when the policy cannot be read', async () => {
    const { sweeper, repository } = rows('OK', null);
    await sweeper.tick(NOW);
    expect(repository.findJobsPastRetention).not.toHaveBeenCalled();
  });

  it('does nothing without the lock', async () => {
    const { sweeper, repository } = rows(null);
    await expect(sweeper.tick(NOW)).resolves.toBe(0);
    expect(repository.findDueClipAssets).not.toHaveBeenCalled();
  });

  it('removes the source of ended jobs through the workspace, per job', async () => {
    const repository = {
      findDueWorkAssets: vi.fn().mockResolvedValue([
        { id: 'a1', jobId: 'j1', relativePath: 'work/j1/a' },
        { id: 'a2', jobId: 'j1', relativePath: 'work/j1/b' },
        { id: 'a3', jobId: 'j2', relativePath: 'work/j2/a' },
      ]),
      markAssetsDeleted: vi.fn(),
    };
    const directories = {
      removeDeadWork: vi.fn().mockResolvedValue(0),
      removeStalePartials: vi.fn().mockResolvedValue(0),
    };
    const workspace = { removeJobFiles: vi.fn().mockResolvedValue(undefined) };
    workspace.removeJobFiles.mockRejectedValueOnce(new Error('busy'));
    const sweeper = new HighlightWorkSweeperService(
      runner().service,
      repository as never,
      directories as never,
      workspace as never,
    );
    await expect(sweeper.tick(NOW)).resolves.toBe(1);
    expect(workspace.removeJobFiles).toHaveBeenCalledWith('j1', ['SOURCE', 'AUDIO', 'FRAMES']);
    expect(repository.markAssetsDeleted.mock.calls).toEqual([[['a3'], NOW]]);
    expect(directories.removeDeadWork).toHaveBeenCalledWith('work', expect.anything(), at(-1));
  });

  it('starts no timer in a role that does not run it', () => {
    const interval = vi.spyOn(globalThis, 'setInterval');
    const { sweeper } = rows();
    const work = new HighlightWorkSweeperService(runner().service, {} as never, {} as never);
    for (const service of [sweeper, work]) {
      service.onModuleInit();
      service.onModuleDestroy();
    }
    expect(interval).not.toHaveBeenCalled();
    interval.mockRestore();
  });
});
