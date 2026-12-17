import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import DeepResearchSettingsPage from '@/app/(portal)/research/deep-settings/page';
import { Permission } from '@/enums';
import { DeepResearchAvailability } from '@/enums/deep-research.enum';
import { deepResearchEn } from '@/lib/i18n/locales/deep-research/en';
import { deepResearchHubEn } from '@/lib/i18n/locales/deep-research-hub/en';
import type { DeepResearchAdminView } from '@/types/deep-research.types';

const repository = vi.hoisted(() => ({
  adminView: vi.fn(),
  updateSettings: vi.fn(),
  savePlan: vi.fn(),
  removePlan: vi.fn(),
}));
const system = vi.hoisted(() => ({ set: vi.fn(), list: vi.fn() }));
const state = vi.hoisted(() => ({
  granted: new Set<string>(),
  providers: [] as Array<{ hasSecret: boolean }>,
  roles: {} as Record<string, boolean>,
  registry: {} as Record<string, Array<{ key: string; value: unknown; isDefault: boolean }>>,
}));

vi.mock('@/repositories/research/deep-research.repository', () => ({
  deepResearchRepository: repository,
}));
vi.mock('@/repositories/admin/system-settings.repository', () => ({
  systemSettingsRepository: system,
}));
vi.mock('@/hooks/research/use-research-billing-plans', () => ({
  useResearchBillingPlans: () => ({ plans: [{ slug: 'pro', name: 'Pro' }], canList: true }),
}));
vi.mock('@/hooks/research/use-research-providers', () => ({
  useResearchProviderAdminList: () => ({
    providers: state.providers,
    isLoading: false,
    isError: false,
    error: null,
  }),
}));
vi.mock('@/hooks/admin/use-assistant-models', () => ({
  useAssistantModels: (role: string) => ({
    entries: state.roles[role] === true ? [{ enabled: true }] : [],
    isLoading: false,
    isError: false,
    error: null,
  }),
}));
vi.mock('@/hooks/admin/use-registry-settings', () => ({
  useRegistrySettings: (scope: string) => ({
    items: state.registry[scope] ?? [],
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
}));
vi.mock('@/hooks/auth/use-permissions', () => ({
  usePermissions: () => ({
    isAdmin: true,
    isSuperAdmin: false,
    can: (permission: string) => state.granted.has(permission),
    canAny: () => false,
  }),
}));
vi.mock('@/utilities/toast.utility', () => ({
  showToast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
    apiError: vi.fn(),
  },
}));
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    locale: 'en',
    t: (key: string, params?: Record<string, unknown>) => {
      const dictionary = key.startsWith('deepResearchHub.') ? deepResearchHubEn : deepResearchEn;
      const value = key
        .split('.')
        .slice(1)
        .reduce<unknown>(
          (node, part) => (node as Record<string, unknown> | undefined)?.[part],
          dictionary,
        );
      const text = typeof value === 'string' ? value : key;
      return Object.entries(params ?? {}).reduce(
        (out, [name, param]) => out.replace(`{${name}}`, String(param)),
        text,
      );
    },
  }),
}));

const view: DeepResearchAdminView = {
  availability: DeepResearchAvailability.ADMINS,
  worker: { seenAt: '2026-12-18T09:59:40.000Z', alive: true },
  settings: {
    enabled: false,
    availability: DeepResearchAvailability.ADMINS,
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
  plans: [],
  usage: { activeJobs: 0, queuedJobs: 0, jobsToday: 0, monthCostMicroUsd: 0 },
  planDefaults: { maxQueries: 100, maxPages: 40, maxMinutes: 30, maxCostMicroUsd: null },
};

const renderPage = (): void => {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <DeepResearchSettingsPage />
    </QueryClientProvider>,
  );
};

