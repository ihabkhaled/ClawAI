// The worker's loop over queued checks (ADR-259): one at a time, a lease it keeps and a fence every write names,
// bounded retries with a wait before each, and a refusal (never an acceptance) when the scanner stays away.

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { HighlightErrorCode } from '@claw/shared-types';
import { Logger } from '@nestjs/common';

import { LiveRole } from '../../../../common/enums/live-role.enum';
import { HighlightUploadStatus } from '../../../../generated/prisma';
import { FakeUploadRepository } from '../../upload/__tests__/support/highlight-upload-world';
import { HighlightUploadCheckCopyAdapter } from '../adapters/highlight-upload-check-copy.adapter';
import { HighlightUploadCheckFilesAdapter } from '../adapters/highlight-upload-check-files.adapter';
import { HighlightClamdClient } from '../clients/highlight-clamd.client';
import {
  HIGHLIGHT_UPLOAD_CHECK_BUDGET_MS,
  HIGHLIGHT_UPLOAD_CHECK_COPY_PURGE_MS,
  HIGHLIGHT_UPLOAD_CHECK_COPY_STALE_MS,
  HIGHLIGHT_UPLOAD_CHECK_MAX_ATTEMPTS,
} from '../constants/highlight-upload-check.constants';
import { HighlightUploadCheckLoopService } from '../services/highlight-upload-check-loop.service';
import { HighlightUploadCheckService } from '../services/highlight-upload-check.service';
import { highlightUploadRetryDelayMs } from '../utilities/highlight-upload-check-plan.utility';
import { type FakeClamd, FakeClamdMode, startFakeClamd } from './support/fake-clamd';
import { FakeUploadCheckRepository } from './support/fake-upload-check-repository';

const config = {
  NODE_ENV: 'test',
  LIVE_ROLE: LiveRole.HIGHLIGHT_WORKER,
  HIGHLIGHT_UPLOAD_SCAN_DEV_SKIP: false,
};
vi.mock('../../../../app/config/app.config', () => ({ AppConfig: { get: () => config } }));

const MP4_HEAD = Buffer.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
const info = {
  durationMs: 600_000,
  width: 1920,
  height: 1080,
  framesPerSecond: 30,
  videoCodec: 'h264',
  audioCodec: 'aac',
  hasVideo: true,
  hasAudio: true,
  formatName: 'mov,mp4' as string | null,
  bytes: 1_000_000n,
};
const tool = { probeFile: vi.fn(() => Promise.resolve(info)) };

let root: string;
let clamd: FakeClamd;
let uploads: FakeUploadRepository;
let checks: FakeUploadCheckRepository;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'highlight-loop-'));
  clamd = await startFakeClamd();
  uploads = new FakeUploadRepository();
  checks = new FakeUploadCheckRepository(uploads.rows);
  tool.probeFile.mockClear();
  Object.assign(config, { LIVE_ROLE: LiveRole.HIGHLIGHT_WORKER });
});

afterEach(async () => {
  await clamd.close();
  await rm(root, { recursive: true, force: true });
});

function loop(repository: unknown = checks): HighlightUploadCheckLoopService {
  return new HighlightUploadCheckLoopService(
    repository as never,
    new HighlightUploadCheckService(
      root,
      new HighlightUploadCheckFilesAdapter(),
      new HighlightClamdClient({ host: '127.0.0.1', port: clamd.port }),
      tool as never,
      new HighlightUploadCheckCopyAdapter(),
    ),
    new HighlightUploadCheckCopyAdapter(),
    root,
  );
}

/** A queued check, as `complete` leaves it. */
async function queued(userId = 'alice'): Promise<string> {
  const row = await uploads.create({
    userId,
    extension: 'mp4',
    sizeBytes: 1_000_000n,
    chunkBytes: 4_194_304,
    totalChunks: 1,
  });
  const data = Buffer.alloc(1_000_000, 'v');
  MP4_HEAD.copy(data);
  await mkdir(join(root, 'uploads', row.id), { recursive: true });
  await writeFile(join(root, 'uploads', row.id, 'source.bin'), data);
  await uploads.queueCheck(row.id, {
    maxSeconds: 1800,
    maxHeight: 1080,
    maxBytes: 4n * 1024n ** 3n,
  });
  return row.id;
}

