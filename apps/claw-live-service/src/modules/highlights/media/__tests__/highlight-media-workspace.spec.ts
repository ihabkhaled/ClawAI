import { existsSync } from 'node:fs';
import { mkdir, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { HighlightErrorCode, HighlightStage } from '@claw/shared-types';

import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';
import { HighlightAssetKind } from '../../../../generated/prisma';
import { HighlightMediaRepository } from '../repositories/highlight-media.repository';
import { createMediaWorld, TX } from './support/highlight-media-world';

let world: Awaited<ReturnType<typeof createMediaWorld>>;

beforeEach(async () => {
  world = await createMediaWorld();
});

afterEach(async () => {
  await world.remove();
});

function asset(overrides: Record<string, unknown> = {}) {
  return {
    jobId: 'job1',
    kind: HighlightAssetKind.SOURCE,
    relativePath: 'work/job1/source.mkv',
    bytes: 5n,
    sha256: 'a'.repeat(64),
    producerStage: HighlightStage.ACQUIRE,
    expiresAt: null,
    ...overrides,
  } as never;
}

async function writeSource(text = '12345'): Promise<string> {
  const directory = await world.workspace.jobDirectory('job1');
  const path = join(directory, 'source.mkv');
  await writeFile(path, text);
  return path;
}

describe('disk reservations', () => {
  it('reserves under the lock inside the budget, and releases', async () => {
    expect(await world.workspace.reserveDisk('job1', 600_000n)).toBe(true);
    expect(await world.workspace.reserveDisk('job2', 600_000n)).toBe(false);
    // A job replaces its own reservation: it is not counted against itself.
    expect(await world.workspace.reserveDisk('job1', 1_000_000n)).toBe(true);
    expect(world.repository.locks).toBe(3);
    await world.workspace.releaseDisk('job1');
    expect(await world.workspace.reserveDisk('job2', 600_000n)).toBe(true);
  });

  it('does not count the reservation of an ended job', async () => {
    await world.workspace.reserveDisk('job1', 900_000n);
    world.repository.jobs.get('job1')!.open = false;
    expect(await world.workspace.reserveDisk('job2', 900_000n)).toBe(true);
  });

  it('refuses below the free floor, an unmeasurable volume, a bad id and a missing job', async () => {
    world.config.minFreeDiskBytes = Number.MAX_SAFE_INTEGER;
    expect(await world.workspace.reserveDisk('job1', 1n)).toBe(false);
    world.config.minFreeDiskBytes = 0;
    expect(await world.workspace.reserveDisk('../x', 1n)).toBe(false);
    expect(await world.workspace.reserveDisk('job9', 1n)).toBe(false);
    expect(await world.workspace.reserveDisk('job1', -1n)).toBe(false);
    vi.spyOn(world.files, 'freeBytes').mockResolvedValue(null);
    expect(await world.workspace.reserveDisk('job1', 1n)).toBe(false);
  });

  it('reports used and free bytes, even before the volume has any folder', async () => {
    await world.workspace.reserveDisk('job1', 100n);
    const usage = await world.workspace.diskUsage();
    expect(usage.usedBytes).toBe(100n);
    expect(usage.freeBytes).toBeGreaterThan(0n);
  });

  it('takes the advisory lock before the work, inside one transaction', async () => {
    const order: string[] = [];
    const tx = {
      $executeRaw: vi.fn((strings: readonly string[], ...values: unknown[]) => {
        order.push(`${strings.join('?')} ${String(values[0])}`);
        return Promise.resolve(1);
      }),
    };
    const prisma = prismaDouble({
      $transaction: vi.fn((work: (client: unknown) => unknown) => Promise.resolve(work(tx))),
    });
    await new HighlightMediaRepository(prisma).withDiskLock(() => {
      order.push('work');
      return Promise.resolve();
    });
    expect(order).toEqual([
      'SELECT pg_advisory_xact_lock(hashtext(?)) claw:highlight:disk',
      'work',
    ]);
  });
});

describe('assets', () => {
  it('registers, finds and opens a file of the recorded size', async () => {
    const path = await writeSource();
    const ref = await world.workspace.registerAsset(TX, asset());
    expect(await world.workspace.findAsset('job1', HighlightAssetKind.SOURCE)).toEqual(ref);
    expect(await world.workspace.listAssets('job1', HighlightAssetKind.SOURCE)).toHaveLength(1);
    expect(await world.workspace.openAsset(ref)).toBe(path);
    expect(await world.workspace.describeFile(path)).toEqual({
      bytes: 5n,
      sha256: '5994471abb01112afcc18159f6cc74b4f511b99806da59b3caf5a9c173cacfc5',
    });
  });

  it('answers ASSET_MISSING for a gone or resized file', async () => {
    const path = await writeSource('1234');
    const ref = await world.workspace.registerAsset(TX, asset());
    await expect(world.workspace.openAsset(ref)).rejects.toThrow(
      HighlightErrorCode.HIGHLIGHT_ASSET_MISSING,
    );
    await world.files.removeFile(path);
    await expect(world.workspace.openAsset(ref)).rejects.toThrow(
      HighlightErrorCode.HIGHLIGHT_ASSET_MISSING,
    );
  });

  it('refuses a link, and a folder link that leads outside the volume', async (context) => {
    const directory = await world.workspace.jobDirectory('job1');
    const outside = await createMediaWorld();
    await writeFile(join(outside.root, 'secret.mkv'), '12345');
    try {
      await symlink(outside.root, join(directory, 'out'), 'junction');
    } catch {
      context.skip();
    }
    const ref = await world.workspace.registerAsset(
      TX,
      asset({ relativePath: 'work/job1/out/secret.mkv' }),
    );
    await expect(world.workspace.openAsset(ref)).rejects.toThrow(
      HighlightErrorCode.HIGHLIGHT_ASSET_MISSING,
    );
    await world.workspace.removeJobFiles('job1');
    // The link is removed; what it pointed at is untouched.
    expect(existsSync(join(outside.root, 'secret.mkv'))).toBe(true);
    await outside.remove();
  });

  it('refuses a path outside the job and area, and another job path', async () => {
    for (const bad of [
      { relativePath: 'work/job2/source.mkv' },
      { relativePath: 'clips/job1/source.mkv' },
      { relativePath: 'work/job1/../job2/source.mkv' },
    ]) {
      await expect(world.workspace.registerAsset(TX, asset(bad))).rejects.toThrow(
        HighlightErrorCode.HIGHLIGHT_INVALID_STATE,
      );
    }
    await world.workspace.registerAsset(TX, asset());
    world.repository.assets[0]!.jobId = 'job2';
    await expect(world.workspace.registerAsset(TX, asset())).rejects.toThrow(
      HighlightErrorCode.HIGHLIGHT_INVALID_STATE,
    );
  });

  it('replaces a rebuilt work file but never revives a deleted clip', async () => {
    await world.workspace.registerAsset(TX, asset());
    world.repository.assets[0]!.deletedAt = new Date();
    await expect(world.workspace.registerAsset(TX, asset({ bytes: 9n }))).resolves.toMatchObject({
      bytes: 9n,
    });
    const clip = asset({ kind: HighlightAssetKind.CLIP_VIDEO, relativePath: 'clips/job1/a.mp4' });
    await world.workspace.registerAsset(TX, clip);
    world.repository.assets[1]!.deletedAt = new Date();
    await expect(world.workspace.registerAsset(TX, clip)).rejects.toThrow(
      HighlightErrorCode.HIGHLIGHT_INVALID_STATE,
    );
    expect(world.repository.assets[1]!.deletedAt).not.toBeNull();
  });
});

describe('removing job files', () => {
  it('succeeds where there is no volume at all (the API container)', async () => {
    await world.remove();
    await expect(world.workspace.removeJobFiles('job1')).resolves.toBeUndefined();
    await expect(
      world.workspace.removeJobFiles('job1', [
        HighlightAssetKind.SOURCE,
        HighlightAssetKind.AUDIO,
        HighlightAssetKind.FRAMES,
      ]),
    ).resolves.toBeUndefined();
  });

  it('removes only the files of the asked kinds', async () => {
    const source = await writeSource();
    const audio = join(world.root, 'work', 'job1', 'audio.wav');
    await writeFile(audio, '1');
    await world.workspace.registerAsset(TX, asset());
    await world.workspace.registerAsset(
      TX,
      asset({ kind: HighlightAssetKind.AUDIO, relativePath: 'work/job1/audio.wav', bytes: 1n }),
    );
    await world.workspace.removeJobFiles('job1', [HighlightAssetKind.AUDIO]);
    expect(existsSync(audio)).toBe(false);
    expect(existsSync(source)).toBe(true);
    expect(await world.workspace.findAsset('job1', HighlightAssetKind.AUDIO)).toBeNull();
  });

  it('removes the whole work folder for every work kind, unregistered files included', async () => {
    await writeSource();
    await mkdir(join(world.root, 'work', 'job1', 'download.part-3'));
    const clips = join(world.root, 'clips', 'job1');
    await mkdir(clips, { recursive: true });
    await world.workspace.removeJobFiles('job1', [
      HighlightAssetKind.SOURCE,
      HighlightAssetKind.AUDIO,
      HighlightAssetKind.FRAMES,
    ]);
    expect(existsSync(join(world.root, 'work', 'job1'))).toBe(false);
    expect(existsSync(clips)).toBe(true);
    await world.workspace.removeJobFiles('job1');
    expect(existsSync(clips)).toBe(false);
  });

  it('ignores an id that is not a path segment', async () => {
    await writeSource();
    await world.workspace.removeJobFiles('..');
    await world.workspace.removeJobFiles('job1/..');
    expect(existsSync(join(world.root, 'work', 'job1', 'source.mkv'))).toBe(true);
  });
});
