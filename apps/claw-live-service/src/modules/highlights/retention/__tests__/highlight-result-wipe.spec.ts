import { afterEach, describe, expect, it, vi } from 'vitest';

import { seededPolicy } from '../../jobs/__tests__/fixtures/highlight-world.fixture';
import {
  HIGHLIGHT_RESULT_WIPE_INTERVAL_MS,
  HIGHLIGHT_RESULT_WIPE_LOCK_TTL_MS,
} from '../constants/highlight-retention.constants';
import { HighlightResultWipeService } from '../services/highlight-result-wipe.service';
import { HighlightSweepRunnerService } from '../services/highlight-sweep-runner.service';

const role = vi.hoisted(() => ({ publishing: false }));
vi.mock('../../../../common/utilities/live-role.utility', () => ({
  currentRoleRunsHighlightEngine: () => false,
  currentRoleRunsHighlightPublishing: () => role.publishing,
}));

const NOW = new Date('2026-12-01T12:00:00Z');

/**
 * A table of expired jobs and their files. A job leaves the due list only once it is marked wiped,
 * exactly as in the database, so a pass that fails keeps it due.
 */
function world(jobs: Record<string, string[]>) {
  const files = new Map(Object.entries(jobs).map(([id, names]) => [id, new Set(names)]));
  const wiped = new Set<string>();
  const log: string[] = [];
  const repository = {
    findDue: vi.fn(async (_cutoffs: unknown, skip: readonly string[], take: number) =>
      [...files.keys()].filter((id) => !wiped.has(id) && !skip.includes(id)).slice(0, take),
    ),
    scrub: vi.fn(async (jobId: string) => {
      log.push(`scrub ${jobId}`);
      return true;
    }),
    listResultFiles: vi.fn(async (jobId: string) =>
      [...(files.get(jobId) ?? [])].map((name) => ({ id: name, relativePath: name })),
    ),
    markFileDeleted: vi.fn(async (name: string) => {
      for (const set of files.values()) set.delete(name);
    }),
    markWiped: vi.fn(async (jobId: string) => {
      log.push(`wiped ${jobId}`);
      wiped.add(jobId);
    }),
  };
  const store = { delete: vi.fn(async (_path: string): Promise<void> => {}) };
  const volume = { removeJobDirectory: vi.fn(async (): Promise<boolean> => true) };
  const events = { discard: vi.fn(async (): Promise<void> => {}) };
  const lock = { acquire: vi.fn(async () => async (): Promise<void> => {}) };
  const policy = { active: async () => ({ version: 1, config: seededPolicy() }) };
  const build = (hasStore = true): HighlightResultWipeService =>
    new HighlightResultWipeService(
      new HighlightSweepRunnerService(lock, policy as never),
      repository as never,
      volume as never,
      events as never,
      hasStore ? (store as never) : undefined,
    );
  return { repository, store, volume, events, lock, wiped, log, build, service: build() };
}

afterEach(() => {
  role.publishing = false;
  vi.useRealTimers();
});

