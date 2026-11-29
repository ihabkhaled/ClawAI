import { mkdir, mkdtemp, readdir, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { HighlightVolumeAdapter } from '../adapters/highlight-volume.adapter';
import { isStalePartialName } from '../utilities/highlight-partial.utility';

let root: string;
let outside: string;
let volume: HighlightVolumeAdapter;

const later = (): Date => new Date(Date.now() + 60_000);

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'hl-volume-'));
  outside = await mkdtemp(join(tmpdir(), 'hl-outside-'));
  await writeFile(join(outside, 'precious.txt'), 'keep');
  await mkdir(join(root, 'work'), { recursive: true });
  volume = new HighlightVolumeAdapter(root);
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
  await rm(outside, { recursive: true, force: true });
});

describe('HighlightVolumeAdapter', () => {
  it('lists only real, old, validly named job directories', async () => {
    await mkdir(join(root, 'work', 'job1'));
    await mkdir(join(root, 'work', 'job.with.dot'));
    await writeFile(join(root, 'work', 'afile'), 'x');
    // A junction needs no privilege on Windows; elsewhere the type is ignored.
    await symlink(outside, join(root, 'work', 'linked'), 'junction');
    await expect(volume.listJobDirectories('work', later())).resolves.toEqual(['job1']);
    await expect(volume.listJobDirectories('work', new Date(0))).resolves.toEqual([]);
    await expect(volume.listJobDirectories('clips', later())).resolves.toEqual([]);
  });

  it('never follows a link out of the volume', async () => {
    await symlink(outside, join(root, 'work', 'linked'), 'junction');
    await mkdir(join(root, 'work', 'job1'));
    await symlink(outside, join(root, 'work', 'job1', 'inner'), 'junction');
    await expect(volume.removeJobDirectory('work', 'linked')).resolves.toBe(false);
    await expect(volume.removeStalePartials('linked', 99, later())).resolves.toBe(0);
    await expect(volume.removeJobDirectory('work', 'job1')).resolves.toBe(true);
    await expect(readdir(outside)).resolves.toEqual(['precious.txt']);
  });

  it('does not walk a linked area directory', async () => {
    await mkdir(join(outside, 'job9'));
    await symlink(outside, join(root, 'clips'), 'junction');
    await expect(volume.listJobDirectories('clips', later())).resolves.toEqual([]);
  });

  it.each(['..', '../outside', 'a/b', 'a\\b', '', '.', 'x'.repeat(129), 'job\u0000'])(
    'refuses the job id %j',
    async (jobId) => {
      await expect(volume.removeJobDirectory('work', jobId)).resolves.toBe(false);
      await expect(volume.removeStalePartials(jobId, 99, later())).resolves.toBe(0);
      await expect(readdir(root)).resolves.toEqual(['work']);
    },
  );

  it('removes only old partial files of an older generation', async () => {
    const job = join(root, 'work', 'job1');
    await mkdir(join(job, 'sheets'), { recursive: true });
    const names = [
      'source.mp4',
      'source.mp4.part-2',
      'source.mp4.part-3',
      'notes.part-abc',
      join('sheets', 'sheet-1.jpg.part-1'),
      'audio.wav.part-1',
    ];
    const old = new Date(Date.now() - 7_200_000);
    for (const name of names) {
      await writeFile(join(job, name), 'x');
      if (name !== 'audio.wav.part-1') await utimes(join(job, name), old, old);
    }
    const anHourAgo = new Date(Date.now() - 3_600_000);
    await expect(volume.removeStalePartials('job1', 3, anHourAgo)).resolves.toBe(2);
    await expect(readdir(job)).resolves.toEqual([
      'audio.wav.part-1',
      'notes.part-abc',
      'sheets',
      'source.mp4',
      'source.mp4.part-3',
    ]);
    await expect(readdir(join(job, 'sheets'))).resolves.toEqual([]);
  });

  it('reads the generation from the last marker', () => {
    expect(isStalePartialName('a.part-9.part-2', 3)).toBe(true);
    expect(isStalePartialName('a.part-3.webm', 4)).toBe(true);
    expect(isStalePartialName('a.part-3', 3)).toBe(false);
    expect(isStalePartialName('a.part-', 3)).toBe(false);
    expect(isStalePartialName('a.mp4', 3)).toBe(false);
  });
});
