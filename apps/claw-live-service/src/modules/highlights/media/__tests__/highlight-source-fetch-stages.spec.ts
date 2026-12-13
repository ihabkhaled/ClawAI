/* eslint-disable security/detect-non-literal-fs-filename -- a temp dir created by the spec itself */
// PREFLIGHT and ACQUIRE answer a YouTube link our own server was refused on through the paid fetch (ADR-302):
// only after our own attempt, only for the refusals the service may answer, and with today's exact behaviour
// whenever it gives nothing. The file it fetches goes through the same scan, media check and length hold.

import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { HighlightErrorCode, HighlightSourceKind } from '@claw/shared-types';

import { HighlightUnitOutcomeKind } from '../../contracts/enums/highlight-unit-outcome-kind.enum';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { StageContext, WorkUnit } from '../../contracts/types/highlight-stage.types';
import { HighlightAcquireStageService } from '../services/highlight-acquire-stage.service';
import { HighlightPreflightStageService } from '../services/highlight-preflight-stage.service';
import { hashingScanner } from './support/hashing-scanner';
import { createMediaWorld } from './support/highlight-media-world';

const GIB = 1024 ** 3;
const BLOCKED = HighlightErrorCode.HIGHLIGHT_SOURCE_SERVER_BLOCKED;
const lease = { jobId: 'job1', generation: 3, owner: 'w' };
const LINK = { url: 'https://syrax.fastsaver.io/a.mp4?sig=x', extension: 'mkv', height: 720 };

let world: Awaited<ReturnType<typeof createMediaWorld>>;
const registry = { register: vi.fn(), missingStages: vi.fn() };
const probes = { inspect: vi.fn() };
const tool = { download: vi.fn(), probeFile: vi.fn() };
const links = { isReady: vi.fn(), link: vi.fn() };
const fetcher = {
  download: vi.fn(),
  isFetched: vi.fn(),
  clearMark: vi.fn(),
  markIncomplete: vi.fn(),
  lowestIncompleteHeight: vi.fn(),
};
const scanner = hashingScanner();
const info = {
  durationMs: 600_000,
  width: 1280,
  height: 720,
  framesPerSecond: 30,
  videoCodec: 'h264',
  audioCodec: 'aac',
  formatName: 'matroska,webm',
  hasVideo: true,
  hasAudio: true,
  bytes: 5n,
};
const job = {
  id: 'job1',
  userId: 'alice',
  sourceUrl: 'https://youtu.be/x',
  sourceIdentity: 'id-1',
  watchUrl: 'https://www.youtube.com/watch?v=x',
  sourceKind: HighlightSourceKind.LINK,
  durationMs: 600_000,
};
const context = (overrides: Record<string, unknown> = {}): StageContext =>
  ({
    lease,
    job: { ...job, ...overrides },
    policy: { maxSourceBytes: 8 * GIB, maxSourceHeight: 1080 },
    plan: { maxSourceSeconds: 3600 },
  }) as unknown as StageContext;
const unit = { input: {} } as unknown as WorkUnit;
const signal = new AbortController().signal;
const none = (): void => {};
const blocked = (code = BLOCKED): HighlightError => new HighlightError(code);

beforeEach(async () => {
  world = await createMediaWorld({ diskBudgetBytes: 100 * GIB });
  for (const mock of [probes.inspect, tool.download, tool.probeFile, links.isReady, links.link]) {
    mock.mockReset();
  }
  for (const mock of Object.values(fetcher)) mock.mockReset();
  tool.probeFile.mockResolvedValue(info);
  tool.download.mockRejectedValue(blocked());
  links.isReady.mockResolvedValue(true);
  links.link.mockResolvedValue(LINK);
  fetcher.isFetched.mockResolvedValue(true);
  const incomplete: number[] = [];
  fetcher.markIncomplete.mockImplementation(async (_directory: string, height: number) => {
    incomplete.push(height);
  });
  fetcher.lowestIncompleteHeight.mockImplementation(async () =>
    incomplete.length === 0 ? null : Math.min(...incomplete),
  );
  fetcher.download.mockImplementation(async () => {
    const path = join(await world.workspace.jobDirectory('job1'), 'source.mkv');
    await writeFile(path, '12345');
    return path;
  });
  probes.inspect.mockRejectedValue(blocked());
});
afterEach(async () => {
  await world.remove();
});

