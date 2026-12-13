import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { HighlightErrorCode, HighlightStage } from '@claw/shared-types';

import { HighlightAssetKind } from '../../../../generated/prisma';
import { HIGHLIGHT_CLAMD_MAX_STREAM_BYTES } from '../../contracts/constants/highlight-policy.constants';
import { HighlightUnitOutcomeKind } from '../../contracts/enums/highlight-unit-outcome-kind.enum';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { StageContext, WorkUnit } from '../../contracts/types/highlight-stage.types';
import { HighlightAcquireStageService } from '../services/highlight-acquire-stage.service';
import { HighlightPreflightStageService } from '../services/highlight-preflight-stage.service';
import { HighlightScanStageService } from '../services/highlight-scan-stage.service';
import { hashingScanner } from './support/hashing-scanner';
import { createMediaWorld, TX } from './support/highlight-media-world';

const GIB = 1024 ** 3;

let world: Awaited<ReturnType<typeof createMediaWorld>>;
const registry = { register: vi.fn(), missingStages: vi.fn() };
const probes = { inspect: vi.fn() };
const tool = { download: vi.fn(), probeFile: vi.fn(), scan: vi.fn() };

const info = {
  durationMs: 600_000,
  width: 1920,
  height: 1080,
  framesPerSecond: 30,
  videoCodec: 'h264',
  audioCodec: 'aac',
  hasVideo: true,
  hasAudio: true,
  bytes: 5n,
};

const ctx = {
  lease: { jobId: 'job1', generation: 3, owner: 'w' },
  job: {
    id: 'job1',
    userId: 'alice',
    sourceUrl: 'https://youtu.be/x',
    sourceIdentity: 'id-1',
    watchUrl: 'https://www.youtube.com/watch?v=x',
    durationMs: 600_000,
  },
  policy: { maxSourceBytes: 8 * GIB, maxSourceHeight: 1080 },
  plan: { maxSourceSeconds: 3600 },
} as unknown as StageContext;

const unit = (input: unknown = {}) => ({ input }) as unknown as WorkUnit;
const signal = new AbortController().signal;
const none = () => {};

beforeEach(async () => {
  world = await createMediaWorld({ diskBudgetBytes: 100 * GIB });
  registry.register.mockClear();
  probes.inspect.mockReset();
  tool.download.mockReset();
  tool.probeFile.mockReset().mockResolvedValue(info);
  tool.scan.mockReset();
});

afterEach(async () => {
  await world.remove();
});

const preflight = () =>
  new HighlightPreflightStageService(
    probes as never,
    world.workspace,
    world.policy as never,
    registry as never,
  );
// A link download is scanned before it is probed (G3, highlight-link-scan-acquire.spec.ts): a clean fake here.
const scanner = hashingScanner();
const acquire = () =>
  new HighlightAcquireStageService(
    world.root,
    world.files,
    tool as never,
    world.workspace,
    registry as never,
    undefined,
    scanner as never,
  );
const scan = () =>
  new HighlightScanStageService(
    world.root,
    tool as never,
    world.workspace,
    world.repository as never,
    registry as never,
  );

async function sourceFile(content = '12345'): Promise<string> {
  const path = join(await world.workspace.jobDirectory('job1'), 'source.mkv');
  await writeFile(path, content);
  return path;
}

describe('media stages', () => {
  it('each register their own stage', () => {
    for (const stage of [preflight(), acquire(), scan()]) stage.onModuleInit();
    expect(registry.register.mock.calls.map(([handler]) => handler.stage)).toEqual([
      HighlightStage.PREFLIGHT,
      HighlightStage.ACQUIRE,
      HighlightStage.SCAN,
    ]);
  });
});

