import { HighlightActivityKind, HighlightEventType, HighlightStage } from '@claw/shared-types';
import type { HighlightJobDetail } from '@claw/shared-types';
import { QueryClient } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HIGHLIGHT_POLL_MAX_ATTEMPTS, HIGHLIGHT_POLL_MS } from '@/constants/highlight.constants';
import { useBoundedPoll } from '@/hooks/highlights/use-bounded-poll';
import { useHighlightJobStream } from '@/hooks/highlights/use-highlight-job-stream';
import { queryKeys } from '@/repositories/shared/query-keys';
import { highlightJob } from '@/utilities/__tests__/highlight-ui.fixture';
import { connectSse } from '@/utilities/sse.utility';

import { createHighlightWrapper } from './highlight-query-wrapper';

vi.mock('@/utilities/sse.utility', () => ({ connectSse: vi.fn() }));

const close = vi.fn();
let send: (raw: string) => void = () => {};

beforeEach(() => {
  vi.mocked(connectSse).mockImplementation((_url, callbacks) => {
    send = callbacks.onMessage;
    return { close };
  });
});

afterEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
});

function billing(seq: number, charged: number): string {
  return JSON.stringify({
    id: `job-1:${String(seq)}`,
    seq,
    jobId: 'job-1',
    type: HighlightEventType.BILLING_UPDATED,
    at: '2026-11-29T00:00:00.000Z',
    data: { chargedMicroUsd: charged, approvedMaxMicroUsd: 100 },
  });
}

describe('useHighlightJobStream', () => {
  it('writes fresh frames into the job cache and ignores older ones', () => {
    const client = new QueryClient();
    client.setQueryData(queryKeys.highlights.job('job-1'), highlightJob());
    const { unmount } = renderHook(() => useHighlightJobStream('job-1', true, 0), {
      wrapper: createHighlightWrapper(client),
    });
    expect(vi.mocked(connectSse).mock.calls[0]?.[0]).toBe('/api/v1/highlights/jobs/job-1/stream');
    act(() => {
      send(billing(5, 500));
      send(billing(4, 400));
      send('not json');
    });
    const job = client.getQueryData<HighlightJobDetail>(queryKeys.highlights.job('job-1'));
    expect(job?.chargedMicroUsd).toBe(500);
    unmount();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('collects activity and asks for the clips again when they change', () => {
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useHighlightJobStream('job-1', true, 0), {
      wrapper: createHighlightWrapper(client),
    });
    const base = { jobId: 'job-1', at: '2026-11-29T00:00:00.000Z' };
    act(() => {
      send(
        JSON.stringify({
          ...base,
          id: 'job-1:1',
          seq: 1,
          type: HighlightEventType.ACTIVITY,
          data: {
            stage: HighlightStage.RESEARCH,
            kind: HighlightActivityKind.RESEARCH_QUERY,
            text: 'who is speaking',
            host: null,
            url: null,
          },
        }),
      );
      send(
        JSON.stringify({
          ...base,
          id: 'job-1:2',
          seq: 2,
          type: HighlightEventType.CLIP_UPDATED,
          data: {},
        }),
      );
    });
    expect(result.current.activity.map((item) => item.text)).toEqual(['who is speaking']);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.highlights.clips('job-1') });
  });

  it('opens no connection once nothing can change', () => {
    renderHook(() => useHighlightJobStream('job-1', false, 0), {
      wrapper: createHighlightWrapper(),
    });
    expect(connectSse).not.toHaveBeenCalled();
  });
});

describe('useBoundedPoll', () => {
  it('stops after the maximum number of attempts', () => {
    vi.useFakeTimers();
    const tick = vi.fn();
    renderHook(() => useBoundedPoll(true, tick));
    act(() => {
      vi.advanceTimersByTime(HIGHLIGHT_POLL_MS * (HIGHLIGHT_POLL_MAX_ATTEMPTS + 20));
    });
    expect(tick).toHaveBeenCalledTimes(HIGHLIGHT_POLL_MAX_ATTEMPTS);
  });

  it('does nothing while inactive', () => {
    vi.useFakeTimers();
    const tick = vi.fn();
    renderHook(() => useBoundedPoll(false, tick));
    act(() => {
      vi.advanceTimersByTime(HIGHLIGHT_POLL_MS * 3);
    });
    expect(tick).not.toHaveBeenCalled();
  });
});