describe('the result wipe', () => {
  it('blanks the text before it touches a file, and marks the job only when all is gone', async () => {
    const { service, store, volume, events, repository, log, wiped } = world({
      j1: ['clips/j1/a.mp4', 'clips/j1/a.jpg'],
    });
    store.delete.mockImplementation(async (path: string) => {
      log.push(`delete ${path}`);
    });

    await expect(service.tick(NOW)).resolves.toBe(1);

    expect(log).toEqual(['scrub j1', 'delete clips/j1/a.mp4', 'delete clips/j1/a.jpg', 'wiped j1']);
    // Files nobody recorded (a half-written copy) go with the job's folder.
    expect(volume.removeJobDirectory).toHaveBeenCalledWith('clips', 'j1');
    expect(events.discard).toHaveBeenCalledWith('j1');
    expect(repository.markWiped).toHaveBeenCalledWith('j1', NOW);
    expect(wiped.has('j1')).toBe(true);
  });

  it.each([
    ['a file cannot be deleted', 'store'],
    ["the job's folder cannot be removed", 'volume'],
    ['the replay buffer cannot be discarded', 'events'],
  ])('keeps the job due when %s, and finishes it on a later pass', async (_name, broken) => {
    const { service, store, volume, events, wiped } = world({ j1: ['clips/j1/a.mp4'] });
    if (broken === 'store') store.delete.mockRejectedValueOnce(new Error('busy'));
    if (broken === 'volume') volume.removeJobDirectory.mockRejectedValueOnce(new Error('busy'));
    if (broken === 'events') events.discard.mockRejectedValueOnce(new Error('redis'));

    await expect(service.tick(NOW)).resolves.toBe(0);
    expect(wiped.size).toBe(0);

    await expect(service.tick(NOW)).resolves.toBe(1);
    expect(wiped.has('j1')).toBe(true);
  });

  it('is not starved by jobs that keep failing', async () => {
    const jobs = Object.fromEntries(
      Array.from({ length: 60 }, (_value, index) => [
        `j${String(index)}`,
        [`clips/j${String(index)}/a.mp4`],
      ]),
    );
    const { service, store, wiped } = world(jobs);
    // The 30 oldest jobs have a file that never deletes.
    store.delete.mockImplementation(async (path: string) => {
      if (Number(/j(\d+)\//u.exec(path)?.[1]) < 30) throw new Error('stuck');
    });

    await expect(service.tick(NOW)).resolves.toBe(30);

    expect(wiped.size).toBe(30);
    expect(wiped.has('j59')).toBe(true);
  });

  it('finishes after a restart what a stopped process left half done', async () => {
    const half = world({ j1: ['clips/j1/a.mp4', 'clips/j1/b.mp4'] });
    half.store.delete.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('killed'));
    await half.service.tick(NOW);

    // A new process, the same database: only the file still recorded is deleted.
    half.store.delete.mockClear();
    await expect(half.build().tick(NOW)).resolves.toBe(1);
    expect(half.store.delete.mock.calls).toEqual([['clips/j1/b.mp4']]);
  });

  it('never marks a job wiped without a clip store to delete with', async () => {
    const { build, wiped, repository } = world({ j1: ['clips/j1/a.mp4'] });

    await expect(build(false).tick(NOW)).resolves.toBe(0);

    // The text still goes: only the files wait for a process that can delete them.
    expect(repository.scrub).toHaveBeenCalledWith('j1', NOW);
    expect(wiped.size).toBe(0);
  });

  it('leaves a job alone that is no longer its to wipe', async () => {
    const { service, repository, store } = world({ j1: ['clips/j1/a.mp4'] });
    repository.scrub.mockResolvedValue(false);

    await expect(service.tick(NOW)).resolves.toBe(0);

    expect(store.delete).not.toHaveBeenCalled();
    expect(repository.markWiped).not.toHaveBeenCalled();
  });

  it('runs under its own short lock, so a crashed holder delays it a minute at most', async () => {
    const { service, lock } = world({});
    await service.tick(NOW);
    expect(lock.acquire).toHaveBeenCalledWith(
      'claw:highlight:sweep:results',
      HIGHLIGHT_RESULT_WIPE_LOCK_TTL_MS,
    );
    expect(HIGHLIGHT_RESULT_WIPE_LOCK_TTL_MS).toBeLessThanOrEqual(60_000);
    expect(HIGHLIGHT_RESULT_WIPE_INTERVAL_MS).toBeLessThanOrEqual(30_000);
  });

  it('wipes at once when the process starts, then on its short timer', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    role.publishing = true;
    const { service } = world({});
    const tick = vi.spyOn(service, 'tick');

    service.onApplicationBootstrap();
    expect(tick).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(HIGHLIGHT_RESULT_WIPE_INTERVAL_MS);
    expect(tick).toHaveBeenCalledTimes(2);
    service.onModuleDestroy();
    vi.advanceTimersByTime(HIGHLIGHT_RESULT_WIPE_INTERVAL_MS * 3);
    expect(tick).toHaveBeenCalledTimes(2);
  });

  it('does not run in a role that has no clip volume to wipe', () => {
    const { service, lock } = world({});
    service.onApplicationBootstrap();
    expect(lock.acquire).not.toHaveBeenCalled();
  });
});
