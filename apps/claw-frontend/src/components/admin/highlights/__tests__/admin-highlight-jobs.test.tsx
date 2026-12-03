import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { AdminHighlightJobs } from '@/components/admin/highlights/admin-highlight-jobs';
import type {
  UseAdminHighlightJobsResult,
  UseAdminHighlightsResult,
} from '@/types/highlight-admin.types';
import { englishT } from '@/utilities/__tests__/highlight-ui.fixture';

function controller(jobs: Partial<UseAdminHighlightJobsResult>): UseAdminHighlightsResult {
  return {
    t: englishT,
    locale: 'en',
    jobs: {
      jobs: [],
      isLoading: false,
      isError: false,
      isFetching: false,
      page: 1,
      pageSize: 20,
      hasPrevious: false,
      hasNext: false,
      goPrevious: vi.fn(),
      goNext: vi.fn(),
      setPageSize: vi.fn(),
      retry: vi.fn(),
      stopId: null,
      isStopping: false,
      askStop: vi.fn(),
      dismissStop: vi.fn(),
      confirmStop: vi.fn(),
      ...jobs,
    },
  } as unknown as UseAdminHighlightsResult;
}

describe('AdminHighlightJobs', () => {
  it('shows an error on the first page with Retry and no pager', () => {
    render(<AdminHighlightJobs controller={controller({ isError: true })} />);
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.queryByTestId('admin-highlight-jobs-pager')).toBeNull();
  });

  // A failing later page must not strand the admin: Previous has to stay reachable.
  it('keeps the pager when a later page fails, so the admin can go back', () => {
    render(
      <AdminHighlightJobs controller={controller({ isError: true, page: 2, hasPrevious: true })} />,
    );
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getByTestId('admin-highlight-jobs-previous')).toHaveProperty('disabled', false);
  });
});
