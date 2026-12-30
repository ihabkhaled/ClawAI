import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useMessageEdit } from '@/hooks/chat/use-message-edit';
import { signInTestUser, signOutTestUser } from '@/test/fixtures/signed-in-user.fixture';
import {
  resetContextSaveModeMemory,
  writeContextSaveMode,
} from '@/utilities/context-save-mode.utility';

const mockEditMessage = vi.fn();
const mockBranchThread = vi.fn();
const mockPush = vi.fn();
const mockWriteDraft = vi.fn();
const mockSuccess = vi.fn();
const mockApiError = vi.fn();
const mockCheck = vi.fn();

vi.mock('@/repositories/research/deep-research.repository', () => ({
  deepResearchRepository: { checkDisclosure: (...args: unknown[]) => mockCheck(...args) },
}));

vi.mock('@/repositories/chat/chat.repository', () => ({
  chatRepository: {
    editMessage: (...args: unknown[]) => mockEditMessage(...args),
    branchThread: (...args: unknown[]) => mockBranchThread(...args),
  },
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: (...args: unknown[]) => mockPush(...args) }),
}));
vi.mock('@/utilities/composer-draft.utility', () => ({
  writeComposerDraft: (...args: unknown[]) => mockWriteDraft(...args),
}));
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ locale: 'en', t: (key: string) => key }),
}));
vi.mock('@/utilities', () => ({
  showToast: {
    success: (...args: unknown[]) => mockSuccess(...args),
    apiError: (...args: unknown[]) => mockApiError(...args),
  },
}));

function wrapper({ children }: { children: ReactNode }): React.ReactElement {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return createElement(QueryClientProvider, { client }, children);
}

