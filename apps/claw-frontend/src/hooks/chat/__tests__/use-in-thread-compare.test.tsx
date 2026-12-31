import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type * as NavigationModule from 'next/navigation';
import type { PropsWithChildren, ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ResearchMode } from '@/enums';
import { useInThreadCompare } from '@/hooks/chat/use-in-thread-compare';
import { signInTestUser, signOutTestUser } from '@/test/fixtures/signed-in-user.fixture';
import type { ParallelRequest } from '@/types';
import {
  resetContextSaveModeMemory,
  writeContextSaveMode,
} from '@/utilities/context-save-mode.utility';

// A surface that starts a Deep research job opens the thread, so its send hook needs a router.
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof NavigationModule>()),
  useRouter: () => ({ push: vi.fn() }),
}));

const sendParallelMock = vi.fn();

vi.mock('@/repositories/chat/chat.repository', () => ({
  chatRepository: {
    sendParallel: (data: ParallelRequest) => sendParallelMock(data),
  },
}));

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: (k: string) => k }),
}));

vi.mock('@/hooks/chat/use-judge-model-options', () => ({
  useJudgeModelOptions: () => ({ options: [], isLoading: false }),
}));

vi.mock('@/hooks/research/use-research-providers', () => ({
  useResearchProviders: () => ({
    providers: [],
    isLoading: false,
    isError: false,
    error: null,
  }),
}));

vi.mock('@/utilities', () => ({
  logger: { info: vi.fn(), error: vi.fn() },
  showToast: { apiError: vi.fn(), success: vi.fn() },
}));

const wrapper = ({ children }: PropsWithChildren): ReactElement => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
};

