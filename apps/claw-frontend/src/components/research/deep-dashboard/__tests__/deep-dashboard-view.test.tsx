import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DeepDashboardView } from '@/components/research/deep-dashboard/deep-dashboard-view';
import type {
  DeepDashboardJobRow,
  DeepDashboardJobsPage,
  DeepDashboardOverview,
} from '@/types/deep-research-dashboard.types';
import { englishT } from '@/utilities/__tests__/highlight-ui.fixture';

const repository = vi.hoisted(() => ({ overview: vi.fn(), jobs: vi.fn() }));

vi.mock('@/repositories/research/deep-research-dashboard.repository', () => ({
  deepResearchDashboardRepository: repository,
}));
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: englishT, locale: 'en' }),
}));

const statuses = {
  QUEUED: 1,
  RUNNING: 1,
  WRITING: 0,
  COMPLETED: 6,
  COMPLETED_PARTIAL: 2,
  CANCELLED: 0,
  FAILED: 1,
};

const overview = (patch: Partial<DeepDashboardOverview> = {}): DeepDashboardOverview => ({
  windowDays: 7,
  from: '2026-12-10T00:00:00.000Z',
  generatedAt: '2026-12-17T00:00:00.000Z',
  switches: {
    enabled: false,
    platformJobsPerDay: 10,
    jobsToday: 4,
    platformMonthlyBudgetMicroUsd: null,
    monthCostMicroUsd: 2_500_000,
  },
  queue: { queued: 1, running: 1, writing: 0, oldestQueuedWaitSeconds: 125 },
  jobs: {
    total: 11,
    byStatus: statuses as DeepDashboardOverview['jobs']['byStatus'],
    byPlan: [{ planSlug: 'pro', total: 11, byStatus: statuses as never }],
    partialShare: 0.2,
    failedShare: 0.1,
  },
  measures: {
    k1PageSuccess: 0.9,
    k2SearchSuccess: null,
    k3JobSuccess: 0.9,
    pagesAttempted: 100,
    pagesRead: 90,
    pagesReplaced: 3,
    pagesBlocked: 1,
    searchesSent: 0,
    searchesAnswered: 0,
  },
  failedSources: [{ code: 'TIMEOUT', count: 4 }],
  readRoutes: [{ code: 'LIVE', count: 80 }],
  spend: {
    vendorToday: { spentMicroUsd: 300_000, capMicroUsd: null, source: 'JOBS_LEDGER' },
    windowCostMicroUsd: 700_000,
    windowVendorCostMicroUsd: 300_000,
  },
  refunds: { jobs: 2, paidJobs: 1, paidValueMicroUsd: 1_000_000 },
  ...patch,
});

const row = (id: string): DeepDashboardJobRow => ({
  id,
  userId: 'user-9',
  status: 'COMPLETED' as DeepDashboardJobRow['status'],
  stopReason: null,
  planSlug: 'pro',
  origin: 'PAGE',
  size: 'STANDARD',
  billing: 'PAID',
  language: 'en',
  pagesAttempted: 10,
  pagesRead: 8,
  sourcesFound: 8,
  activeMs: 61_000,
  costMicroUsd: 1000,
  vendorCostMicroUsd: 500,
  priceMicroUsd: 1_000_000,
  removedByOwner: false,
  createdAt: '2026-12-16T10:00:00.000Z',
  finishedAt: null,
});

const page = (rows: DeepDashboardJobRow[], pageNo = 1, totalPages = 1): DeepDashboardJobsPage => ({
  data: rows,
  meta: { total: rows.length, page: pageNo, limit: 25, totalPages },
});

function renderView(): void {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <DeepDashboardView />
    </QueryClientProvider>,
  );
}

describe('DeepDashboardView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    repository.overview.mockResolvedValue(overview());
    repository.jobs.mockResolvedValue(page([row('job-1')]));
  });

  it('shows the kill switch state and links to the one place that edits it', async () => {
    renderView();
    expect(await screen.findByText('Deep research is off (kill switch)')).toBeTruthy();
    expect(screen.getByTestId('deep-switch-edit').getAttribute('href')).toBe(
      '/research/deep-settings',
    );
    expect(screen.getByText('4 / 10')).toBeTruthy();
    expect(screen.getByText('Daily cap not available')).toBeTruthy();
    expect(screen.getByText('No monthly budget set')).toBeTruthy();
  });

  it('shows K1-K3 and a dash where there is nothing to divide by', async () => {
    renderView();
    expect(await screen.findAllByText('90%')).toHaveLength(2);
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
    expect(screen.getByText('Timed out')).toBeTruthy();
    expect(screen.getByText('Live')).toBeTruthy();
  });

  it('lists every user job as metadata and nothing else', async () => {
    renderView();
    expect((await screen.findAllByText('job-1')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('user-9').length).toBeGreaterThan(0);
    expect(
      screen.getByText(
        "Only job details are shown here. Another user's question, report and sources are never shown.",
      ),
    ).toBeTruthy();
  });

  it('shows an error with Retry when the overview fails, and still offers the table', async () => {
    repository.overview.mockRejectedValue(new Error('down'));
    renderView();
    expect(await screen.findByTestId('deep-dashboard-error')).toBeTruthy();
    expect(screen.getAllByText('Retry').length).toBeGreaterThan(0);
    expect((await screen.findAllByText('job-1')).length).toBeGreaterThan(0);
  });

  it('shows the empty state of the table', async () => {
    repository.jobs.mockResolvedValue(page([]));
    renderView();
    expect(await screen.findByText('No jobs match.')).toBeTruthy();
  });

  it('shows an error line for the table', async () => {
    repository.jobs.mockRejectedValue(new Error('down'));
    renderView();
    expect(await screen.findByText('The jobs could not be loaded.')).toBeTruthy();
  });

  it('sends the typed search and returns to page 1 on Apply', async () => {
    renderView();
    await screen.findAllByText('job-1');
    fireEvent.change(screen.getByTestId('deep-dashboard-search'), { target: { value: 'user-9' } });
    fireEvent.change(screen.getByTestId('deep-dashboard-plan'), { target: { value: 'pro' } });
    fireEvent.click(screen.getByTestId('deep-dashboard-apply'));
    await waitFor(() =>
      expect(repository.jobs).toHaveBeenLastCalledWith(
        expect.objectContaining({ q: 'user-9', plan: 'pro' }),
        1,
        25,
      ),
    );
  });

  it('pages forwards and back, and disables the ends', async () => {
    repository.jobs.mockImplementation((_filters: unknown, pageNo: number) =>
      Promise.resolve(page([row(`job-${String(pageNo)}`)], pageNo, 3)),
    );
    renderView();
    await screen.findAllByText('job-1');
    expect(screen.getByTestId('deep-dashboard-previous')).toHaveProperty('disabled', true);
    fireEvent.click(screen.getByTestId('deep-dashboard-next'));
    await waitFor(() => expect(repository.jobs).toHaveBeenLastCalledWith(expect.anything(), 2, 25));
    expect(await screen.findByText('Page 2 of 3')).toBeTruthy();
  });

  it('mirrors the pager arrows for right-to-left reading', async () => {
    renderView();
    await screen.findAllByText('job-1');
    const arrow = screen.getByTestId('deep-dashboard-next').querySelector('svg');
    expect(arrow?.getAttribute('class')).toContain('rtl:rotate-180');
  });

  it('asks for another window of days', async () => {
    renderView();
    await screen.findAllByText('job-1');
    expect(repository.overview).toHaveBeenCalledWith(7);
  });
});
