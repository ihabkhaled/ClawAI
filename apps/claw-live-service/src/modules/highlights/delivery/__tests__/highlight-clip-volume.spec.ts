import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { text } from 'node:stream/consumers';

import { HighlightErrorCode } from '@claw/shared-types';

import { HighlightAssetKind } from '../../../../generated/prisma';
import { ALICE, YoutubeHarness } from '../../youtube/__tests__/support/youtube-harness';
import { HighlightClipVolumeAdapter } from '../adapters/highlight-clip-volume.adapter';

let root: string;
let source: string;
let store: HighlightClipVolumeAdapter;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'wp8-store-'));
  source = join(root, 'video.mp4');
  await writeFile(source, '0123456789');
  store = new HighlightClipVolumeAdapter(root);
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

function put(fileName = 'r1-g1.mp4', jobId = 'job1', signal = new AbortController().signal) {
  return store.put({
    jobId,
    kind: HighlightAssetKind.CLIP_VIDEO,
    fileName,
    sourcePath: source,
    signal,
  });
}

describe('the clip volume', () => {
  it('copies a file under its final name with its size and digest', async () => {
    await expect(put()).resolves.toEqual({
      relativePath: 'clips/job1/r1-g1.mp4',
      bytes: 10n,
      sha256: createHash('sha256').update('0123456789').digest('hex'),
    });
    expect(await readdir(join(root, 'clips', 'job1'))).toEqual(['r1-g1.mp4']);
    // Writing the same name again replaces it.
    await writeFile(source, 'new');
    await put();
    await expect(readFile(join(root, 'clips', 'job1', 'r1-g1.mp4'), 'utf8')).resolves.toBe('new');
  });

  it('leaves no partial file when it is aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(put('r1-g1.mp4', 'job1', controller.signal)).rejects.toThrow();
    expect(await readdir(join(root, 'clips', 'job1'))).toEqual([]);
  });

  it.each([
    ['../escape.mp4', 'job1'],
    ['a/b.mp4', 'job1'],
    ['.hidden.mp4', 'job1'],
    ['r1.exe', 'job1'],
    ['r1.jpg', 'job1'],
    ['r1.mp4', '..'],
    ['r1.mp4', 'a/b'],
  ])('refuses to write %s for job %s', async (fileName, jobId) => {
    await expect(put(fileName, jobId)).rejects.toThrow(RangeError);
  });

  // ADR-249: the wipe deletes files whatever is going on. A download that already started must
  // finish whole, and nothing new may be opened. (Linux keeps an unlinked file readable.)
  it.skipIf(process.platform === 'win32')(
    'finishes a download that was running when the file was deleted, and starts no new one',
    async () => {
      await writeFile(source, 'x'.repeat(4 * 1024 * 1024));
      const { relativePath } = await put();
      const running = await store.openRange(relativePath, null);

      await store.delete(relativePath);
      await rm(join(root, 'clips', 'job1'), { recursive: true, force: true });

      await expect(text(running.stream)).resolves.toHaveLength(4 * 1024 * 1024);
      await expect(store.openRange(relativePath, null)).rejects.toMatchObject({
        code: HighlightErrorCode.HIGHLIGHT_ASSET_MISSING,
      });
    },
  );

  it('streams a whole file or one range of it', async () => {
    const { relativePath } = await put();
    const whole = await store.openRange(relativePath, null);
    expect(whole).toMatchObject({ totalBytes: 10, start: 0, end: 9 });
    await expect(text(whole.stream)).resolves.toBe('0123456789');
    const middle = await store.openRange(relativePath, { start: 2, end: 4 });
    await expect(text(middle.stream)).resolves.toBe('234');
    const tail = await store.openRange(relativePath, { start: 7, end: null });
    await expect(text(tail.stream)).resolves.toBe('789');
  });

  it.each([
    'clips/job1/missing.mp4',
    'clips/job2/r1-g1.mp4',
    'work/job1/r1-g1.mp4',
    'clips/../video.mp4',
    'clips/job1/../../video.mp4',
    '/etc/passwd',
    'clips/job1/r1-g1.mp4/x',
  ])('has no file at %s', async (relativePath) => {
    await put();
    await expect(store.openRange(relativePath, null)).rejects.toMatchObject({
      code: HighlightErrorCode.HIGHLIGHT_ASSET_MISSING,
    });
  });

  it('refuses a range outside the file', async () => {
    const { relativePath } = await put();
    await expect(store.openRange(relativePath, { start: 10, end: null })).rejects.toMatchObject({
      code: HighlightErrorCode.HIGHLIGHT_ASSET_MISSING,
    });
  });

  it('deletes idempotently and only its own paths', async () => {
    const { relativePath } = await put();
    await store.delete(relativePath);
    await store.delete(relativePath);
    await store.delete('clips/other/r1.mp4');
    await expect(store.delete('clips/job1/../../video.mp4')).rejects.toThrow(RangeError);
    await expect(readFile(source, 'utf8')).resolves.toBe('0123456789');
  });

  it('never follows a linked job directory', async () => {
    const outside = join(root, 'outside');
    await mkdir(outside);
    await writeFile(join(outside, 'r1-g1.mp4'), 'secret');
    await mkdir(join(root, 'clips'), { recursive: true });
    // A directory junction needs no privilege on Windows; on Linux this is a symlink.
    await symlink(outside, join(root, 'clips', 'linked'), 'junction');
    await expect(store.openRange('clips/linked/r1-g1.mp4', null)).rejects.toMatchObject({
      code: HighlightErrorCode.HIGHLIGHT_ASSET_MISSING,
    });
    await store.delete('clips/linked/r1-g1.mp4');
    await expect(put('r1-g1.mp4', 'linked')).rejects.toThrow();
    await expect(readFile(join(outside, 'r1-g1.mp4'), 'utf8')).resolves.toBe('secret');
  });
});

