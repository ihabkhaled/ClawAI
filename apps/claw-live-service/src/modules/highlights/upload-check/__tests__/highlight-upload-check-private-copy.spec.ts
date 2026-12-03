/* eslint-disable security/detect-non-literal-fs-filename -- temp dirs created by the spec itself */
// Attack review item 1 (scan/read swap), ADR-259 amendment: the API container writes the uploads volume, so a
// file can be replaced (a new inode of the same size) the moment after it was scanned. The check therefore reads
// the upload ONCE into a worker-private, read-only copy and the sniff, the scan and ffprobe all read that copy:
// what is probed is exactly what was scanned, whatever happens to the original. The copy never outlives the check.

import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { HighlightErrorCode } from '@claw/shared-types';

import { LiveRole } from '../../../../common/enums/live-role.enum';
import { HighlightUploadCheckCopyAdapter } from '../adapters/highlight-upload-check-copy.adapter';
import { HighlightUploadCheckFilesAdapter } from '../adapters/highlight-upload-check-files.adapter';
import { HighlightClamdClient } from '../clients/highlight-clamd.client';
import { HighlightUploadCheckService } from '../services/highlight-upload-check.service';
import type { HighlightUploadClaim } from '../types/highlight-upload-check.types';
import { type FakeClamd, fakeVirusMarker, startFakeClamd } from './support/fake-clamd';

const config = {
  NODE_ENV: 'production',
  LIVE_ROLE: LiveRole.HIGHLIGHT_WORKER,
  HIGHLIGHT_UPLOAD_SCAN_DEV_SKIP: false,
};
vi.mock('../../../../app/config/app.config', () => ({ AppConfig: { get: () => config } }));

const MP4_HEAD = Buffer.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
const sha = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex');
const video = (fill: string): Buffer => {
  const data = Buffer.alloc(200_000, fill);
  MP4_HEAD.copy(data);
  return data;
};
const GOOD = {
  durationMs: 60_000,
  width: 640,
  height: 360,
  framesPerSecond: 30,
  videoCodec: 'h264',
  audioCodec: 'aac',
  hasVideo: true,
  hasAudio: true,
  formatName: 'mov,mp4,m4a,3gp,3g2,mj2',
  bytes: 200_000n,
};

let root: string;
let clamd: FakeClamd;
let probedPath = '';
let probedSha = '';
let probedMode = 0;
let afterScan: (() => Promise<void>) | undefined;

class SwappingClient extends HighlightClamdClient {
  override async scanFile(...args: Parameters<HighlightClamdClient['scanFile']>) {
    const verdict = await super.scanFile(...args);
    await afterScan?.();
    return verdict;
  }
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'highlight-copy-'));
  clamd = await startFakeClamd();
  probedPath = '';
  probedSha = '';
  probedMode = 0;
  afterScan = undefined;
});
afterEach(async () => {
  await clamd.close();
  await rm(root, { recursive: true, force: true });
});

const tool = {
  probeFile: vi.fn(async (path: string) => {
    probedPath = path;
    probedSha = sha(await readFile(path));
    probedMode = (await stat(path)).mode;
    return GOOD;
  }),
};
const service = () =>
  new HighlightUploadCheckService(
    root,
    new HighlightUploadCheckFilesAdapter(),
    new SwappingClient({ host: '127.0.0.1', port: clamd.port }),
    tool as never,
    new HighlightUploadCheckCopyAdapter(),
  );

async function place(
  id: string,
  content: Buffer,
): Promise<{ claim: HighlightUploadClaim; path: string }> {
  await mkdir(join(root, 'uploads', id), { recursive: true });
  const path = join(root, 'uploads', id, 'source.bin');
  await writeFile(path, content);
  return {
    path,
    claim: {
      id,
      sizeBytes: BigInt(content.length),
      maxSeconds: 1800,
      maxHeight: 1080,
      maxBytes: BigInt(64 * 1024 * 1024),
      generation: 3,
      attempts: 1,
      queuedAt: new Date(),
    },
  };
}
const run = (claim: HighlightUploadClaim) => service().run(claim, new AbortController().signal);
const leftovers = async (): Promise<string[]> =>
  readdir(join(root, 'work', 'upload-check')).catch(() => []);

