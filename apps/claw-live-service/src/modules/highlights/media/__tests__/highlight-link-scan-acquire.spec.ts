/* eslint-disable security/detect-non-literal-fs-filename -- a temp dir created by the spec itself */
// ACQUIRE of a LINK source and the scan of what yt-dlp produced (audit gap G3, ADR-259 amendment): the finished
// file is sniffed and scanned in the isolated worker BEFORE ffprobe or ffmpeg read a byte. Infected is refused and
// deleted; a scanner with no verdict retries and never goes on; an upload (scanned by its own check) and a source
// an earlier run already recorded are not scanned again.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { HighlightErrorCode, HighlightSourceKind, HighlightStage } from '@claw/shared-types';

import { HighlightAssetKind } from '../../../../generated/prisma';
import { HIGHLIGHT_CLAMD_MAX_STREAM_BYTES } from '../../contracts/constants/highlight-policy.constants';
import { HighlightUnitOutcomeKind } from '../../contracts/enums/highlight-unit-outcome-kind.enum';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { StageContext, WorkUnit } from '../../contracts/types/highlight-stage.types';
import { HighlightAcquireStageService } from '../services/highlight-acquire-stage.service';
import { HighlightUploadSourceService } from '../services/highlight-upload-source.service';
import { hashingScanner } from './support/hashing-scanner';
import { createMediaWorld, TX } from './support/highlight-media-world';

const GIB = 1024 ** 3;
let world: Awaited<ReturnType<typeof createMediaWorld>>;
const registry = { register: vi.fn(), missingStages: vi.fn() };
const calls: string[] = [];
const tool = { download: vi.fn(), probeFile: vi.fn() };
const hashing = hashingScanner();
const scanner = { scanDownloaded: vi.fn() };
const info = {
  durationMs: 600_000,
  width: 1920,
  height: 1080,
  framesPerSecond: 30,
  videoCodec: 'h264',
  audioCodec: 'aac',
  formatName: 'matroska,webm',
  hasVideo: true,
  hasAudio: true,
  bytes: 5n,
};
const linkJob = {
  id: 'job1',
  userId: 'alice',
  sourceUrl: 'https://youtu.be/x',
  sourceIdentity: 'id-1',
  watchUrl: 'https://www.youtube.com/watch?v=x',
  sourceKind: HighlightSourceKind.LINK,
  durationMs: 600_000,
};
const context = (job: Record<string, unknown> = {}) =>
  ({
    lease: { jobId: 'job1', generation: 3, owner: 'w' },
    job: { ...linkJob, ...job },
    policy: { maxSourceBytes: 8 * GIB, maxSourceHeight: 1080 },
    plan: { maxSourceSeconds: 3600 },
  }) as unknown as StageContext;
const unit = () => ({ input: {} }) as unknown as WorkUnit;
const signal = new AbortController().signal;
const none = () => {};

beforeEach(async () => {
  world = await createMediaWorld({ diskBudgetBytes: 100 * GIB });
  calls.length = 0;
  tool.download.mockReset().mockImplementation(async () => {
    calls.push('download');
    return { path: await sourceFile(), info };
  });
  tool.probeFile.mockReset().mockImplementation(() => {
    calls.push('probe');
    return Promise.resolve(info);
  });
  scanner.scanDownloaded.mockReset().mockImplementation((path: string) => {
    calls.push('scan');
    return hashing.scanDownloaded(path);
  });
});

afterEach(async () => {
  await world.remove();
});

async function sourceFile(content = '12345'): Promise<string> {
  const path = join(await world.workspace.jobDirectory('job1'), 'source.mkv');
  await writeFile(path, content);
  return path;
}

const acquire = (withScanner = true, uploads?: HighlightUploadSourceService) =>
  new HighlightAcquireStageService(
    world.root,
    world.files,
    tool as never,
    world.workspace,
    registry as never,
    uploads,
    withScanner ? (scanner as never) : undefined,
  );
const run = (stage = acquire(), job: Record<string, unknown> = {}) =>
  stage.runUnit(context(job), unit(), signal, none);
const exists = (path: string): Promise<boolean> =>
  readFile(path).then(
    () => true,
    () => false,
  );

