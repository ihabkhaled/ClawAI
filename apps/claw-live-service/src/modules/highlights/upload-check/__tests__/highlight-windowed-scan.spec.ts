// An upload above clamd's limit is scanned in overlapping windows (ADR-272). The windows cover every byte, and
// anything but a clean verdict on every one of them refuses the whole file. The sizes are numbers only: the
// scanner is a fake, so no multi-gigabyte file is written.

import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { HighlightErrorCode } from '@claw/shared-types';

import { LiveRole } from '../../../../common/enums/live-role.enum';
import { HIGHLIGHT_CLAMD_MAX_STREAM_BYTES } from '../../contracts/constants/highlight-policy.constants';
import {
  HIGHLIGHT_SCAN_WINDOW_BYTES,
  HIGHLIGHT_SCAN_WINDOW_OVERLAP_BYTES,
  HIGHLIGHT_UPLOAD_HARD_MAX_BYTES,
} from '../../contracts/constants/highlight-scan-window.constants';
import { highlightScanWindows } from '../../contracts/utilities/highlight-scan-window.utility';
import {
  highlightOpenUploadMaxBytes,
  highlightUploadMaxBytes,
} from '../../contracts/utilities/highlight-upload-limit.utility';
import { HighlightClamdClient } from '../clients/highlight-clamd.client';
import { HighlightClamdFailure } from '../constants/highlight-upload-check.constants';
import { HighlightClamdError } from '../errors/highlight-clamd.error';
import { HighlightUploadCheckService } from '../services/highlight-upload-check.service';
import { highlightUploadRetryDelayMs } from '../utilities/highlight-upload-check-plan.utility';
import { FakeClamdMode, startFakeClamd } from './support/fake-clamd';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({ NODE_ENV: 'test', LIVE_ROLE: LiveRole.HIGHLIGHT_WORKER }),
  },
}));

const GIB = 1024 ** 3;
const LIMIT = BigInt(HIGHLIGHT_CLAMD_MAX_STREAM_BYTES);
const BIG = BigInt(5 * GIB);

type Verdict = { kind: 'CLEAN'; sha256: string; bytes: bigint } | { kind: 'INFECTED' };
const CLEAN: Verdict = { kind: 'CLEAN', sha256: 'window', bytes: 1n };
const clamd = { scanFile: vi.fn<(...args: unknown[]) => Promise<Verdict>>() };
const files = { sha256: vi.fn(() => Promise.resolve('whole-file')) };
const service = new HighlightUploadCheckService(
  'root',
  files as never,
  clamd as never,
  {} as never,
  {} as never,
);
const scan = (sizeBytes: bigint) =>
  service.scan('copy', { sizeBytes, maxBytes: sizeBytes }, new AbortController().signal);

beforeEach(() => {
  clamd.scanFile.mockReset().mockResolvedValue(CLEAN);
  files.sha256.mockClear();
});

describe('the windows', () => {
  it('are one whole-file window up to the limit, exactly', () => {
    expect(highlightScanWindows(1n)).toEqual([{ offset: 0n, length: 1n }]);
    expect(highlightScanWindows(LIMIT)).toEqual([{ offset: 0n, length: LIMIT }]);
  });

  it('overlap generously and each fits the scanner', () => {
    expect(HIGHLIGHT_SCAN_WINDOW_OVERLAP_BYTES).toBeGreaterThanOrEqual(64n * 1024n * 1024n);
    expect(HIGHLIGHT_SCAN_WINDOW_BYTES).toBeLessThanOrEqual(LIMIT);
  });

  it.each([
    LIMIT + 1n,
    BigInt(4 * GIB),
    HIGHLIGHT_SCAN_WINDOW_BYTES * 2n - HIGHLIGHT_SCAN_WINDOW_OVERLAP_BYTES,
    HIGHLIGHT_SCAN_WINDOW_BYTES * 2n - HIGHLIGHT_SCAN_WINDOW_OVERLAP_BYTES + 1n,
    BigInt(HIGHLIGHT_UPLOAD_HARD_MAX_BYTES),
  ])('cover every byte of %s', (size) => {
    const windows = highlightScanWindows(size);
    expect(windows.length).toBeGreaterThan(1);
    expect(windows[0]?.offset).toBe(0n);
    let covered = 0n;
    for (const [index, window] of windows.entries()) {
      expect(window.length).toBeGreaterThan(0n);
      expect(window.length).toBeLessThanOrEqual(HIGHLIGHT_SCAN_WINDOW_BYTES);
      if (index > 0) expect(covered - window.offset).toBe(HIGHLIGHT_SCAN_WINDOW_OVERLAP_BYTES);
      covered = window.offset + window.length;
    }
    expect(covered).toBe(size);
  });
});

