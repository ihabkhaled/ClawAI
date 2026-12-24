import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { stageBody } from '../video-stream-staging.utility';

let directory = '';
const options = (declaredBytes: number, idleMs = 5_000) => ({
  declaredBytes,
  idleMs,
  signal: new AbortController().signal,
});

describe('stageBody', () => {
  beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'stage-spec-'));
  });
  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it('writes a body of exactly the declared size, piece by piece', async () => {
    const target = path.join(directory, 'clip.mp4');
    const pieces = [Buffer.alloc(300, 1), Buffer.alloc(300, 2), Buffer.alloc(400, 3)];
    await stageBody(Readable.from(pieces), target, options(1_000));
    expect((await readFile(target)).length).toBe(1_000);
  });

  it('refuses a longer body with 413 and a shorter one with 400', async () => {
    await expect(
      stageBody(Readable.from([Buffer.alloc(20)]), path.join(directory, 'a'), options(10)),
    ).rejects.toMatchObject({ status: 413 });
    await expect(
      stageBody(Readable.from([Buffer.alloc(5)]), path.join(directory, 'b'), options(10)),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('ends a sender that goes quiet with 400', async () => {
    const quiet = new PassThrough();
    quiet.write(Buffer.alloc(3));
    await expect(
      stageBody(quiet, path.join(directory, 'c'), options(10, 20)),
    ).rejects.toMatchObject({ status: 400 });
    quiet.destroy();
  });

  it('never replaces a file that is there', async () => {
    const target = path.join(directory, 'd');
    await stageBody(Readable.from([Buffer.alloc(4)]), target, options(4));
    await expect(
      stageBody(Readable.from([Buffer.alloc(4, 9)]), target, options(4)),
    ).rejects.toMatchObject({ status: 400 });
    expect((await stat(target)).size).toBe(4);
  });
});
