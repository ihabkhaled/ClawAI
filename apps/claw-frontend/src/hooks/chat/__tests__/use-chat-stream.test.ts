import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { FallbackFailureType, StreamEventType, VisibleProgressStageStatus } from '@/enums';
import { useChatStream } from '@/hooks/chat/use-chat-stream';
import type { SseConnection } from '@/types';

type ConnectOptions = {
  onMessage: (data: string) => void;
  onError: () => void;
};

const { mockConnectSse, mockLogger, mockUseTranslation } = vi.hoisted(() => ({
  mockConnectSse: vi.fn(),
  mockLogger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
  mockUseTranslation: vi.fn(),
}));

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => mockUseTranslation() as { t: (key: string) => string },
}));

vi.mock('@/utilities', async (importOriginal) => {
  // Only connectSse/logger need mocking (SSE transport + log assertions).
  // isSimpleProgressStreamEvent is real business logic the hook depends on
  // for its progress-stage dispatch — keep the actual implementation via
  // importOriginal rather than stubbing the whole module, otherwise it
  // resolves to `undefined` and throws inside onMessage's try/catch, which
  // silently swallows every event the hook is meant to process.
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    connectSse: (...args: unknown[]) => mockConnectSse(...args),
    logger: mockLogger,
  };
});

