// PREFLIGHT and ACQUIRE for a job from an uploaded video file (ADR-254): the file is verified
// again, copied into the job's work folder and recorded as the SOURCE asset; no download tool is
// called and nothing of the upload is written, moved or deleted by the worker.

import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { HighlightErrorCode, HighlightSourceKind, HighlightStage } from '@claw/shared-types';

import { HighlightAssetKind } from '../../../../generated/prisma';
import { HighlightProbeScope } from '../../contracts/enums/highlight-probe-scope.enum';
import { HighlightUnitOutcomeKind } from '../../contracts/enums/highlight-unit-outcome-kind.enum';
import type { StageContext, WorkUnit } from '../../contracts/types/highlight-stage.types';
import { HighlightAcquireStageService } from '../services/highlight-acquire-stage.service';
import { HighlightPreflightStageService } from '../services/highlight-preflight-stage.service';
import { HighlightUploadSourceService } from '../services/highlight-upload-source.service';
import { isHighlightWatchUrl } from '../utilities/highlight-source-url.utility';
import { hashingScanner } from './support/hashing-scanner';
import { createMediaWorld, TX } from './support/highlight-media-world';

const GIB = 1024 ** 3;
const DATA = Buffer.from('an uploaded video, as bytes');
const IDENTITY = createHash('sha256').update(DATA).digest('hex');
const UPLOAD = 'upl1';

let world: Awaited<ReturnType<typeof createMediaWorld>>;
const registry = { register: vi.fn(), missingStages: vi.fn() };
const probes = { inspect: vi.fn() };
const tool = { download: vi.fn(), probeFile: vi.fn() };
const info = {
  durationMs: 600_000,
  width: 1920,
  height: 1080,
  framesPerSecond: 30,
  videoCodec: 'h264',
  audioCodec: 'aac',
  formatName: 'mov,mp4,m4a,3gp,3g2,mj2',
  hasVideo: true,
  hasAudio: true,
  bytes: BigInt(DATA.length),
};
const baseJob = {
  id: 'job1',
  userId: 'alice',
  sourceUrl: `upload:${UPLOAD}`,
  watchUrl: `upload:${UPLOAD}`,
  sourceIdentity: IDENTITY,
  sourceKind: HighlightSourceKind.UPLOAD,
  sourceUploadId: UPLOAD,
  durationMs: 600_000,
};
const context = (job: Record<string, unknown> = {}, policy: Record<string, unknown> = {}) =>
  ({
    lease: { jobId: 'job1', generation: 3, owner: 'w' },
    job: { ...baseJob, ...job },
    policy: { maxSourceBytes: 8 * GIB, maxSourceHeight: 1080, ...policy },
    plan: { maxSourceSeconds: 3600 },
  }) as unknown as StageContext;
const unit = () => ({ input: {} }) as unknown as WorkUnit;
const signal = new AbortController().signal;
const none = () => {};

beforeEach(async () => {
  world = await createMediaWorld({ diskBudgetBytes: 100 * GIB });
  registry.register.mockClear();
  probes.inspect.mockReset();
  tool.download.mockReset();
  tool.probeFile.mockReset().mockResolvedValue(info);
});

afterEach(async () => {
  await world.remove();
});

const uploads = () => new HighlightUploadSourceService(world.root, world.files);
// A link job is scanned (G3, highlight-link-scan-acquire.spec.ts); here the scanner is a clean fake.
const scanner = hashingScanner();
const acquire = (withUploads = true) =>
  new HighlightAcquireStageService(
    world.root,
    world.files,
    tool as never,
    world.workspace,
    registry as never,
    withUploads ? uploads() : undefined,
    scanner as never,
  );
const preflight = () =>
  new HighlightPreflightStageService(
    probes as never,
    world.workspace,
    world.policy as never,
    registry as never,
    uploads(),
  );

async function putUpload(data: Buffer = DATA): Promise<string> {
  const directory = join(world.root, 'uploads', UPLOAD);
  await mkdir(directory, { recursive: true });
  const path = join(directory, 'source.bin');
  await writeFile(path, data);
  return path;
}

