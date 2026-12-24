import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { AxiosError, type AxiosResponse } from 'axios';
import type { ReactElement, ReactNode } from 'react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { VideoProjectActionFailure } from '@/enums/video-project.enum';
import { useVideoProjectActions } from '@/hooks/chat/use-video-project-actions';
import { queryKeys } from '@/repositories/shared/query-keys';

const { start, stop, retry, retryShot } = vi.hoisted(() => ({
  start: vi.fn(),
  stop: vi.fn(),
  retry: vi.fn(),
  retryShot: vi.fn(),
}));
vi.mock('@/repositories/video-project/video-project.repository', () => ({
  videoProjectRepository: { start, stop, retry, retryShot },
}));

const onFollow = vi.fn();
const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
function wrapper({ children }: { children: ReactNode }): ReactElement {
  return React.createElement(QueryClientProvider, { client }, children);
}

describe('useVideoProjectActions', () => {
  beforeEach(() => {
    start.mockReset();
    stop.mockReset();
    retry.mockReset();
    retryShot.mockReset();
    onFollow.mockReset();
    client.clear();
  });

  it('starts, then puts the answer in the card cache so polling can resume', async () => {
    start.mockResolvedValue({ id: 'vp-1', status: 'QUEUED' });
    const { result } = renderHook(() => useVideoProjectActions('vp-1', onFollow), { wrapper });
    act(() => {
      result.current.actions.onStart();
    });
    await waitFor(() => {
      expect(client.getQueryData(queryKeys.videoProjects.detail('vp-1'))).toEqual({
        id: 'vp-1',
        status: 'QUEUED',
      });
    });
    expect(start).toHaveBeenCalledWith('vp-1');
    expect(result.current.actionFailure).toBeNull();
  });

  it('retries one shot by its id', async () => {
    retryShot.mockResolvedValue({ id: 'vp-1', status: 'RUNNING' });
    const { result } = renderHook(() => useVideoProjectActions('vp-1', onFollow), { wrapper });
    act(() => {
      result.current.actions.onRetryShot('shot-2');
    });
    await waitFor(() => {
      expect(retryShot).toHaveBeenCalledWith('vp-1', 'shot-2');
    });
  });

  it('follows the new draft a retry makes, and keeps its answer under the new id', async () => {
    retry.mockResolvedValue({ id: 'vp-2', status: 'awaitingStart' });
    const { result } = renderHook(() => useVideoProjectActions('vp-1', onFollow), { wrapper });
    act(() => {
      result.current.actions.onRetry();
    });
    await waitFor(() => {
      expect(onFollow).toHaveBeenCalledWith('vp-2');
    });
    expect(client.getQueryData(queryKeys.videoProjects.detail('vp-2'))).toEqual({
      id: 'vp-2',
      status: 'awaitingStart',
    });
  });

  it('does not follow when a write answers the same project', async () => {
    start.mockResolvedValue({ id: 'vp-1', status: 'queued' });
    const { result } = renderHook(() => useVideoProjectActions('vp-1', onFollow), { wrapper });
    act(() => {
      result.current.actions.onStart();
    });
    await waitFor(() => {
      expect(start).toHaveBeenCalled();
    });
    expect(onFollow).not.toHaveBeenCalled();
  });

  it('reads the server code of a refused Start into its own reason', async () => {
    start.mockRejectedValue(
      new AxiosError('conflict', '409', undefined, undefined, {
        status: 409,
        data: { code: 'VIDEO_QUOTE_EXPIRED' },
      } as AxiosResponse),
    );
    const { result } = renderHook(() => useVideoProjectActions('vp-1', onFollow), { wrapper });
    act(() => {
      result.current.actions.onStart();
    });
    await waitFor(() => {
      expect(result.current.actionFailure).toBe(VideoProjectActionFailure.QUOTE_EXPIRED);
    });
  });

  it('says a request did not go through, and never repeats it by itself', async () => {
    stop.mockRejectedValue(new Error('network'));
    const { result } = renderHook(() => useVideoProjectActions('vp-1', onFollow), { wrapper });
    act(() => {
      result.current.actions.onStop();
    });
    await waitFor(() => {
      expect(result.current.actionFailure).toBe(VideoProjectActionFailure.GENERIC);
    });
    expect(stop).toHaveBeenCalledTimes(1);
    expect(result.current.isBusy).toBe(false);
  });
});