describe('useChatStream', () => {
  let closeSpy: ReturnType<typeof vi.fn>;
  let capturedOptions: ConnectOptions;

  beforeEach(() => {
    vi.clearAllMocks();
    closeSpy = vi.fn();
    capturedOptions = {
      onMessage: vi.fn(),
      onError: vi.fn(),
    };

    mockConnectSse.mockImplementation((_url: string, options: ConnectOptions): SseConnection => {
      capturedOptions = options;
      return {
        close: closeSpy as () => void,
      };
    });
    // A stable `t`, matching the real useTranslation's useCallback memoizing
    // it in production. The "does not reconnect when t's identity changes"
    // test below overrides this to prove the hook no longer depends on it.
    const t = (key: string): string => key;
    mockUseTranslation.mockReturnValue({ t });
  });

  it('tracks visible progress stages and completes the stream state on done', () => {
    const { result } = renderHook(() => useChatStream('thread-1', true));

    act(() => {
      capturedOptions.onMessage(
        JSON.stringify({
          threadId: 'thread-1',
          type: StreamEventType.REQUEST_ACCEPTED,
          label: 'Request accepted',
          actorName: 'Claw',
        }),
      );
      capturedOptions.onMessage(
        JSON.stringify({
          threadId: 'thread-1',
          type: StreamEventType.PROVIDER_SELECTED,
          provider: 'local-ollama',
          model: 'qwen3:1.7b',
          label: 'Model selected',
        }),
      );
      capturedOptions.onMessage(
        JSON.stringify({
          threadId: 'thread-1',
          type: StreamEventType.DONE,
          provider: 'local-ollama',
          model: 'qwen3:1.7b',
          label: 'Response complete',
        }),
      );
    });

    expect(result.current.executingModel).toBeNull();
    expect(result.current.currentStageLabel).toBe('Response complete');
    // A finished run leaves nothing in flight. Every earlier stage used to keep
    // the ACTIVE status it was created with, so a completed answer rendered as
    // permanently running and only a page refresh cleared it.
    expect(result.current.progressStages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: StreamEventType.REQUEST_ACCEPTED,
          status: VisibleProgressStageStatus.COMPLETED,
        }),
        expect.objectContaining({
          type: StreamEventType.PROVIDER_SELECTED,
          provider: 'local-ollama',
          model: 'qwen3:1.7b',
          status: VisibleProgressStageStatus.COMPLETED,
        }),
        expect.objectContaining({
          type: StreamEventType.DONE,
          status: VisibleProgressStageStatus.COMPLETED,
        }),
      ]),
    );
    expect(
      result.current.progressStages.some(
        (stage) => stage.status === VisibleProgressStageStatus.ACTIVE,
      ),
    ).toBe(false);
    expect(result.current.streamCompletedAt).not.toBeNull();
  });

  it('records fallback attempts and stream errors with the correct failure types', () => {
    const { result } = renderHook(() => useChatStream('thread-2', true));

    act(() => {
      capturedOptions.onMessage(
        JSON.stringify({
          threadId: 'thread-2',
          type: StreamEventType.FALLBACK_ATTEMPT,
          failedProvider: 'OLLAMA',
          failedModel: 'glm-5.1:cloud',
          error: 'Weak response from upstream model',
          attempt: 1,
          totalCandidates: 3,
          nextProvider: 'local-ollama',
          nextModel: 'qwen3:1.7b',
          label: 'Fallback in progress',
        }),
      );
      capturedOptions.onMessage(
        JSON.stringify({
          threadId: 'thread-2',
          type: StreamEventType.ERROR,
          error: 'All providers failed',
          label: 'Response failed',
        }),
      );
    });

    expect(result.current.fallbackAttempts).toEqual([
      expect.objectContaining({
        failedProvider: 'OLLAMA',
        failedModel: 'glm-5.1:cloud',
        failureType: FallbackFailureType.QUALITY,
        nextProvider: 'local-ollama',
        nextModel: 'qwen3:1.7b',
      }),
    ]);
    expect(result.current.streamError).toBe('chat.allProvidersFailed');
    expect(result.current.progressStages).toEqual(
      expect.arrayContaining([
        // The fallback hop is finished once the run has errored; only the
        // ERROR stage keeps its own status, because that is the outcome.
        expect.objectContaining({
          type: StreamEventType.FALLBACK_ATTEMPT,
          status: VisibleProgressStageStatus.COMPLETED,
        }),
        expect.objectContaining({
          type: StreamEventType.ERROR,
          description: 'chat.allProvidersFailed',
          status: VisibleProgressStageStatus.ERROR,
        }),
      ]),
    );
  });

  it("drops the failed model's live words when the turn falls back to another model", () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useChatStream('thread-fallback', true));
    const send = (frame: Record<string, unknown>): void => {
      act(() => {
        capturedOptions.onMessage(JSON.stringify({ threadId: 'thread-fallback', ...frame }));
        vi.runOnlyPendingTimers();
      });
    };

    send({ type: StreamEventType.CONTENT_DELTA, delta: 'The capital of Fr' });
    send({ type: StreamEventType.REASONING_DELTA, reasoningDelta: 'old thought' });
    send({ type: StreamEventType.FALLBACK_ATTEMPT, error: 'socket hang up', attempt: 1 });
    expect(result.current.streamLive).toMatchObject({ content: '', reasoning: '' });
    send({ type: StreamEventType.CONTENT_DELTA, delta: 'Paris is the capital.' });
    send({ type: StreamEventType.REASONING_DELTA, reasoningDelta: 'new thought' });

    expect(result.current.streamLive).toMatchObject({
      content: 'Paris is the capital.',
      reasoning: 'new thought',
    });
    vi.useRealTimers();
  });

  it('localizes a known structured stream error without exposing the backend message', () => {
    const { result } = renderHook(() => useChatStream('thread-video', true));

    act(() => {
      capturedOptions.onMessage(
        JSON.stringify({
          threadId: 'thread-video',
          type: StreamEventType.ERROR,
          error: 'Opaque provider detail that must not be shown',
          code: 'VIDEO_ATTACHMENT_PROVIDER_UNSUPPORTED',
          messageKey: 'chat.errors.videoAttachmentProviderUnsupported',
          label: 'Response failed',
        }),
      );
    });

    expect(result.current.streamError).toBe('chat.errors.videoAttachmentProviderUnsupported');
    expect(result.current.streamError).not.toContain('Opaque provider detail');
    expect(result.current.progressStages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: StreamEventType.ERROR,
          description: 'chat.errors.videoAttachmentProviderUnsupported',
        }),
      ]),
    );
  });

  it('exposes the code of a credit refusal so the thread can show the upgrade card', () => {
    const { result } = renderHook(() => useChatStream('thread-credit', true));

    act(() => {
      capturedOptions.onMessage(
        JSON.stringify({
          threadId: 'thread-credit',
          type: StreamEventType.ERROR,
          error: 'You have used all your free requests to credit models this month.',
          code: 'PAYG_FREE_ALLOWANCE_EXHAUSTED',
          label: 'Response failed',
        }),
      );
    });

    expect(result.current.streamErrorCode).toBe('PAYG_FREE_ALLOWANCE_EXHAUSTED');
    // Not "All providers failed": the code has its own message.
    expect(result.current.streamError).toBe('billing.errors.PAYG_FREE_ALLOWANCE_EXHAUSTED');
  });

  it('clears the error code when the stream is reset for the next send', () => {
    const { result } = renderHook(() => useChatStream('thread-credit', true));

    act(() => {
      capturedOptions.onMessage(
        JSON.stringify({
          threadId: 'thread-credit',
          type: StreamEventType.ERROR,
          error: 'x',
          code: 'PAYG_FREE_ALLOWANCE_EXHAUSTED',
        }),
      );
    });
    act(() => {
      result.current.resetStream();
    });

    expect(result.current.streamErrorCode).toBeNull();
    expect(result.current.streamError).toBeNull();
  });

  it('closes the SSE connection when the stream becomes inactive', () => {
    const { rerender, unmount } = renderHook(
      ({ isActive }) => useChatStream('thread-3', isActive),
      {
        initialProps: { isActive: true },
      },
    );

    rerender({ isActive: false });

    expect(closeSpy).toHaveBeenCalledTimes(1);

    unmount();

    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it('does not reconnect when t is a fresh function identity every render (D7)', () => {
    // An RSC-supplied dictionary object can hand down a fresh `t` on a layout
    // re-render unrelated to the stream. `t` used to sit in the connect
    // effect's dependency array, so that alone tore down and reopened the
    // connection for no reason connected to the stream itself.
    mockUseTranslation.mockImplementation(() => ({ t: (key: string): string => key }));

    const { rerender } = renderHook(({ isActive }) => useChatStream('thread-4', isActive), {
      initialProps: { isActive: true },
    });
    expect(mockConnectSse).toHaveBeenCalledTimes(1);

    // Same props, but useTranslation() returns a brand-new `t` this render.
    rerender({ isActive: true });

    expect(mockConnectSse).toHaveBeenCalledTimes(1);
    expect(closeSpy).not.toHaveBeenCalled();
  });

  it('tracks typed tool and research progress events using stable stage ids and statuses', () => {
    const { result } = renderHook(() => useChatStream('thread-progress', true));

    act(() => {
      capturedOptions.onMessage(
        JSON.stringify({
          threadId: 'thread-progress',
          type: StreamEventType.RESEARCH_STARTED,
          stageId: 'research:evidence',
          status: VisibleProgressStageStatus.ACTIVE,
          label: 'Gathering evidence',
          description: 'Searching trusted sources.',
          actorType: 'tool',
          actorName: 'Research workflow',
          sequence: 1,
          createdAt: '2026-04-23T07:00:00.000Z',
        }),
      );
      capturedOptions.onMessage(
        JSON.stringify({
          threadId: 'thread-progress',
          type: StreamEventType.RESEARCH_COMPLETED,
          stageId: 'research:evidence',
          status: VisibleProgressStageStatus.COMPLETED,
          label: 'Evidence ready',
          description: 'Collected 6 evidence items.',
          actorType: 'tool',
          actorName: 'Research workflow',
          sequence: 2,
          createdAt: '2026-04-23T07:00:01.000Z',
        }),
      );
    });

    expect(result.current.currentStageLabel).toBe('Evidence ready');
    expect(result.current.progressStages).toEqual([
      expect.objectContaining({
        id: 'research:evidence',
        type: StreamEventType.RESEARCH_COMPLETED,
        status: VisibleProgressStageStatus.COMPLETED,
        sequence: 2,
      }),
    ]);
  });

  it('drops an out-of-order lower-sequence frame instead of regressing a completed stage', () => {
    const { result } = renderHook(() => useChatStream('thread-sequence', true));

    act(() => {
      // Higher-sequence COMPLETED frame arrives first.
      capturedOptions.onMessage(
        JSON.stringify({
          threadId: 'thread-sequence',
          type: StreamEventType.TOOL_COMPLETED,
          stageId: 'tool:search',
          status: VisibleProgressStageStatus.COMPLETED,
          label: 'Search complete',
          sequence: 5,
        }),
      );
      // A reordered/retried lower-sequence ACTIVE frame for the SAME stage
      // arrives behind it — this must not regress COMPLETED back to ACTIVE.
      capturedOptions.onMessage(
        JSON.stringify({
          threadId: 'thread-sequence',
          type: StreamEventType.TOOL_STARTED,
          stageId: 'tool:search',
          status: VisibleProgressStageStatus.ACTIVE,
          label: 'Searching',
          sequence: 3,
        }),
      );
    });

    expect(result.current.progressStages).toEqual([
      expect.objectContaining({
        id: 'tool:search',
        status: VisibleProgressStageStatus.COMPLETED,
        label: 'Search complete',
        sequence: 5,
      }),
    ]);
    // The stale frame must not have become the displayed status label either.
    expect(result.current.currentStageLabel).toBe('Search complete');
  });

  it('still applies an equal-or-higher-sequence frame for the same stage', () => {
    const { result } = renderHook(() => useChatStream('thread-sequence-2', true));

    act(() => {
      capturedOptions.onMessage(
        JSON.stringify({
          threadId: 'thread-sequence-2',
          type: StreamEventType.TOOL_STARTED,
          stageId: 'tool:search',
          status: VisibleProgressStageStatus.ACTIVE,
          label: 'Searching',
          sequence: 1,
        }),
      );
      capturedOptions.onMessage(
        JSON.stringify({
          threadId: 'thread-sequence-2',
          type: StreamEventType.TOOL_COMPLETED,
          stageId: 'tool:search',
          status: VisibleProgressStageStatus.COMPLETED,
          label: 'Search complete',
          sequence: 2,
        }),
      );
    });

    expect(result.current.progressStages).toEqual([
      expect.objectContaining({
        id: 'tool:search',
        status: VisibleProgressStageStatus.COMPLETED,
        label: 'Search complete',
        sequence: 2,
      }),
    ]);
  });

  it('ignores a redelivered frame carrying an eventId already processed', () => {
    const { result } = renderHook(() => useChatStream('thread-dedupe', true));

    act(() => {
      const frame = JSON.stringify({
        threadId: 'thread-dedupe',
        eventId: 'evt-1',
        type: StreamEventType.FALLBACK_ATTEMPT,
        failedProvider: 'OLLAMA',
        failedModel: 'glm-5.1:cloud',
        error: 'Weak response from upstream model',
        attempt: 1,
        totalCandidates: 3,
        nextProvider: 'local-ollama',
        nextModel: 'qwen3:1.7b',
        label: 'Fallback in progress',
      });
      // Same eventId delivered twice — a durable-journal replay/resume
      // redelivering a frame already applied.
      capturedOptions.onMessage(frame);
      capturedOptions.onMessage(frame);
    });

    expect(result.current.fallbackAttempts).toHaveLength(1);
  });

  it('processes two distinct eventIds normally', () => {
    const { result } = renderHook(() => useChatStream('thread-dedupe-2', true));

    act(() => {
      capturedOptions.onMessage(
        JSON.stringify({
          threadId: 'thread-dedupe-2',
          eventId: 'evt-a',
          type: StreamEventType.REQUEST_ACCEPTED,
          label: 'Request accepted',
        }),
      );
      capturedOptions.onMessage(
        JSON.stringify({
          threadId: 'thread-dedupe-2',
          eventId: 'evt-b',
          type: StreamEventType.DONE,
          label: 'Response complete',
        }),
      );
    });

    expect(result.current.streamCompletedAt).not.toBeNull();
    expect(result.current.currentStageLabel).toBe('Response complete');
  });
  it('shows text as deltas arrive, without waiting for another frame type', async () => {
    // The defect: CONTENT_DELTA only appended to a ref. The answer stayed
    // invisible until an unrelated LIFECYCLE/METRICS/USAGE frame happened to
    // trigger a flush, so a model that streamed cleanly still landed in the UI
    // as one lump.
    const { result } = renderHook(() => useChatStream('thread-stream', true));

    act(() => {
      capturedOptions.onMessage(
        JSON.stringify({
          threadId: 'thread-stream',
          type: StreamEventType.CONTENT_DELTA,
          delta: 'Hello',
        }),
      );
    });
    await act(async () => {
      await new Promise((resolve) => globalThis.requestAnimationFrame(() => resolve(null)));
    });

    expect(result.current.streamLive.content).toBe('Hello');

    act(() => {
      capturedOptions.onMessage(
        JSON.stringify({
          threadId: 'thread-stream',
          type: StreamEventType.CONTENT_DELTA,
          delta: ' world',
        }),
      );
    });
    await act(async () => {
      await new Promise((resolve) => globalThis.requestAnimationFrame(() => resolve(null)));
    });

    expect(result.current.streamLive.content).toBe('Hello world');
    expect(result.current.streamLive.isStreaming).toBe(true);
  });

  it('coalesces a burst of tokens into one paint per frame', async () => {
    // One render per token would be the opposite mistake. The browser cannot
    // paint more than once per frame anyway.
    const { result } = renderHook(() => useChatStream('thread-burst', true));

    act(() => {
      for (const delta of ['a', 'b', 'c', 'd']) {
        capturedOptions.onMessage(
          JSON.stringify({
            threadId: 'thread-burst',
            type: StreamEventType.CONTENT_DELTA,
            delta,
          }),
        );
      }
    });
    await act(async () => {
      await new Promise((resolve) => globalThis.requestAnimationFrame(() => resolve(null)));
    });

    expect(result.current.streamLive.content).toBe('abcd');
  });

  it('paints the final text on DONE even if a frame was still queued', async () => {
    const { result } = renderHook(() => useChatStream('thread-done', true));

    act(() => {
      capturedOptions.onMessage(
        JSON.stringify({
          threadId: 'thread-done',
          type: StreamEventType.CONTENT_DELTA,
          delta: 'final answer',
        }),
      );
      capturedOptions.onMessage(
        JSON.stringify({
          threadId: 'thread-done',
          type: StreamEventType.DONE,
          provider: 'local-ollama',
          model: 'qwen3:1.7b',
          label: 'Response complete',
        }),
      );
    });

    expect(result.current.streamLive.content).toBe('final answer');
    expect(result.current.streamLive.isStreaming).toBe(false);
  });

  // "Request accepted" and "Model selected" stayed active while the answer was written (QA B3, 2026-12-31).
  it('completes the opening steps once the answer starts arriving', () => {
    const { result } = renderHook(() => useChatStream('thread-1', true));
    const send = (frame: Record<string, unknown>): void =>
      capturedOptions.onMessage(JSON.stringify({ threadId: 'thread-1', ...frame }));

    act(() => {
      send({ type: StreamEventType.REQUEST_ACCEPTED, stageId: 'request:accepted', label: 'a' });
      send({ type: StreamEventType.PROVIDER_SELECTED, stageId: 'model:selected', label: 'b' });
    });
    expect(result.current.progressStages.map((stage) => stage.status)).toEqual([
      VisibleProgressStageStatus.COMPLETED,
      VisibleProgressStageStatus.ACTIVE,
    ]);
    act(() => {
      send({ type: StreamEventType.CONTENT_DELTA, delta: 'Hi' });
    });

    expect(result.current.progressStages.map((stage) => stage.status)).toEqual([
      VisibleProgressStageStatus.COMPLETED,
      VisibleProgressStageStatus.COMPLETED,
    ]);
    expect(result.current.currentStageLabel).toBeNull();
  });
});
