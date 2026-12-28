import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RegistrySettingsScopeNav } from '@/components/admin/registry-settings/registry-settings-scope-nav';
import { DeepResearchAdminMovedCard } from '@/components/research/deep/deep-research-admin-moved-card';
import { DeepResearchAdminNotice } from '@/components/research/deep/deep-research-admin-notice';
import { DeepResearchSettingsCard } from '@/components/settings/deep-research-settings-card';
import { Permission } from '@/enums';
import { DeepResearchAvailability, DeepResearchRefusal } from '@/enums/deep-research.enum';
import { deepResearchHubEn } from '@/lib/i18n/locales/deep-research-hub/en';
import { deepResearchJobsEn } from '@/lib/i18n/locales/deep-research-jobs/en';
import type { DeepResearchEligibility } from '@/types/deep-research.types';

const repository = vi.hoisted(() => ({ eligibility: vi.fn() }));
const state = vi.hoisted(() => ({ isAdmin: false, granted: new Set<string>() }));

vi.mock('@/repositories/research/deep-research.repository', () => ({
  deepResearchRepository: repository,
}));
vi.mock('@/hooks/auth/use-permissions', () => ({
  usePermissions: () => ({
    isAdmin: state.isAdmin,
    isSuperAdmin: false,
    can: (permission: string) => state.granted.has(permission),
    canAny: () => false,
  }),
}));

const text = (key: string, params?: Record<string, unknown>): string => {
  const dictionary = key.startsWith('deepResearchJobs.') ? deepResearchJobsEn : deepResearchHubEn;
  const value = key
    .split('.')
    .slice(1)
    .reduce<unknown>(
      (node, part) => (node as Record<string, unknown> | undefined)?.[part],
      dictionary,
    );
  return Object.entries(params ?? {}).reduce(
    (out, [name, param]) => out.replace(`{${name}}`, String(param)),
    typeof value === 'string' ? value : key,
  );
};
vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ locale: 'en', t: text }) }));

const eligible: DeepResearchEligibility = {
  available: true,
  reason: null,
  caps: null,
  monthlyJobs: 3,
  jobsUsedThisMonth: 1,
  estimatedMaxCostMicroUsd: 0,
  pricesSet: false,
  allowance: {
    size: 'STANDARD',
    limit: 5,
    used: 2,
    remaining: 3,
    priceMicroUsd: 1_000_000,
    creditAvailableMicroUsd: 0,
    exempt: false,
    blockedBy: null,
  },
};

describe('the admin notice on the Deep research page', () => {
  it('says it is off and links to the switch', () => {
    render(<DeepResearchAdminNotice t={text} availability={DeepResearchAvailability.OFF} />);
    expect(screen.getByTestId('deep-admin-off-notice').textContent).toContain(
      'Deep research is off',
    );
    expect(screen.getByTestId('deep-admin-notice-link').getAttribute('href')).toBe(
      '/research/deep-settings',
    );
  });

  it('says only admins see it in the preview state', () => {
    render(<DeepResearchAdminNotice t={text} availability={DeepResearchAvailability.ADMINS} />);
    expect(screen.getByTestId('deep-admin-preview-notice').textContent).toContain('Admins only');
  });

  it.each([DeepResearchAvailability.EVERYONE, null, undefined])('draws nothing for %s', (value) => {
    const { container } = render(<DeepResearchAdminNotice t={text} availability={value} />);
    expect(container.innerHTML).toBe('');
  });
});

describe('the moved card on the research budgets page', () => {
  it('points to the settings hub', () => {
    render(<DeepResearchAdminMovedCard />);
    expect(screen.getByText('Open Deep research settings').closest('a')?.getAttribute('href')).toBe(
      '/research/deep-settings',
    );
  });
});

describe('every settings area can be opened from Admin, Settings', () => {
  it('links every scope, the research scope included, and marks the open one', () => {
    render(<RegistrySettingsScopeNav scope="research" t={text} />);
    const names = [
      'auth',
      'payment',
      'routing',
      'chat',
      'threads',
      'thread-generation',
      'file',
      'filegen',
      'delivery',
      'platform-media',
      'research',
      'watchdog',
    ];
    for (const name of names) {
      expect(screen.getByTestId(`registry-scope-${name}`).getAttribute('href')).toBe(
        `/admin/settings/${name}`,
      );
    }
    // A plain name, not the word the setting keys start with.
    expect(screen.getByTestId('registry-scope-filegen')).toHaveTextContent('Creating files');
    expect(screen.getByTestId('registry-scope-research').getAttribute('aria-current')).toBe('page');
    expect(screen.getByTestId('registry-scope-auth').getAttribute('aria-current')).toBeNull();
  });
});

describe('the Deep research line on the user settings page', () => {
  const renderCard = (): void => {
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <DeepResearchSettingsCard />
      </QueryClientProvider>,
    );
  };

  beforeEach(() => {
    vi.clearAllMocks();
    state.isAdmin = false;
    state.granted = new Set([Permission.RESEARCH_USE]);
  });

  it('shows what is left this month and links to the page when it is on', async () => {
    repository.eligibility.mockResolvedValue(eligible);
    renderCard();
    expect(await screen.findByTestId('settings-deep-research')).toBeTruthy();
    expect(screen.getByTestId('settings-deep-research-allowance').textContent).toContain('3');
    expect(screen.getByText('Open Deep research').closest('a')?.getAttribute('href')).toBe(
      '/deep-research',
    );
  });

  it.each([
    ['off', { available: false, reason: DeepResearchRefusal.SWITCHED_OFF }],
    ['not on the plan', { available: false, reason: DeepResearchRefusal.NOT_ON_PLAN }],
    ['busy', { available: false, reason: DeepResearchRefusal.QUEUE_FULL }],
  ])('draws nothing for a person it is %s for', async (_name, patch) => {
    repository.eligibility.mockResolvedValue({ ...eligible, ...patch });
    renderCard();
    await vi.waitFor(() => expect(repository.eligibility).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByTestId('settings-deep-research')).toBeNull();
  });

  it('draws nothing and asks nothing for a role that cannot use research', async () => {
    state.granted = new Set();
    renderCard();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(repository.eligibility).not.toHaveBeenCalled();
    expect(screen.queryByTestId('settings-deep-research')).toBeNull();
  });
});
