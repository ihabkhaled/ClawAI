import { act, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RuntimeProgressPanel } from '@/components/chat/runtime-progress/RuntimeProgressPanel';
import { ParallelLaneCard } from '@/components/chat/stream/parallel-lane-card';
import { REPLAY_GAP_STAGE_ID } from '@/constants/sse.constants';
import { StreamEventType } from '@/enums';
import { useBestOfNStream } from '@/hooks/chat/use-best-of-n-stream';
import { useChatStream } from '@/hooks/chat/use-chat-stream';
import { useOrchestrationStages } from '@/hooks/chat/use-orchestration-stages';
import { useParallelStream } from '@/hooks/chat/use-parallel-stream';
import { useRolePackStages } from '@/hooks/chat/use-role-pack-stages';

// ADR-287: a reconnect whose replay lost frames must never leave an answer with a silent hole.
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
// One stable `t`: useRolePackStages re-subscribes whenever `t` changes identity.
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

const delta = (sequence: number, text: string, lane?: string): Record<string, unknown> => ({
  type: StreamEventType.CONTENT_DELTA,
  eventId: `t1:${String(sequence)}`,
  sequence,
  delta: text,
  ...(lane === undefined ? {} : { laneId: `g:P:${lane}`, provider: 'P', model: lane }),
});

const gap = (sequence: number): Record<string, unknown> => ({
  type: StreamEventType.REPLAY_TRUNCATED,
  eventId: `t1:gap:${String(sequence)}`,
  sequence,
});

const lifecycle = (sequence: number, lane?: string): Record<string, unknown> => ({
  type: StreamEventType.LIFECYCLE,
  eventId: `t1:${String(sequence)}`,
  sequence,
  ...(lane === undefined ? {} : { laneId: `g:P:${lane}`, provider: 'P', model: lane }),
});

beforeEach(() => {
  vi.useFakeTimers();
  connection.onMessage = undefined;
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useChatStream with a multi-model run', () => {
  it('never glues one lane onto another in the single bubble', () => {
    const { result } = renderHook(() => useChatStream('t1', true));

    send(
      delta(1, 'alpha ', 'one'),
      delta(2, 'beta ', 'two'),
      delta(3, 'gamma', 'one'),
      lifecycle(4, 'one'),
    );

    expect(result.current.streamLive.content).toBe(
      '**P / one**\n\nalpha gamma\n\n---\n\n**P / two**\n\nbeta ',
    );
  });
});

describe('useChatStream with a replay gap', () => {
  it('takes the partial answer off screen and does not glue later text onto it', () => {
    const { result } = renderHook(() => useChatStream('t1', true));

    send(delta(1, 'The first half '), lifecycle(2));
    expect(result.current.streamLive.content).toBe('The first half ');
    expect(result.current.replayGapAt).toBeNull();

    send(gap(80), delta(81, 'and the end.'), lifecycle(82));

    expect(result.current.streamLive.content).toBe('');
    expect(result.current.streamLive.isIncomplete).toBe(true);
    expect(result.current.replayGapAt).not.toBeNull();
  });

  it('flags a reload that attached after the start of the answer was gone', () => {
    const { result } = renderHook(() => useChatStream('t1', true));

    send(gap(50), delta(51, 'middle of a sentence'), lifecycle(52));

    expect(result.current.streamLive.content).toBe('');
    expect(result.current.streamLive.isIncomplete).toBe(true);
  });

  it('keeps its text when it had already received everything the marker covers', () => {
    const { result } = renderHook(() => useChatStream('t1', true));

    send(delta(60, 'Whole '), gap(50), delta(61, 'answer'), lifecycle(62));

    expect(result.current.streamLive.content).toBe('Whole answer');
    expect(result.current.streamLive.isIncomplete).toBeUndefined();
    expect(result.current.replayGapAt).toBeNull();
  });

  it('still completes the run, so the page loads the stored answer', () => {
    const { result } = renderHook(() => useChatStream('t1', true));

    send(gap(50), { type: StreamEventType.DONE, eventId: 't1:51', sequence: 51 });

    expect(result.current.streamCompletedAt).not.toBeNull();
    expect(result.current.streamLive.isStreaming).toBe(false);
  });

  it.each([StreamEventType.REQUEST_ACCEPTED, StreamEventType.SEARCH_CONTINUATION])(
    'shows live text again once %s starts it from the beginning',
    (restart) => {
      const { result } = renderHook(() => useChatStream('t1', true));

      send(gap(50), { type: restart, eventId: 't1:51', sequence: 51 });
      send(delta(52, 'A fresh answer'), lifecycle(53));

      expect(result.current.streamLive.content).toBe('A fresh answer');
      expect(result.current.streamLive.isIncomplete).toBeUndefined();
    },
  );
});

