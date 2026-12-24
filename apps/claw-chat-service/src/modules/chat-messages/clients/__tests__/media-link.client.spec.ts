// live-service's two media-link routes: service token, never a throw (ADR-271).
import { type Mock, vi } from 'vitest';
import { MediaLinkFailureCode } from '@claw/shared-types';

import { MediaTranscriptRefusal } from '../../../../common/enums/media-transcript-refusal.enum';
import { MediaLinkClient } from '../media-link.client';

vi.mock('../../../../common/utilities', () => ({
  httpRequest: vi.fn(),
  buildInterServiceAuthHeader: vi.fn(() => 'Service unit-test'),
}));
vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({ LIVE_SERVICE_URL: 'https://live.test', FILE_SERVICE_URL: 'https://files.test' }),
  },
}));

const { httpRequest } = (await vi.importMock('../../../../common/utilities')) as {
  httpRequest: Mock;
};

const request = { userId: 'user-1', url: 'https://v.test/1', maxDurationSeconds: 60 };

describe('MediaLinkClient', () => {
  const client = new MediaLinkClient();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('describes as the named user with the service token', async () => {
    httpRequest.mockResolvedValue({ ok: true, status: 200, data: { items: [] } });

    await client.describe('user-1', ['https://v.test/1']);

    expect(httpRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'https://live.test/api/v1/internal/media-links/describe',
        method: 'POST',
        headers: { Authorization: 'Service unit-test' },
        body: expect.objectContaining({ userId: 'user-1', urls: ['https://v.test/1'] }),
      }),
    );
  });

  it.each([
    ['a refusal status', () => httpRequest.mockResolvedValue({ ok: false, status: 429, data: {} })],
    ['a bad body', () => httpRequest.mockResolvedValue({ ok: true, status: 200, data: {} })],
    ['no answer', () => httpRequest.mockRejectedValue(new Error('ECONNREFUSED'))],
  ])('describes nothing on %s', async (_name, arrange) => {
    arrange();

    await expect(client.describe('user-1', ['https://v.test/1'])).resolves.toEqual([]);
  });

  it('asks for nothing when there is no link', async () => {
    await client.describe('user-1', []);

    expect(httpRequest).not.toHaveBeenCalled();
  });

  it('passes a fetched file and a refusal code through', async () => {
    const fetched = { ok: true, fileId: 'f-1', durationSeconds: 5, title: 't' };
    httpRequest.mockResolvedValueOnce({ ok: true, status: 200, data: fetched });
    httpRequest.mockResolvedValueOnce({
      ok: true,
      status: 200,
      data: { ok: false, code: MediaLinkFailureCode.TOO_LARGE },
    });

    await expect(client.fetch(request)).resolves.toEqual(fetched);
    await expect(client.fetch(request)).resolves.toEqual({
      ok: false,
      code: MediaLinkFailureCode.TOO_LARGE,
    });
  });

  it('reads a success without a file, an error status and an outage as unavailable', async () => {
    httpRequest.mockResolvedValueOnce({ ok: true, status: 200, data: { ok: true } });
    httpRequest.mockResolvedValueOnce({ ok: false, status: 500, data: {} });
    httpRequest.mockRejectedValueOnce(new Error('ECONNRESET'));

    for (let attempt = 0; attempt < 3; attempt += 1) {
      await expect(client.fetch(request)).resolves.toEqual({
        ok: false,
        code: MediaLinkFailureCode.UNAVAILABLE,
      });
    }
  });

  it('reads an aborted download as a timeout', async () => {
    httpRequest.mockRejectedValue(Object.assign(new Error('aborted'), { name: 'AbortError' }));

    await expect(client.fetch(request)).resolves.toEqual({
      ok: false,
      code: MediaLinkFailureCode.TIMEOUT,
    });
  });

  it('asks file-service about the file as its owner', async () => {
    httpRequest.mockResolvedValue({ ok: true, status: 200, data: { ingestionStatus: 'PENDING' } });

    await expect(client.ingestionState('f 1', 'user&1')).resolves.toBe('PENDING');
    expect(httpRequest.mock.calls[0]?.[0]).toMatchObject({
      url: 'https://files.test/api/v1/internal/files/f%201/ingestion-state?userId=user%261',
    });
  });

  it.each([
    ['INSUFFICIENT_CREDIT', MediaTranscriptRefusal.NO_CREDIT],
    ['PROVIDER_COST_BUDGET_EXCEEDED', MediaTranscriptRefusal.PLAN_LIMIT],
    ['CREDIT_CHECK_UNAVAILABLE', MediaTranscriptRefusal.CREDIT_CHECK_UNAVAILABLE],
    [undefined, null],
    ['SOMETHING_NEW', null],
  ])('reads the credit refusal %s from the ingestion state', async (creditRefusal, expected) => {
    httpRequest.mockResolvedValue({
      ok: true,
      status: 200,
      data: { ingestionStatus: 'COMPLETED', ...(creditRefusal ? { creditRefusal } : {}) },
    });

    await expect(client.transcriptRefusal('f 1', 'user-1')).resolves.toBe(expected);
  });
});