describe('PREFLIGHT of an uploaded file', () => {
  it('checks the file is there and reserves the disk for its real size, without probing a link', async () => {
    await putUpload();
    const outcome = await preflight().runUnit(context(), unit(), signal);
    expect(outcome.kind).toBe(HighlightUnitOutcomeKind.DONE);
    expect(probes.inspect).not.toHaveBeenCalled();
    expect(await world.workspace.reservedBytes('job1')).toBeGreaterThan(0n);
  });

  it('fails a job whose file is gone, and one whose file is past the policy cap', async () => {
    expect(await preflight().runUnit(context(), unit(), signal)).toEqual({
      kind: HighlightUnitOutcomeKind.FAIL,
      errorCode: HighlightErrorCode.HIGHLIGHT_SOURCE_EXPIRED,
    });
    await putUpload();
    expect(await preflight().runUnit(context({}, { maxSourceBytes: 4 }), unit(), signal)).toEqual({
      kind: HighlightUnitOutcomeKind.FAIL,
      errorCode: HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE,
    });
  });

  it('retries a full disk', async () => {
    await putUpload();
    world.config.diskBudgetBytes = 1;
    expect(await preflight().runUnit(context(), unit(), signal)).toEqual({
      kind: HighlightUnitOutcomeKind.RETRY,
      errorCode: HighlightErrorCode.HIGHLIGHT_DISK_UNAVAILABLE,
    });
  });

  it('goes on when only the copy is left (the API already released the upload)', async () => {
    await world.workspace.registerAsset(TX, {
      jobId: 'job1',
      kind: HighlightAssetKind.SOURCE,
      relativePath: 'work/job1/source.mp4',
      bytes: 5n,
      sha256: 'a'.repeat(64),
      producerStage: HighlightStage.ACQUIRE,
      expiresAt: null,
    });
    expect((await preflight().runUnit(context(), unit(), signal)).kind).toBe(
      HighlightUnitOutcomeKind.DONE,
    );
  });
});