describe('useParallelStream with a replay gap', () => {
  it('drops every lane text and marks the lanes, including ones that appear later', () => {
    const { result } = renderHook(() => useParallelStream('t1', true));

    send(delta(1, 'half', 'a'), lifecycle(2, 'a'));
    expect(result.current.lanes['P:a']?.content).toBe('half');

    send(gap(90), delta(91, 'tail', 'a'), lifecycle(92, 'a'), lifecycle(93, 'b'));

    expect(result.current.lanes['P:a']).toMatchObject({ content: '', isIncomplete: true });
    expect(result.current.lanes['P:b']).toMatchObject({ content: '', isIncomplete: true });
  });

  it('leaves the lanes alone when nothing was lost', () => {
    const { result } = renderHook(() => useParallelStream('t1', true));

    send(delta(60, 'whole', 'a'), gap(50), lifecycle(61, 'a'));

    expect(result.current.lanes['P:a']?.content).toBe('whole');
    expect(result.current.lanes['P:a']?.isIncomplete).toBeUndefined();
  });
});

describe('lab stage hooks with a replay gap', () => {
  it('useOrchestrationStages adds one row saying updates were missed', () => {
    const { result } = renderHook(() => useOrchestrationStages('t1', true));

    send(gap(10), gap(40));

    expect(result.current.stages).toEqual([
      expect.objectContaining({ id: REPLAY_GAP_STAGE_ID, label: 'chat.stream.replayGap' }),
    ]);
  });

  it('useBestOfNStream adds the same row', () => {
    const { result } = renderHook(() => useBestOfNStream('t1'));

    send(gap(10));

    expect(result.current.stages.map((stage) => stage.id)).toEqual([REPLAY_GAP_STAGE_ID]);
  });

  it('useRolePackStages keeps its role rows and adds the row after them', () => {
    const { result } = renderHook(() => useRolePackStages('t1', true));
    const rows = result.current.stages.length;

    send(gap(10));

    expect(result.current.stages).toHaveLength(rows + 1);
    expect(result.current.stages.at(-1)?.id).toBe(REPLAY_GAP_STAGE_ID);
  });
});

describe('what the reader sees', () => {
  it('the chat progress panel says part of the response was missed', () => {
    render(
      <RuntimeProgressPanel
        streamLive={{ content: '', reasoning: '', isStreaming: true, isIncomplete: true }}
      />,
    );

    expect(screen.getByText('chat.stream.replayGap')).toBeInTheDocument();
  });

  it('a compare lane card says it instead of looking like it is still connecting', () => {
    render(
      <ParallelLaneCard
        provider="P"
        model="a"
        lane={{
          provider: 'P',
          model: 'a',
          content: '',
          reasoning: '',
          isStreaming: true,
          isIncomplete: true,
        }}
      />,
    );

    expect(screen.getByText('chat.stream.replayGap')).toBeInTheDocument();
    expect(screen.queryByText('chat.stream.stage.connecting')).not.toBeInTheDocument();
  });
});