describe('PREFLIGHT', () => {
  const found = {
    source: { sourceIdentity: 'id-1' },
    facts: { durationMs: 600_000 },
    estimatedBytes: 1000n,
  };

  it('probes again within the plan and policy, then reserves the disk', async () => {
    world.config.deniedPlatforms = ['KICK'];
    probes.inspect.mockResolvedValue(found);
    const outcome = await preflight().runUnit(ctx, unit(), signal);
    expect(outcome.kind).toBe(HighlightUnitOutcomeKind.DONE);
    expect(probes.inspect).toHaveBeenCalledWith(
      expect.objectContaining({ maxSeconds: 3600, deniedPlatforms: ['KICK'], signal }),
    );
    expect(await world.workspace.reservedBytes('job1')).toBeGreaterThan(1000n);
  });

  it('fails when the link now names another video', async () => {
    probes.inspect.mockResolvedValue({
      ...found,
      source: { sourceIdentity: 'other' },
    });
    expect(await preflight().runUnit(ctx, unit(), signal)).toEqual({
      kind: HighlightUnitOutcomeKind.FAIL,
      errorCode: HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED,
    });
  });

  it('retries a full disk and a rate limit, fails a fact about the source', async () => {
    probes.inspect.mockResolvedValue(found);
    world.config.diskBudgetBytes = 1;
    expect(await preflight().runUnit(ctx, unit(), signal)).toEqual({
      kind: HighlightUnitOutcomeKind.RETRY,
      errorCode: HighlightErrorCode.HIGHLIGHT_DISK_UNAVAILABLE,
    });
    const cases: [HighlightErrorCode, HighlightUnitOutcomeKind][] = [
      [HighlightErrorCode.HIGHLIGHT_SOURCE_RATE_LIMITED, HighlightUnitOutcomeKind.RETRY],
      [HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LONG, HighlightUnitOutcomeKind.FAIL],
      [HighlightErrorCode.HIGHLIGHT_SOURCE_SERVER_BLOCKED, HighlightUnitOutcomeKind.FAIL],
    ];
    for (const [code, kind] of cases) {
      probes.inspect.mockRejectedValue(new HighlightError(code));
      expect((await preflight().runUnit(ctx, unit(), signal)).kind).toBe(kind);
    }
  });

  it('lets an abort reach the engine', async () => {
    probes.inspect.mockRejectedValue(new Error('PROCESS_ABORTED'));
    await expect(preflight().runUnit(ctx, unit(), signal)).rejects.toThrow('PROCESS_ABORTED');
  });
});

describe('ACQUIRE', () => {
  it('downloads once, verifies, and records the SOURCE asset in the fenced write', async () => {
    tool.download.mockImplementation(async () => ({ path: await sourceFile(), info }));
    const stage = acquire();
    const outcome = await stage.runUnit(ctx, unit(), signal, none);
    expect(outcome.kind).toBe(HighlightUnitOutcomeKind.DONE);
    expect(tool.download).toHaveBeenCalledWith(
      expect.objectContaining({
        watchUrl: ctx.job.watchUrl,
        maxHeight: 1080,
        durationMs: expect.any(Number),
        // The policy allows 8 GiB; a download is capped at what ClamAV can scan (G3).
        maxBytes: BigInt(HIGHLIGHT_CLAMD_MAX_STREAM_BYTES),
        generation: 3,
        timeoutMs: 3_600_000,
      }),
      signal,
      none,
    );
    expect(world.repository.assets).toHaveLength(0);
    await stage.persist(TX, ctx, unit(), outcome);
    expect(world.repository.assets[0]).toMatchObject({
      kind: HighlightAssetKind.SOURCE,
      relativePath: 'work/job1/source.mkv',
      bytes: 5n,
      producerStage: HighlightStage.ACQUIRE,
    });
    // A replay finds the whole file and downloads nothing.
    tool.download.mockClear();
    expect((await stage.runUnit(ctx, unit(), signal, none)).kind).toBe(
      HighlightUnitOutcomeKind.DONE,
    );
    expect(tool.download).not.toHaveBeenCalled();
  });

  it('deletes a file that arrived incomplete and retries', async () => {
    let path = '';
    tool.download.mockImplementation(async () => {
      path = await sourceFile();
      return { path, info };
    });
    tool.probeFile.mockResolvedValue({ ...info, durationMs: 100_000 });
    expect(await acquire().runUnit(ctx, unit(), signal, none)).toEqual({
      kind: HighlightUnitOutcomeKind.RETRY,
      errorCode: HighlightErrorCode.HIGHLIGHT_SOURCE_INCOMPLETE,
    });
    await expect(readFile(path)).rejects.toThrow();
  });

  it('downloads nothing without disk', async () => {
    world.config.diskBudgetBytes = 1;
    expect(await acquire().runUnit(ctx, unit(), signal, none)).toMatchObject({
      errorCode: HighlightErrorCode.HIGHLIGHT_DISK_UNAVAILABLE,
    });
    expect(tool.download).not.toHaveBeenCalled();
  });
});

