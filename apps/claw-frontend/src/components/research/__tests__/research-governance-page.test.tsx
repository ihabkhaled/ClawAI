import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import ResearchGovernancePage from '@/app/(portal)/research/governance/page';
import { researchGovernanceEn } from '@/lib/i18n/locales/research-governance/en';

const repository = vi.hoisted(() => ({
  get: vi.fn(),
  update: vi.fn(),
  savePlan: vi.fn(),
  removePlan: vi.fn(),
  costs: vi.fn(),
  providerHealth: vi.fn(),
}));
const permissions = vi.hoisted(() => ({ canManagePlans: true }));

vi.mock('@/repositories/research/research-governance.repository', () => ({
  researchGovernanceRepository: repository,
}));
vi.mock('@/repositories/admin/plans.repository', () => ({
  plansRepository: {
    list: vi.fn(async () => [
      { slug: 'pro', name: 'Pro' },
      { slug: 'edu', name: 'Education' },
    ]),
  },
}));
vi.mock('@/hooks/auth/use-permissions', () => ({
  usePermissions: () => ({ isAdmin: true, can: () => permissions.canManagePlans }),
}));
vi.mock('@/components/observability/open-grafana-button', () => ({
  OpenGrafanaButton: () => null,
}));
// The real English dictionary of this page: a key that does not resolve is printed as itself.
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    locale: 'en',
    dir: 'ltr',
    t: (key: string, params?: Record<string, string | number>) => {
      const value = key
        .split('.')
        .slice(1)
        .reduce<unknown>(
          (node, part) => (node as Record<string, unknown> | undefined)?.[part],
          researchGovernanceEn,
        );
      const text = key.startsWith('researchGovernance.') && typeof value === 'string' ? value : key;
      return Object.entries(params ?? {}).reduce(
        (done, [name, param]) => done.replace(`{${name}}`, String(param)),
        text,
      );
    },
  }),
}));

const view = {
  settings: {
    level5Enabled: false,
    fallbackMaxDepth: 3,
    levelBudgets: [1, 2, 4, 6, 10, 14].map((queries) => ({ queries, pages: 8 })),
    unitCosts: { search: {}, platformCall: 0, pageFetch: 0, pageExtract: 0 },
    updatedBy: null,
    updatedAt: null,
  },
  plans: [{ planSlug: 'pro', maxDepth: 4, monthlyDeepRuns: 40, monthlyBudgetMicroUsd: null }],
  defaultLevelBudgets: [],
};
const sums = {
  searchCalls: 32,
  platformCalls: 0,
  pageFetches: 5,
  pageExtracts: 0,
  costMicroUsd: 8000,
};
const report = {
  days: 30,
  since: '2026-11-01T00:00:00.000Z',
  totals: { ...sums, runs: 6, deepRuns: 1 },
  pricesSet: false,
  users: [{ ...sums, userId: 'user-1', runs: 6, deepRuns: 1, lastAt: null }],
  threads: [],
};
const health = {
  since: '2026-11-30T00:00:00.000Z',
  providers: [
    {
      id: 'p1',
      name: 'Google',
      kind: 'SERPAPI',
      enabled: true,
      status: 'ACTIVE',
      breakerOpen: true,
      ok: 0,
      failed: 9,
      timeout: 0,
      skipped: 31,
      failureRate: 1,
    },
  ],
};

const renderPage = (): void => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ResearchGovernancePage />
    </QueryClientProvider>,
  );
};

describe('Research budgets page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    permissions.canManagePlans = true;
    repository.get.mockResolvedValue(view);
    repository.costs.mockResolvedValue(report);
    repository.providerHealth.mockResolvedValue(health);
    repository.savePlan.mockResolvedValue(view);
  });

  it('shows the limits, the cost and the provider health with real text and no raw key', async () => {
    renderPage();

    await screen.findByTestId('research-health-table');
    await screen.findByTestId('research-cost-table');

    expect(screen.getByTestId('research-plan-row-pro')).toHaveTextContent('Pro');
    expect(screen.getByTestId('research-cost-no-prices')).toHaveTextContent('No price is set');
    expect(screen.getByTestId('research-cost-totals')).toHaveTextContent('Search calls: 32');
    expect(screen.getByTestId('research-health-row-SERPAPI')).toHaveTextContent(
      'Paused after failures',
    );
    expect(screen.getByTestId('research-health-row-SERPAPI')).toHaveTextContent('100%');
    expect(document.body.textContent).not.toMatch(/researchGovernance\./u);
  });

  it('names the level-5 switch by the text beside it (it used to be unnamed)', async () => {
    renderPage();
    await screen.findByTestId('research-health-table');

    expect(screen.getByRole('switch', { name: /Level 5/iu })).toBeInTheDocument();
  });

  it('saves an edited plan row as numbers, and only once something changed', async () => {
    renderPage();
    const row = await screen.findByTestId('research-plan-row-pro');
    const save = within(row).getByTestId('research-plan-pro-save');
    expect(save).toBeDisabled();

    fireEvent.change(within(row).getByTestId('research-plan-pro-deep-runs'), {
      target: { value: '41' },
    });
    fireEvent.click(save);

    await waitFor(() => {
      expect(repository.savePlan).toHaveBeenCalledWith('pro', {
        maxDepth: 4,
        monthlyDeepRuns: 41,
        monthlyBudgetMicroUsd: null,
      });
    });
  });

  it('refuses an unreadable number with a translated line and sends nothing', async () => {
    renderPage();
    const row = await screen.findByTestId('research-plan-row-pro');

    fireEvent.change(within(row).getByTestId('research-plan-pro-deep-runs'), {
      target: { value: '' },
    });
    fireEvent.click(within(row).getByTestId('research-plan-pro-save'));

    expect(await screen.findByTestId('research-plans-error')).toHaveTextContent(
      'Check the numbers',
    );
    expect(repository.savePlan).not.toHaveBeenCalled();
  });

  it('offers only billing plans that have no row yet, and none without plan access', async () => {
    renderPage();
    expect(await screen.findByTestId('research-plan-add')).toBeInTheDocument();

    permissions.canManagePlans = false;
    cleanup();
    renderPage();
    await screen.findByTestId('research-plan-row-pro');

    expect(screen.queryByTestId('research-plan-add')).not.toBeInTheDocument();
    expect(document.body.textContent).toContain('permission to manage plans');
  });

  it('says it could not load, and hides the forms, when the settings request fails', async () => {
    repository.get.mockRejectedValue(new Error('403'));

    renderPage();

    expect(await screen.findByTestId('research-governance-error')).toHaveTextContent(
      'Could not load the research settings.',
    );
    expect(screen.queryByTestId('research-depth-card')).not.toBeInTheDocument();
    expect(screen.queryByTestId('research-plans-card')).not.toBeInTheDocument();
  });
});
