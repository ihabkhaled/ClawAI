import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type * as NavigationModule from 'next/navigation';
import type { PropsWithChildren, ReactElement } from 'react';
import { createElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useEscalationPage } from '@/hooks/chat/use-escalation-page';
import type { EscalationChainRequest } from '@/types';
import type * as UtilitiesModule from '@/utilities';

// A surface that starts a Deep research job opens the thread, so its send hook needs a router.
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof NavigationModule>()),
  useRouter: () => ({ push: vi.fn() }),
}));

const sendMock = vi.fn();

vi.mock('@/repositories/chat/chat.repository', () => ({
  chatRepository: {
    sendEscalationChain: (data: EscalationChainRequest) => sendMock(data),
  },
}));

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: (k: string) => k }),
}));

vi.mock('@/hooks/chat/use-escalation-poll', () => ({
  useEscalationPoll: () => ({
    synthesisMessage: null,
    isPolling: false,
    isSynthesisReady: false,
    isEscalationError: false,
    handleViewInThread: () => undefined,
  }),
}));

vi.mock('@/hooks/chat/use-orchestration-stages', () => ({
  useOrchestrationStages: () => ({
    stages: [],
    hasProgress: false,
    errorMessage: null,
    reset: () => undefined,
  }),
}));

vi.mock('@/utilities', async (importOriginal) => ({
  ...(await importOriginal<typeof UtilitiesModule>()),
  logger: { info: vi.fn(), error: vi.fn() },
  showToast: { apiError: vi.fn(), error: vi.fn(), success: vi.fn() },
}));

const wrapper = ({ children }: PropsWithChildren): ReactElement => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return createElement(QueryClientProvider, { client }, children);
};

const MODEL = { provider: 'ANTHROPIC', model: 'claude-sonnet-4', displayName: 'Claude Sonnet 4' };

describe('useEscalationPage — fileIds round-trip', () => {
  beforeEach(() => {
    sendMock.mockReset();
    sendMock.mockResolvedValue({ messageId: 'm1', threadId: 't1', prompt: '' });
  });

  it('omits fileIds from the payload when nothing is attached', async () => {
    const { result } = renderHook(() => useEscalationPage(), { wrapper });

    act(() => {
      result.current.setPrompt('explain this attached file');
      result.current.setSelectedModel(MODEL);
      result.current.handleAddModel('OPENAI', 'gpt-4o');
    });

    expect(result.current.composer.selectedFileIds).toEqual([]);

    act(() => {
      result.current.handleSend();
    });

    await waitFor(() => {
      expect(sendMock).toHaveBeenCalledTimes(1);
    });

    const payload = sendMock.mock.calls[0]?.[0] as EscalationChainRequest;
    expect(payload.fileIds).toBeUndefined();
  });

  it('forwards the selected file ids as fileIds', async () => {
    const { result } = renderHook(() => useEscalationPage(), { wrapper });

    act(() => {
      result.current.setPrompt('explain this attached file');
      result.current.setSelectedModel(MODEL);
      result.current.handleAddModel('OPENAI', 'gpt-4o');
      result.current.composer.setSelectedFileIds(['file-1', 'file-2']);
    });

    act(() => {
      result.current.handleSend();
    });

    await waitFor(() => {
      expect(sendMock).toHaveBeenCalledTimes(1);
    });

    const payload = sendMock.mock.calls[0]?.[0] as EscalationChainRequest;
    expect(payload.fileIds).toEqual(['file-1', 'file-2']);
  });

  it('sends an attachment with no text — the file is the request', async () => {
    const { result } = renderHook(() => useEscalationPage(), { wrapper });

    act(() => {
      result.current.setPrompt('');
      result.current.setSelectedModel(MODEL);
      result.current.handleAddModel('OPENAI', 'gpt-4o');
      result.current.composer.setSelectedFileIds(['file-1']);
    });

    expect(result.current.canSubmit).toBe(true);

    act(() => {
      result.current.handleSend();
    });

    await waitFor(() => {
      expect(sendMock).toHaveBeenCalledTimes(1);
    });

    const payload = sendMock.mock.calls[0]?.[0] as EscalationChainRequest;
    expect(payload.content).toBe('');
    expect(payload.fileIds).toEqual(['file-1']);
  });

  it('refuses empty text when nothing is attached', () => {
    const { result } = renderHook(() => useEscalationPage(), { wrapper });

    act(() => {
      result.current.setPrompt('   ');
      result.current.setSelectedModel(MODEL);
      result.current.handleAddModel('OPENAI', 'gpt-4o');
    });

    expect(result.current.canSubmit).toBe(false);

    act(() => {
      result.current.handleSend();
    });

    expect(sendMock).not.toHaveBeenCalled();
  });

  it('clears the selection after a send so the next run does not re-send it', async () => {
    const { result } = renderHook(() => useEscalationPage(), { wrapper });

    act(() => {
      result.current.setPrompt('explain this attached file');
      result.current.setSelectedModel(MODEL);
      result.current.handleAddModel('OPENAI', 'gpt-4o');
      result.current.composer.setSelectedFileIds(['file-1']);
    });

    act(() => {
      result.current.handleSend();
    });

    await waitFor(() => {
      expect(result.current.composer.selectedFileIds).toEqual([]);
    });
  });
});

describe('useEscalationPage — a repeated step', () => {
  beforeEach(() => {
    sendMock.mockReset();
    sendMock.mockResolvedValue({ messageId: 'm1', threadId: 't1', prompt: '' });
  });

  it('leaves out a step that repeats the primary model', async () => {
    const { result } = renderHook(() => useEscalationPage(), { wrapper });

    act(() => {
      result.current.setPrompt('explain this');
      result.current.setSelectedModel(MODEL);
      result.current.handleAddModel(MODEL.provider, MODEL.model);
      result.current.handleAddModel('OPENAI', 'gpt-4o');
    });

    act(() => {
      result.current.handleSend();
    });

    await waitFor(() => {
      expect(sendMock).toHaveBeenCalledTimes(1);
    });
    const payload = sendMock.mock.calls[0]?.[0] as EscalationChainRequest;
    expect(payload.chain.map((step) => step.model)).toEqual([MODEL.model, 'gpt-4o']);
  });

  it('does not count a repeat towards the two steps a chain needs', () => {
    const { result } = renderHook(() => useEscalationPage(), { wrapper });

    act(() => {
      result.current.setPrompt('explain this');
      result.current.setSelectedModel(MODEL);
      result.current.handleAddModel(MODEL.provider, MODEL.model);
    });

    expect(result.current.canSubmit).toBe(false);
    expect(result.current.selectionError).toBe('escalation.minSteps');
  });
});
