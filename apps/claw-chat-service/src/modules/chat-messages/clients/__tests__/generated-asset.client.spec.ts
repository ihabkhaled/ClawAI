import { Logger } from '@nestjs/common';
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

import { GeneratedAssetClient } from '../generated-asset.client';

vi.mock('../../../../common/utilities', () => ({
  httpRequest: vi.fn(),
  buildInterServiceAuthHeader: () => 'Service unit-test',
}));
vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      IMAGE_SERVICE_URL: 'https://media.test',
      FILE_GENERATION_SERVICE_URL: 'https://files.test',
    }),
  },
}));

const { httpRequest } = (await vi.importMock('../../../../common/utilities')) as {
  httpRequest: Mock;
};

describe('GeneratedAssetClient', () => {
  const client = new GeneratedAssetClient();
  const asked = (): string => (httpRequest.mock.calls[0]?.[0] as { url: string }).url;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  });

  it.each([
    ['image', 'images'],
    ['video', 'videos'],
    ['audio', 'audio'],
  ] as const)('asks image-service for the stored file of a generated %s', async (kind, path) => {
    httpRequest.mockResolvedValue({ ok: true, status: 200, data: { fileId: 'stored-1' } });

    expect(await client.fileIdOf({ kind, id: 'g 1' }, 'user&1')).toBe('stored-1');
    // image-service checks the owner itself and follows a fallback to the row that delivered.
    expect(asked()).toBe(
      `https://media.test/api/v1/internal/${path}/g%201/stored-file?userId=user%261`,
    );
  });

  it("is null while the media is still being made, and when it is not this user's", async () => {
    httpRequest.mockResolvedValueOnce({ ok: true, status: 200, data: { fileId: null } });
    expect(await client.fileIdOf({ kind: 'video', id: 'g1' }, 'u1')).toBeNull();

    httpRequest.mockResolvedValueOnce({ ok: false, status: 404, data: { fileId: 'other' } });
    expect(await client.fileIdOf({ kind: 'audio', id: 'g1' }, 'u1')).toBeNull();
  });

  it('gives the file of a finished document to its owner only', async () => {
    const data = { userId: 'u1', assets: [{ storageKey: 'doc-1' }] };
    httpRequest.mockResolvedValue({ ok: true, status: 200, data });

    expect(await client.fileIdOf({ kind: 'file', id: 'g1' }, 'u1')).toBe('doc-1');
    expect(asked()).toBe('https://files.test/api/v1/internal/file-generations/g1');
    expect(await client.fileIdOf({ kind: 'file', id: 'g1' }, 'stranger')).toBeNull();
  });
});