describe('the Deep research settings hub', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.granted = new Set([Permission.ADMIN_SYSTEM_VIEW, Permission.ADMIN_CREDIT_MANAGE]);
    state.providers = [{ hasSecret: true }, { hasSecret: false }, { hasSecret: true }];
    state.roles = { RESEARCH_PLANNER: true, RESEARCH_NOTES: true, DEEP_RESEARCH_WRITER: false };
    state.registry = {
      auth: [{ key: 'auth.deepResearchOveragePriceMicroUsd', value: 1_000_000, isDefault: true }],
      research: [
        { key: 'research.a', value: 1, isDefault: true },
        { key: 'research.b', value: 2, isDefault: false },
      ],
    };
    repository.adminView.mockResolvedValue(view);
    repository.updateSettings.mockResolvedValue(view);
    system.list.mockResolvedValue([
      { key: 'deep_research.public', value: 'false', updatedAt: '2026-12-01T00:00:00Z' },
    ]);
    system.set.mockResolvedValue({ key: 'deep_research.public', value: 'true', updatedAt: '' });
  });

  it('holds the switch, the checklist and a link with its state to each place that decides', async () => {
    renderPage();
    expect(await screen.findByTestId('deep-availability-ADMINS')).toBeTruthy();
    await waitFor(() =>
      expect(screen.getByTestId('deep-hub-check-keys').textContent).toContain(
        'Vendor keys stored: 2 of 3 vendors',
      ),
    );
    expect(screen.getByTestId('deep-hub-check-models').textContent).toContain('Models set: 2 of 3');
    expect(screen.getByTestId('deep-hub-check-worker').getAttribute('data-state')).toBe('ok');
    expect(screen.getByTestId('deep-hub-check-switch').textContent).toContain('Admins only');
    expect(screen.getByTestId('deep-hub-ready-summary').textContent).toBe(
      'Something is still missing.',
    );
    const hrefs = [
      'price',
      'researchSettings',
      'models',
      'keys',
      'catalogue',
      'dashboard',
      'plans',
    ].map((id) =>
      screen.getByTestId(`deep-hub-link-${id}`).querySelector('a')?.getAttribute('href'),
    );
    expect(hrefs).toEqual([
      '/admin/settings/auth',
      '/admin/settings/research',
      '/admin/smart-router',
      '/research/providers',
      '/research/platforms',
      '/research/deep-dashboard',
      '/admin/plans',
    ]);
    expect(screen.getByTestId('deep-hub-link-price').textContent).toContain(
      'per job beyond the plan',
    );
    expect(screen.getByTestId('deep-hub-link-researchSettings').textContent).toContain(
      '2 settings, 1 changed from the default',
    );
  });

  it('says it is ready when everything is in place', async () => {
    state.roles = { RESEARCH_PLANNER: true, RESEARCH_NOTES: true, DEEP_RESEARCH_WRITER: true };
    repository.adminView.mockResolvedValue({
      ...view,
      availability: DeepResearchAvailability.EVERYONE,
      settings: {
        ...view.settings,
        enabled: true,
        availability: DeepResearchAvailability.EVERYONE,
      },
    });
    renderPage();
    await waitFor(() =>
      expect(screen.getByTestId('deep-hub-ready-summary').textContent).toBe(
        'Everything needed is in place.',
      ),
    );
  });

  it('marks a silent worker as missing', async () => {
    repository.adminView.mockResolvedValue({ ...view, worker: { seenAt: null, alive: false } });
    renderPage();
    await waitFor(() =>
      expect(screen.getByTestId('deep-hub-check-worker').getAttribute('data-state')).toBe('todo'),
    );
  });

  it('turns the plan line on pricing on, through the platform setting', async () => {
    renderPage();
    const toggle = await screen.findByRole('switch', { name: 'Show on plans and pricing' });
    await waitFor(() => expect((toggle as HTMLButtonElement).disabled).toBe(false));
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(toggle);
    await waitFor(() => expect(system.set).toHaveBeenCalledWith('deep_research.public', 'true'));
  });

  it('shows the plan line switch read-only to an admin without the credit permission', async () => {
    state.granted = new Set([Permission.ADMIN_SYSTEM_VIEW]);
    renderPage();
    const toggle = await screen.findByRole('switch', { name: 'Show on plans and pricing' });
    expect((toggle as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId('deep-hub-public-readonly')).toBeTruthy();
    fireEvent.click(toggle);
    expect(system.set).not.toHaveBeenCalled();
  });

  it('hides the plan line switch from someone who cannot read platform settings', async () => {
    state.granted = new Set();
    renderPage();
    await screen.findByTestId('deep-availability-ADMINS');
    expect(screen.queryByTestId('deep-hub-public')).toBeNull();
  });
});
