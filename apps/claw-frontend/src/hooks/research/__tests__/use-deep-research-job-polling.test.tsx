import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  DEEP_RESEARCH_PAUSED_POLL_MS,
  DEEP_RESEARCH_POLL_MS,
} from '@/constants/deep-research.constants';
import { DeepResearchChatStatus } from '@/enums/deep-research-chat.enum';
import { useDeepResearchJob } from '@/hooks/research/use-deep-research-job';

import { runningChatJob } from './deep-research-fixtures';

const repo = vi.hoisted(() => ({ getChatJob: vi.fn() }));
const visible = vi.hoisted(() => ({ value: true }));
vi.mock('@/repositories/research/deep-research.repository', () => ({
  deepResearchRepository: repo,
}));
vi.mock('@/hooks/common/use-page-visible', () => ({ usePageVisible: () => visible.value }));

function setup() {
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { invalidate, ...renderHook(() => useDeepResearchJob('job-1', 'thread-1'), { wrapper }) };
}

const tick = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

describe('the Deep research card polling', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    repo.getChatJob.mockReset();
    visible.value = true;
  });
  afterEach(() => vi.useRealTimers());

  it('asks again while the job runs and stops asking once it is finished', async () => {
    repo.getChatJob.mockResolvedValue(runningChatJob());
    const { result, invalidate } = setup();
    await waitFor(() => expect(result.current.isRunning).toBe(true));
    await tick(DEEP_RESEARCH_POLL_MS + 100);
    expect(repo.getChatJob.mock.calls.length).toBeGreaterThanOrEqual(2);

    repo.getChatJob.mockResolvedValue(
      runningChatJob({
        status: DeepResearchChatStatus.COMPLETED,
        finishedAt: '2026-12-17T10:00:00Z',
      }),
    );
    await tick(DEEP_RESEARCH_POLL_MS + 100);
    await waitFor(() => expect(result.current.isRunning).toBe(false));
    const callsAtEnd = repo.getChatJob.mock.calls.length;
    await tick(DEEP_RESEARCH_POLL_MS * 3);
    expect(repo.getChatJob.mock.calls.length).toBe(callsAtEnd);
    // The thread's messages and the allowance are read again when it ends.
    expect(invalidate).toHaveBeenCalled();
  });

  it('keeps asking about a job in a status it does not know', async () => {
    const unknown = 'REVIEWING' as DeepResearchChatStatus;
    repo.getChatJob.mockResolvedValue(runningChatJob({ status: unknown }));
    const { result } = setup();
    await waitFor(() => expect(result.current.isRunning).toBe(true));
    await tick(DEEP_RESEARCH_POLL_MS * 2 + 100);
    expect(repo.getChatJob.mock.calls.length).toBeGreaterThanOrEqual(3);
  });

  it('asks about a waiting job slowly', async () => {
    repo.getChatJob.mockResolvedValue(
      runningChatJob({ status: DeepResearchChatStatus.PAUSED_BUDGET }),
    );
    const { result } = setup();
    await waitFor(() => expect(result.current.job).not.toBeNull());
    await tick(DEEP_RESEARCH_POLL_MS * 3);
    expect(repo.getChatJob).toHaveBeenCalledTimes(1);
    await tick(DEEP_RESEARCH_PAUSED_POLL_MS);
    expect(repo.getChatJob).toHaveBeenCalledTimes(2);
  });

  it('does not ask again while the tab is hidden', async () => {
    visible.value = false;
    repo.getChatJob.mockResolvedValue(runningChatJob());
    const { result } = setup();
    await waitFor(() => expect(result.current.job).not.toBeNull());
    await tick(DEEP_RESEARCH_POLL_MS * 3);
    expect(repo.getChatJob).toHaveBeenCalledTimes(1);
  });

  it('shows an error state when the job cannot be read, and does not retry', async () => {
    repo.getChatJob.mockRejectedValue(new Error('down'));
    const { result } = setup();
    await waitFor(() => expect(result.current.isError).toBe(true));
    await tick(DEEP_RESEARCH_POLL_MS * 2);
    expect(repo.getChatJob).toHaveBeenCalledTimes(1);
  });
});