const row = (id: string) => uploads.rows.get(id);
/** The retry wait is over. */
const due = (id: string): void => {
  const found = row(id);
  if (found) found.checkRetryAt = new Date(Date.now() - 1000);
};

describe('a clean check', () => {
  it('claims, runs and writes READY with the scan time, the facts and no lease left', async () => {
    const id = await queued();
    expect(await loop().tick()).toBe(true);
    expect(row(id)).toMatchObject({
      status: HighlightUploadStatus.READY,
      durationMs: 600_000,
      width: 1920,
      height: 1080,
      checkGeneration: 1,
      checkAttempts: 1,
      checkLeaseOwner: null,
    });
    expect(row(id)?.scannedAt).toBeInstanceOf(Date);
    expect(row(id)?.sha256).toMatch(/^[0-9a-f]{64}$/u);
    expect(await loop().tick()).toBe(false);
  });

  it('runs one check at a time: a pass while one runs claims nothing', async () => {
    await queued('a');
    await queued('b');
    clamd.mode = FakeClamdMode.SILENT;
    const instance = loop();
    const first = instance.tick();
    expect(await instance.tick()).toBe(false);
    expect(checks.writes.filter((write) => write.startsWith('claim')).length).toBe(1);
    await instance.onModuleDestroy();
    await first;
  });

  it('takes the oldest queued check first', async () => {
    const first = await queued('a');
    await new Promise((resolve) => setTimeout(resolve, 5));
    const second = await queued('b');
    await loop().tick();
    expect(row(first)?.status).toBe(HighlightUploadStatus.READY);
    expect(row(second)?.status).toBe(HighlightUploadStatus.VALIDATING);
  });
});

describe('private copies a crashed worker left (independent review RV-L, item 5)', () => {
  afterEach(() => vi.useRealTimers());

  const withPurge = (purge: unknown): HighlightUploadCheckLoopService =>
    new HighlightUploadCheckLoopService(
      checks as never,
      new HighlightUploadCheckService(
        root,
        new HighlightUploadCheckFilesAdapter(),
        new HighlightClamdClient({ host: '127.0.0.1', port: clamd.port }),
        tool as never,
        new HighlightUploadCheckCopyAdapter(),
      ),
      { purgeStale: purge } as never,
      root,
    );

  it('are purged on the loop tick, at most once every few minutes, not only at boot', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(10_000_000);
    const purge = vi.fn().mockResolvedValue(0);
    const runner = withPurge(purge);
    await runner.tick();
    await runner.tick();
    expect(purge).toHaveBeenCalledTimes(1);
    expect(purge).toHaveBeenCalledWith(root, HIGHLIGHT_UPLOAD_CHECK_COPY_STALE_MS);
    vi.setSystemTime(10_000_000 + HIGHLIGHT_UPLOAD_CHECK_COPY_PURGE_MS + 1000);
    await runner.tick();
    expect(purge).toHaveBeenCalledTimes(2);
  });

  it('are never purged by the API role, which runs no check', async () => {
    Object.assign(config, { LIVE_ROLE: LiveRole.API });
    const purge = vi.fn().mockResolvedValue(0);
    await withPurge(purge).tick();
    expect(purge).not.toHaveBeenCalled();
  });

  it('a purge that fails never stops the loop', async () => {
    const purge = vi.fn().mockRejectedValue(new Error('disk gone'));
    await expect(withPurge(purge).tick()).resolves.toBe(false);
  });
});

describe('the API role never checks', () => {
  it('claims nothing, writes nothing and never opens the file', async () => {
    Object.assign(config, { LIVE_ROLE: LiveRole.API });
    const id = await queued();
    expect(await loop().tick()).toBe(false);
    expect(row(id)?.status).toBe(HighlightUploadStatus.VALIDATING);
    expect(checks.writes).toEqual([]);
    expect(clamd.connections).toBe(0);
    expect(tool.probeFile).not.toHaveBeenCalled();
  });
});

