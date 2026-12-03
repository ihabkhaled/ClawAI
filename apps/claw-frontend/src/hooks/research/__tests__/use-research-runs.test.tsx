import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  QUERY_POLL_ERROR_MAX_ATTEMPTS,
  QUERY_POLL_LIVE_MS,
} from '@/constants/query-policy.constants';
import { RESEARCH_RUN_POLL_MAX_AGE_MS } from '@/constants/research.constants';
import { useResearchRuns } from '@/hooks/research/use-research-runs';
import { researchRepository } from '@/repositories/research/research.repository';
import type { ResearchRun } from '@/types';

vi.mock('@/repositories/research/research.repository', () => ({
  researchRepository: { listRuns: vi.fn(), getRun: vi.fn() },
}));

const listRuns = vi.mocked(researchRepository.listRuns);
const NOW = new Date('2026-12-03T10:00:00.000Z');

function runOf(id: string, status: string, startedAt: Date = NOW): ResearchRun {
  return { id, status, startedAt: startedAt.toISOString() } as unknown as ResearchRun;
}

function wrapper(): (props: { children: ReactNode }) => ReactElement {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return function Wrapper({ children }: { children: ReactNode }): ReactElement {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

async function settle(): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

async function advance(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  listRuns.mockReset();
});

afterEach(() => {
  focusManager.setFocused(undefined);
  vi.useRealTimers();
});

describe('useResearchRuns polling', () => {
  it('stops polling when no run is running', async () => {
    listRuns.mockResolvedValue([runOf('a', 'COMPLETED'), runOf('b', 'FAILED')]);
    const { result } = renderHook(() => useResearchRuns(30), { wrapper: wrapper() });
    await settle();
    expect(result.current.runs).toHaveLength(2);
    expect(listRuns).toHaveBeenCalledTimes(1);

    await advance(QUERY_POLL_LIVE_MS * 12);
    expect(listRuns).toHaveBeenCalledTimes(1);
  });

  it('polls every 5 seconds while a run is running, and stops once it has finished', async () => {
    listRuns
      .mockResolvedValueOnce([runOf('a', 'RUNNING'), runOf('b', 'COMPLETED')])
      .mockResolvedValueOnce([runOf('a', 'RUNNING'), runOf('b', 'COMPLETED')])
      .mockResolvedValue([runOf('a', 'COMPLETED'), runOf('b', 'COMPLETED')]);
    renderHook(() => useResearchRuns(30), { wrapper: wrapper() });
    await settle();
    expect(listRuns).toHaveBeenCalledTimes(1);

    await advance(QUERY_POLL_LIVE_MS);
    expect(listRuns).toHaveBeenCalledTimes(2);
    await advance(QUERY_POLL_LIVE_MS);
    expect(listRuns).toHaveBeenCalledTimes(3);

    await advance(QUERY_POLL_LIVE_MS * 12);
    expect(listRuns).toHaveBeenCalledTimes(3);
  });

  it('resumes when the user comes back to the tab and a run has started meanwhile', async () => {
    listRuns
      .mockResolvedValueOnce([runOf('a', 'COMPLETED')])
      .mockResolvedValueOnce([runOf('new', 'RUNNING'), runOf('a', 'COMPLETED')])
      .mockResolvedValue([runOf('new', 'COMPLETED'), runOf('a', 'COMPLETED')]);
    renderHook(() => useResearchRuns(30), { wrapper: wrapper() });
    await settle();
    await advance(QUERY_POLL_LIVE_MS * 6);
    expect(listRuns).toHaveBeenCalledTimes(1);

    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await settle();
    expect(listRuns).toHaveBeenCalledTimes(2);

    await advance(QUERY_POLL_LIVE_MS);
    expect(listRuns).toHaveBeenCalledTimes(3);
    await advance(QUERY_POLL_LIVE_MS * 12);
    expect(listRuns).toHaveBeenCalledTimes(3);
  });

  it('does not poll forever for a run that stayed RUNNING past its age limit (never finished)', async () => {
    const stale = new Date(NOW.getTime() - RESEARCH_RUN_POLL_MAX_AGE_MS - 1_000);
    listRuns.mockResolvedValue([runOf('orphan', 'RUNNING', stale)]);
    renderHook(() => useResearchRuns(30), { wrapper: wrapper() });
    await settle();
    await advance(QUERY_POLL_LIVE_MS * 12);
    expect(listRuns).toHaveBeenCalledTimes(1);
  });

  it('stops polling a run that was fresh when listed once it passes the age limit', async () => {
    listRuns.mockResolvedValue([runOf('slow', 'RUNNING')]);
    renderHook(() => useResearchRuns(30), { wrapper: wrapper() });
    await settle();
    await advance(RESEARCH_RUN_POLL_MAX_AGE_MS + QUERY_POLL_LIVE_MS);
    const callsAtLimit = listRuns.mock.calls.length;
    expect(callsAtLimit).toBeGreaterThan(1);
    expect(callsAtLimit).toBeLessThanOrEqual(RESEARCH_RUN_POLL_MAX_AGE_MS / QUERY_POLL_LIVE_MS + 2);
    await advance(QUERY_POLL_LIVE_MS * 12);
    expect(listRuns).toHaveBeenCalledTimes(callsAtLimit);
  });

  it('retries a first load that failed, a bounded number of times, then stops', async () => {
    listRuns.mockRejectedValue(new Error('down'));
    const { result } = renderHook(() => useResearchRuns(30), { wrapper: wrapper() });
    await settle();
    expect(result.current.isError).toBe(true);
    expect(listRuns).toHaveBeenCalledTimes(1);

    await advance(QUERY_POLL_LIVE_MS * (QUERY_POLL_ERROR_MAX_ATTEMPTS + 12));
    // The first try plus QUERY_POLL_ERROR_MAX_ATTEMPTS - 1 retries: never an endless loop on a dead backend.
    expect(listRuns).toHaveBeenCalledTimes(QUERY_POLL_ERROR_MAX_ATTEMPTS);
  });

  it('shows the list as soon as a retry of a failed first load succeeds, then stops polling', async () => {
    listRuns.mockRejectedValueOnce(new Error('blip')).mockResolvedValue([runOf('a', 'COMPLETED')]);
    const { result } = renderHook(() => useResearchRuns(30), { wrapper: wrapper() });
    await settle();
    expect(result.current.isError).toBe(true);

    // The extra 50 ms lets the observer's batched notification reach the hook.
    await advance(QUERY_POLL_LIVE_MS + 50);
    expect(result.current.isError).toBe(false);
    expect(result.current.runs).toHaveLength(1);
    expect(listRuns).toHaveBeenCalledTimes(2);

    await advance(QUERY_POLL_LIVE_MS * 12);
    expect(listRuns).toHaveBeenCalledTimes(2);
  });
});
