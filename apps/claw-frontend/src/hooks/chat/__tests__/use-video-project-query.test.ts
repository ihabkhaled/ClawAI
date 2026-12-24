import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { VideoProjectReadFailure, VideoProjectStatus } from '@/enums/video-project.enum';
import { useVideoProjectQuery } from '@/hooks/chat/use-video-project-query';
import { ApiClientError } from '@/services/shared/api-client';

const { getById } = vi.hoisted(() => ({ getById: vi.fn() }));
vi.mock('@/repositories/video-project/video-project.repository', () => ({
  videoProjectRepository: { getById },
}));
vi.mock('@/constants/video-project.constants', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  VIDEO_PROJECT_POLL_INTERVAL_MS: 10,
  VIDEO_PROJECT_MAX_POLLS: 3,
  VIDEO_PROJECT_STALE_MS: 0,
}));

function wrapper(): (props: { children: ReactNode }) => ReactElement {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0 } } });
  return function Wrapper({ children }: { children: ReactNode }): ReactElement {
    return React.createElement(QueryClientProvider, { client }, children);
  };
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

describe('useVideoProjectQuery', () => {
  beforeEach(() => {
    getById.mockReset();
  });

  it('reads a project that waits for Start once and does not poll it', async () => {
    getById.mockResolvedValue({ id: 'vp-1', status: 'DRAFT', price: { micros: 1_500_000 } });
    const { result } = renderHook(() => useVideoProjectQuery('vp-1'), { wrapper: wrapper() });
    await waitFor(() => {
      expect(result.current.read?.view.status).toBe(VideoProjectStatus.AWAITING_START);
    });
    await wait(80);
    expect(getById).toHaveBeenCalledTimes(1);
  });

  it('stops polling a finished project at once', async () => {
    getById.mockResolvedValue({ id: 'vp-1', status: 'COMPLETED' });
    const { result } = renderHook(() => useVideoProjectQuery('vp-1'), { wrapper: wrapper() });
    await waitFor(() => {
      expect(result.current.read?.view.status).toBe(VideoProjectStatus.COMPLETED);
    });
    await wait(80);
    expect(getById).toHaveBeenCalledTimes(1);
  });

  it('polls a running project, but never past the cap', async () => {
    getById.mockResolvedValue({ id: 'vp-1', status: 'RUNNING' });
    const { result } = renderHook(() => useVideoProjectQuery('vp-1'), { wrapper: wrapper() });
    await waitFor(() => {
      expect(getById).toHaveBeenCalledTimes(3);
    });
    await wait(120);
    expect(getById).toHaveBeenCalledTimes(3);
    expect(result.current.read?.view.status).toBe(VideoProjectStatus.RUNNING);
  });
});

describe('useVideoProjectQuery read failures', () => {
  beforeEach(() => {
    getById.mockReset();
  });

  it.each([
    ['VIDEO_PROJECTS_OFF', VideoProjectReadFailure.OFF],
    ['VIDEO_PROJECT_NOT_FOUND', VideoProjectReadFailure.GONE],
  ])('reads %s as %s and does not ask again', async (code, failure) => {
    getById.mockRejectedValue(new ApiClientError({ message: 'no', status: 404, code }));
    const { result } = renderHook(() => useVideoProjectQuery('vp-1'), { wrapper: wrapper() });
    await waitFor(() => {
      expect(result.current.readFailure).toBe(failure);
    });
    expect(getById).toHaveBeenCalledTimes(1);
  });
});
