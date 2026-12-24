import { FileAction, FileErrorCode, FileFormat } from '@claw/shared-types';
import { Logger } from '@nestjs/common';
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

import { FileLibraryClient } from '../clients/file-library.client';
import { FileTransformClient } from '../clients/file-transform.client';
import { PlatformMediaClient } from '../clients/platform-media.client';
import { TurnIntentClient } from '../clients/turn-intent.client';
import type { FileTransformRequest } from '../types/file-transform.types';

vi.mock('../../../common/utilities', () => ({
  httpRequest: vi.fn(),
  buildInterServiceAuthHeader: () => 'Service unit-test',
}));
vi.mock('@claw/shared-utilities', async (original) => ({
  ...(await original<object>()),
  httpPost: vi.fn(),
}));
vi.mock('../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      FILE_SERVICE_URL: 'https://files.test',
      LIVE_SERVICE_URL: 'https://live.test',
      ROUTING_SERVICE_URL: 'https://routing.test',
    }),
  },
}));

const { httpRequest } = (await vi.importMock('../../../common/utilities')) as { httpRequest: Mock };
const { httpPost } = (await vi.importMock('@claw/shared-utilities')) as { httpPost: Mock };
const headers = { Authorization: 'Service unit-test' };

const job: FileTransformRequest = {
  userId: 'user-1',
  reservation: { userMessageId: 'row-1', operationIndex: 0, regenerateCounter: 0 },
  action: FileAction.CONVERT,
  sources: [{ fileId: 'up-1' }],
  outputFormats: [FileFormat.PDF, FileFormat.PNG],
  ops: [],
  secrets: { SECRET_1: 'open-me-please' },
};

let logged: string;

beforeEach(() => {
  vi.clearAllMocks();
  logged = '';
  const note = (text: unknown): void => {
    logged += String(text);
  };
  vi.spyOn(Logger.prototype, 'warn').mockImplementation(note);
  vi.spyOn(Logger.prototype, 'log').mockImplementation(note);
  vi.spyOn(Logger.prototype, 'error').mockImplementation(note);
});

describe('FileTransformClient', () => {
  it('asks for each type alone, so a finished one is kept, and learns the wait once', async () => {
    const data = { engines: ['pdf'], maxFormats: 4, maxWaitMsPerFormat: 1_000 };
    httpRequest.mockResolvedValue({ ok: true, status: 200, data });
    httpPost.mockResolvedValue({ results: [{ format: 'pdf', ok: true }] });
    const client = new FileTransformClient();

    await client.run(job);
    await client.run(job);

    const url = 'https://files.test/api/v1/internal/files/transform';
    const one = (format: string, operationIndex: number): object => ({
      ...job,
      outputFormats: [format],
      reservation: { ...job.reservation, operationIndex },
    });
    // The slots are the ones file-service counts itself for one call with both types.
    expect(httpPost.mock.calls.slice(0, 2)).toEqual([
      [url, one('pdf', 0), { timeout: 1_000, headers }],
      [url, one('png', 1), { timeout: 1_000, headers }],
    ]);
    expect(httpRequest).toHaveBeenCalledOnce();
  });

  it.each([
    ['a cut connection', { code: 'ECONNABORTED' }, FileErrorCode.TIMEOUT],
    ['a refused one', { code: 'ECONNREFUSED' }, FileErrorCode.ENGINE_UNAVAILABLE],
  ])('%s fails every asked type and logs no secret', async (_name, extra, errorCode) => {
    httpRequest.mockRejectedValue(new Error('down'));
    httpPost.mockRejectedValue(Object.assign(new Error('open-me-please in a body'), extra));

    await expect(new FileTransformClient().run(job)).resolves.toEqual([
      { format: 'pdf', ok: false, errorCode },
      { format: 'png', ok: false, errorCode },
    ]);
    expect(logged).not.toContain('open-me-please');
  });

  it('an answer without results is a failure, never a made file', async () => {
    httpRequest.mockResolvedValue({ ok: false, status: 503, data: {} });
    httpPost.mockResolvedValue({});

    const results = await new FileTransformClient().run(job);

    expect(results.every((result) => !result.ok)).toBe(true);
  });
});

