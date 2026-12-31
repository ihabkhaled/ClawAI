import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

import { httpRequest } from '../../../../common/utilities/http-client.utility';
import { WebPictureClient } from '../web-picture.client';

vi.mock('../../../../common/utilities/http-client.utility', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  httpRequest: vi.fn(),
}));
vi.mock('../../../../common/utilities/inter-service-auth.utility', () => ({
  buildInterServiceAuthHeader: () => 'Service test',
}));
vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({ RESEARCH_SERVICE_URL: 'http://research', FILE_SERVICE_URL: 'http://file' }),
  },
}));

const request = httpRequest as Mock;
const page = (n: number) => ({ url: `https://site${String(n)}.example/`, title: `S${String(n)}` });

describe('WebPictureClient', () => {
  const client = new WebPictureClient();
  const answer = (data: unknown, ok = true) =>
    request.mockResolvedValue({ ok, status: ok ? 200 : 500, data });

  beforeEach(() => {
    request.mockReset();
  });

  it('asks the page cache once and keeps the order of the sources', async () => {
    answer({
      pictures: [
        { url: page(3).url, pictureUrl: 'https://p/3' },
        { url: page(1).url, pictureUrl: 'https://p/1' },
      ],
    });

    await expect(client.findOnPages([page(1), page(2), page(3)], 5_000)).resolves.toEqual([
      { ...page(1), pictureUrl: 'https://p/1' },
      { ...page(3), pictureUrl: 'https://p/3' },
    ]);
    expect(request).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        url: 'http://research/api/v1/internal/research/page-pictures',
        headers: { Authorization: 'Service test' },
        body: { urls: [page(1).url, page(2).url, page(3).url] },
        timeoutMs: 5_000,
      }),
    );
  });

  it('reads a picture through file-service and turns a miss into null', async () => {
    const copy = { ok: true, base64: 'YQ==', width: 2, height: 1 };
    answer(copy);
    await expect(client.read('https://p/1', 5_000)).resolves.toEqual(copy);
    expect(request.mock.calls[0]?.[0]).toMatchObject({
      url: 'http://file/api/v1/internal/files/read-web-picture',
      body: { url: 'https://p/1' },
    });

    answer({ ok: false, miss: 'NOT_CLEAN' });
    await expect(client.read('https://p/1', 5_000)).resolves.toBeNull();
  });

  it('asks research-service which landing addresses are allowed, and nothing for an empty list', async () => {
    answer({ allowed: ['https://ok.example/1'] });

    await expect(
      client.allowedAddresses(['https://ok.example/1', 'https://blocked.example/2'], 5_000),
    ).resolves.toEqual(new Set(['https://ok.example/1']));
    expect(request.mock.calls[0]?.[0]).toMatchObject({
      url: 'http://research/api/v1/internal/research/page-pictures/allowed',
      body: { urls: ['https://ok.example/1', 'https://blocked.example/2'] },
    });

    request.mockClear();
    await expect(client.allowedAddresses([], 5_000)).resolves.toEqual(new Set());
    expect(request).not.toHaveBeenCalled();
  });

  it.each<[string, () => void]>([
    ['a refused call', () => answer({}, false)],
    ['a reply of another shape', () => answer({ ok: true, base64: '' })],
    ['a dead service', () => request.mockRejectedValue(new Error('ECONNREFUSED'))],
  ])('answers without pictures after %s', async (_label, arrange) => {
    arrange();
    await expect(client.findOnPages([page(1)], 1)).resolves.toEqual([]);
    await expect(client.read('https://p/1', 1)).resolves.toBeNull();
    await expect(client.store('user-1', 'YQ==', 1)).resolves.toBeNull();
    await expect(client.allowedAddresses(['https://p/1'], 1)).resolves.toEqual(new Set());
  });
});
