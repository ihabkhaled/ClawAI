import { mkdtemp, rm, writeFile, appendFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createFileTailer, type FileTailer, type FileTailerOptions } from '../log-tail-reader';

describe('createFileTailer', () => {
  let dir: string;
  let filePath: string;
  const open: FileTailer[] = [];

  // Every tailer is closed: Node fails the run when it garbage-collects an open file handle.
  function tail(file: string, options?: FileTailerOptions): FileTailer {
    const tailer = createFileTailer(file, options);
    open.push(tailer);
    return tailer;
  }

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'nginx-watcher-tailer-'));
    filePath = path.join(dir, 'access.log');
  });

  afterEach(async () => {
    await Promise.all(open.splice(0).map((tailer) => tailer.close?.()));
    await rm(dir, { recursive: true, force: true });
  });

  it('reads nothing for a file that does not exist yet', async () => {
    const tailer = tail(path.join(dir, 'missing.log'));
    expect(await tailer.readNewLines()).toEqual([]);
  });

  it('starts at the end of an existing file, so old history is never counted as a burst', async () => {
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    await writeFile(filePath, 'old-1\nold-2\n');
    const tailer = tail(filePath);
    expect(await tailer.readNewLines()).toEqual([]);
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    await appendFile(filePath, 'new-1\n');
    expect(await tailer.readNewLines()).toEqual(['new-1']);
  });

  it('reads a file that appears after the tailer started from its first line', async () => {
    const tailer = tail(filePath);
    expect(await tailer.readNewLines()).toEqual([]);
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    await writeFile(filePath, 'first\n');
    expect(await tailer.readNewLines()).toEqual(['first']);
  });

  it('reads only the lines appended since the previous call', async () => {
    // `filePath` is always this test's own `mkdtemp` fixture file, never user/network input.
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    await writeFile(filePath, 'line-1\nline-2\n');
    const tailer = tail(filePath, { fromEnd: false });

    expect(await tailer.readNewLines()).toEqual(['line-1', 'line-2']);
    expect(await tailer.readNewLines()).toEqual([]);

    // eslint-disable-next-line security/detect-non-literal-fs-filename
    await appendFile(filePath, 'line-3\nline-4\n');
    expect(await tailer.readNewLines()).toEqual(['line-3', 'line-4']);
  });

  it('carries a partial trailing line over to the next read instead of returning it early', async () => {
    // `filePath` is always this test's own `mkdtemp` fixture file, never user/network input.
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    await writeFile(filePath, 'line-1\npartial-line-sta');
    const tailer = tail(filePath, { fromEnd: false });
    expect(await tailer.readNewLines()).toEqual(['line-1']);

    // eslint-disable-next-line security/detect-non-literal-fs-filename
    await appendFile(filePath, 'rt-finished\nline-3\n');
    expect(await tailer.readNewLines()).toEqual(['partial-line-start-finished', 'line-3']);
  });

  it('restarts from the beginning when the file shrinks (rotation/truncation)', async () => {
    // `filePath` is always this test's own `mkdtemp` fixture file, never user/network input.
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    await writeFile(filePath, 'old-line-1\nold-line-2\n');
    const tailer = tail(filePath, { fromEnd: false });
    expect(await tailer.readNewLines()).toEqual(['old-line-1', 'old-line-2']);

    // eslint-disable-next-line security/detect-non-literal-fs-filename
    await writeFile(filePath, 'new-line-1\n');
    expect(await tailer.readNewLines()).toEqual(['new-line-1']);
  });
});
