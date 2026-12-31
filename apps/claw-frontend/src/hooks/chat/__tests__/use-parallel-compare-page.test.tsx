import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type * as NavigationModule from 'next/navigation';
import type { PropsWithChildren, ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ResearchMode } from '@/enums';
import { useParallelComparePage } from '@/hooks/chat/use-parallel-compare-page';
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

// The attachment tray's status chips (shared with chat) translate through
// this entry point and read the file list; neither is under test here.
vi.mock('@/lib/i18n/use-translation', () => ({
  useTranslation: () => ({ t: (k: string) => k }),
}));
vi.mock('@/hooks/files/use-files', () => ({
  useFiles: () => ({ files: [] }),
}));

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: (k: string) => k }),
}));

vi.mock('@/hooks/chat/use-judge-model-options', () => ({
  useJudgeModelOptions: () => ({ options: [], isLoading: false }),
}));

vi.mock('@/hooks/chat/use-parallel-poll', () => ({
  useParallelPoll: () => ({
    pollingMessages: [],
    isPolling: false,
    allResponded: false,
    isParallelError: false,
    handleViewInThread: () => undefined,
  }),
}));

vi.mock('@/hooks/chat/use-parallel-stream', () => ({
  useParallelStream: () => ({ lanes: {} }),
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

describe('useParallelComparePage — researchMode round-trip', () => {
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

  it('never sends the save mode: Compare does not run the save orchestrator (rule 59 exception)', async () => {
    signInTestUser();
    resetContextSaveModeMemory();
    writeContextSaveMode('AUTO');
    const { result } = renderHook(() => useParallelComparePage(), { wrapper });

    act(() => {
      result.current.setPrompt('remember I like tea');
      result.current.handleToggleModel('OPENAI', 'gpt-4o', true);
      result.current.handleToggleModel('ANTHROPIC', 'claude-sonnet-4', true);
    });
    act(() => {
      result.current.handleSend();
    });

    await waitFor(() => expect(sendParallelMock).toHaveBeenCalledTimes(1));
    expect(Object.keys(sendParallelMock.mock.calls[0]?.[0] ?? {})).not.toContain('contextSaveMode');
    writeContextSaveMode('ASK');
    signOutTestUser();
  });

  it('defaults research to AUTO and forwards it — Compare used to default to NONE', async () => {
    const { result } = renderHook(() => useParallelComparePage(), { wrapper });

    act(() => {
      result.current.setPrompt('hello');
      result.current.handleToggleModel('OPENAI', 'gpt-4o', true);
      result.current.handleToggleModel('ANTHROPIC', 'claude-sonnet-4', true);
    });

    expect(result.current.research.mode).toBe(ResearchMode.AUTO);

    act(() => {
      result.current.handleSend();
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
    expect(payload.content).toBe('hello');
  });

  it('threads criticEnabled + criticModel through when judge is also on', async () => {
    const { result } = renderHook(() => useParallelComparePage(), { wrapper });

    act(() => {
      result.current.setPrompt('hello');
      result.current.handleToggleModel('OPENAI', 'gpt-4o', true);
      result.current.handleToggleModel('ANTHROPIC', 'claude-sonnet-4', true);
      result.current.setJudgeEnabled(true);
      result.current.setCriticEnabled(true);
      result.current.setCriticModel('OPENAI:gpt-4o-mini');
    });

    act(() => {
      result.current.handleSend();
    });

    await waitFor(() => {
      expect(sendParallelMock).toHaveBeenCalledTimes(1);
    });
    const payload = sendParallelMock.mock.calls[0]![0] as ParallelRequest;
    expect(payload.criticEnabled).toBe(true);
    expect(payload.criticModel).toBe('OPENAI:gpt-4o-mini');
  });

  it('drops critic fields when judge is off (UI rule)', async () => {
    const { result } = renderHook(() => useParallelComparePage(), { wrapper });

    act(() => {
      result.current.setPrompt('hello');
      result.current.handleToggleModel('OPENAI', 'gpt-4o', true);
      result.current.handleToggleModel('ANTHROPIC', 'claude-sonnet-4', true);
      result.current.setCriticEnabled(true);
      result.current.setCriticModel('OPENAI:gpt-4o-mini');
    });

    act(() => {
      result.current.handleSend();
    });

    await waitFor(() => {
      expect(sendParallelMock).toHaveBeenCalledTimes(1);
    });
    const payload = sendParallelMock.mock.calls[0]![0] as ParallelRequest;
    expect(payload.criticEnabled).toBeUndefined();
    expect(payload.criticModel).toBeUndefined();
  });

  it('forwards researchMode AND researchProviderId when both are set', async () => {
    const { result } = renderHook(() => useParallelComparePage(), { wrapper });

    act(() => {
      result.current.setPrompt('hello');
      result.current.handleToggleModel('OPENAI', 'gpt-4o', true);
      result.current.handleToggleModel('ANTHROPIC', 'claude-sonnet-4', true);
      result.current.setResearch({ mode: ResearchMode.SEARCH_FETCH, providerId: 'prov-9' });
    });

    expect(result.current.research.mode).toBe(ResearchMode.SEARCH_FETCH);

    act(() => {
      result.current.handleSend();
    });

    await waitFor(() => {
      expect(sendParallelMock).toHaveBeenCalledTimes(1);
    });
    const [firstCall] = sendParallelMock.mock.calls;
    if (!firstCall) {
      throw new Error('sendParallel was not called');
    }
    const payload = firstCall[0] as ParallelRequest;
    expect(payload.researchMode).toBe(ResearchMode.SEARCH_FETCH);
    expect(payload.researchProviderId).toBe('prov-9');
  });

  it('omits BOTH research fields at NONE', async () => {
    const { result } = renderHook(() => useParallelComparePage(), { wrapper });

    act(() => {
      result.current.setPrompt('hello');
      result.current.handleToggleModel('OPENAI', 'gpt-4o', true);
      result.current.handleToggleModel('ANTHROPIC', 'claude-sonnet-4', true);
      result.current.setResearch({ mode: ResearchMode.NONE, providerId: 'prov-9' });
    });

    act(() => {
      result.current.handleSend();
    });

    await waitFor(() => {
      expect(sendParallelMock).toHaveBeenCalledTimes(1);
    });
    const payload = sendParallelMock.mock.calls[0]![0] as ParallelRequest;
    expect(payload.researchMode).toBeUndefined();
    expect(payload.researchProviderId).toBeUndefined();
  });
});

describe('useParallelComparePage: the critic needs a model', () => {
  it('cannot send with the critic on and no critic model, and can once one is picked', () => {
    const { result } = renderHook(() => useParallelComparePage(), { wrapper });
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
