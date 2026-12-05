import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { HighlightPreviousJobsPager } from '@/components/highlights/highlight-previous-jobs-pager';
import type { UseHighlightPreviousJobsResult } from '@/types/highlight.types';
import { englishT } from '@/utilities/__tests__/highlight-ui.fixture';

function jobsState(
  overrides: Partial<UseHighlightPreviousJobsResult> = {},
): UseHighlightPreviousJobsResult {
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
    search: '',
    setSearch: vi.fn(),
    retry: vi.fn(),
    ...overrides,
  };
}

describe('HighlightPreviousJobsPager', () => {
  it('shows the page and steps with the buttons', () => {
    const previousJobs = jobsState();
    render(<HighlightPreviousJobsPager previousJobs={previousJobs} t={englishT} />);
    expect(screen.getByText('Page 2')).toBeTruthy();
    fireEvent.click(screen.getByTestId('highlight-previous-jobs-next'));
    fireEvent.click(screen.getByTestId('highlight-previous-jobs-previous'));
    expect(previousJobs.goNext).toHaveBeenCalledTimes(1);
    expect(previousJobs.goPrevious).toHaveBeenCalledTimes(1);
  });

  it('disables Previous on the first page, Next on the last, and both while a page is loading', () => {
    const { rerender } = render(
      <HighlightPreviousJobsPager
        previousJobs={jobsState({ page: 1, hasPrevious: false })}
        t={englishT}
      />,
    );
    expect(screen.getByTestId('highlight-previous-jobs-previous')).toHaveProperty('disabled', true);
    expect(screen.getByTestId('highlight-previous-jobs-next')).toHaveProperty('disabled', false);

    rerender(
      <HighlightPreviousJobsPager previousJobs={jobsState({ hasNext: false })} t={englishT} />,
    );
    expect(screen.getByTestId('highlight-previous-jobs-next')).toHaveProperty('disabled', true);

    rerender(
      <HighlightPreviousJobsPager previousJobs={jobsState({ isFetching: true })} t={englishT} />,
    );
    expect(screen.getByTestId('highlight-previous-jobs-previous')).toHaveProperty('disabled', true);
    expect(screen.getByTestId('highlight-previous-jobs-next')).toHaveProperty('disabled', true);
  });
});
