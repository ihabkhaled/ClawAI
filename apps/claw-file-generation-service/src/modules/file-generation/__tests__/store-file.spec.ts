// A finished file is worth more than one try: file-service is replaced in every deploy, and its scanner
// reloads. The store is repeated under one key, so file-service keeps one copy (files.service-store-once.spec).
import { AxiosError, type AxiosResponse } from 'axios';
import { vi } from 'vitest';

import { httpPost } from '../../../common/utilities';
import { FileExecutionManager } from '../managers/file-execution.manager';

vi.mock('../../../common/utilities', () => ({
  httpPost: vi.fn(),
  buildInterServiceAuthHeader: () => 'Service test',
}));
vi.mock('../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ FILE_SERVICE_URL: 'http://file-service:4006' }) },
}));

const post = vi.mocked(httpPost);
const LIMITS = { attemptMs: 40, waitMs: 200, retryMs: 10 };
const answer = (status: number, data: unknown = {}) =>
  new AxiosError(`HTTP ${String(status)}`, 'ERR_BAD_RESPONSE', undefined, undefined, {
    status,
    data,
  } as AxiosResponse);
const store = (signal = new AbortController().signal, limits = LIMITS) =>
  new FileExecutionManager().storeFile({
    userId: 'u1',
    filename: 'cats.pdf',
    format: 'PDF',
    buffer: Buffer.from('%PDF'),
    expiresAt: new Date('2027-01-01T00:00:00Z'),
    idempotencyKey: 'filegen:g1:1',
    limits,
    signal,
  });

describe('storing a finished file', () => {
  beforeEach(() => {
    post.mockReset();
  });

  it.each([
    ['file-service is being replaced', new AxiosError('refused', 'ECONNREFUSED')],
    ['the connection drops half way', new AxiosError('reset', 'ECONNRESET')],
    ['no answer came in time', new AxiosError('timeout', 'ECONNABORTED')],
    ['its scanner is reloading', answer(503, { reasonCodes: ['antivirus_unavailable'] })],
  ])('tries again when %s, under the same key', async (_name, failure) => {
    post.mockRejectedValueOnce(failure).mockResolvedValueOnce({ fileId: 'file-1' });

    expect(await store()).toBe('file-1');
    expect(post).toHaveBeenCalledTimes(2);
    const keys = post.mock.calls.map(([, body]) => Reflect.get(Object(body), 'idempotencyKey'));
    expect(keys).toEqual(['filegen:g1:1', 'filegen:g1:1']);
  });

  it.each([
    ['a refused file', answer(422, { reasonCodes: ['magic_bytes'] })],
    ['a deleted account', answer(410)],
    ['a fault of its own', answer(500)],
  ])('does not repeat %s', async (_name, failure) => {
    post.mockRejectedValue(failure);

    await expect(store()).rejects.toBe(failure);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('gives up at its time limit, with the last reason', async () => {
    const failure = answer(503);
    post.mockRejectedValue(failure);
    const startedAt = Date.now();

    await expect(store()).rejects.toBe(failure);
    expect(Date.now() - startedAt).toBeLessThan(LIMITS.waitMs + 100);
    expect(post.mock.calls.length).toBeGreaterThan(2);
  });

  describe('while the scanner is down', () => {
    const neverReached = answer(503, {
      reasonCodes: ['antivirus_unavailable'],
      scannerNeverReached: true,
    });

    it('says it was our outage when no try got the file to it', async () => {
      post.mockRejectedValue(neverReached);
      await expect(store()).rejects.toMatchObject({
        name: 'FileJobError',
        code: 'SCANNER_UNAVAILABLE',
      });
      expect(post.mock.calls.length).toBeGreaterThan(2);
    });

    it.each([
      ['it died on the file', answer(503, { reasonCodes: ['antivirus_unavailable'] })],
      ['no answer came', new AxiosError('timeout', 'ECONNABORTED')],
    ])('does not when %s first and it was gone after', async (_name, failure) => {
      post.mockRejectedValueOnce(failure).mockRejectedValue(neverReached);
      await expect(store()).rejects.toBe(neverReached);
    });
  });

  it('never waits for one answer longer than one try, or than what is left', async () => {
    post.mockResolvedValue({ fileId: 'file-1' });
    await store();
    await store(undefined, { ...LIMITS, attemptMs: 5000 });

    const timeouts = post.mock.calls.map(([, , config]) => config?.timeout ?? 0);
    expect(timeouts[0]).toBe(40);
    expect(timeouts[1]).toBeLessThanOrEqual(200);
  });

  it('stops with the job', async () => {
    const job = new AbortController();
    const failure = answer(503);
    post.mockImplementationOnce(async () => {
      job.abort();
      throw failure;
    });

    await expect(store(job.signal)).rejects.toBe(failure);
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0]?.[2]?.signal).toBe(job.signal);
  });
});