describe('useInThreadCompare — researchMode round-trip', () => {
  beforeEach(() => {
    sendParallelMock.mockReset();
    sendParallelMock.mockResolvedValue({
      messageId: 'm1',
      threadId: 't1',
      prompt: '',
      responses: [],
      totalLatencyMs: 0,
      completedCount: 0,
      failedCount: 0,
      judgeEnabled: false,
      judgeModel: null,
    });
  });

  it('defaults research to AUTO and forwards it — Compare used to default to NONE', async () => {
    const { result } = renderHook(() => useInThreadCompare({ threadId: 't1' }), { wrapper });

    act(() => {
      result.current.handleToggleModel('OPENAI', 'gpt-4o', true);
      result.current.handleToggleModel('ANTHROPIC', 'claude-sonnet-4', true);
    });

    expect(result.current.research.mode).toBe(ResearchMode.AUTO);

    act(() => {
      result.current.handleCompare('hello');
    });

    await waitFor(() => {
      expect(sendParallelMock).toHaveBeenCalledTimes(1);
    });
    const [firstCall] = sendParallelMock.mock.calls;
    if (!firstCall) {
      throw new Error('sendParallel was not called');
    }
    const payload = firstCall[0] as ParallelRequest;
    expect(payload.researchMode).toBe(ResearchMode.AUTO);
    expect(payload.researchProviderId).toBeUndefined();
    expect(payload.threadId).toBe('t1');
    expect(payload.content).toBe('hello');
  });

  it('never sends the save mode: Compare does not run the save orchestrator (rule 59 exception)', async () => {
    signInTestUser();
    resetContextSaveModeMemory();
    writeContextSaveMode('AUTO');
    const { result } = renderHook(() => useInThreadCompare({ threadId: 't1' }), { wrapper });
    act(() => {
      result.current.handleToggleModel('OPENAI', 'gpt-4o', true);
      result.current.handleToggleModel('ANTHROPIC', 'claude-sonnet-4', true);
    });
    act(() => {
      result.current.handleCompare('remember I like tea');
    });
    await waitFor(() => expect(sendParallelMock).toHaveBeenCalledTimes(1));
    expect(Object.keys(sendParallelMock.mock.calls[0]?.[0] ?? {})).not.toContain('contextSaveMode');
    writeContextSaveMode('ASK');
    signOutTestUser();
  });

  it('omits critic fields by default (criticEnabled=false)', async () => {
    const { result } = renderHook(() => useInThreadCompare({ threadId: 't1' }), { wrapper });

    act(() => {
      result.current.handleToggleModel('OPENAI', 'gpt-4o', true);
      result.current.handleToggleModel('ANTHROPIC', 'claude-sonnet-4', true);
    });
    act(() => {
      result.current.handleCompare('hello');
    });
    await waitFor(() => {
      expect(sendParallelMock).toHaveBeenCalledTimes(1);
    });
    const payload = sendParallelMock.mock.calls[0]![0] as ParallelRequest;
    expect(payload.criticEnabled).toBeUndefined();
    expect(payload.criticModel).toBeUndefined();
  });

  it('forwards criticEnabled + criticModel ONLY when judge is also enabled', async () => {
    const { result } = renderHook(() => useInThreadCompare({ threadId: 't1' }), { wrapper });

    act(() => {
      result.current.handleToggleModel('OPENAI', 'gpt-4o', true);
      result.current.handleToggleModel('ANTHROPIC', 'claude-sonnet-4', true);
      result.current.setJudgeEnabled(true);
      result.current.setCriticEnabled(true);
      result.current.setCriticModel('OPENAI:gpt-4o-mini');
    });
    act(() => {
      result.current.handleCompare('with critic');
    });
    await waitFor(() => {
      expect(sendParallelMock).toHaveBeenCalledTimes(1);
    });
    const payload = sendParallelMock.mock.calls[0]![0] as ParallelRequest;
    expect(payload.criticEnabled).toBe(true);
    expect(payload.criticModel).toBe('OPENAI:gpt-4o-mini');
  });

  it('drops criticEnabled when judge is off (UI rule mirrored in hook)', async () => {
    const { result } = renderHook(() => useInThreadCompare({ threadId: 't1' }), { wrapper });

    act(() => {
      result.current.handleToggleModel('OPENAI', 'gpt-4o', true);
      result.current.handleToggleModel('ANTHROPIC', 'claude-sonnet-4', true);
      result.current.setCriticEnabled(true);
      result.current.setCriticModel('OPENAI:gpt-4o-mini');
      // NOTE: judge is intentionally left off.
    });
    act(() => {
      result.current.handleCompare('critic without judge');
    });
    await waitFor(() => {
      expect(sendParallelMock).toHaveBeenCalledTimes(1);
    });
    const payload = sendParallelMock.mock.calls[0]![0] as ParallelRequest;
    expect(payload.criticEnabled).toBeUndefined();
    expect(payload.criticModel).toBeUndefined();
  });

  it('forwards researchMode AND researchProviderId when both are set', async () => {
    const { result } = renderHook(() => useInThreadCompare({ threadId: 't1' }), { wrapper });

    act(() => {
      result.current.handleToggleModel('OPENAI', 'gpt-4o', true);
      result.current.handleToggleModel('ANTHROPIC', 'claude-sonnet-4', true);
      result.current.setResearch({ mode: ResearchMode.SEARCH_EXTRACT, providerId: 'prov-1' });
    });

    act(() => {
      result.current.handleCompare('grounded prompt');
    });

    await waitFor(() => {
      expect(sendParallelMock).toHaveBeenCalledTimes(1);
    });
    const [firstCall] = sendParallelMock.mock.calls;
    if (!firstCall) {
      throw new Error('sendParallel was not called');
    }
    const payload = firstCall[0] as ParallelRequest;
    expect(payload.researchMode).toBe(ResearchMode.SEARCH_EXTRACT);
    expect(payload.researchProviderId).toBe('prov-1');
  });

  it('omits BOTH research fields at NONE', async () => {
    const { result } = renderHook(() => useInThreadCompare({ threadId: 't1' }), { wrapper });

    act(() => {
      result.current.handleToggleModel('OPENAI', 'gpt-4o', true);
      result.current.handleToggleModel('ANTHROPIC', 'claude-sonnet-4', true);
      result.current.setResearch({ mode: ResearchMode.NONE, providerId: 'prov-1' });
    });

    act(() => {
      result.current.handleCompare('no web please');
    });

    await waitFor(() => {
      expect(sendParallelMock).toHaveBeenCalledTimes(1);
    });
    const payload = sendParallelMock.mock.calls[0]![0] as ParallelRequest;
    expect(payload.researchMode).toBeUndefined();
    expect(payload.researchProviderId).toBeUndefined();
  });
});