describe('PREFLIGHT, when our own re-probe is refused', () => {
  const preflight = (withLinks = true) =>
    new HighlightPreflightStageService(
      probes as never,
      world.workspace,
      world.policy as never,
      registry as never,
      undefined,
      withLinks ? (links as never) : undefined,
    );
  const run = (overrides: Record<string, unknown> = {}, stage = preflight()) =>
    stage.runUnit(context(overrides), unit, signal);

  it.each([
    BLOCKED,
    HighlightErrorCode.HIGHLIGHT_SOURCE_RATE_LIMITED,
    HighlightErrorCode.HIGHLIGHT_SOURCE_TIMEOUT,
  ])('is DONE from the priced length when the paid service is ready (%s)', async (code) => {
    probes.inspect.mockRejectedValue(blocked(code));
    const outcome = await run();
    expect(outcome).toMatchObject({
      kind: HighlightUnitOutcomeKind.DONE,
      result: { durationMs: 600_000 },
    });
    expect(links.isReady).toHaveBeenCalledWith(lease, signal);
    expect(await world.workspace.reservedBytes('job1')).toBeGreaterThan(0n);
  });

  it('fails exactly as before when the service is not ready', async () => {
    links.isReady.mockResolvedValue(false);
    const before = await run({}, preflight(false));
    expect(await run()).toEqual(before);
    expect(before).toMatchObject({ errorCode: BLOCKED });
    expect(await world.workspace.reservedBytes('job1')).toBe(0n);
  });

  it('asks the service about nothing but a refusal it may answer', async () => {
    probes.inspect.mockRejectedValue(blocked(HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED));
    expect(await run()).toMatchObject({
      errorCode: HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED,
    });
    expect(links.isReady).not.toHaveBeenCalled();
  });

  it('never asks for a link that is not YouTube', async () => {
    const outcome = await run({ watchUrl: 'https://vimeo.com/123' });
    expect(outcome).toMatchObject({ errorCode: BLOCKED });
    expect(links.isReady).not.toHaveBeenCalled();
  });

  it('has no fallback at all without the port (a build or a role that does not provide it)', async () => {
    expect(await run({}, preflight(false))).toMatchObject({ errorCode: BLOCKED });
  });

  it('lets an error that is not a refusal go to the engine', async () => {
    probes.inspect.mockRejectedValue(new Error('boom'));
    await expect(run()).rejects.toThrow('boom');
    expect(links.isReady).not.toHaveBeenCalled();
  });

  it('keeps the plan length and the disk budget', async () => {
    const tooLong = { ...context(), job: { ...job, durationMs: 4000 * 1000 } } as StageContext;
    expect(await preflight().runUnit(tooLong, unit, signal)).toMatchObject({
      errorCode: HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LONG,
    });
    world.config.diskBudgetBytes = 10;
    expect(await run()).toMatchObject({ errorCode: HighlightErrorCode.HIGHLIGHT_DISK_UNAVAILABLE });
  });
});