describe('the scan sits between the download and ffprobe', () => {
  it('downloads, scans, probes, in that order, and records the source', async () => {
    const outcome = await run();
    expect(outcome.kind).toBe(HighlightUnitOutcomeKind.DONE);
    expect(calls).toEqual(['download', 'scan', 'probe']);
    expect(scanner.scanDownloaded).toHaveBeenCalledWith(
      join(world.root, 'work', 'job1', 'source.mkv'),
      // The scan service applies the scanner's own limit (2 GiB minus 3) itself: it is given the policy's cap.
      { maxBytes: BigInt(8 * GIB) },
      signal,
    );
  });

  it('never asks yt-dlp for more than the scanner can take (it would only refuse the file at the end)', async () => {
    await run();
    expect(tool.download).toHaveBeenCalledWith(
      expect.objectContaining({ maxBytes: BigInt(HIGHLIGHT_CLAMD_MAX_STREAM_BYTES) }),
      signal,
      none,
    );
  });

  it('keeps the policy cap when it is the smaller one', async () => {
    const stage = acquire();
    const small = context();
    (small.policy as unknown as { maxSourceBytes: number }).maxSourceBytes = 1000;
    await stage.runUnit(small, unit(), signal, none);
    expect(tool.download).toHaveBeenCalledWith(
      expect.objectContaining({ maxBytes: 1000n }),
      signal,
      none,
    );
    expect(scanner.scanDownloaded).toHaveBeenCalledWith(
      expect.any(String),
      { maxBytes: 1000n },
      signal,
    );
  });
});

describe('a size limit that WE introduced does not cost the user a job (owner decision 2026-12-03)', () => {
  it('a download that overflows the scannable size, under a policy that allows more, is the scan-limit code', async () => {
    tool.download.mockRejectedValue(
      new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE),
    );
    expect(await run()).toEqual({
      kind: HighlightUnitOutcomeKind.FAIL,
      errorCode: HighlightErrorCode.HIGHLIGHT_SOURCE_SCAN_LIMIT,
    });
  });

  it('under a policy that is itself the smaller cap, too large stays user-owned', async () => {
    tool.download.mockRejectedValue(
      new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE),
    );
    const small = context();
    (small.policy as unknown as { maxSourceBytes: number }).maxSourceBytes = 1000;
    expect(await acquire().runUnit(small, unit(), signal, none)).toEqual({
      kind: HighlightUnitOutcomeKind.FAIL,
      errorCode: HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE,
    });
  });
});

describe('an infected or unusable download', () => {
  it('fails the job with the infected code, deletes the file and never reaches ffprobe', async () => {
    scanner.scanDownloaded.mockRejectedValue(
      new HighlightError(HighlightErrorCode.HIGHLIGHT_UPLOAD_INFECTED),
    );
    const path = join(world.root, 'work', 'job1', 'source.mkv');
    expect(await run()).toEqual({
      kind: HighlightUnitOutcomeKind.FAIL,
      errorCode: HighlightErrorCode.HIGHLIGHT_UPLOAD_INFECTED,
    });
    expect(await exists(path)).toBe(false);
    expect(tool.probeFile).not.toHaveBeenCalled();
  });

  it.each([
    HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED,
    HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE,
    HighlightErrorCode.HIGHLIGHT_SOURCE_FAILED,
  ])('deletes the file the scan step refused with %s', async (code) => {
    scanner.scanDownloaded.mockRejectedValue(new HighlightError(code));
    await run();
    expect(await exists(join(world.root, 'work', 'job1', 'source.mkv'))).toBe(false);
    expect(tool.probeFile).not.toHaveBeenCalled();
  });
});