describe('the scan of a file above the limit', () => {
  const windows = highlightScanWindows(BIG);

  it('scans every window and keeps the hash of the whole file', async () => {
    await expect(scan(BIG)).resolves.toEqual({ sha256: 'whole-file' });
    expect(clamd.scanFile.mock.calls.map((call) => call[4])).toEqual(windows);
  });

  it.each([...windows.keys()])('refuses a detection in window %s', async (index) => {
    clamd.scanFile.mockImplementation((...args: unknown[]) =>
      Promise.resolve(
        (args[4] as { offset: bigint }).offset === windows[index]?.offset
          ? { kind: 'INFECTED' }
          : CLEAN,
      ),
    );
    await expect(scan(BIG)).resolves.toEqual({
      kind: 'REFUSED',
      code: HighlightErrorCode.HIGHLIGHT_UPLOAD_INFECTED,
    });
    expect(clamd.scanFile).toHaveBeenCalledTimes(index + 1);
    expect(files.sha256).not.toHaveBeenCalled();
  });

  it.each([
    HighlightClamdFailure.UNREACHABLE,
    HighlightClamdFailure.TIMEOUT,
    HighlightClamdFailure.PROTOCOL,
  ])('gives no pass when the last window ends in %s', async (failure) => {
    clamd.scanFile
      .mockResolvedValueOnce(CLEAN)
      .mockResolvedValueOnce(CLEAN)
      .mockRejectedValue(new HighlightClamdError(failure));
    await expect(scan(BIG)).resolves.toEqual({ kind: 'RETRY' });
    expect(files.sha256).not.toHaveBeenCalled();
  });

  it("refuses a window over the scanner's own limits", async () => {
    clamd.scanFile.mockRejectedValue(new HighlightClamdError(HighlightClamdFailure.SCAN_LIMIT));
    await expect(scan(BIG)).resolves.toEqual({
      kind: 'REFUSED',
      code: HighlightErrorCode.HIGHLIGHT_SOURCE_SCAN_LIMIT,
    });
  });

  it('keeps the single whole-file scan at the limit', async () => {
    await expect(scan(LIMIT)).resolves.toEqual({ sha256: 'window' });
    expect(clamd.scanFile).toHaveBeenCalledTimes(1);
    expect(clamd.scanFile.mock.calls[0]).toHaveLength(4);
  });

  it('allows a longer wait for a longer scan before it gives up', () => {
    const queuedAt = new Date(Date.now() - 25 * 60_000);
    expect(highlightUploadRetryDelayMs(1, queuedAt)).toBeNull();
    expect(highlightUploadRetryDelayMs(1, queuedAt, new Date(), BIG)).toBe(15_000);
  });
});

describe('the client sends exactly one window', () => {
  it('streams the bytes of the range and no others', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'highlight-window-'));
    const server = await startFakeClamd(FakeClamdMode.SCAN);
    try {
      const content = Buffer.from(Array.from({ length: 700_000 }, (_, index) => index % 251));
      const path = join(directory, 'copy.bin');
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- a file in this spec's own temp directory
      await writeFile(path, content);
      const size = BigInt(content.length);
      const verdict = await new HighlightClamdClient({
        host: '127.0.0.1',
        port: server.port,
      }).scanFile(path, size, size, new AbortController().signal, {
        offset: 1000n,
        length: 600_000n,
      });
      const part = content.subarray(1000, 601_000);
      expect(Buffer.concat(server.received).equals(part)).toBe(true);
      expect(verdict).toEqual({
        kind: 'CLEAN',
        sha256: createHash('sha256').update(part).digest('hex'),
        bytes: 600_000n,
      });
    } finally {
      await server.close();
      await rm(directory, { recursive: true, force: true });
    }
  });
});

describe('the largest upload', () => {
  const source = { maxSourceBytes: 20 * GIB };

  it('is 4 GiB when the policy names none, and never above the hard ceiling', () => {
    expect(highlightUploadMaxBytes(source)).toBe(4 * GIB);
    expect(highlightUploadMaxBytes({ ...source, maxUploadBytes: 12 * GIB })).toBe(12 * GIB);
    expect(highlightUploadMaxBytes({ maxSourceBytes: 99 * GIB, maxUploadBytes: 99 * GIB })).toBe(
      HIGHLIGHT_UPLOAD_HARD_MAX_BYTES,
    );
    expect(highlightUploadMaxBytes({ maxSourceBytes: 8 * GIB, maxUploadBytes: 12 * GIB })).toBe(
      8 * GIB,
    );
  });

  it('leaves room for one largest file per user when no cap is named', () => {
    expect(highlightOpenUploadMaxBytes(source)).toBe(4 * GIB);
    expect(highlightOpenUploadMaxBytes({ ...source, maxUploadBytes: 10 * GIB })).toBe(10 * GIB);
    expect(highlightOpenUploadMaxBytes({ ...source, maxOpenUploadBytesPerUser: GIB })).toBe(GIB);
  });
});