describe('ACQUIRE, when our own download is refused', () => {
  const acquire = (withTools = true) =>
    new HighlightAcquireStageService(
      world.root,
      world.files,
      tool as never,
      world.workspace,
      registry as never,
      undefined,
      scanner as never,
      withTools ? (fetcher as never) : undefined,
      withTools ? (links as never) : undefined,
    );
  const run = (overrides: Record<string, unknown> = {}, stage = acquire(), abort = signal) =>
    stage.runUnit(context(overrides), unit, abort, none);
  const heights = (): unknown[] => links.link.mock.calls.map(([, height]) => height);

  it('downloads the vendor link at the tallest picture, scans it, and records the source', async () => {
    const outcome = await run();
    expect(outcome.kind).toBe(HighlightUnitOutcomeKind.DONE);
    expect(heights()).toEqual([1080]);
    expect(links.link).toHaveBeenCalledWith(lease, 1080, signal);
    expect(fetcher.download).toHaveBeenCalledWith(
      expect.objectContaining({
        url: LINK.url,
        extension: 'mkv',
        generation: 3,
        maxBytes: BigInt(2 * GIB - 3),
      }),
      signal,
      none,
    );
    expect(tool.probeFile).toHaveBeenCalledTimes(1);
  });

  it('never asks above the policy picture limit', async () => {
    const small = context();
    (small.policy as unknown as { maxSourceHeight: number }).maxSourceHeight = 480;
    await acquire().runUnit(small, unit, signal, none);
    expect(heights()).toEqual([480]);
  });

  it('fails with the original refusal when the service gives no link', async () => {
    links.link.mockResolvedValue(null);
    const before = await run({}, acquire(false));
    expect(await run()).toEqual(before);
    expect(before).toMatchObject({ errorCode: BLOCKED });
    expect(fetcher.download).not.toHaveBeenCalled();
  });

  it('steps one quality down below the picture it got when the file is too large', async () => {
    fetcher.download.mockRejectedValueOnce(
      new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE),
    );
    expect((await run()).kind).toBe(HighlightUnitOutcomeKind.DONE);
    expect(heights()).toEqual([1080, 480]);
  });

  it('is too large when even the lowest picture is (and a policy cap over the scan limit says so)', async () => {
    links.link.mockResolvedValue({ ...LINK, height: 360 });
    fetcher.download.mockRejectedValue(
      new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE),
    );
    expect(await run()).toMatchObject({
      errorCode: HighlightErrorCode.HIGHLIGHT_SOURCE_SCAN_LIMIT,
    });
    expect(links.link).toHaveBeenCalledTimes(1);
  });

  it('asks once more after another failure, and succeeds', async () => {
    fetcher.download.mockRejectedValueOnce(
      new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_FAILED),
    );
    expect((await run()).kind).toBe(HighlightUnitOutcomeKind.DONE);
    expect(links.link).toHaveBeenCalledTimes(2);
  });

  it('fails with the original refusal after a second failure', async () => {
    fetcher.download.mockRejectedValue(
      new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_STALLED),
    );
    expect(await run()).toMatchObject({ errorCode: BLOCKED });
    expect(links.link).toHaveBeenCalledTimes(2);
  });

  it('fails with the original refusal when the attempts are used up on the second ask', async () => {
    links.link.mockResolvedValueOnce(LINK).mockResolvedValueOnce(null);
    fetcher.download.mockRejectedValue(
      new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_FAILED),
    );
    expect(await run()).toMatchObject({ errorCode: BLOCKED });
    expect(fetcher.download).toHaveBeenCalledTimes(1);
  });

  it('never loops past the pictures there are', async () => {
    links.link.mockImplementation((_lease: unknown, height: number) =>
      Promise.resolve({ ...LINK, height: Math.max(360, height) }),
    );
    fetcher.download.mockRejectedValue(
      new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE),
    );
    await run();
    expect(links.link.mock.calls.length).toBeLessThanOrEqual(5);
  });

  it('lets an abort and an unexpected error go to the engine, not to a retry', async () => {
    fetcher.download.mockRejectedValue(new Error('lease lost'));
    await expect(run()).rejects.toThrow('lease lost');
    expect(links.link).toHaveBeenCalledTimes(1);
    const stopped = new AbortController();
    stopped.abort();
    fetcher.download.mockRejectedValue(
      new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_FAILED),
    );
    links.link.mockClear();
    // A stopped job is never asked for a second link, whatever the fetch said.
    await run({}, acquire(), stopped.signal);
    expect(links.link).toHaveBeenCalledTimes(1);
  });

  it('asks about nothing but a refusal it may answer, for a YouTube link', async () => {
    tool.download.mockRejectedValue(blocked(HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED));
    expect(await run()).toMatchObject({
      errorCode: HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED,
    });
    tool.download.mockRejectedValue(blocked());
    expect(await run({ watchUrl: 'https://vimeo.com/1' })).toMatchObject({ errorCode: BLOCKED });
    tool.download.mockRejectedValue(new Error('boom'));
    await expect(run()).rejects.toThrow('boom');
    expect(links.link).not.toHaveBeenCalled();
  });

  it('forgets a vendor mark before its own download writes a file', async () => {
    tool.download.mockImplementation(async () => {
      const path = join(await world.workspace.jobDirectory('job1'), 'source.mkv');
      await writeFile(path, '12345');
      return { path, info };
    });
    fetcher.isFetched.mockResolvedValue(false);
    expect((await run()).kind).toBe(HighlightUnitOutcomeKind.DONE);
    expect(fetcher.clearMark).toHaveBeenCalled();
    expect(links.link).not.toHaveBeenCalled();
  });

  describe('the length hold', () => {
    const longer = { ...info, durationMs: 600_000 + 60_000 };

    it('refuses a fetched file longer than the length the job was priced from', async () => {
      tool.probeFile.mockResolvedValue(longer);
      expect(await run()).toMatchObject({
        errorCode: HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED,
      });
      expect(
        await readFile(join(world.root, 'work', 'job1', 'source.mkv')).catch(() => null),
      ).toBeNull();
    });

    it('removes a fetched file whose picture stops early and asks for a new one on the retry (2026-12-13)', async () => {
      // 16 of 98 minutes of picture under a whole sound track: the file's own length looked complete.
      tool.probeFile.mockResolvedValueOnce({ ...info, videoDurationMs: 98_000 });
      expect(await run()).toEqual({
        kind: HighlightUnitOutcomeKind.RETRY,
        errorCode: HighlightErrorCode.HIGHLIGHT_SOURCE_INCOMPLETE,
      });
      expect(
        await readFile(join(world.root, 'work', 'job1', 'source.mkv')).catch(() => null),
      ).toBeNull();
      expect((await run()).kind).toBe(HighlightUnitOutcomeKind.DONE);
      // The broken file was 720p (whatever the ask was); the second ask is one quality below it.
      expect(fetcher.markIncomplete).toHaveBeenCalledWith(expect.any(String), 720);
      expect(heights()).toEqual([1080, 480]);
    });

    it('marks nothing when the short file came from our own download', async () => {
      fetcher.isFetched.mockResolvedValue(false);
      tool.download.mockImplementation(async () => {
        const path = join(await world.workspace.jobDirectory('job1'), 'source.mkv');
        await writeFile(path, '12345');
        return { path, info };
      });
      tool.probeFile.mockResolvedValueOnce({ ...info, videoDurationMs: 98_000 });
      expect(await run()).toMatchObject({
        errorCode: HighlightErrorCode.HIGHLIGHT_SOURCE_INCOMPLETE,
      });
      expect(fetcher.markIncomplete).not.toHaveBeenCalled();
    });

    it('allows the completeness tolerance', async () => {
      tool.probeFile.mockResolvedValue({ ...info, durationMs: 600_000 + 3000 });
      expect((await run()).kind).toBe(HighlightUnitOutcomeKind.DONE);
    });

    it('does not hold a file our own download produced', async () => {
      tool.download.mockImplementation(async () => {
        const path = join(await world.workspace.jobDirectory('job1'), 'source.mkv');
        await writeFile(path, '12345');
        return { path, info: longer };
      });
      fetcher.isFetched.mockResolvedValue(false);
      tool.probeFile.mockResolvedValue(longer);
      expect((await run()).kind).toBe(HighlightUnitOutcomeKind.DONE);
    });

    it('holds a fetched file a resumed run finds (the scanner had no verdict the first time)', async () => {
      await writeFile(join(await world.workspace.jobDirectory('job1'), 'source.mkv'), '12345');
      tool.probeFile.mockResolvedValue(longer);
      expect(await run()).toMatchObject({
        errorCode: HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED,
      });
      expect(tool.download).not.toHaveBeenCalled();
      expect(links.link).not.toHaveBeenCalled();
    });

    it('is no part of a build without the fetch tools', async () => {
      tool.download.mockImplementation(async () => {
        const path = join(await world.workspace.jobDirectory('job1'), 'source.mkv');
        await writeFile(path, '12345');
        return { path, info: longer };
      });
      tool.probeFile.mockResolvedValue(longer);
      expect((await run({}, acquire(false))).kind).toBe(HighlightUnitOutcomeKind.DONE);
    });
  });
});
