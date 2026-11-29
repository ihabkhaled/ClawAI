import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { StreamEventType } from '@/enums';
import { NarrationKind } from '@/enums/narration-kind.enum';
import { useBestOfNStream } from '@/hooks/chat/use-best-of-n-stream';
import { useOrchestrationStages } from '@/hooks/chat/use-orchestration-stages';
import { useRolePackStages } from '@/hooks/chat/use-role-pack-stages';

// 2026-11-29: the lab pages (Best of N, Consensus, Cost ensemble, Decompose, Escalation, Pipeline,
// Repair, Role pack, Verify) read the same chat stream as chat does, but dropped the NARRATION
// frames, so a big file read in parts or a long answer written in parts never showed in the work log.

const connection = vi.hoisted(() => ({
  onMessage: undefined as ((data: string) => void) | undefined,
  urls: [] as string[],
}));

vi.mock('@/utilities', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    connectSse: vi.fn((url: string, handlers: { onMessage: (data: string) => void }) => {
      connection.onMessage = handlers.onMessage;
      connection.urls.push(url);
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

const input = (id: string, done: number): string =>
  JSON.stringify({
    threadId: 't1',
    type: StreamEventType.NARRATION,
    narration: {
      id,
      kind: NarrationKind.LONG_INPUT,
      params: { name: 'big.txt', parts: 4, done },
      at: '2026-11-29T10:00:00.000Z',
    },
  });

const output = (id: string, part: number): string =>
  JSON.stringify({
    threadId: 't1',
    type: StreamEventType.NARRATION,
    narration: {
      id,
      kind: NarrationKind.LONG_OUTPUT,
      params: { part },
      at: '2026-11-29T10:00:01.000Z',
    },
  });

const stage = JSON.stringify({
  threadId: 't1',
  type: StreamEventType.RESPONSE_STREAMING,
  stageId: 'verify:1',
  label: 'Checking',
  status: 'ACTIVE',
});

beforeEach(() => {
  connection.onMessage = undefined;
  connection.urls.length = 0;
});

describe('useOrchestrationStages work log', () => {
  it('collects the reading and continuing lines, once each, beside the stages', () => {
    const { result } = renderHook(() => useOrchestrationStages('t1', true));

    act(() => {
      connection.onMessage?.(input('a', 0));
      // A reconnect replays frames: the same line is never added twice.
      connection.onMessage?.(input('a', 0));
      connection.onMessage?.(stage);
      connection.onMessage?.(input('b', 4));
      connection.onMessage?.(output('c', 2));
    });

    expect(result.current.narration.map((line) => line.id)).toEqual(['a', 'b', 'c']);
    expect(result.current.narration[0]?.kind).toBe(NarrationKind.LONG_INPUT);
    expect(result.current.narration[2]?.kind).toBe(NarrationKind.LONG_OUTPUT);
    expect(result.current.stages).toHaveLength(1);
    expect(connection.urls).toEqual(['/api/v1/chat-messages/stream/t1']);
  });

  it('starts a fresh log for the next run and keeps it after the run ends', () => {
    const { result, rerender } = renderHook(
      ({ active, threadId }) => useOrchestrationStages(threadId, active),
      { initialProps: { active: true, threadId: 't1' } },
    );
    act(() => {
      connection.onMessage?.(input('a', 0));
    });
    expect(result.current.narration).toHaveLength(1);

    // The run is over (the result arrived): the log stays, collapsed, for the reader.
    rerender({ active: false, threadId: 't1' });
    expect(result.current.narration).toHaveLength(1);

    // A second run on a new thread starts empty.
    rerender({ active: true, threadId: 't2' });
    expect(result.current.narration).toHaveLength(0);
  });
});

describe('useBestOfNStream work log', () => {
  it('collects the work log lines', () => {
    const { result } = renderHook(() => useBestOfNStream('t1'));
    act(() => {
      connection.onMessage?.(input('a', 2));
      connection.onMessage?.(input('a', 2));
      connection.onMessage?.(output('b', 2));
    });
    expect(result.current.narration.map((line) => line.id)).toEqual(['a', 'b']);
    expect(result.current.stages).toHaveLength(0);
  });
});

describe('useRolePackStages work log', () => {
  it('collects the work log lines and keeps the three role rows', () => {
    const { result } = renderHook(() => useRolePackStages('t1', true));
    const rows = result.current.stages.length;
    act(() => {
      connection.onMessage?.(input('a', 1));
      connection.onMessage?.(output('b', 3));
    });
    expect(result.current.narration.map((line) => line.id)).toEqual(['a', 'b']);
    expect(result.current.stages).toHaveLength(rows);
  });
});
