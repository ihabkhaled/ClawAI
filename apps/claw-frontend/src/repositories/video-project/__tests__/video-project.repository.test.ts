import { beforeEach, describe, expect, it, vi } from 'vitest';

import { videoProjectRepository } from '@/repositories/video-project/video-project.repository';

const mockGet = vi.fn();
const mockPost = vi.fn();

vi.mock('@/services/shared/api-client', () => ({
  apiClient: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
  },
}));

describe('videoProjectRepository', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('getById GETs /video-projects/:id and returns the data', async () => {
    mockGet.mockResolvedValue({ data: { id: 'vp-1', status: 'DRAFT' } });
    expect(await videoProjectRepository.getById('vp-1')).toEqual({ id: 'vp-1', status: 'DRAFT' });
    expect(mockGet).toHaveBeenCalledWith('/video-projects/vp-1');
  });

  it.each([
    ['start', '/video-projects/vp-1/start'],
    ['stop', '/video-projects/vp-1/stop'],
    ['retry', '/video-projects/vp-1/retry'],
  ] as const)(
    '%s POSTs %s with no body and returns the project as it now stands',
    async (name, path) => {
      mockPost.mockResolvedValue({ data: { id: 'vp-1', status: 'QUEUED' } });
      expect(await videoProjectRepository[name]('vp-1')).toEqual({ id: 'vp-1', status: 'QUEUED' });
      expect(mockPost).toHaveBeenCalledTimes(1);
      expect(mockPost).toHaveBeenCalledWith(path);
    },
  );

  it('retryShot POSTs the shot route', async () => {
    mockPost.mockResolvedValue({ data: { id: 'vp-1', status: 'RUNNING' } });
    await videoProjectRepository.retryShot('vp-1', 'shot-2');
    expect(mockPost).toHaveBeenCalledWith('/video-projects/vp-1/shots/shot-2/retry');
  });
});
