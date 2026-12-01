import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DeepResearchAdminCard } from '@/components/research/deep/deep-research-admin-card';
import type { DeepResearchAdminView } from '@/types/deep-research.types';

const repository = vi.hoisted(() => ({
  adminView: vi.fn(),
  updateSettings: vi.fn(),
  savePlan: vi.fn(),
  removePlan: vi.fn(),
}));

vi.mock('@/repositories/research/deep-research.repository', () => ({
  deepResearchRepository: repository,
}));
vi.mock('@/hooks/research/use-research-billing-plans', () => ({
  useResearchBillingPlans: () => ({
    plans: [
      { slug: 'free', name: 'Free' },
      { slug: 'pro', name: 'Pro' },
    ],
    canList: true,
  }),
}));
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key, locale: 'en' }),
}));

const view: DeepResearchAdminView = {
  settings: {
    enabled: false,
    maxConcurrentJobs: 1,
    maxQueuedJobs: 10,
    maxActiveJobsPerUser: 1,
    platformJobsPerDay: 10,
    platformMonthlyBudgetMicroUsd: null,
    maxQueriesPerJob: 300,
    maxPagesPerJob: 100,
    maxMinutesPerJob: 60,
    searchIntervalMs: 2000,
  },
  plans: [
    {
      planSlug: 'pro',
      monthlyJobs: 2,
      maxQueries: 100,
      maxPages: 40,
      maxMinutes: 30,
      maxCostMicroUsd: null,
    },
  ],
  usage: { activeJobs: 0, queuedJobs: 0, jobsToday: 0, monthCostMicroUsd: 0 },
  planDefaults: {
    monthlyJobs: 0,
    maxQueries: 100,
    maxPages: 40,
    maxMinutes: 30,
    maxCostMicroUsd: null,
  },
};

const renderCard = (): void => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <DeepResearchAdminCard />
    </QueryClientProvider>,
  );
};

describe('background research admin card', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    repository.adminView.mockResolvedValue(view);
    repository.updateSettings.mockResolvedValue(view);
    repository.savePlan.mockResolvedValue(view);
  });

  it('names its switch and saves the switch and bounds together', async () => {
    renderCard();
    const toggle = await screen.findByRole('switch', { name: 'deepResearch.admin.enabled' });
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(toggle);
    fireEvent.click(screen.getByTestId('deep-settings-save'));
    await waitFor(() =>
      expect(repository.updateSettings).toHaveBeenCalledWith({
        ...view.settings,
        enabled: true,
      }),
    );
  });

  it('saves an edited plan row in micro-USD and refuses an unreadable number', async () => {
    renderCard();
    await screen.findByTestId('deep-plan-row-pro');
    const jobs = screen.getByTestId('deep-plan-pro-monthlyJobs');
    fireEvent.change(jobs, { target: { value: '' } });
    fireEvent.click(screen.getByTestId('deep-plan-pro-save'));
    expect(await screen.findByTestId('deep-admin-error')).toBeTruthy();
    expect(repository.savePlan).not.toHaveBeenCalled();
    fireEvent.change(jobs, { target: { value: '5' } });
    fireEvent.change(screen.getByTestId('deep-plan-pro-cost'), { target: { value: '0.25' } });
    fireEvent.click(screen.getByTestId('deep-plan-pro-save'));
    await waitFor(() =>
      expect(repository.savePlan).toHaveBeenCalledWith('pro', {
        monthlyJobs: 5,
        maxQueries: 100,
        maxPages: 40,
        maxMinutes: 30,
        maxCostMicroUsd: 250_000,
      }),
    );
  });
});
