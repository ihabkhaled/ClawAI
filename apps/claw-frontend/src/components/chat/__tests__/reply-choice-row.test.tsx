import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ParallelMessageGroup } from '@/components/chat/parallel-message-group';
import { MessageRole } from '@/enums';
import { chatRepository } from '@/repositories/chat/chat.repository';
import type { ChatMessage } from '@/types';
import { showToast } from '@/utilities';

vi.mock('@/lib/i18n/use-translation', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const t = (key: string): string => key;

function lane(id: string, extra: Record<string, unknown> = {}): ChatMessage {
  return {
    id,
    threadId: 'thread-1',
    role: MessageRole.ASSISTANT,
    content: `Answer ${id}`,
    provider: 'openai',
    model: `model-${id}`,
    routingMode: null,
    routerModel: null,
    usedFallback: false,
    inputTokens: 1,
    outputTokens: 1,
    feedback: null,
    latencyMs: 1,
    metadata: {
      parallelExecution: true,
      parallelGroupId: 'q-1',
      status: 'completed',
      ...extra,
    },
    createdAt: '2026-12-30T12:00:00.000Z',
  };
}

function show(messages: ChatMessage[]): ReturnType<typeof vi.spyOn> {
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  render(
    <QueryClientProvider client={client}>
      <ParallelMessageGroup messages={messages} t={t} />
    </QueryClientProvider>,
  );
  return invalidate;
}

describe('Use this reply', () => {
  beforeEach(() => vi.restoreAllMocks());

  it('shows nothing when the server marks nothing', () => {
    show([lane('a'), lane('b')]);
    expect(screen.queryByText(/replyChoice\./)).toBeNull();
  });

  it('sends the picked lane and reads the thread again', async () => {
    const choose = vi
      .spyOn(chatRepository, 'chooseReply')
      .mockResolvedValue({ threadId: 'thread-1', chosenMessageId: 'b' });
    const invalidate = show([lane('a', { canPickReply: true }), lane('b', { canPickReply: true })]);
    expect(screen.getByText('replyChoice.hint')).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: 'replyChoice.use' })[1]!);

    await waitFor(() => expect(invalidate).toHaveBeenCalled());
    expect(choose).toHaveBeenCalledWith('thread-1', 'b');
  });

  it('keeps the unused reply readable and offers to change to it', () => {
    show([
      lane('a', { canPickReply: true, replyChoice: 'CHOSEN' }),
      lane('b', { canPickReply: true, replyChoice: 'NOT_CHOSEN' }),
    ]);
    expect(screen.getByText('Answer b')).toBeInTheDocument();
    expect(screen.getByText('replyChoice.inUse')).toBeInTheDocument();
    expect(screen.getByText('replyChoice.notUsed')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'replyChoice.use' })).toHaveLength(1);
  });

  it('has no button once the chat has gone on', () => {
    show([lane('a', { replyChoice: 'CHOSEN' }), lane('b', { replyChoice: 'NOT_CHOSEN' })]);
    expect(screen.queryByRole('button', { name: 'replyChoice.use' })).toBeNull();
    expect(screen.queryByText('replyChoice.hint')).toBeNull();
    expect(screen.getByText('replyChoice.inUse')).toBeInTheDocument();
  });

  it('says why a pick was refused and reads the thread again', async () => {
    vi.spyOn(chatRepository, 'chooseReply').mockRejectedValue(new Error('no'));
    const toast = vi.spyOn(showToast, 'apiError').mockImplementation(() => undefined);
    const invalidate = show([lane('a', { canPickReply: true }), lane('b', { canPickReply: true })]);
    fireEvent.click(screen.getAllByRole('button', { name: 'replyChoice.use' })[0]!);
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(expect.any(Error), 'replyChoice.failed'),
    );
    expect(invalidate).toHaveBeenCalled();
  });
});
