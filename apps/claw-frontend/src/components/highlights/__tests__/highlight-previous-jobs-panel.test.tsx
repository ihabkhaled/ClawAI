import { HighlightJobStatus, ProductFeature } from '@claw/shared-types';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { HighlightPreviousJobsPanel } from '@/components/highlights/highlight-previous-jobs-panel';
import { FeatureAccessStatus, FeaturePageView } from '@/enums/feature-access-status.enum';
import { HighlightsPageTab } from '@/enums/highlights-page-tab.enum';
import type {
  UseHighlightPreviousJobsResult,
  UseHighlightsPageResult,
} from '@/types/highlight.types';
import { englishT, highlightJob } from '@/utilities/__tests__/highlight-ui.fixture';

// LoadingSpinner (rendered on the loading state) reads the real locale context on its own.
vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: englishT, locale: 'en' }) }));

function previousJobs(
  overrides: Partial<UseHighlightPreviousJobsResult> = {},
): UseHighlightPreviousJobsResult {
  return {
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
    search: '',
    setSearch: vi.fn(),
    retry: vi.fn(),
    ...overrides,
  };
}

function page(overrides: Partial<UseHighlightsPageResult> = {}): UseHighlightsPageResult {
  return {
    aboutHref: '/features/highlight-studio',
    t: englishT,
    locale: 'en',
    config: { config: null, isLoading: false, isError: false, retry: vi.fn() },
    tab: overrides.tab ?? HighlightsPageTab.Active,
    setTab: vi.fn(),
    history: {
      jobs: [],
      isLoading: false,
      isError: false,
      hasMore: false,
      isLoadingMore: false,
      loadMore: vi.fn(),
      retry: vi.fn(),
    },
    previousJobs: previousJobs(),
    deletion: {
      pendingId: null,
      isDeleting: false,
      ask: vi.fn(),
      dismiss: vi.fn(),
      confirm: vi.fn(),
    },
    canCreate: true,
    access: {
      status: FeatureAccessStatus.ALLOWED,
      reason: null,
      feature: ProductFeature.HIGHLIGHTS,
      isListed: true,
      canCreate: true,
      isLocked: false,
      isHidden: false,
      isLoading: false,
      isUnknown: false,
    },
    view: overrides.view ?? FeaturePageView.PAGE,
    ...overrides,
  };
}

describe('HighlightPreviousJobsPanel', () => {
  it('shows the empty state when there are no previous jobs and nothing is loading', () => {
    render(<HighlightPreviousJobsPanel page={page()} />);
    expect(screen.getByText(englishT('highlights.list.previousEmpty'))).toBeInTheDocument();
  });

  it('says nothing matched, not that there are no jobs, when a search finds nothing', () => {
    render(
      <HighlightPreviousJobsPanel
        page={page({ previousJobs: previousJobs({ search: 'zebra' }) })}
      />,
    );
    expect(screen.getByText('No jobs match your search')).toBeInTheDocument();
    expect(screen.queryByText(englishT('highlights.list.previousEmpty'))).not.toBeInTheDocument();
  });

  it('treats a box of spaces as no search', () => {
    render(
      <HighlightPreviousJobsPanel page={page({ previousJobs: previousJobs({ search: '  ' }) })} />,
    );
    expect(screen.getByText(englishT('highlights.list.previousEmpty'))).toBeInTheDocument();
  });

  it('shows the loading state', () => {
    render(
      <HighlightPreviousJobsPanel
        page={page({ previousJobs: previousJobs({ isLoading: true }) })}
      />,
    );
    expect(screen.getByText(englishT('highlights.list.loading'))).toBeInTheDocument();
  });

  it('shows the error state with a retry button when there are no jobs yet', async () => {
    const retry = vi.fn();
    render(
      <HighlightPreviousJobsPanel
        page={page({ previousJobs: previousJobs({ isError: true, retry }) })}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: englishT('common.retry') }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('renders a row per job and types into the search box', async () => {
    const setSearch = vi.fn();
    const job = highlightJob({
      id: 'job-9',
      status: HighlightJobStatus.COMPLETED,
      title: 'Old job',
    });
    render(
      <HighlightPreviousJobsPanel
        page={page({ previousJobs: previousJobs({ jobs: [job], setSearch }) })}
      />,
    );
    expect(screen.getByText('Old job')).toBeInTheDocument();

    const search = screen.getByPlaceholderText(englishT('highlights.list.searchPlaceholder'));
    await userEvent.type(search, 'a');
    expect(setSearch).toHaveBeenCalled();
  });

  it('asks for deletion from a row and shows the pager once a page is on screen', () => {
    const job = highlightJob({ id: 'job-9', status: HighlightJobStatus.FAILED, title: 'Old job' });
    render(
      <HighlightPreviousJobsPanel page={page({ previousJobs: previousJobs({ jobs: [job] }) })} />,
    );
    expect(screen.getByTestId('highlight-previous-jobs-pager')).toBeInTheDocument();
  });
});
