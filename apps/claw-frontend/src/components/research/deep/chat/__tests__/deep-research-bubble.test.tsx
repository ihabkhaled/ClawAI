import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DeepResearchBubble } from '@/components/research/deep/chat/deep-research-bubble';
import { DeepResearchChatStatus } from '@/enums/deep-research-chat.enum';
import { runningChatJob } from '@/hooks/research/__tests__/deep-research-fixtures';
import type { ChatMessage } from '@/types';

const repo = vi.hoisted(() => ({
  getChatJob: vi.fn(),
  cancel: vi.fn(),
  stopWriting: vi.fn(),
  summarize: vi.fn(),
}));
vi.mock('@/repositories/research/deep-research.repository', () => ({
  deepResearchRepository: repo,
}));
vi.mock('@/lib/i18n', async () => (await import('./deep-chat-i18n.mock')).deepChatI18nModule());
vi.mock('@/hooks/common/use-page-visible', () => ({ usePageVisible: () => true }));
vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

const message = { id: 'msg-1', threadId: 'thread-1' } as ChatMessage;

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <DeepResearchBubble jobId="job-1" message={message} hasReport={false} />
    </QueryClientProvider>,
  );

describe('the Deep research message in a thread', () => {
  beforeEach(() => {
    for (const fn of Object.values(repo)) {
      fn.mockReset();
    }
  });

  it('shows the progress card with the place in line, and cancels only after the confirmation', async () => {
    repo.getChatJob.mockResolvedValue(
      runningChatJob({ status: DeepResearchChatStatus.QUEUED, queuePosition: 2 }),
    );
    repo.cancel.mockResolvedValue({});
    show();
    await screen.findByText('Waiting in line: place 2');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(repo.cancel).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel job' }));
    await waitFor(() => expect(repo.cancel).toHaveBeenCalledWith('job-1'));
  });

  it('offers Stop writing while the report is written', async () => {
    repo.getChatJob.mockResolvedValue(runningChatJob({ status: DeepResearchChatStatus.WRITING }));
    repo.stopWriting.mockResolvedValue(undefined);
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Stop writing' }));
    await waitFor(() => expect(repo.stopWriting).toHaveBeenCalledWith('msg-1'));
  });

  it('shows the finished report with a Summarize button that asks the server', async () => {
    repo.getChatJob.mockResolvedValue(
      runningChatJob({
        status: DeepResearchChatStatus.COMPLETED,
        finishedAt: '2026-12-17T10:00:00.000Z',
        sources: [],
      }),
    );
    repo.summarize.mockResolvedValue({ id: 'msg-2' });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Summarize' }));
    await waitFor(() => expect(repo.summarize).toHaveBeenCalledWith('msg-1'));
  });

  it('says so when the job cannot be loaded', async () => {
    repo.getChatJob.mockRejectedValue(new Error('down'));
    show();
    expect((await screen.findByRole('alert')).textContent).toBe('Could not load progress.');
  });
});