describe('a scanner that is away', () => {
  it('is retried with a wait before each try, then refused as unavailable: never accepted', async () => {
    await clamd.close();
    const id = await queued();
    const instance = loop();
    for (let attempt = 1; attempt < HIGHLIGHT_UPLOAD_CHECK_MAX_ATTEMPTS; attempt += 1) {
      expect(await instance.tick()).toBe(true);
      expect(row(id)).toMatchObject({
        status: HighlightUploadStatus.VALIDATING,
        checkAttempts: attempt,
        checkLeaseOwner: null,
      });
      // Not claimed again before its wait is over.
      expect(await instance.tick()).toBe(false);
      due(id);
    }
    expect(await instance.tick()).toBe(true);
    expect(row(id)).toMatchObject({
      status: HighlightUploadStatus.REJECTED,
      failureCode: HighlightErrorCode.HIGHLIGHT_UPLOAD_SCAN_UNAVAILABLE,
      checkAttempts: HIGHLIGHT_UPLOAD_CHECK_MAX_ATTEMPTS,
    });
    expect(row(id)?.scannedAt).toBeNull();
    expect(tool.probeFile).not.toHaveBeenCalled();
  });

  it('is done as soon as the scanner comes back inside the window', async () => {
    const id = await queued();
    clamd.mode = FakeClamdMode.HANG_UP;
    const instance = loop();
    await instance.tick();
    expect(row(id)?.status).toBe(HighlightUploadStatus.VALIDATING);
    clamd.mode = FakeClamdMode.SCAN;
    due(id);
    await instance.tick();
    expect(row(id)).toMatchObject({ status: HighlightUploadStatus.READY, checkAttempts: 2 });
  });

  it('is refused at the first failure once the whole window has gone by', async () => {
    await clamd.close();
    const id = await queued();
    const stored = row(id);
    if (stored)
      stored.checkQueuedAt = new Date(Date.now() - HIGHLIGHT_UPLOAD_CHECK_BUDGET_MS - 1000);
    await loop().tick();
    expect(row(id)).toMatchObject({
      status: HighlightUploadStatus.REJECTED,
      failureCode: HighlightErrorCode.HIGHLIGHT_UPLOAD_SCAN_UNAVAILABLE,
    });
  });

  it('a claim that keeps being taken with no ending (a worker that keeps dying) is refused, not retried for ever', async () => {
    const id = await queued();
    const stored = row(id);
    if (stored) stored.checkAttempts = HIGHLIGHT_UPLOAD_CHECK_MAX_ATTEMPTS;
    await loop().tick();
    expect(row(id)).toMatchObject({
      status: HighlightUploadStatus.REJECTED,
      failureCode: HighlightErrorCode.HIGHLIGHT_UPLOAD_SCAN_UNAVAILABLE,
    });
    expect(clamd.connections).toBe(0);
  });
});

describe('a refusal and an infection', () => {
  it('writes the code only, and leaves the file to the API (the volume is read-only here)', async () => {
    const id = await queued();
    await rm(join(root, 'uploads', id, 'source.bin'));
    await writeFile(join(root, 'uploads', id, 'source.bin'), Buffer.alloc(1_000_000, 'z'));
    await loop().tick();
    expect(row(id)).toMatchObject({
      status: HighlightUploadStatus.REJECTED,
      failureCode: HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED,
      scannedAt: null,
    });
    // The worker removed nothing.
    expect(checks.writes.some((write) => /delete|remove/u.test(write))).toBe(false);
    await expect(
      import('node:fs/promises').then((fs) => fs.stat(join(root, 'uploads', id, 'source.bin'))),
    ).resolves.toBeTruthy();
  });
});

describe('one log line for how a check ended', () => {
  let lines: string[];

  const keep = (message: unknown): void => {
    const line = String(message);
    // Only the loop's outcome lines: the scanner client has its own warning with a category.
    if (line.startsWith('upload check ')) lines.push(line);
  };

  beforeEach(() => {
    lines = [];
    vi.spyOn(Logger.prototype, 'log').mockImplementation(keep);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(keep);
  });

  afterEach(() => vi.restoreAllMocks());

  it('a pass: the upload id and the outcome, nothing about the file', async () => {
    const id = await queued();
    await loop().tick();
    expect(lines).toEqual([`upload check ${id}: passed`]);
  });

  it('a refusal: the upload id and the code, never the signature', async () => {
    const id = await queued();
    await writeFile(join(root, 'uploads', id, 'source.bin'), Buffer.alloc(1_000_000, 'z'));
    await loop().tick();
    expect(lines).toEqual([
      `upload check ${id}: refused (${HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED})`,
    ]);
  });

  it('a scanner that stayed away: one line when it is refused, none while it is only retried', async () => {
    await clamd.close();
    const id = await queued();
    const instance = loop();
    await instance.tick();
    expect(lines).toEqual([]);
    const stored = row(id);
    if (stored) stored.checkAttempts = HIGHLIGHT_UPLOAD_CHECK_MAX_ATTEMPTS;
    due(id);
    await instance.tick();
    expect(lines).toEqual([
      `upload check ${id}: refused (${HighlightErrorCode.HIGHLIGHT_UPLOAD_SCAN_UNAVAILABLE})`,
    ]);
  });

  it('a write the fence refused is not reported as an outcome', async () => {
    await queued();
    vi.spyOn(checks, 'pass').mockResolvedValue(false);
    await loop().tick();
    expect(lines).toEqual([]);
  });
});

