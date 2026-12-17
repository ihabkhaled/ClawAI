import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DeepResearchAdminCard } from '@/components/research/deep/deep-research-admin-card';
import { DeepResearchAvailability } from '@/enums/deep-research.enum';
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
  availability: DeepResearchAvailability.OFF,
  worker: { seenAt: null, alive: false },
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
      maxQueries: 100,
      maxPages: 40,
      maxMinutes: 30,
      maxCostMicroUsd: null,
    },
  ],
  usage: { activeJobs: 0, queuedJobs: 0, jobsToday: 0, monthCostMicroUsd: 0 },
  planDefaults: {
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

  it('offers the three states, starting from the stored one, and saves the choice with the bounds', async () => {
    renderCard();
    const off = await screen.findByTestId('deep-availability-OFF');
    expect((off as HTMLInputElement).checked).toBe(true);
    expect((screen.getByTestId('deep-availability-ADMINS') as HTMLInputElement).checked).toBe(
      false,
    );
    fireEvent.click(screen.getByTestId('deep-availability-ADMINS'));
    fireEvent.click(screen.getByTestId('deep-settings-save'));
    await waitFor(() =>
      expect(repository.updateSettings).toHaveBeenCalledWith({
        ...view.settings,
        enabled: false,
        availability: DeepResearchAvailability.ADMINS,
      }),
    );
  });

  it('sends enabled true only for Everyone, so an older reader fails closed', async () => {
    renderCard();
    fireEvent.click(await screen.findByTestId('deep-availability-EVERYONE'));
    fireEvent.click(screen.getByTestId('deep-settings-save'));
    await waitFor(() =>
      expect(repository.updateSettings).toHaveBeenCalledWith(
        expect.objectContaining({ enabled: true, availability: DeepResearchAvailability.EVERYONE }),
      ),
    );
  });

  it('reads an older server that sends only the on/off flag', async () => {
    repository.adminView.mockResolvedValue({
      ...view,
      settings: { ...view.settings, enabled: true },
    });
    renderCard();
    const everyone = await screen.findByTestId('deep-availability-EVERYONE');
    await waitFor(() => expect((everyone as HTMLInputElement).checked).toBe(true));
  });

  it('has no monthly jobs field per plan any more', async () => {
    renderCard();
    await screen.findByTestId('deep-plan-row-pro');
    expect(screen.queryByTestId('deep-plan-pro-monthlyJobs')).toBeNull();
    expect(screen.getByTestId('deep-plan-pro-maxQueries')).toBeTruthy();
  });

  it('saves an edited plan row in micro-USD without the retired count, and refuses an unreadable number', async () => {
    renderCard();
    await screen.findByTestId('deep-plan-row-pro');
    const queries = screen.getByTestId('deep-plan-pro-maxQueries');
    fireEvent.change(queries, { target: { value: '' } });
    fireEvent.click(screen.getByTestId('deep-plan-pro-save'));
    expect(await screen.findByTestId('deep-admin-error')).toBeTruthy();
    expect(repository.savePlan).not.toHaveBeenCalled();
    fireEvent.change(queries, { target: { value: '50' } });
    fireEvent.change(screen.getByTestId('deep-plan-pro-cost'), { target: { value: '0.25' } });
    fireEvent.click(screen.getByTestId('deep-plan-pro-save'));
    await waitFor(() =>
      expect(repository.savePlan).toHaveBeenCalledWith('pro', {
        maxQueries: 50,
        maxPages: 40,
        maxMinutes: 30,
        maxCostMicroUsd: 250_000,
      }),
    );
  });
});
