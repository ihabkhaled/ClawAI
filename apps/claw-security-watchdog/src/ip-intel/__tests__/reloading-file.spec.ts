/* eslint-disable security/detect-non-literal-fs-filename -- a temporary folder this test makes. */
import { mkdtemp, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type * as FsPromises from 'node:fs/promises';
import { afterEach, describe, expect, it, vi } from 'vitest';

const failing = { reads: 0 };

vi.mock('node:fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof FsPromises>();
  return {
    ...real,
    readFile: vi.fn(async (...args: Parameters<typeof real.readFile>) => {
      if (failing.reads > 0) {
        failing.reads -= 1;
        throw new Error('busy');
      }
      return real.readFile(...args);
    }),
  };
});

const { createReloadingFile } = await import('../reloading-file');
const folders: string[] = [];

afterEach(async () => {
  await Promise.all(folders.splice(0).map((folder) => rm(folder, { recursive: true })));
});

describe('a reloading file', () => {
  it('reads again after a failed read, even though the file did not change', async () => {
    const folder = await mkdtemp(path.join(tmpdir(), 'wd-reload-'));
    folders.push(folder);
    const file = path.join(folder, 'list.txt');
    await writeFile(file, 'content');
    const info = await stat(file);
    await utimes(file, info.atime, info.mtime);
    const load = createReloadingFile((text) => text, 1_000);
    failing.reads = 1;

    expect(await load(file)).toBeNull();
    expect(await load(file)).toBe('content');
  });
});