describe('the file that is probed is the file that was scanned', () => {
  it('a file swapped for another of the same size right after the scan is not what ffprobe parses', async () => {
    const scanned = video('a');
    const { claim, path } = await place('upab12', scanned);
    afterScan = async () => {
      await writeFile(`${path}.new`, video('b'));
      await rename(`${path}.new`, path);
    };
    const outcome = await run(claim);
    expect(probedSha).toBe(sha(scanned));
    expect(probedSha).not.toBe(sha(video('b')));
    expect(outcome).toMatchObject({ kind: 'PASSED' });
    expect(outcome.kind === 'PASSED' && outcome.facts.sha256).toBe(sha(scanned));
  });

  it('ffprobe reads a private copy, not the upload: under the worker work folder, read-only', async () => {
    const { claim, path } = await place('upab13', video('a'));
    await run(claim);
    expect(probedPath).not.toBe(path);
    expect(probedPath).toContain(join(root, 'work', 'upload-check'));
    expect(probedMode & 0o222).toBe(0);
  });

  it('the scanner is given the same private copy', async () => {
    const { claim } = await place('upab14', video('a'));
    await run(claim);
    expect(Buffer.concat(clamd.received).equals(video('a'))).toBe(true);
  });

  it('a file that changes while it is copied does not pass as the size that was recorded', async () => {
    const { claim, path } = await place('upab15', video('a'));
    await writeFile(path, Buffer.concat([video('a'), Buffer.from('x')]));
    expect(await run(claim)).toEqual({
      kind: 'REFUSED',
      code: HighlightErrorCode.HIGHLIGHT_SOURCE_INCOMPLETE,
    });
    expect(tool.probeFile).not.toHaveBeenCalled();
  });
});

describe('the copy never outlives the check', () => {
  it.each([
    ['a pass', video('a')],
    ['an infected file', Buffer.concat([video('a').subarray(0, 100_000), fakeVirusMarker()])],
    ['a file that is not a video', Buffer.from('plain text '.repeat(5000))],
  ])('is gone after %s', async (_name, content) => {
    const { claim } = await place('upab16', content);
    await run(claim);
    expect(await leftovers()).toEqual([]);
  });

  it('is gone after a scanner with no verdict, and after a probe that throws', async () => {
    const { claim } = await place('upab17', video('a'));
    await clamd.close();
    expect(await run(claim)).toEqual({ kind: 'RETRY' });
    expect(await leftovers()).toEqual([]);
    clamd = await startFakeClamd();
    tool.probeFile.mockRejectedValueOnce(new Error('ffprobe exploded'));
    expect(await run(claim)).toMatchObject({ kind: 'REFUSED' });
    expect(await leftovers()).toEqual([]);
  });

  it('a new claim removes the copies of the same upload that earlier claims left, and nothing else', async () => {
    const { claim } = await place('upab18', video('a'));
    const dir = join(root, 'work', 'upload-check');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'upab18-g1.bin'), 'x');
    await writeFile(join(dir, 'upab18-g2.bin'), 'x');
    await writeFile(join(dir, 'upab18-g99.bin'), 'x');
    await writeFile(join(dir, 'other18-g1.bin'), 'x');
    await writeFile(join(dir, 'upab181-g1.bin'), 'x');
    await run({ ...claim, generation: 3 });
    expect((await readdir(dir)).sort()).toEqual([
      'other18-g1.bin',
      'upab18-g99.bin',
      'upab181-g1.bin',
    ]);
  });

  it('a copy a crashed worker left behind is removed when it is old, and a fresh one is not touched', async () => {
    const adapter = new HighlightUploadCheckCopyAdapter();
    const dir = join(root, 'work', 'upload-check');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'old-g1.bin'), 'x');
    await writeFile(join(dir, 'fresh-g1.bin'), 'x');
    const past = new Date(Date.now() - 3 * 3600_000);
    const { utimes } = await import('node:fs/promises');
    await utimes(join(dir, 'old-g1.bin'), past, past);
    await adapter.purgeStale(root, 3600_000);
    expect(await readdir(dir)).toEqual(['fresh-g1.bin']);
  });
});