describe('a scanner with no verdict never lets the file on', () => {
  const down = (): Promise<void> =>
    Promise.reject(new HighlightError(HighlightErrorCode.HIGHLIGHT_UPLOAD_SCAN_UNAVAILABLE));

  it('retries the unit, keeps the file and probes nothing', async () => {
    scanner.scanDownloaded.mockImplementation(down);
    expect(await run()).toEqual({
      kind: HighlightUnitOutcomeKind.RETRY,
      errorCode: HighlightErrorCode.HIGHLIGHT_UPLOAD_SCAN_UNAVAILABLE,
    });
    expect(await exists(join(world.root, 'work', 'job1', 'source.mkv'))).toBe(true);
    expect(tool.probeFile).not.toHaveBeenCalled();
    expect(world.repository.assets).toHaveLength(0);
  });

  it('the retry scans the file it already has, instead of downloading it again', async () => {
    scanner.scanDownloaded.mockImplementationOnce(down);
    await run();
    expect(tool.download).toHaveBeenCalledTimes(1);
    const outcome = await run();
    expect(outcome.kind).toBe(HighlightUnitOutcomeKind.DONE);
    expect(tool.download).toHaveBeenCalledTimes(1);
    expect(scanner.scanDownloaded).toHaveBeenCalledTimes(2);
    expect(tool.probeFile).toHaveBeenCalledTimes(1);
  });

  it('a file that is not the one the scanner cleared (swapped after the scan) is deleted and never recorded', async () => {
    scanner.scanDownloaded.mockResolvedValue({ sha256: 'f'.repeat(64) });
    expect(await run()).toEqual({
      kind: HighlightUnitOutcomeKind.FAIL,
      errorCode: HighlightErrorCode.HIGHLIGHT_SOURCE_UNREADABLE,
    });
    expect(await exists(join(world.root, 'work', 'job1', 'source.mkv'))).toBe(false);
  });

  it('a stale SOURCE row (the file was found changed or gone) downloads again instead of reusing a leftover file', async () => {
    await sourceFile('leftover');
    await world.workspace.registerAsset(TX, {
      jobId: 'job1',
      kind: HighlightAssetKind.SOURCE,
      relativePath: 'work/job1/source.mkv',
      bytes: 99n,
      sha256: 'a'.repeat(64),
      producerStage: HighlightStage.ACQUIRE,
      expiresAt: null,
    });
    await run();
    expect(tool.download).toHaveBeenCalledTimes(1);
  });

  it('a build with no scanner at all retries and never proceeds unscanned', async () => {
    expect(await run(acquire(false))).toEqual({
      kind: HighlightUnitOutcomeKind.RETRY,
      errorCode: HighlightErrorCode.HIGHLIGHT_UPLOAD_SCAN_UNAVAILABLE,
    });
    expect(tool.probeFile).not.toHaveBeenCalled();
  });

  it('lets an abort reach the engine', async () => {
    scanner.scanDownloaded.mockRejectedValue(new Error('PROCESS_ABORTED'));
    await expect(run()).rejects.toThrow('PROCESS_ABORTED');
  });
});

describe('what is not scanned here, because it already was', () => {
  it('a source an earlier run recorded is whole and is not downloaded or scanned again', async () => {
    const path = await sourceFile();
    await world.workspace.registerAsset(TX, {
      jobId: 'job1',
      kind: HighlightAssetKind.SOURCE,
      relativePath: 'work/job1/source.mkv',
      bytes: 5n,
      sha256: 'a'.repeat(64),
      producerStage: HighlightStage.ACQUIRE,
      expiresAt: null,
    });
    expect((await run()).kind).toBe(HighlightUnitOutcomeKind.DONE);
    expect(await exists(path)).toBe(true);
    expect(tool.download).not.toHaveBeenCalled();
    expect(scanner.scanDownloaded).not.toHaveBeenCalled();
  });

  it('an uploaded video file went through the upload check: no second scan, and no scanner needed', async () => {
    const data = Buffer.from('an uploaded video, as bytes');
    const directory = join(world.root, 'uploads', 'upl1');
    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, 'source.bin'), data);
    const { createHash } = await import('node:crypto');
    const identity = createHash('sha256').update(data).digest('hex');
    const uploads = new HighlightUploadSourceService(world.root, world.files);
    const job = {
      sourceKind: HighlightSourceKind.UPLOAD,
      sourceUploadId: 'upl1',
      sourceIdentity: identity,
      watchUrl: 'upload:upl1',
    };
    expect((await run(acquire(true, uploads), job)).kind).toBe(HighlightUnitOutcomeKind.DONE);
    expect((await run(acquire(false, uploads), job)).kind).toBe(HighlightUnitOutcomeKind.DONE);
    expect(scanner.scanDownloaded).not.toHaveBeenCalled();
    expect(tool.download).not.toHaveBeenCalled();
  });
});
