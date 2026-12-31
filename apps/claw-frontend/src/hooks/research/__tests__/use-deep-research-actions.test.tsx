import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useDeepResearchBubble } from '@/hooks/research/use-deep-research-bubble';
import { useDeepResearchCancel } from '@/hooks/research/use-deep-research-cancel';
import { useDeepResearchStop } from '@/hooks/research/use-deep-research-stop';
import { useDeepResearchSummarize } from '@/hooks/research/use-deep-research-summarize';
import type { DeepResearchPublicRule } from '@/types/pricing-stage.types';

import { runningChatJob } from './deep-research-fixtures';

const repo = vi.hoisted(() => ({
  getChatJob: vi.fn(),
  cancel: vi.fn(),
  stopWriting: vi.fn(),
  summarize: vi.fn(),
}));
const toast = vi.hoisted(() => ({ error: vi.fn() }));
const publicRule = vi.hoisted((): { value: DeepResearchPublicRule | null } => ({ value: null }));
vi.mock('@/hooks/billing/use-pricing-stage-notice', () => ({
  useDeepResearchPublicRule: () => publicRule.value,
}));
vi.mock('@/repositories/research/deep-research.repository', () => ({
  deepResearchRepository: repo,
}));
vi.mock('@/lib/i18n', async () =>
  (
    await import('@/components/research/deep/chat/__tests__/deep-chat-i18n.mock')
  ).deepChatI18nModule(),
);
vi.mock('@/hooks/common/use-page-visible', () => ({ usePageVisible: () => true }));
vi.mock('@/utilities', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  showToast: { error: toast.error },
}));

function wrapperWith(client: QueryClient) {
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

describe('Deep research actions on the chat card', () => {
  beforeEach(() => {
    for (const fn of Object.values(repo)) {
      fn.mockReset();
    }
    toast.error.mockReset();
  });

  it('cancels after the confirmation, closes it and reads the job, the list and the allowance again', async () => {
    repo.cancel.mockResolvedValue({});
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useDeepResearchCancel('job-1'), {
      wrapper: wrapperWith(client),
    });
    act(() => result.current.setOpen(true));
    expect(result.current.open).toBe(true);
    act(() => result.current.cancel());
    await waitFor(() => expect(result.current.open).toBe(false));
    expect(repo.cancel).toHaveBeenCalledWith('job-1');
    expect(invalidate).toHaveBeenCalledTimes(3);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('says what a cancel costs once the price rule is in force, and the old words before', () => {
    const render = (): string =>
      renderHook(() => useDeepResearchCancel('job-1'), {
        wrapper: wrapperWith(new QueryClient()),
      }).result.current.body;

    const before = render();
    publicRule.value = { goodResultBps: 3_000, fullPriceBps: 5_000, deliveredBps: 3_000 };
    const after = render();
    publicRule.value = null;

    expect(before).not.toBe(after);
    expect(after).toBe('billing.deepResearchRule.cancelUpToFullPrice');
  });

  it('tells the user when the cancel is refused (for instance the job already finished)', async () => {
    repo.cancel.mockRejectedValue({ code: 'DEEP_RESEARCH_STILL_ACTIVE' });
    const { result } = renderHook(() => useDeepResearchCancel('job-1'), {
      wrapper: wrapperWith(new QueryClient()),
    });
    act(() => result.current.cancel());
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    expect(result.current.isCancelling).toBe(false);
  });

  it('stops writing on the message and reads the job and messages again', async () => {
    repo.stopWriting.mockResolvedValue(undefined);
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useDeepResearchStop('job-1', 'thread-1', 'msg-1'), {
      wrapper: wrapperWith(client),
    });
    act(() => result.current.stop());
    await waitFor(() => expect(invalidate).toHaveBeenCalledTimes(2));
    expect(repo.stopWriting).toHaveBeenCalledWith('msg-1');
  });

  it('shows a message when stopping fails', async () => {
    repo.stopWriting.mockRejectedValue(new Error('no'));
    const { result } = renderHook(() => useDeepResearchStop('job-1', 'thread-1', 'msg-1'), {
      wrapper: wrapperWith(new QueryClient()),
    });
    act(() => result.current.stop());
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
  });

  it('summarizes through the server and adds the answer to the thread', async () => {
    repo.summarize.mockResolvedValue({ id: 'msg-2' });
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useDeepResearchSummarize('thread-1', 'msg-1'), {
      wrapper: wrapperWith(client),
    });
    act(() => result.current.summarize());
    await waitFor(() => expect(invalidate).toHaveBeenCalledTimes(1));
    expect(repo.summarize).toHaveBeenCalledWith('msg-1');
  });

  it('shows a message when the summary fails', async () => {
    repo.summarize.mockRejectedValue(new Error('no'));
    const { result } = renderHook(() => useDeepResearchSummarize('thread-1', 'msg-1'), {
      wrapper: wrapperWith(new QueryClient()),
    });
    act(() => result.current.summarize());
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
  });

  it('puts the job and the three actions together for one message', async () => {
    repo.getChatJob.mockResolvedValue(runningChatJob());
    const { result } = renderHook(() => useDeepResearchBubble('job-1', 'thread-1', 'msg-1'), {
      wrapper: wrapperWith(new QueryClient()),
    });
    await waitFor(() => expect(result.current.job?.id).toBe('job-1'));
    expect(result.current.cancel.open).toBe(false);
    expect(typeof result.current.stop.stop).toBe('function');
    expect(typeof result.current.summary.summarize).toBe('function');
  });
});
