import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useAdminHighlightJobs } from '@/hooks/admin/highlights/use-admin-highlight-jobs';
import { createHighlightWrapper } from '@/hooks/highlights/__tests__/highlight-query-wrapper';
import { highlightAdminRepository } from '@/repositories/highlights/highlight-admin.repository';
import { englishT } from '@/utilities/__tests__/highlight-ui.fixture';

vi.mock('@/repositories/highlights/highlight-admin.repository', () => ({
  highlightAdminRepository: { listJobs: vi.fn(), stopJob: vi.fn(async () => {}) },
}));
vi.mock('@/utilities/toast.utility', () => ({
  showToast: { success: vi.fn(), error: vi.fn() },
}));

const listJobs = vi.mocked(highlightAdminRepository.listJobs);

function pageOf(id: string, nextCursor: string | null): Awaited<ReturnType<typeof listJobs>> {
  return { items: [{ id }] as never, nextCursor };
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('admin Highlight job list', () => {
  it('reads nothing until its tab is open', async () => {
    listJobs.mockResolvedValue(pageOf('a', null));
    const { result, rerender } = renderHook(
      ({ enabled }) => useAdminHighlightJobs(englishT, enabled),
      { wrapper: createHighlightWrapper(), initialProps: { enabled: false } },
    );
    expect(listJobs).not.toHaveBeenCalled();
    rerender({ enabled: true });
    await waitFor(() => expect(result.current.jobs).toHaveLength(1));
    expect(listJobs).toHaveBeenCalledTimes(1);
    expect(listJobs).toHaveBeenCalledWith(null, 20);
  });

  it('shows one page, steps forward by cursor and back to the first page', async () => {
    listJobs.mockImplementation(async (cursor) =>
      cursor === null ? pageOf('first', 'c1') : pageOf('second', null),
    );
    const { result } = renderHook(() => useAdminHighlightJobs(englishT, true), {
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
    expect(listJobs).toHaveBeenLastCalledWith('c1', 20);
    expect([result.current.page, result.current.hasPrevious, result.current.hasNext]).toEqual([
      2,
      true,
      false,
    ]);

    act(() => result.current.goPrevious());
    await waitFor(() => expect(result.current.jobs.map((job) => job.id)).toEqual(['first']));
    expect(result.current.page).toBe(1);
    expect(listJobs).toHaveBeenCalledWith(null, 20);
  });

  it('goes back to the first page when the page size changes, and refuses a size the server would refuse', async () => {
    listJobs.mockImplementation(async (cursor) =>
      cursor === null ? pageOf('first', 'c1') : pageOf('second', null),
    );
    const { result } = renderHook(() => useAdminHighlightJobs(englishT, true), {
      wrapper: createHighlightWrapper(),
    });
    await waitFor(() => expect(result.current.hasNext).toBe(true));
    act(() => result.current.goNext());
    await waitFor(() => expect(result.current.page).toBe(2));

    act(() => result.current.setPageSize(100));
    expect(result.current.pageSize).toBe(20);
    expect(result.current.page).toBe(2);

    act(() => result.current.setPageSize(50));
    await waitFor(() => expect(listJobs).toHaveBeenLastCalledWith(null, 50));
    expect([result.current.page, result.current.pageSize]).toEqual([1, 50]);
  });
});