// The one contract between delivery and the uploader: `openRange` answers the size of the WHOLE
// file in `totalBytes`, whatever range was asked for. Both sides are the real classes here: this
// adapter on a temporary folder and the uploader of the youtube module.
describe('the youtube uploader reading the real clip volume', () => {
  const BYTES = 'the-whole-clip-file-0123456789';
  let world: YoutubeHarness;
  let clipId: string;
  let clipPath: string;

  beforeEach(async () => {
    world = await YoutubeHarness.start(new HighlightClipVolumeAdapter(root));
    await world.configureApp();
    world.linkChannel(ALICE);
    const seeded = world.seedJob(ALICE, { bytes: BYTES });
    clipId = seeded.clipIds[0] ?? '';
    clipPath = join(root, 'clips', seeded.jobId, `${clipId}-PORTRAIT-asset.mp4`);
    await mkdir(dirname(clipPath), { recursive: true });
    await writeFile(clipPath, BYTES);
  });

  afterEach(async () => {
    await world.stop();
  });

  it('reads the same total size for a range, and sends every byte once', async () => {
    await world.publish(ALICE, clipId, `acc-${ALICE}`);

    await world.tick();

    expect(world.google.uploadedBytes().toString()).toBe(BYTES);
    expect(world.google.calls('chunk')).toHaveLength(Math.ceil(BYTES.length / 4));
    expect(world.db.highlightPublication.rows[0]).toMatchObject({
      status: 'PROCESSING',
      videoId: 'video-1',
      bytesSent: BigInt(BYTES.length),
    });
  });

  it.each([
    ['grew', `${BYTES}-more`],
    ['shrank', BYTES.slice(0, 9)],
  ])('sends nothing of a file that %s after it was recorded', async (_name, changed) => {
    await world.publish(ALICE, clipId, `acc-${ALICE}`);
    await writeFile(clipPath, changed);

    await world.tick();

    expect(world.google.calls('chunk')).toHaveLength(0);
    expect(world.db.highlightPublication.rows[0]?.['videoId'] ?? null).toBeNull();
  });
});