describe('SCAN', () => {
  async function recorded(): Promise<void> {
    await sourceFile();
    await world.workspace.registerAsset(TX, {
      jobId: 'job1',
      kind: HighlightAssetKind.SOURCE,
      relativePath: 'work/job1/source.mkv',
      bytes: 5n,
      sha256: 'a'.repeat(64),
      producerStage: HighlightStage.ACQUIRE,
      expiresAt: null,
    });
  }

  it('plans one unit per bucket', async () => {
    expect((await scan().plan(ctx)).map((spec) => spec.unitKey)).toEqual(['bucket:0', 'bucket:1']);
  });

  it('rewinds to ACQUIRE when the source is gone', async () => {
    const gone = {
      kind: HighlightUnitOutcomeKind.FAIL,
      errorCode: HighlightErrorCode.HIGHLIGHT_ASSET_MISSING,
      rewindTo: HighlightStage.ACQUIRE,
    };
    expect(await scan().runUnit(ctx, unit({ bucket: 0 }), signal)).toEqual(gone);
    await recorded();
    await sourceFile('resized!');
    expect(await scan().runUnit(ctx, unit({ bucket: 0 }), signal)).toEqual(gone);
  });

  it('stores the signals and the sheets of its bucket together', async () => {
    await recorded();
    tool.scan.mockImplementation(async (request) => {
      await world.files.ensureDirectory(request.sheets.directory);
      const path = join(request.sheets.directory, 'sheet-00000.jpg');
      await writeFile(path, 'jpg');
      return {
        signals: [
          {
            second: 300,
            loudnessLufs: null,
            motion: 1,
            cuts: 0,
            frozen: false,
            black: false,
            silent: false,
            speech: null,
          },
        ],
        sheets: [{ index: 0, startMs: 300_000, endMs: 316_000, path }],
      };
    });
    const stage = scan();
    const outcome = await stage.runUnit(ctx, unit({ bucket: 1 }), signal);
    expect(tool.scan).toHaveBeenCalledWith(
      expect.objectContaining({ startMs: 300_000, endMs: 600_000, generation: 3 }),
      signal,
    );
    await stage.persist(TX, ctx, unit({ bucket: 1 }), outcome);
    expect(world.repository.buckets.get('job1:1')).toMatchObject({ startSecond: 300 });
    expect(world.repository.assets.at(-1)).toMatchObject({
      kind: HighlightAssetKind.FRAMES,
      relativePath: 'work/job1/sheets-1/sheet-00000.jpg',
      producerStage: HighlightStage.SCAN,
    });
  });

  it('throws a source away that does not decode, so ACQUIRE fetches it again (2026-12-13)', async () => {
    await recorded();
    const path = join(world.root, 'work/job1/source.mkv');
    tool.scan.mockRejectedValue(new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_UNREADABLE));
    expect(await scan().runUnit(ctx, unit({ bucket: 1 }), signal)).toEqual({
      kind: HighlightUnitOutcomeKind.FAIL,
      errorCode: HighlightErrorCode.HIGHLIGHT_ASSET_MISSING,
      rewindTo: HighlightStage.ACQUIRE,
    });
    expect(await world.files.fileBytes(path)).toBeNull();
    expect(await world.workspace.findAsset('job1', HighlightAssetKind.SOURCE)).toBeNull();
  });

  it('keeps the source when a decode is only aborted', async () => {
    await recorded();
    const aborted = new AbortController();
    aborted.abort();
    tool.scan.mockRejectedValue(new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_UNREADABLE));
    await scan().runUnit(ctx, unit({ bucket: 1 }), aborted.signal);
    expect(await world.workspace.findAsset('job1', HighlightAssetKind.SOURCE)).not.toBeNull();
  });

  it('refuses a unit input it did not write', async () => {
    expect(await scan().runUnit(ctx, unit({ bucket: '../x' }), signal)).toMatchObject({
      errorCode: HighlightErrorCode.HIGHLIGHT_INVALID_STATE,
    });
  });
});

describe('the YouTube video-download switch', () => {
  const refused = {
    kind: HighlightUnitOutcomeKind.FAIL,
    errorCode: HighlightErrorCode.HIGHLIGHT_YOUTUBE_DOWNLOAD_DISABLED,
  };

  beforeEach(() => {
    Object.assign(world.config, { youtubeDownloadEnabled: false });
  });

  it('stops a YouTube link at PREFLIGHT, before the site is asked or anything is charged', async () => {
    await expect(preflight().runUnit(ctx, unit(), signal)).resolves.toEqual(refused);
    expect(probes.inspect).not.toHaveBeenCalled();
  });

  it('stops a job already past PREFLIGHT at ACQUIRE, with no download', async () => {
    await expect(acquire().runUnit(ctx, unit(), signal, none)).resolves.toEqual(refused);
    expect(tool.download).not.toHaveBeenCalled();
  });
});
