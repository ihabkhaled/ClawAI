import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { StreamEventType } from '@/enums';
import { NarrationKind } from '@/enums/narration-kind.enum';
import { useParallelStream } from '@/hooks/chat/use-parallel-stream';

// Compare shows each lane's own work log: reading a big file in parts and continuing a long answer (ADR-231).
const connection = vi.hoisted(() => ({
  onMessage: undefined as ((data: string) => void) | undefined,
}));

vi.mock('@/utilities', () => ({
  connectSse: vi.fn((_url: string, handlers: { onMessage: (data: string) => void }) => {
    connection.onMessage = handlers.onMessage;
    return { close: vi.fn() };
  }),
}));

const narration = (id: string, model: string, done: number) =>
  JSON.stringify({
    threadId: 't1',
    type: StreamEventType.NARRATION,
    laneId: `g:P:${model}`,
    provider: 'P',
    model,
    narration: {
      id,
      kind: NarrationKind.LONG_INPUT,
      params: { name: 'big.txt', parts: 4, done, model },
      at: '2026-11-28T10:00:00.000Z',
    },
  });

describe('useParallelStream lane work log', () => {
  it('puts each reading line on its own lane, once, even when a reconnect replays it', () => {
    const { result } = renderHook(() => useParallelStream('t1', true));

    act(() => {
      connection.onMessage?.(narration('a', 'small', 0));
      connection.onMessage?.(narration('a', 'small', 0));
      connection.onMessage?.(narration('b', 'small', 4));
      connection.onMessage?.(narration('c', 'other', 0));
    });

    expect(result.current.lanes['P:small']?.narration?.map((line) => line.id)).toEqual(['a', 'b']);
    expect(result.current.lanes['P:other']?.narration?.map((line) => line.id)).toEqual(['c']);
    expect(result.current.lanes['P:small']?.isStreaming).toBe(true);
  });
});