describe('useInThreadCompare — panel visibility is externally controlled', () => {
  beforeEach(() => {
    sendParallelMock.mockReset();
    sendParallelMock.mockResolvedValue({
      messageId: 'm1',
      threadId: 't1',
      prompt: '',
      responses: [],
      totalLatencyMs: 0,
      completedCount: 0,
      failedCount: 0,
      judgeEnabled: false,
      judgeModel: null,
    });
  });

  it('calls onSendSuccess once a compare run is accepted, so the caller can close the panel', async () => {
    const onSendSuccess = vi.fn();
    const { result } = renderHook(() => useInThreadCompare({ threadId: 't1', onSendSuccess }), {
      wrapper,
    });

    act(() => {
      result.current.handleToggleModel('OPENAI', 'gpt-4o', true);
      result.current.handleToggleModel('ANTHROPIC', 'claude-sonnet-4', true);
    });
    act(() => {
      result.current.handleCompare('hello');
    });

    await waitFor(() => {
      expect(onSendSuccess).toHaveBeenCalledOnce();
    });
  });

  it('clears a stale file selection every time the panel transitions to open', () => {
    const { result, rerender } = renderHook(
      ({ isOpen }: { isOpen: boolean }) => useInThreadCompare({ threadId: 't1', isOpen }),
      { wrapper, initialProps: { isOpen: false } },
    );

    act(() => {
      result.current.setSelectedFileIds(['file-1']);
    });
    expect(result.current.selectedFileIds).toEqual(['file-1']);

    rerender({ isOpen: true });

    expect(result.current.selectedFileIds).toEqual([]);
  });

  it('sends an attachment with no text from the in-thread panel', async () => {
    const { result } = renderHook(() => useInThreadCompare({ threadId: 't1' }), { wrapper });

    act(() => {
      result.current.handleToggleModel('OPENAI', 'gpt-4o', true);
      result.current.handleToggleModel('ANTHROPIC', 'claude-sonnet-4', true);
      result.current.setSelectedFileIds(['file-1']);
    });
    act(() => {
      result.current.handleCompare('');
    });

    await waitFor(() => {
      expect(sendParallelMock).toHaveBeenCalledTimes(1);
    });
    const payload = sendParallelMock.mock.calls[0]?.[0] as ParallelRequest;
    expect(payload.content).toBe('');
    expect(payload.fileIds).toEqual(['file-1']);
  });

  it('refuses an empty in-thread compare with nothing attached', () => {
    const { result } = renderHook(() => useInThreadCompare({ threadId: 't1' }), { wrapper });

    act(() => {
      result.current.handleToggleModel('OPENAI', 'gpt-4o', true);
      result.current.handleToggleModel('ANTHROPIC', 'claude-sonnet-4', true);
    });
    act(() => {
      result.current.handleCompare('  ');
    });

    expect(sendParallelMock).not.toHaveBeenCalled();
  });
});

describe('useInThreadCompare: the critic needs a model', () => {
  it('cannot send with the critic on and no critic model, and can once one is picked', () => {
    const { result } = renderHook(() => useInThreadCompare({ threadId: 't1' }), { wrapper });
    act(() => {
      result.current.handleToggleModel('OPENAI', 'gpt-4o', true);
      result.current.handleToggleModel('ANTHROPIC', 'claude-sonnet-4', true);
      result.current.setPrompt('hello');
      result.current.setJudgeEnabled(true);
    });
    expect(result.current.canSend).toBe(true);
    act(() => result.current.setCriticEnabled(true));
    expect(result.current.canSend).toBe(false);
    act(() => result.current.setCriticModel('OPENAI:gpt-4o-mini'));
    expect(result.current.canSend).toBe(true);
    // The critic only runs with the judge, so a judge that is off asks for nothing.
    act(() => {
      result.current.setCriticModel(null);
      result.current.setJudgeEnabled(false);
    });
    expect(result.current.canSend).toBe(true);
  });
});