describe('ACQUIRE of an uploaded file', () => {
  it('copies, verifies and records the SOURCE asset, never calls the download tool, never touches the upload', async () => {
    const uploaded = await putUpload();
    const stage = acquire();
    const outcome = await stage.runUnit(context(), unit(), signal, none);
    expect(outcome.kind).toBe(HighlightUnitOutcomeKind.DONE);
    expect(tool.download).not.toHaveBeenCalled();
    expect(await readFile(join(world.root, 'work', 'job1', 'source.mp4'))).toEqual(DATA);
    // The upload is the API's: unchanged here.
    expect(await readFile(uploaded)).toEqual(DATA);
    await stage.persist(TX, context(), unit(), outcome);
    expect(world.repository.assets[0]).toMatchObject({
      kind: HighlightAssetKind.SOURCE,
      relativePath: 'work/job1/source.mp4',
      bytes: BigInt(DATA.length),
      sha256: IDENTITY,
      producerStage: HighlightStage.ACQUIRE,
    });
    expect(await readdir(join(world.root, 'work', 'job1'))).toEqual(['source.mp4']);
  });

  it('names the work file after the container, not after anything the user typed', async () => {
    await putUpload();
    tool.probeFile.mockResolvedValue({ ...info, formatName: 'matroska,webm' });
    await acquire().runUnit(context(), unit(), signal, none);
    expect(await readdir(join(world.root, 'work', 'job1'))).toEqual(['source.webm']);
  });

  it('replays without the upload: the recorded copy is reused', async () => {
    await putUpload();
    const stage = acquire();
    const outcome = await stage.runUnit(context(), unit(), signal, none);
    await stage.persist(TX, context(), unit(), outcome);
    await world.files.removeTree(join(world.root, 'uploads'));
    tool.probeFile.mockClear();
    expect((await acquire().runUnit(context(), unit(), signal, none)).kind).toBe(
      HighlightUnitOutcomeKind.DONE,
    );
    expect(tool.download).not.toHaveBeenCalled();
  });

  it('refuses a file that changed since the API signed it, and keeps no copy', async () => {
    await putUpload(Buffer.from('somebody changed these bytes'));
    expect(await acquire().runUnit(context(), unit(), signal, none)).toEqual({
      kind: HighlightUnitOutcomeKind.FAIL,
      errorCode: HighlightErrorCode.HIGHLIGHT_SOURCE_UNREADABLE,
    });
    expect(await readdir(join(world.root, 'work', 'job1'))).toEqual([]);
  });

  it('copies and verifies the hash FIRST, then probes the copy: no tool ever opens the API-writable upload (attack review item 1)', async () => {
    const uploaded = await putUpload();
    const probed: string[] = [];
    tool.probeFile.mockImplementation((path: string) => {
      probed.push(path);
      return Promise.resolve(info);
    });
    await acquire().runUnit(context(), unit(), signal, none);
    expect(probed.length).toBeGreaterThan(0);
    expect(probed).not.toContain(uploaded);
    for (const path of probed) expect(path).toContain(join(world.root, 'work', 'job1'));
  });

  it('a file swapped after the check is never probed at all: the hash is compared before any parser reads it', async () => {
    await putUpload(Buffer.from('somebody changed these bytes'));
    await acquire().runUnit(context(), unit(), signal, none);
    expect(tool.probeFile).not.toHaveBeenCalled();
  });

  it('probes an upload with the upload scope (mp4/mov and matroska/webm only)', async () => {
    await putUpload();
    await acquire().runUnit(context(), unit(), signal, none);
    for (const call of tool.probeFile.mock.calls) expect(call[2]).toBe(HighlightProbeScope.UPLOAD);
  });

  it('applies the plan and policy limits again', async () => {
    await putUpload();
    tool.probeFile.mockResolvedValue({ ...info, durationMs: 4000 * 1000 });
    expect(
      await acquire().runUnit(context({ durationMs: 4000 * 1000 }), unit(), signal, none),
    ).toEqual({
      kind: HighlightUnitOutcomeKind.FAIL,
      errorCode: HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LONG,
    });
    tool.probeFile.mockResolvedValue({ ...info, width: 3840, height: 2160 });
    expect(await acquire().runUnit(context(), unit(), signal, none)).toMatchObject({
      errorCode: HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE,
    });
  });

  it('stops a copy past the size cap and removes the partial file', async () => {
    await putUpload();
    expect(
      await acquire().runUnit(context({}, { maxSourceBytes: 5 }), unit(), signal, none),
    ).toEqual({
      kind: HighlightUnitOutcomeKind.FAIL,
      errorCode: HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE,
    });
    expect(await readdir(join(world.root, 'work', 'job1')).catch(() => [])).toEqual([]);
  });

  it('fails a job whose upload is gone, and one with no upload service or id', async () => {
    expect(await acquire().runUnit(context(), unit(), signal, none)).toEqual({
      kind: HighlightUnitOutcomeKind.FAIL,
      errorCode: HighlightErrorCode.HIGHLIGHT_SOURCE_EXPIRED,
    });
    await putUpload();
    const unsupported = {
      kind: HighlightUnitOutcomeKind.FAIL,
      errorCode: HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED,
    };
    expect(await acquire(false).runUnit(context(), unit(), signal, none)).toEqual(unsupported);
    expect(
      await acquire().runUnit(context({ sourceUploadId: null }), unit(), signal, none),
    ).toEqual(unsupported);
    expect(tool.download).not.toHaveBeenCalled();
  });

  it('never follows a link planted in the upload folder', async () => {
    const directory = join(world.root, 'uploads', UPLOAD);
    await mkdir(directory, { recursive: true });
    const secret = join(world.root, 'secret.txt');
    await writeFile(secret, 'not for the job');
    try {
      await symlink(secret, join(directory, 'source.bin'));
    } catch {
      return; // no permission to make links on this system
    }
    expect(await acquire().runUnit(context(), unit(), signal, none)).toMatchObject({
      kind: HighlightUnitOutcomeKind.FAIL,
      errorCode: HighlightErrorCode.HIGHLIGHT_SOURCE_EXPIRED,
    });
    expect(await readdir(join(world.root, 'work', 'job1')).catch(() => [])).toEqual([]);
  });

  it('lets an abort reach the engine', async () => {
    await putUpload();
    tool.probeFile.mockRejectedValue(new Error('PROCESS_ABORTED'));
    await expect(acquire().runUnit(context(), unit(), signal, none)).rejects.toThrow(
      'PROCESS_ABORTED',
    );
  });
});

describe('the download tool and an upload address', () => {
  it('would never be given upload:<id>: it is not a watch URL', () => {
    expect(isHighlightWatchUrl(`upload:${UPLOAD}`)).toBe(false);
  });

  it('a LINK job still downloads', async () => {
    tool.download.mockImplementation(async () => {
      const path = join(await world.workspace.jobDirectory('job1'), 'source.mkv');
      await writeFile(path, DATA);
      return { path, info };
    });
    const link = context({
      sourceKind: HighlightSourceKind.LINK,
      sourceUploadId: null,
      watchUrl: 'https://www.youtube.com/watch?v=x',
      sourceIdentity: 'id-1',
    });
    expect((await acquire().runUnit(link, unit(), signal, none)).kind).toBe(
      HighlightUnitOutcomeKind.DONE,
    );
    expect(tool.download).toHaveBeenCalledTimes(1);
  });
});
