import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { StreamEventType } from '@/enums';
import { useChatStream } from '@/hooks/chat/use-chat-stream';

const connection = vi.hoisted(() => ({
  onMessage: undefined as ((data: string) => void) | undefined,
}));

vi.mock('@/utilities', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    connectSse: vi.fn((_url: string, handlers: { onMessage: (data: string) => void }) => {
      connection.onMessage = handlers.onMessage;
      return { close: vi.fn() };
    }),
  };
});
const translate = vi.hoisted(
  () =>
    (key: string): string =>
      key,
);
vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: translate }) }));

const send = (...frames: Record<string, unknown>[]): void => {
  act(() => {
    for (const frame of frames) {
      connection.onMessage?.(JSON.stringify({ threadId: 't1', ...frame }));
    }
    vi.runOnlyPendingTimers();
  });
};

const segment = (sequence: number, index: number, text: string): Record<string, unknown> => ({
  type: StreamEventType.ASSISTANT_SEGMENT,
  eventId: `t1:${String(sequence)}`,
  sequence,
  segment: { index, text },
});

const delta = (sequence: number, text: string): Record<string, unknown> => ({
  type: StreamEventType.CONTENT_DELTA,
  eventId: `t1:${String(sequence)}`,
  sequence,
  delta: text,
});

beforeEach(() => {
  vi.useFakeTimers();
  connection.onMessage = undefined;
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useChatStream interim bubbles', () => {
  it('turns each segment into a bubble without ending the run', () => {
    const { result } = renderHook(() => useChatStream('t1', true));

    send(segment(1, 0, 'Let me look that up.'), segment(2, 1, 'Now the chart.'));

    expect(result.current.answerSegments).toEqual([
      { index: 0, text: 'Let me look that up.' },
      { index: 1, text: 'Now the chart.' },
    ]);
    expect(result.current.streamCompletedAt).toBeNull();
  });

  it('takes the round streamed words out of the live text, so they are not shown twice', () => {
    const { result } = renderHook(() => useChatStream('t1', true));

    send(delta(1, 'Let me look that up.'));
    expect(result.current.streamLive.content).toBe('Let me look that up.');
    send(segment(2, 0, 'Let me look that up.'));
    expect(result.current.streamLive.content).toBe('');
    send(delta(3, 'The answer is 4.'));

    expect(result.current.streamLive.content).toBe('The answer is 4.');
    expect(result.current.answerSegments).toHaveLength(1);
  });

  it.each([
    ['a new or redelivered run', StreamEventType.REQUEST_ACCEPTED],
    ['a fallback to another model', StreamEventType.FALLBACK_ATTEMPT],
    ['a search continuation', StreamEventType.SEARCH_CONTINUATION],
    ['a replay with lost frames', StreamEventType.REPLAY_TRUNCATED],
  ])('drops the bubbles on %s', (_name, type) => {
    const { result } = renderHook(() => useChatStream('t1', true));
    send(segment(1, 0, 'Old words.'));

    send({ type, eventId: 't1:9', sequence: 9 });

    expect(result.current.answerSegments).toEqual([]);
  });

  it('still shows a whole segment that arrives after a replay gap', () => {
    const { result } = renderHook(() => useChatStream('t1', true));

    send(delta(1, 'half'), { type: StreamEventType.REPLAY_TRUNCATED, sequence: 5 });
    send(segment(6, 1, 'A whole sentence.'));

    expect(result.current.answerSegments).toEqual([{ index: 1, text: 'A whole sentence.' }]);
  });

  it('starts empty on reset', () => {
    const { result } = renderHook(() => useChatStream('t1', true));
    send(segment(1, 0, 'Old words.'));

    act(() => result.current.resetStream());

    expect(result.current.answerSegments).toEqual([]);
  });
});
