import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { AdminHighlightJobsPager } from '@/components/admin/highlights/admin-highlight-jobs-pager';
import type { UseAdminHighlightJobsResult } from '@/types/highlight-admin.types';
import { englishT } from '@/utilities/__tests__/highlight-ui.fixture';

function jobsState(
  overrides: Partial<UseAdminHighlightJobsResult> = {},
): UseAdminHighlightJobsResult {
  return {
    jobs: [],
    isLoading: false,
    isError: false,
    isFetching: false,
    page: 2,
    pageSize: 20,
    hasPrevious: true,
    hasNext: true,
    goPrevious: vi.fn(),
    goNext: vi.fn(),
    setPageSize: vi.fn(),
    retry: vi.fn(),
    stopId: null,
    isStopping: false,
    askStop: vi.fn(),
    dismissStop: vi.fn(),
    confirmStop: vi.fn(),
    ...overrides,
  };
}

describe('AdminHighlightJobsPager', () => {
  it('shows the page and steps with the buttons', () => {
    const jobs = jobsState();
    render(<AdminHighlightJobsPager jobs={jobs} t={englishT} />);
    expect(screen.getByText('Page 2')).toBeTruthy();
    fireEvent.click(screen.getByTestId('admin-highlight-jobs-next'));
    fireEvent.click(screen.getByTestId('admin-highlight-jobs-previous'));
    expect(jobs.goNext).toHaveBeenCalledTimes(1);
    expect(jobs.goPrevious).toHaveBeenCalledTimes(1);
  });

  it('disables Previous on the first page, Next on the last, and both while a page is loading', () => {
    const { rerender } = render(
      <AdminHighlightJobsPager jobs={jobsState({ page: 1, hasPrevious: false })} t={englishT} />,
    );
    expect(screen.getByTestId('admin-highlight-jobs-previous')).toHaveProperty('disabled', true);
    expect(screen.getByTestId('admin-highlight-jobs-next')).toHaveProperty('disabled', false);

    rerender(<AdminHighlightJobsPager jobs={jobsState({ hasNext: false })} t={englishT} />);
    expect(screen.getByTestId('admin-highlight-jobs-next')).toHaveProperty('disabled', true);

    rerender(<AdminHighlightJobsPager jobs={jobsState({ isFetching: true })} t={englishT} />);
    expect(screen.getByTestId('admin-highlight-jobs-previous')).toHaveProperty('disabled', true);
    expect(screen.getByTestId('admin-highlight-jobs-next')).toHaveProperty('disabled', true);
  });
});
