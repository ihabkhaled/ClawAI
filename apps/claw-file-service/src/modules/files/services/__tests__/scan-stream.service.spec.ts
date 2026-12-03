import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClamavSocketError } from '../../../../common/errors/clamav-socket.error';
import { scanStreamSlots } from '../../../../common/utilities/whole-file-memory-budget.utility';
import { ScanStreamService } from '../scan-stream.service';

const runChecks = vi.fn();
const service = new ScanStreamService({ runMediaStreamChecks: runChecks } as never);

const headers = (size: number): Record<string, string> => ({
  'content-type': 'application/octet-stream',
  'content-length': String(size),
  'x-scan-size': String(size),
  'x-scan-media-class': 'video',
});
type FakeRequest = Readable & { headers: Record<string, string>; complete: boolean };
const fakeRequest = (size: number, complete = false): FakeRequest =>
  Object.assign(new Readable({ read() {} }), { headers: headers(size), complete });
const fakeResponse = (): EventEmitter & {
  setHeader: ReturnType<typeof vi.fn>;
  writableFinished: boolean;
} => Object.assign(new EventEmitter(), { setHeader: vi.fn(), writableFinished: false });
const scan = (request: FakeRequest, response: ReturnType<typeof fakeResponse>): Promise<unknown> =>
  service.scan(request as never, response as never);

describe('ScanStreamService', () => {
  beforeEach(() => {
    runChecks.mockReset();
    for (const level of ['log', 'warn', 'error', 'debug', 'verbose'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation(() => {
        // silenced
      });
    }
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('passes a clean verdict and gives its place back', async () => {
    runChecks.mockResolvedValue({ passed: true, checks: [], antivirusUnavailable: false });
    await expect(scan(fakeRequest(10, true), fakeResponse())).resolves.toEqual({ clean: true });
    expect(scanStreamSlots.active).toBe(0);
  });

  it('answers a body longer than it declared with 413 SCAN_PAYLOAD_TOO_LARGE and closes the connection', async () => {
    runChecks.mockRejectedValue(new ClamavSocketError('CLAMAV_STREAM_TOO_LARGE', 'x'));
    const response = fakeResponse();
    await expect(scan(fakeRequest(10), response)).rejects.toMatchObject({
      status: 413,
      code: 'SCAN_PAYLOAD_TOO_LARGE',
    });
    expect(response.setHeader).toHaveBeenCalledWith('Connection', 'close');
    expect(scanStreamSlots.active).toBe(0);
  });

  it('answers a body shorter than it declared with 400 SCAN_STREAM_SIZE_MISMATCH', async () => {
    runChecks.mockRejectedValue(new ClamavSocketError('CLAMAV_STREAM_SHORT', 'x'));
    await expect(scan(fakeRequest(10), fakeResponse())).rejects.toMatchObject({
      status: 400,
      code: 'SCAN_STREAM_SIZE_MISMATCH',
    });
  });

  it('answers a refusal of the file as the upload does, 422, and keeps reading the body so the answer arrives', async () => {
    runChecks.mockResolvedValue({
      passed: false,
      checks: [
        { name: 'magic_bytes', passed: false, reason: 'mime_magic_mismatch: declared video' },
      ],
      antivirusUnavailable: false,
    });
    const request = fakeRequest(10);
    const response = fakeResponse();
    await expect(scan(request, response)).rejects.toMatchObject({
      status: 422,
      reasonCodes: ['magic_bytes', 'mime_magic_mismatch'],
    });
    expect(response.setHeader).not.toHaveBeenCalledWith('Connection', 'close');
    request.push(null);
  });

  it('answers a scanner with no verdict, a stall or an unforeseen error as 503 ANTIVIRUS_UNAVAILABLE', async () => {
    for (const code of ['ETIMEDOUT', 'SOMETHING_ELSE']) {
      runChecks.mockRejectedValue(new ClamavSocketError(code, 'x'));
      await expect(scan(fakeRequest(10), fakeResponse())).rejects.toMatchObject({
        status: 503,
        code: 'ANTIVIRUS_UNAVAILABLE',
        reasonCodes: ['antivirus_unavailable'],
      });
    }
  });

  it('aborts the checks when the sender leaves before the answer is written, and not after', async () => {
    let signal: AbortSignal | undefined;
    runChecks.mockImplementation(async (_source: unknown, options: { signal: AbortSignal }) => {
      signal = options.signal;
      await new Promise((resolve) => setTimeout(resolve, 30));
      return { passed: true, checks: [], antivirusUnavailable: false };
    });
    const response = fakeResponse();
    const pending = scan(fakeRequest(10, true), response);
    await vi.waitFor(() => expect(signal).toBeDefined());
    response.emit('close');
    expect(signal?.aborted).toBe(true);
    await pending;

    const finished = fakeResponse();
    finished.writableFinished = true;
    runChecks.mockResolvedValue({ passed: true, checks: [], antivirusUnavailable: false });
    await scan(fakeRequest(10, true), finished);
    finished.emit('close');
  });

  it('ends a scan at the 10-minute deadline: the checks are aborted and the answer is 503', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    runChecks.mockImplementation(
      (_source: unknown, options: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          options.signal.addEventListener('abort', () => reject(options.signal.reason));
        }),
    );
    const pending = scan(fakeRequest(10, true), fakeResponse());
    const outcome = pending.catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(599_000);
    expect(scanStreamSlots.active).toBe(1);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(await outcome).toMatchObject({ status: 503, code: 'ANTIVIRUS_UNAVAILABLE' });
    expect(scanStreamSlots.active).toBe(0);
  });

  it('refuses a request whose headers lie before it takes a place, and closes the connection', async () => {
    const request = fakeRequest(10);
    request.headers['x-scan-size'] = '11';
    const response = fakeResponse();
    await expect(scan(request, response)).rejects.toMatchObject({
      code: 'SCAN_STREAM_SIZE_MISMATCH',
    });
    expect(response.setHeader).toHaveBeenCalledWith('Connection', 'close');
    expect(runChecks).not.toHaveBeenCalled();
    expect(scanStreamSlots.active).toBe(0);
  });
});