describe('the fence and the lease', () => {
  it('a cancelled upload is never written over: the write needs the row to still be VALIDATING', async () => {
    const id = await queued();
    // The API cancels while the scanner is busy.
    clamd.mode = FakeClamdMode.SILENT;
    const instance = loop();
    const run = instance.tick();
    await vi.waitFor(() => expect(row(id)?.checkLeaseOwner).not.toBeNull());
    await uploads.transition(
      id,
      [HighlightUploadStatus.VALIDATING],
      HighlightUploadStatus.CANCELLED,
    );
    await instance.onModuleDestroy();
    await run;
    expect(row(id)?.status).toBe(HighlightUploadStatus.CANCELLED);
    expect(checks.writes.some((write) => write.startsWith(`pass:${id}`))).toBe(false);
  });

  it('another claim cannot be written by the first owner: owner and generation must match', async () => {
    const id = await queued();
    const first = await checks.claimNext('worker-1', 90_000);
    const stored = row(id);
    if (stored) stored.checkLeaseExpiresAt = new Date(Date.now() - 1000);
    const second = await checks.claimNext('worker-2', 90_000);
    expect(first?.generation).toBe(1);
    expect(second?.generation).toBe(2);
    expect(
      await checks.pass(first as never, 'worker-1', {
        durationMs: 1,
        width: 1,
        height: 1,
        sha256: 'a'.repeat(64),
      }),
    ).toBe(false);
    expect(await checks.refuse(first as never, 'worker-1', 'X')).toBe(false);
    expect(
      await checks.pass(second as never, 'worker-2', {
        durationMs: 1,
        width: 1,
        height: 1,
        sha256: 'b'.repeat(64),
      }),
    ).toBe(true);
    expect(row(id)?.sha256).toBe('b'.repeat(64));
  });

  it('a lease that is still held is never claimed by a second worker', async () => {
    const id = await queued();
    expect(await checks.claimNext('worker-1', 90_000)).not.toBeNull();
    expect(await checks.claimNext('worker-2', 90_000)).toBeNull();
    expect(row(id)?.checkLeaseOwner).toBe('worker-1');
  });

  it('a shutdown hands the claim back at once, so the next worker is not made to wait for the lease', async () => {
    const id = await queued();
    clamd.mode = FakeClamdMode.SILENT;
    const instance = loop();
    const run = instance.tick();
    await vi.waitFor(() => expect(row(id)?.checkLeaseOwner).not.toBeNull());
    await instance.onModuleDestroy();
    await run;
    expect(row(id)).toMatchObject({
      status: HighlightUploadStatus.VALIDATING,
      checkLeaseOwner: null,
    });
    expect(row(id)?.checkRetryAt).toBeInstanceOf(Date);
  });
});

describe('the retry plan', () => {
  it('waits longer each time and stops at the attempt cap and at the window', () => {
    const queuedAt = new Date();
    expect(highlightUploadRetryDelayMs(1, queuedAt)).toBe(15_000);
    expect(highlightUploadRetryDelayMs(2, queuedAt)).toBe(45_000);
    expect(highlightUploadRetryDelayMs(3, queuedAt)).toBe(120_000);
    expect(highlightUploadRetryDelayMs(HIGHLIGHT_UPLOAD_CHECK_MAX_ATTEMPTS, queuedAt)).toBeNull();
    const old = new Date(Date.now() - HIGHLIGHT_UPLOAD_CHECK_BUDGET_MS);
    expect(highlightUploadRetryDelayMs(1, old)).toBeNull();
  });
});
