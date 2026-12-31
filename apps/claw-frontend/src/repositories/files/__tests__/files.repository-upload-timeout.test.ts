import { describe, expect, it, vi } from 'vitest';

import {
  CHUNKED_UPLOAD_COMPLETE_TIMEOUT_MS,
  FILE_UPLOAD_TIMEOUT_MS,
} from '@/constants/api.constants';
import { filesRepository } from '@/repositories/files/files.repository';
import { apiClient } from '@/services/shared/api-client';

vi.mock('@/services/shared/api-client', () => ({
  apiClient: { post: vi.fn(async () => ({ data: { id: 'file-1' } })) },
}));

// The server may spend 90 s scanning before it answers; the client's 30 s default showed "Network error".
describe('filesRepository.uploadFile', () => {
  it('waits longer than the virus scan instead of the 30 s default', async () => {
    await filesRepository.uploadFile({} as never);

    expect(apiClient.post).toHaveBeenCalledWith(
      '/files/upload',
      {},
      {
        signal: undefined,
        timeout: FILE_UPLOAD_TIMEOUT_MS,
      },
    );
    expect(FILE_UPLOAD_TIMEOUT_MS).toBe(CHUNKED_UPLOAD_COMPLETE_TIMEOUT_MS);
    // Longer than nginx's 150 s on /api/v1/files, so the server's own answer always arrives first.
    expect(FILE_UPLOAD_TIMEOUT_MS).toBeGreaterThan(150_000);
  });
});
