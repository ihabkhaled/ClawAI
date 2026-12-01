import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PortalContent } from '@/components/layout/portal-content';
import { ROUTE_PERMISSIONS } from '@/constants/route-permissions.constants';
import { PLAN_FEATURE_LABEL_KEYS } from '@/constants/upgrade-cta.constants';
import { Permission, PlanFeature, UserRole } from '@/enums';
import { Locale } from '@/enums/locale.enum';
import { getTranslation } from '@/lib/i18n/translations';
import { useAuthStore } from '@/stores/auth.store';
import type { UserProfile } from '@/types';

/**
 * Two refusals, two answers. A page the PLAN does not include offers the upgrade, in the words the
 * product already uses for a locked feature. A page the ROLE does not include says so and offers
 * the way back. Neither ever draws the page, not even for one render.
 */
let mockPathname = '/en/chat/compare';
const entitlements = vi.fn();

vi.mock('next/navigation', () => ({ usePathname: (): string => mockPathname }));
vi.mock('@/repositories/auth/auth.repository', () => ({
  authRepository: {
    entitlements: () => entitlements(),
    me: () => new Promise(() => undefined),
  },
}));
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string>) =>
      params?.['feature'] === undefined ? key : `${key}:${params['feature']}`,
  }),
}));

const PLAN_ROUTES = ROUTE_PERMISSIONS.flatMap((entry) =>
  entry.feature === undefined
    ? []
    : [{ prefix: entry.prefix, feature: entry.feature, permission: entry.permission }],
);
const EVERY_GRANT = PLAN_ROUTES.flatMap((route) =>
  route.permission === undefined ? [] : [route.permission],
);
const ALL_GATES = Object.fromEntries(Object.values(PlanFeature).map((gate) => [gate, true]));
const planWith = (featureGates: Record<string, boolean>) => (): Promise<unknown> =>
  Promise.resolve({ plan: { featureGates } });

let pageRenders = 0;
function ProtectedPage(): ReactElement {
  pageRenders += 1;
  return <p>protected page</p>;
}

function wrapper({ children }: { children: ReactNode }): ReactElement {
  return (
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {children}
    </QueryClientProvider>
  );
}

function open(path: string, permissions: Permission[], role = UserRole.USER): void {
  mockPathname = path;
  useAuthStore.getState().setAuth({
    accessToken: 'a',
    refreshToken: 'r',
    user: { id: 'u1', role, permissions } as unknown as UserProfile,
    persistent: true,
  });
  render(
    <PortalContent>
      <ProtectedPage />
    </PortalContent>,
    { wrapper },
  );
}

const upgradeLink = () => screen.queryByRole('link', { name: 'featureAccess.locked.upgrade' });

describe('a refused portal page', () => {
  beforeEach(() => {
    pageRenders = 0;
    entitlements.mockReset();
    entitlements.mockImplementation(planWith({}));
  });

  afterEach(() => useAuthStore.getState().clearAuth());

  it('covers Compare, the nine labs and plugins', () => {
    expect(PLAN_ROUTES.map((route) => route.prefix).sort()).toEqual(
      [
        '/chat/best-of-n',
        '/chat/compare',
        '/chat/consensus',
        '/chat/cost-ensemble',
        '/chat/decompose',
        '/chat/escalation',
        '/chat/pipeline',
        '/chat/repair',
        '/chat/role-pack',
        '/chat/verify',
        '/plugins',
      ].sort(),
    );
  });

  it.each(PLAN_ROUTES)(
    'offers the upgrade when only the plan lacks $prefix',
    async ({ prefix, feature }) => {
      open(`/en${prefix}`, EVERY_GRANT);

      await waitFor(() => expect(upgradeLink()).toHaveAttribute('href', '/plan'));
      expect(screen.getByTestId('route-plan-locked')).toHaveTextContent(
        `featureAccess.locked.title:${PLAN_FEATURE_LABEL_KEYS[feature]}`,
      );
      expect(screen.getByText('featureAccess.reason.PLAN_LOCKED')).toBeInTheDocument();
      expect(screen.queryByText('common.accessDeniedBody')).toBeNull();
      expect(pageRenders).toBe(0);
    },
  );

  it.each([
    ['a page only a role grants', '/en/connectors', EVERY_GRANT],
    ['a lab the role and the plan both lack', '/en/chat/verify', [Permission.CHAT_USE]],
    ['plugins the role lacks on a plan that has them', '/en/plugins', [Permission.CHAT_USE]],
  ])('keeps the role message and the way back for %s', async (_what, path, grants) => {
    if (path === '/en/plugins') {
      entitlements.mockImplementation(planWith(ALL_GATES));
    }
    open(path, grants);

    await waitFor(() => expect(screen.getByText('common.accessDeniedBody')).toBeInTheDocument());
    expect(screen.getByRole('link', { name: 'common.backToChat' })).toHaveAttribute(
      'href',
      '/chat',
    );
    expect(upgradeLink()).toBeNull();
    expect(pageRenders).toBe(0);
  });

  // A plan that could not be read is not a plan that lacks the feature.
  it('claims no plan lock when the plan could not be read', async () => {
    entitlements.mockImplementation(() => Promise.reject(new Error('503')));
    open('/en/chat/compare', EVERY_GRANT);

    await waitFor(() => expect(screen.getByText('common.accessDeniedBody')).toBeInTheDocument());
    expect(upgradeLink()).toBeNull();
    expect(pageRenders).toBe(0);
  });

  it('shows only the spinner while the plan is loading', () => {
    entitlements.mockImplementation(() => new Promise(() => undefined));
    open('/en/chat/compare', EVERY_GRANT);

    expect(screen.getByText('common.loading')).toBeInTheDocument();
    expect(upgradeLink()).toBeNull();
    expect(screen.queryByText('common.accessDeniedBody')).toBeNull();
    expect(pageRenders).toBe(0);
  });

  it('draws the page once the plan includes it', async () => {
    entitlements.mockImplementation(planWith(ALL_GATES));
    open('/en/chat/compare', EVERY_GRANT);

    await waitFor(() => expect(screen.getByText('protected page')).toBeInTheDocument());
    expect(upgradeLink()).toBeNull();
  });

  it('never refuses an administrator', async () => {
    open('/en/plugins', [], UserRole.ADMIN);

    await waitFor(() => expect(screen.getByText('protected page')).toBeInTheDocument());
    expect(upgradeLink()).toBeNull();
  });
});

describe.each(Object.values(Locale))('the upgrade offer in %s', (locale) => {
  it.each(PLAN_ROUTES)('has every sentence for $prefix', ({ feature }) => {
    const keys = [
      'featureAccess.locked.title',
      'featureAccess.reason.PLAN_LOCKED',
      'featureAccess.locked.upgrade',
      PLAN_FEATURE_LABEL_KEYS[feature],
    ] as const;
    for (const key of keys) {
      const text = getTranslation(locale, key as Parameters<typeof getTranslation>[1]);
      expect(text.trim().length, key).toBeGreaterThan(0);
      expect(text, key).not.toBe(key);
    }
    expect(getTranslation(locale, 'featureAccess.locked.title')).toContain('{feature}');
  });
});