describe('useMessageEdit', () => {
  beforeEach(() => {
    mockEditMessage.mockReset().mockResolvedValue({ id: 'msg-1' });
    mockSuccess.mockReset();
    mockApiError.mockReset();
  });

  it('refuses to save a draft that changes nothing', () => {
    // Otherwise a stray click deletes the rest of the thread and spends tokens
    // re-running a prompt that did not change.
    const { result } = renderHook(() => useMessageEdit('msg-1', 'first draft', 'thread-1'), {
      wrapper,
    });

    expect(result.current.canSave).toBe(false);

    act(() => result.current.save());

    expect(mockEditMessage).not.toHaveBeenCalled();
  });

  it('refuses a draft that is only whitespace', () => {
    const { result } = renderHook(() => useMessageEdit('msg-1', 'first draft', 'thread-1'), {
      wrapper,
    });

    act(() => result.current.setDraft('   '));

    expect(result.current.canSave).toBe(false);
  });

  it('sends the trimmed draft and reports success', async () => {
    const { result } = renderHook(() => useMessageEdit('msg-1', 'first draft', 'thread-1'), {
      wrapper,
    });

    act(() => result.current.setDraft('  second draft  '));
    expect(result.current.canSave).toBe(true);
    act(() => result.current.save());

    await waitFor(() =>
      expect(mockEditMessage).toHaveBeenCalledWith('msg-1', 'second draft', 'ASK'),
    );
    await waitFor(() => expect(mockSuccess).toHaveBeenCalled());
    await waitFor(() => expect(result.current.isOpen).toBe(false));
  });

  it('sends the viewer save mode with the edit, so a detected save behaves as in chat', async () => {
    signInTestUser();
    resetContextSaveModeMemory();
    writeContextSaveMode('AUTO');
    const { result } = renderHook(() => useMessageEdit('msg-1', 'first draft', 'thread-1'), {
      wrapper,
    });

    act(() => result.current.setDraft('remember I like tea'));
    act(() => result.current.save());

    await waitFor(() =>
      expect(mockEditMessage).toHaveBeenCalledWith('msg-1', 'remember I like tea', 'AUTO'),
    );
    writeContextSaveMode('ASK');
    signOutTestUser();
  });

  it('reseeds the draft on open, so a cancelled attempt does not come back', () => {
    // Reopening should show the message as it stands, not the abandoned edit.
    const { result } = renderHook(() => useMessageEdit('msg-1', 'first draft', 'thread-1'), {
      wrapper,
    });

    act(() => result.current.setDraft('abandoned'));
    act(() => result.current.close());
    act(() => result.current.open());

    expect(result.current.draft).toBe('first draft');
    expect(result.current.isOpen).toBe(true);
  });

  it('routes a failure through the translated error map rather than swallowing it', async () => {
    mockEditMessage.mockRejectedValue({ code: 'MESSAGE_NOT_EDITABLE' });
    const { result } = renderHook(() => useMessageEdit('msg-1', 'first draft', 'thread-1'), {
      wrapper,
    });

    act(() => result.current.open());
    act(() => result.current.setDraft('second draft'));
    act(() => result.current.save());

    await waitFor(() => expect(mockApiError).toHaveBeenCalled());
    // The dialog stays open on failure. Closing it would discard the text the
    // person just typed, with nowhere to recover it from.
    expect(result.current.isOpen).toBe(true);
    expect(result.current.draft).toBe('second draft');
  });

  it('announces that a run started, so the page waits for the answer', async () => {
    // The reported "the answer doesn't show until I refresh": an edit re-runs
    // the thread, but nothing told the page a run was underway, so it opened no
    // SSE subscription and started no polling and the reply sat in the database.
    const onRerunStarted = vi.fn();
    const { result } = renderHook(
      () => useMessageEdit('msg-1', 'first draft', 'thread-1', onRerunStarted),
      {
        wrapper,
      },
    );

    act(() => {
      result.current.open();
    });
    act(() => {
      result.current.setDraft('a genuinely different prompt');
    });
    act(() => {
      result.current.save();
    });

    await waitFor(() => expect(onRerunStarted).toHaveBeenCalledTimes(1));
  });

  it('does not announce a run when the edit failed', async () => {
    // Waiting for an answer that was never requested leaves a spinner that only
    // the poll ceiling ends.
    mockEditMessage.mockRejectedValue(new Error('nope'));
    const onRerunStarted = vi.fn();
    const { result } = renderHook(
      () => useMessageEdit('msg-1', 'first draft', 'thread-1', onRerunStarted),
      {
        wrapper,
      },
    );

    act(() => {
      result.current.open();
    });
    act(() => {
      result.current.setDraft('a genuinely different prompt');
    });
    act(() => {
      result.current.save();
    });

    await waitFor(() => expect(mockApiError).toHaveBeenCalled());
    expect(onRerunStarted).not.toHaveBeenCalled();
  });

  it('edits in a new branch: cuts before this message, keeps the original, sends nothing', async () => {
    mockBranchThread.mockReset().mockResolvedValue({ id: 'thread-branch' });
    const { result } = renderHook(() => useMessageEdit('msg-1', 'first draft', 'thread-1'), {
      wrapper,
    });

    act(() => result.current.open());
    act(() => result.current.setDraft('second draft'));
    act(() => result.current.saveAsBranch());

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/chat/thread-branch'));
    expect(mockBranchThread).toHaveBeenCalledWith('thread-1', 'msg-1', 'BEFORE');
    expect(mockWriteDraft).toHaveBeenCalledWith('thread-branch', 'second draft');
    // The destructive edit endpoint is never called on this path.
    expect(mockEditMessage).not.toHaveBeenCalled();
  });

  it('does not branch an empty draft', () => {
    mockBranchThread.mockReset();
    const { result } = renderHook(() => useMessageEdit('msg-1', 'first draft', 'thread-1'), {
      wrapper,
    });

    act(() => result.current.setDraft('   '));
    act(() => result.current.saveAsBranch());

    expect(mockBranchThread).not.toHaveBeenCalled();
  });
});

describe('editing a Deep research question with sensitive details', () => {
  it('asks, then saves again with consent for that text', async () => {
    mockApiError.mockReset();
    mockEditMessage
      .mockReset()
      .mockRejectedValueOnce({ code: 'DEEP_RESEARCH_DISCLOSURE_CONSENT' })
      .mockResolvedValue({ id: 'msg-1' });
    mockCheck.mockResolvedValue({
      findings: [{ category: 'PERSONAL', excerpt: 'ja…' }],
      revision: 'r1',
      recipients: [],
      sendAsWrittenAllowed: true,
      redacted: { topic: 'x', questions: [], focus: null },
    });
    const { result } = renderHook(() => useMessageEdit('msg-1', 'first draft', 'thread-1'), {
      wrapper,
    });

    act(() => result.current.open());
    act(() => result.current.setDraft('second draft'));
    act(() => result.current.save());
    await waitFor(() => expect(result.current.disclosure.check).not.toBeNull());
    expect(mockApiError).not.toHaveBeenCalled();

    act(() => result.current.disclosure.authorize('en'));

    await waitFor(() => expect(mockEditMessage).toHaveBeenCalledTimes(2));
    expect(mockEditMessage.mock.calls[1]?.[3]).toEqual({ revision: 'r1', locale: 'en' });
  });
});
