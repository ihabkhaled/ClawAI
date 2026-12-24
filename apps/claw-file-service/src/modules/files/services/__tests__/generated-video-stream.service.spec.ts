import { existsSync } from 'node:fs';
import { Readable } from 'node:stream';
import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FileSecurityRefusalException } from '../../../../common/errors/file-security-refusal.exception';
import { scanStreamSlots } from '../../../../common/utilities/whole-file-memory-budget.utility';
import { MAX_FILE_SIZE } from '../../types/files.types';
import { GeneratedVideoStreamService } from '../generated-video-stream.service';

const runChecks = vi.fn();
const storeArchiveOutput = vi.fn();
const service = new GeneratedVideoStreamService(
  { runMediaStreamChecks: runChecks } as never,
  { storeArchiveOutput } as never,
);
const query = { userId: 'user-1', filename: 'clip.mp4', mimeType: 'video/mp4' as const };

type FakeRequest = Readable & { headers: Record<string, string>; complete: boolean };
const fakeRequest = (body: Buffer, declared = body.length, mediaClass = 'video'): FakeRequest =>
  Object.assign(Readable.from([body]), {
    headers: {
      'content-type': 'application/octet-stream',
      'content-length': String(declared),
      'x-scan-size': String(declared),
      'x-scan-media-class': mediaClass,
    },
    complete: true,
  });
const fakeResponse = (): { setHeader: ReturnType<typeof vi.fn> } => ({ setHeader: vi.fn() });
const store = (request: FakeRequest): Promise<{ fileId: string }> =>
  service.store(request as never, fakeResponse() as never, query);

describe('GeneratedVideoStreamService', () => {
  beforeEach(() => {
    runChecks.mockReset();
    storeArchiveOutput.mockReset();
    for (const level of ['log', 'warn', 'error', 'debug', 'verbose'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation(() => {
        // silenced
      });
    }
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('scans the staged file, stores it by path and removes the temp file', async () => {
    let stagedPath = '';
    runChecks.mockResolvedValue({ passed: true, checks: [], antivirusUnavailable: false });
    storeArchiveOutput.mockImplementation((data: { stagedPath: string }) => {
      stagedPath = data.stagedPath;
      expect(existsSync(stagedPath)).toBe(true);
      return Promise.resolve({ fileId: 'file-1', filename: 'clip.mp4' });
    });
    await expect(store(fakeRequest(Buffer.alloc(2_000, 1)))).resolves.toEqual({ fileId: 'file-1' });
    expect(storeArchiveOutput).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-1', mimeType: 'video/mp4', sizeBytes: 2_000 }),
    );
    expect(runChecks.mock.invocationCallOrder[0]).toBeLessThan(
      storeArchiveOutput.mock.invocationCallOrder[0] ?? 0,
    );
    expect(existsSync(stagedPath)).toBe(false);
    expect(scanStreamSlots.active).toBe(0);
  });

  it('stores nothing for a clip the checks refuse (422)', async () => {
    runChecks.mockResolvedValue({
      passed: false,
      checks: [{ name: 'antivirus_scan', passed: false, reason: 'infected' }],
      antivirusUnavailable: false,
    });
    await expect(store(fakeRequest(Buffer.alloc(100)))).rejects.toMatchObject({ status: 422 });
    expect(storeArchiveOutput).not.toHaveBeenCalled();
    expect(scanStreamSlots.active).toBe(0);
  });

  it('refuses with 503 ANTIVIRUS_UNAVAILABLE when the scanner gives no verdict', async () => {
    runChecks.mockRejectedValue(new Error('socket hang up'));
    const failure = await store(fakeRequest(Buffer.alloc(100))).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(FileSecurityRefusalException);
    expect(failure).toMatchObject({ status: 503 });
    expect(storeArchiveOutput).not.toHaveBeenCalled();
  });

  it('refuses a body that is not a video, or over the file cap, before reading it', async () => {
    await expect(store(fakeRequest(Buffer.alloc(10), 10, 'audio'))).rejects.toMatchObject({
      status: 400,
    });
    await expect(store(fakeRequest(Buffer.alloc(10), MAX_FILE_SIZE + 1))).rejects.toMatchObject({
      status: 413,
    });
    expect(runChecks).not.toHaveBeenCalled();
  });

  it('refuses a body longer or shorter than it declared and never scans it', async () => {
    await expect(store(fakeRequest(Buffer.alloc(20), 10))).rejects.toMatchObject({ status: 413 });
    await expect(store(fakeRequest(Buffer.alloc(5), 10))).rejects.toMatchObject({ status: 400 });
    expect(runChecks).not.toHaveBeenCalled();
    expect(storeArchiveOutput).not.toHaveBeenCalled();
  });

  it('answers 503 SCAN_BUSY when both places are taken, and never queues', async () => {
    const first = scanStreamSlots.tryEnter();
    const second = scanStreamSlots.tryEnter();
    try {
      await expect(store(fakeRequest(Buffer.alloc(10)))).rejects.toMatchObject({ status: 503 });
      expect(runChecks).not.toHaveBeenCalled();
    } finally {
      first?.();
      second?.();
    }
  });
});
