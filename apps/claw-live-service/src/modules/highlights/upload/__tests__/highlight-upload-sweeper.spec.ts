// The sweeper, the cleanup port and the account purge of uploads (ADR-254), on a temp volume.

import { mkdir, readdir, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { HighlightErrorCode } from '@claw/shared-types';

import { HighlightUploadStatus } from '../../../../generated/prisma';
import { HighlightKeyedQueueService } from '../../shared/services/highlight-keyed-queue.service';
import { HighlightUploadFilesAdapter } from '../adapters/highlight-upload-files.adapter';
import { HighlightUploadKeepService } from '../services/highlight-upload-keep.service';
import { HighlightUploadPortService } from '../services/highlight-upload-port.service';
import { HighlightUploadSweeperService } from '../services/highlight-upload-sweeper.service';
import type { HighlightUploadJob } from '../types/highlight-upload.types';
import { toHighlightUploadView } from '../utilities/highlight-upload-view.utility';
import { createUploadRoot, FakeUploadRepository } from './support/highlight-upload-world';

const HOUR = 3_600_000;
const MINUTE = 60_000;
let world: Awaited<ReturnType<typeof createUploadRoot>>;
let repository: FakeUploadRepository;

beforeEach(async () => {
  world = await createUploadRoot();
  repository = new FakeUploadRepository();
});

afterEach(async () => {
  await world.remove();
});

const keep = (config: Record<string, unknown> = {}) =>
  new HighlightUploadKeepService({
    active: () => Promise.resolve({ config: { jobRetentionDays: 30, ...config } }),
  } as never);
const sweeper = (config?: Record<string, unknown>) =>
  new HighlightUploadSweeperService(
    world.root,
    repository as never,
    new HighlightUploadFilesAdapter(),
    new HighlightKeyedQueueService(),
    keep(config),
  );
const port = () =>
  new HighlightUploadPortService(
    world.root,
    repository as never,
    new HighlightUploadFilesAdapter(),
    new HighlightKeyedQueueService(),
    keep(),
    { sourceFor: () => Promise.resolve({ probeToken: 'fresh' }) } as never,
  );

/** The job that reads an upload: running unless a test says it ended. */
function job(id: string, facts: Partial<HighlightUploadJob> = {}) {
  return {
    id,
    isEnded: false,
    isDeleting: false,
    isRetryable: false,
    finishedAt: null,
    ...facts,
  };
}

/** A job that ended without success `agoMs` ago. */
const failed = (id: string, agoMs: number) =>
  job(id, { isEnded: true, isRetryable: true, finishedAt: new Date(Date.now() - agoMs) });

async function row(userId: string, status: HighlightUploadStatus, ageMs = 0): Promise<string> {
  const made = await repository.create({
    userId,
    extension: 'mp4',
    sizeBytes: 10n,
    chunkBytes: 4_194_304,
    totalChunks: 1,
  });
  const stored = repository.rows.get(made.id);
  if (stored) {
    stored.status = status;
    // A READY row carries the moment of its clean scan (ADR-259): without it nothing is handed out.
    if (status === HighlightUploadStatus.READY) stored.scannedAt = new Date();
    stored.updatedAt = new Date(Date.now() - ageMs);
    stored.createdAt = stored.updatedAt;
  }
  await mkdir(join(world.root, 'uploads', made.id), { recursive: true });
  await writeFile(join(world.root, 'uploads', made.id, 'source.bin'), 'data');
  return made.id;
}

const folders = (): Promise<string[]> => readdir(join(world.root, 'uploads')).catch(() => []);

describe('the sweeper', () => {
  it('drops an upload nobody touched for an hour and a checked file no job took', async () => {
    const stale = await row('a', HighlightUploadStatus.UPLOADING, 2 * HOUR);
    const unused = await row('a', HighlightUploadStatus.READY, 2 * HOUR);
    const fresh = await row('a', HighlightUploadStatus.UPLOADING, 1000);
    expect(await sweeper().tick()).toBeGreaterThanOrEqual(2);
    expect(await folders()).toEqual([fresh]);
    expect(repository.rows.get(stale)?.status).toBe(HighlightUploadStatus.EXPIRED);
    expect(repository.rows.get(unused)?.status).toBe(HighlightUploadStatus.EXPIRED);
    expect(repository.rows.get(fresh)?.status).toBe(HighlightUploadStatus.UPLOADING);
  });

  it('drops an upload that never received a chunk after ten minutes, and only that one', async () => {
    const empty = await row('a', HighlightUploadStatus.UPLOADING, 11 * MINUTE);
    const young = await row('b', HighlightUploadStatus.UPLOADING, 9 * MINUTE);
    const started = await row('c', HighlightUploadStatus.UPLOADING);
    await repository.markReceived('c', started, 0);
    const stored = repository.rows.get(started);
    if (stored) stored.updatedAt = new Date(Date.now() - 30 * MINUTE);
    const checking = await row('d', HighlightUploadStatus.VALIDATING, 11 * MINUTE);
    await sweeper().tick();
    expect((await folders()).sort()).toEqual([young, started, checking].sort());
    expect(repository.rows.get(empty)?.status).toBe(HighlightUploadStatus.EXPIRED);
    expect(repository.rows.get(started)?.status).toBe(HighlightUploadStatus.UPLOADING);
  });

  it('keeps an upload whose first chunk arrives while the sweeper is looking', async () => {
    const id = await row('a', HighlightUploadStatus.UPLOADING, 11 * MINUTE);
    const find = repository.untouchedSince.bind(repository);
    repository.untouchedSince = async (cutoff, take) => {
      const found = await find(cutoff, take);
      await repository.markReceived('a', id, 0);
      return found;
    };
    await sweeper().tick();
    expect(await folders()).toEqual([id]);
    expect(repository.rows.get(id)?.status).toBe(HighlightUploadStatus.UPLOADING);
  });

  it('keeps an untouched upload that a repeated create refreshed while the sweeper was looking', async () => {
    const id = await row('a', HighlightUploadStatus.UPLOADING, 11 * MINUTE);
    const find = repository.untouchedSince.bind(repository);
    repository.untouchedSince = async (cutoff, take) => {
      const found = await find(cutoff, take);
      await repository.touchUntouched('a', id);
      return found;
    };
    await sweeper().tick();
    expect(await folders()).toEqual([id]);
    expect(repository.rows.get(id)?.status).toBe(HighlightUploadStatus.UPLOADING);
  });

  it('drops an upload still receiving a day after it began, however recent its last chunk', async () => {
    const trickled = await row('a', HighlightUploadStatus.UPLOADING);
    const young = await row('b', HighlightUploadStatus.UPLOADING);
    const checking = await row('c', HighlightUploadStatus.VALIDATING);
    for (const [id, age] of [
      [trickled, 25 * HOUR],
      [young, 23 * HOUR],
      [checking, 25 * HOUR],
    ] as const) {
      const stored = repository.rows.get(id);
      if (stored) stored.createdAt = new Date(Date.now() - age);
    }
    await sweeper().tick();
    expect((await folders()).sort()).toEqual([young, checking].sort());
    expect(repository.rows.get(trickled)?.status).toBe(HighlightUploadStatus.EXPIRED);
  });

  it('keeps the file while its job runs and releases it once the job succeeded', async () => {
    const id = await row('a', HighlightUploadStatus.READY, 3 * HOUR);
    repository.jobs.set(id, job('j1'));
    await sweeper().tick();
    expect(await folders()).toEqual([id]);
    repository.jobs.set(id, job('j1', { isEnded: true, finishedAt: new Date() }));
    await sweeper().tick();
    expect(await folders()).toEqual([]);
    expect(repository.rows.get(id)?.status).toBe(HighlightUploadStatus.CONSUMED);
  });

  it('releases the file of a job being deleted at once', async () => {
    const id = await row('a', HighlightUploadStatus.READY, 1000);
    repository.jobs.set(id, job('j2', { isEnded: true, isDeleting: true }));
    await sweeper().tick();
    expect(await folders()).toEqual([]);
  });

  it('keeps the file of an unsuccessful job for 24 hours by default, then releases it', async () => {
    const young = await row('a', HighlightUploadStatus.READY, 30 * HOUR);
    const old = await row('b', HighlightUploadStatus.READY, 30 * HOUR);
    repository.jobs.set(young, failed('j3', 23 * HOUR));
    repository.jobs.set(old, failed('j4', 25 * HOUR));
    await sweeper().tick();
    expect(await folders()).toEqual([young]);
    expect(repository.rows.get(old)?.status).toBe(HighlightUploadStatus.CONSUMED);
  });

  it.each([
    [{ failedUploadRetentionHours: 2 }, 3 * HOUR],
    [{ failedUploadRetentionHours: 0 }, 1000],
    // Never past the job's own expiry.
    [{ failedUploadRetentionHours: 72, jobRetentionDays: 1 }, 25 * HOUR],
  ])('follows the policy %o', async (config, agoMs) => {
    const id = await row('a', HighlightUploadStatus.READY);
    repository.jobs.set(id, failed('j5', agoMs));
    await sweeper(config).tick();
    expect(await folders()).toEqual([]);
  });

  it('is not starved by more kept files than one pass reads', async () => {
    for (let index = 0; index < 105; index += 1) {
      const id = await row('a', HighlightUploadStatus.READY, 5 * HOUR);
      repository.jobs.set(id, failed(`k${index}`, HOUR));
    }
    const unused = await row('b', HighlightUploadStatus.READY, 2 * HOUR);
    await sweeper().tick();
    expect(repository.rows.get(unused)?.status).toBe(HighlightUploadStatus.EXPIRED);
    expect((await folders()).length).toBe(105);
  });

  it('refuses a check no worker finished, with the scan-unavailable code, and deletes its file', async () => {
    const id = await row('a', HighlightUploadStatus.VALIDATING, HOUR + MINUTE);
    const young = await row('a', HighlightUploadStatus.VALIDATING, 5 * 60_000);
    await sweeper().tick();
    expect(await folders()).toEqual([young]);
    expect(repository.rows.get(id)).toMatchObject({
      status: HighlightUploadStatus.REJECTED,
      failureCode: HighlightErrorCode.HIGHLIGHT_UPLOAD_SCAN_UNAVAILABLE,
    });
    expect(repository.rows.get(young)?.status).toBe(HighlightUploadStatus.VALIDATING);
  });

  it('never refuses a check a worker holds, nor one queued behind it, however slow the scanner', async () => {
    const running = await row('a', HighlightUploadStatus.VALIDATING, 3 * HOUR);
    const waiting = await row('b', HighlightUploadStatus.VALIDATING, 2 * HOUR);
    const claimed = repository.rows.get(running);
    if (claimed) claimed.checkLeaseExpiresAt = new Date(Date.now() + MINUTE);
    await sweeper().tick();
    expect(repository.rows.get(running)?.status).toBe(HighlightUploadStatus.VALIDATING);
    expect(repository.rows.get(waiting)?.status).toBe(HighlightUploadStatus.VALIDATING);
    // The worker died: its lease ran out, so both are refused (never accepted).
    if (claimed) claimed.checkLeaseExpiresAt = new Date(Date.now() - 1000);
    await sweeper().tick();
    expect(repository.rows.get(running)?.status).toBe(HighlightUploadStatus.REJECTED);
    expect(repository.rows.get(waiting)?.status).toBe(HighlightUploadStatus.REJECTED);
  });

  it('refuses a check a day old even while a lease is still renewed', async () => {
    const stuck = await row('a', HighlightUploadStatus.VALIDATING, 25 * HOUR);
    const claimed = repository.rows.get(stuck);
    if (claimed) claimed.checkLeaseExpiresAt = new Date(Date.now() + MINUTE);
    await sweeper().tick();
    expect(repository.rows.get(stuck)?.status).toBe(HighlightUploadStatus.REJECTED);
  });

  it('deletes the file of a refused upload (the worker cannot: its volume is read-only)', async () => {
    const infected = await row('a', HighlightUploadStatus.REJECTED, 1000);
    const repository2 = repository.rows.get(infected);
    if (repository2) repository2.failureCode = HighlightErrorCode.HIGHLIGHT_UPLOAD_INFECTED;
    const old = await row('a', HighlightUploadStatus.REJECTED, 2 * HOUR);
    expect(await sweeper().tick()).toBeGreaterThanOrEqual(1);
    expect(await folders()).toEqual([old]);
    expect(repository.rows.get(infected)?.status).toBe(HighlightUploadStatus.REJECTED);
  });

  it('removes a folder with no row once it is an hour old, and only then', async () => {
    const old = join(world.root, 'uploads', 'orphanold');
    const young = join(world.root, 'uploads', 'orphanyoung');
    await mkdir(old, { recursive: true });
    await mkdir(young, { recursive: true });
    const past = new Date(Date.now() - 2 * HOUR);
    await utimes(old, past, past);
    await sweeper().tick();
    expect(await folders()).toEqual(['orphanyoung']);
  });

  it('keeps rows three days so the daily cap counts them, then deletes them', async () => {
    const recent = await row('a', HighlightUploadStatus.CANCELLED, 2 * 24 * HOUR);
    const old = await row('a', HighlightUploadStatus.CANCELLED, 4 * 24 * HOUR);
    await sweeper().tick();
    expect(repository.rows.has(recent)).toBe(true);
    expect(repository.rows.has(old)).toBe(false);
  });

  it('runs one pass at a time', async () => {
    const instance = sweeper();
    const first = instance.tick();
    expect(await instance.tick()).toBe(0);
    await first;
  });
});

describe('the cleanup port', () => {
  it('says an upload is usable only for its owner, once checked and while no job took it', async () => {
    const id = await row('a', HighlightUploadStatus.READY);
    expect(await port().isUsable('a', id)).toBe(true);
    expect(await port().isUsable('b', id)).toBe(false);
    expect(await port().isUsable('a', 'nosuch')).toBe(false);
    repository.jobs.set(id, job('j'));
    expect(await port().isUsable('a', id)).toBe(false);
    const uploading = await row('a', HighlightUploadStatus.UPLOADING);
    expect(await port().isUsable('a', uploading)).toBe(false);
  });

  it('offers the kept file of an unsuccessful job again, to its owner only', async () => {
    const id = await row('a', HighlightUploadStatus.READY);
    repository.jobs.set(id, failed('j9', HOUR));
    expect(await port().isUsable('a', id)).toBe(true);
    expect(await port().isUsable('b', id)).toBe(false);
    const view = await port().keptViewForJob('a', 'j9');
    expect(view).toMatchObject({ id, status: 'READY', source: { probeToken: 'fresh' } });
    const left = new Date(view?.expiresAt ?? 0).getTime() - Date.now();
    expect(Math.round(left / HOUR)).toBe(23);
    expect(await port().keptViewForJob('b', 'j9')).toBeNull();
    expect(await port().keptViewForJob('a', 'nosuch')).toBeNull();
  });

  it('offers nothing once the keep window passed or the file was refused', async () => {
    const id = await row('a', HighlightUploadStatus.READY);
    repository.jobs.set(id, failed('j10', 25 * HOUR));
    expect(await port().isUsable('a', id)).toBe(false);
    expect(await port().keptViewForJob('a', 'j10')).toBeNull();
    repository.jobs.set(id, failed('j10', HOUR));
    const stored = repository.rows.get(id);
    if (stored) stored.scannedAt = null;
    expect(await port().keptViewForJob('a', 'j10')).toBeNull();
  });

  it('never says a READY upload is usable when no scan cleared it', async () => {
    const id = await row('a', HighlightUploadStatus.READY);
    const stored = repository.rows.get(id);
    if (stored) stored.scannedAt = null;
    expect(await port().isUsable('a', id)).toBe(false);
  });

  it("removes the file and the row of a deleted job's upload, and a missing one is done", async () => {
    const id = await row('a', HighlightUploadStatus.READY);
    repository.jobs.set(id, job('jobX'));
    expect(await port().uploadOfJob('jobX')).toBe(id);
    expect(await port().uploadOfJob('other')).toBeNull();
    await port().remove(id);
    await port().remove(id);
    expect(await folders()).toEqual([]);
    expect(repository.rows.has(id)).toBe(false);
  });

  it('purges every upload of a deleted account and leaves other accounts alone', async () => {
    const mine = [
      await row('gone', HighlightUploadStatus.UPLOADING),
      await row('gone', HighlightUploadStatus.READY),
      await row('gone', HighlightUploadStatus.CANCELLED),
    ];
    const theirs = await row('kept', HighlightUploadStatus.READY);
    await port().purgeUser('gone');
    expect(await folders()).toEqual([theirs]);
    for (const id of mine) expect(repository.rows.has(id)).toBe(false);
    expect(repository.rows.has(theirs)).toBe(true);
    await expect(port().purgeUser('gone')).resolves.toBeUndefined();
  });
});

describe('a partly received upload', () => {
  /** An upload holding one part, started and last written `ageMs` ago. */
  async function partial(userId: string, ageMs: number): Promise<string> {
    const id = await row(userId, HighlightUploadStatus.UPLOADING);
    await repository.markReceived(userId, id, 0);
    const stored = repository.rows.get(id);
    if (stored) {
      stored.updatedAt = new Date(Date.now() - ageMs);
      stored.createdAt = stored.updatedAt;
    }
    return id;
  }

  it('survives 23 hours without a part and is dropped after 24 by default', async () => {
    const kept = await partial('a', 23 * HOUR);
    const gone = await partial('b', 25 * HOUR);
    await sweeper().tick();
    expect(await folders()).toEqual([kept]);
    expect(repository.rows.get(gone)?.status).toBe(HighlightUploadStatus.EXPIRED);
  });

  it('follows the policy, in both directions', async () => {
    const short = await partial('a', 3 * HOUR);
    await sweeper({ partialUploadRetentionHours: 2 }).tick();
    expect(repository.rows.get(short)?.status).toBe(HighlightUploadStatus.EXPIRED);
    const long = await partial('b', 60 * HOUR);
    await sweeper({ partialUploadRetentionHours: 72 }).tick();
    expect(repository.rows.get(long)?.status).toBe(HighlightUploadStatus.UPLOADING);
  });

  it('leaves the windows of an empty upload and of a checked file as they were', async () => {
    const empty = await row('a', HighlightUploadStatus.UPLOADING, 11 * MINUTE);
    const ready = await row('b', HighlightUploadStatus.READY, HOUR + MINUTE);
    await sweeper({ partialUploadRetentionHours: 72 }).tick();
    expect(repository.rows.get(empty)?.status).toBe(HighlightUploadStatus.EXPIRED);
    expect(repository.rows.get(ready)?.status).toBe(HighlightUploadStatus.EXPIRED);
  });
});

describe('until when the server says an upload is kept', () => {
  const view = async (userId: string, id: string, partialHours?: number): Promise<number> => {
    const stored = await repository.findOwned(userId, id);
    if (stored === null) throw new Error('missing');
    const { expiresAt } = toHighlightUploadView(stored, null, partialHours);
    // Hours, to the minute.
    return Math.round((new Date(expiresAt).getTime() - Date.now()) / (HOUR / 60)) / 60;
  };

  it('is a day for a partly received upload, ten minutes for an empty one, an hour for a checked one', async () => {
    const empty = await row('a', HighlightUploadStatus.UPLOADING);
    const ready = await row('a', HighlightUploadStatus.READY);
    const started = await row('a', HighlightUploadStatus.UPLOADING);
    await repository.markReceived('a', started, 0);
    expect(await view('a', empty)).toBe(10 / 60);
    expect(await view('a', ready)).toBe(1);
    expect(await view('a', started)).toBe(24);
    expect(await view('a', started, 48)).toBe(48);
  });

  it('never promises more than the age limit the sweeper applies', async () => {
    const id = await row('a', HighlightUploadStatus.UPLOADING);
    await repository.markReceived('a', id, 0);
    const stored = repository.rows.get(id);
    if (stored) stored.createdAt = new Date(Date.now() - 20 * HOUR);
    expect(await view('a', id)).toBe(4);
  });
});