describe('FileLibraryClient', () => {
  const info = { userId: 'user-1', filename: 'a.pdf', mimeType: 'application/pdf', sizeBytes: '7' };

  it('reads a file of this user', async () => {
    httpRequest.mockResolvedValue({ ok: true, status: 200, data: info });

    await expect(new FileLibraryClient().info('a/../b', 'user-1')).resolves.toEqual({
      filename: 'a.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 7,
    });
    expect(httpRequest.mock.calls.at(0)?.at(0)).toMatchObject({
      url: 'https://files.test/api/v1/internal/files/metadata-internal/a%2F..%2Fb',
      headers,
    });
  });

  it.each([
    ['another user', { ok: true, status: 200, data: { ...info, userId: 'user-2' } }],
    ['no owner in the answer', { ok: true, status: 200, data: { ...info, userId: undefined } }],
    ['a missing file', { ok: false, status: 404, data: {} }],
    ['an empty answer', { ok: true, status: 200, data: null }],
  ])('knows no file for %s', async (_name, answer) => {
    httpRequest.mockResolvedValue(answer);

    await expect(new FileLibraryClient().info('a', 'user-1')).resolves.toBeNull();
  });

  it.each([
    ['no answer', () => httpRequest.mockRejectedValue(new Error('ECONNREFUSED'))],
    ['an answer of 503', () => httpRequest.mockResolvedValue({ ok: false, status: 503, data: {} })],
  ])('does not call a file missing on %s', async (_name, arrange) => {
    arrange();

    await expect(new FileLibraryClient().info('a', 'user-1')).rejects.toThrow();
  });

  it('passes the refusal of a delete on by its code', async () => {
    httpRequest.mockResolvedValue({ ok: false, status: 410, data: { code: 'EXPIRED' } });

    await expect(new FileLibraryClient().confirm('user-1', 'token')).resolves.toEqual({
      ok: false,
      code: 'EXPIRED',
    });
    expect(httpRequest.mock.calls.at(0)?.at(0)).toMatchObject({
      url: 'https://files.test/api/v1/internal/file-manage/delete-confirm',
      body: { userId: 'user-1', confirmationToken: 'token' },
    });
    expect(logged).not.toContain('token');
  });

  it('is unavailable, not a crash, when file-service is down', async () => {
    httpRequest.mockRejectedValue(new Error('ECONNREFUSED'));

    await expect(new FileLibraryClient().search('user-1', { query: 'a' })).resolves.toEqual({
      ok: false,
      code: FileErrorCode.ENGINE_UNAVAILABLE,
    });
  });
});

describe('PlatformMediaClient', () => {
  const request = {
    userId: 'user-1',
    url: 'https://v.test/1',
    format: 'mp3',
    rightsConfirmed: true,
    language: 'en',
  } as never;

  it('hands back what live-service says, made or refused', async () => {
    const data = { ok: false, code: 'BLOCKED_BY_SITE', message: 'No.' };
    httpRequest.mockResolvedValue({ ok: true, status: 200, data });

    await expect(new PlatformMediaClient().deliver(request, 5_000)).resolves.toEqual(data);
    expect(httpRequest.mock.calls.at(0)?.at(0)).toMatchObject({
      url: 'https://live.test/api/v1/internal/platform-media/deliver',
      headers,
      timeoutMs: 5_000,
    });
  });

  it.each([
    ['an error status', () => httpRequest.mockResolvedValue({ ok: false, status: 500, data: {} })],
    ['no answer', () => httpRequest.mockRejectedValue(new Error('ECONNREFUSED'))],
  ])('has nothing on %s', async (_name, arrange) => {
    arrange();

    await expect(new PlatformMediaClient().deliver(request, 5_000)).resolves.toBeNull();
  });
});

describe('TurnIntentClient', () => {
  const question = { message: 'png', userId: 'user-1' } as never;

  it('hands back a reading only in a shape the turn accepts', async () => {
    const turnIntent = { kind: 'TEXT', confidence: 0.9, source: 'MODEL' };
    httpRequest.mockResolvedValueOnce({ ok: true, status: 200, data: { turnIntent } });
    httpRequest.mockResolvedValueOnce({ ok: true, status: 200, data: { turnIntent: 'FILE' } });
    const client = new TurnIntentClient();

    await expect(client.read(question, 4_000)).resolves.toMatchObject({ kind: 'TEXT' });
    await expect(client.read(question, 4_000)).resolves.toBeUndefined();
    expect(httpRequest.mock.calls.at(0)?.at(0)).toMatchObject({
      url: 'https://routing.test/api/v1/internal/routing/turn-intent',
      headers,
      timeoutMs: 4_000,
    });
  });

  it('has none when routing is down', async () => {
    httpRequest.mockRejectedValue(new Error('ECONNREFUSED'));

    await expect(new TurnIntentClient().read(question, 4_000)).resolves.toBeUndefined();
  });
});
