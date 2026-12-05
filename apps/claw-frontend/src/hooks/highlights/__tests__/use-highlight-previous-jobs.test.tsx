import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { HighlightsPageTab } from '@/enums/highlights-page-tab.enum';
import { createHighlightWrapper } from '@/hooks/highlights/__tests__/highlight-query-wrapper';
import { useHighlightPreviousJobs } from '@/hooks/highlights/use-highlight-previous-jobs';
import { highlightRepository } from '@/repositories/highlights/highlight.repository';

vi.mock('@/repositories/highlights/highlight.repository', () => ({
  highlightRepository: { listJobs: vi.fn() },
}));

const listJobs = vi.mocked(highlightRepository.listJobs);

function pageOf(id: string, nextCursor: string | null): Awaited<ReturnType<typeof listJobs>> {
  return { items: [{ id }] as never, nextCursor };
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('useHighlightPreviousJobs', () => {
  it('reads the Previous scope at the default page size', async () => {
    listJobs.mockResolvedValue(pageOf('a', null));
    const { result } = renderHook(() => useHighlightPreviousJobs(), {
      wrapper: createHighlightWrapper(),
    });
    await waitFor(() => expect(result.current.jobs).toHaveLength(1));
    expect(listJobs).toHaveBeenCalledWith(null, HighlightsPageTab.Previous, undefined, 20);
  });

  it('steps forward by cursor and back to the first page', async () => {
    listJobs.mockImplementation(async (cursor) =>
      cursor === null ? pageOf('first', 'c1') : pageOf('second', null),
    );
    const { result } = renderHook(() => useHighlightPreviousJobs(), {
      wrapper: createHighlightWrapper(),
    });
    await waitFor(() => expect(result.current.jobs.map((job) => job.id)).toEqual(['first']));
    expect([result.current.page, result.current.hasPrevious, result.current.hasNext]).toEqual([
      1,
      false,
      true,
    ]);

    act(() => result.current.goNext());
    await waitFor(() => expect(result.current.jobs.map((job) => job.id)).toEqual(['second']));
    expect(listJobs).toHaveBeenLastCalledWith('c1', HighlightsPageTab.Previous, undefined, 20);

    act(() => result.current.goPrevious());
    await waitFor(() => expect(result.current.jobs.map((job) => job.id)).toEqual(['first']));
    expect(result.current.page).toBe(1);
  });

  it('refuses a page size the server would refuse, and resets to page 1 on a size that sticks', async () => {
    listJobs.mockImplementation(async (cursor) =>
      cursor === null ? pageOf('first', 'c1') : pageOf('second', null),
    );
    const { result } = renderHook(() => useHighlightPreviousJobs(), {
      wrapper: createHighlightWrapper(),
    });
    await waitFor(() => expect(result.current.hasNext).toBe(true));
    act(() => result.current.goNext());
    await waitFor(() => expect(result.current.page).toBe(2));

    act(() => result.current.setPageSize(100));
    expect(result.current.pageSize).toBe(20);
    expect(result.current.page).toBe(2);

    act(() => result.current.setPageSize(50));
    await waitFor(() =>
      expect(listJobs).toHaveBeenLastCalledWith(null, HighlightsPageTab.Previous, undefined, 50),
    );
    expect([result.current.page, result.current.pageSize]).toEqual([1, 50]);
  });

  it('sends the debounced search term and resets to page 1 when it changes', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    listJobs.mockResolvedValue(pageOf('a', 'c1'));
    const { result } = renderHook(() => useHighlightPreviousJobs(), {
      wrapper: createHighlightWrapper(),
    });
    await waitFor(() => expect(result.current.jobs).toHaveLength(1));
    act(() => result.current.goNext());
    await waitFor(() => expect(result.current.page).toBe(2));

    act(() => result.current.setSearch('live stream'));
    expect(result.current.search).toBe('live stream');
    act(() => vi.advanceTimersByTime(400));
    await waitFor(() =>
      expect(listJobs).toHaveBeenLastCalledWith(
        null,
        HighlightsPageTab.Previous,
        'live stream',
        20,
      ),
    );
    expect(result.current.page).toBe(1);
    vi.useRealTimers();
  });
});
