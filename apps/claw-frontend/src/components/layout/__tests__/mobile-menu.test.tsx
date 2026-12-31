import { fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MobileBottomNav } from '@/components/layout/mobile-bottom-nav';
import { ROUTES } from '@/constants';
import { Permission, type PlanFeature } from '@/enums';
import { useSidebarVisibleItems } from '@/hooks/layout/use-sidebar-visible-items';
import { useSidebarStore } from '@/stores/sidebar.store';

const account = {
  permissions: null as Permission[] | null,
  features: null as PlanFeature[] | null,
  isSuperAdmin: false,
  pathname: '/chat',
  servicesUp: true,
};

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/hooks/common/use-app-pathname', () => ({ useAppPathname: () => account.pathname }));
vi.mock('@/hooks/auth/use-permissions', () => ({
  usePermissions: () => ({
    can: (permission: Permission) => account.permissions?.includes(permission) ?? true,
    isSuperAdmin: account.isSuperAdmin,
  }),
}));
vi.mock('@/hooks/auth/use-plan-features', () => ({
  usePlanFeatures: () => ({
    has: (feature: PlanFeature) => account.features?.includes(feature) ?? true,
  }),
}));
vi.mock('@/hooks/health/use-service-availability', () => ({
  useServiceAvailability: () => ({ health: { services: [] }, isLoading: account.servicesUp }),
}));
vi.mock('@/hooks/feature-access/use-feature-access', async () => ({
  useFeatureAccess: (await import('@/test/fixtures/feature-access.fixture')).allowedFeatureAccess,
}));
vi.mock('@/hooks/research/use-deep-research-offered', () => ({
  useDeepResearchEntry: () => ({ offered: true, hasHistory: false, availability: null }),
}));

const ACCOUNTS: [string, Permission[] | null, PlanFeature[] | null, boolean][] = [
  ['super administrator', null, null, true],
  ['administrator', null, null, false],
  ['user on a full plan', [Permission.CHAT_USE, Permission.FILES_USE], null, false],
  ['user on an empty plan', [Permission.CHAT_USE], [], false],
];

function hrefsIn(element: HTMLElement): (string | null)[] {
  return within(element)
    .queryAllByRole('link')
    .map((link) => link.getAttribute('href'));
}

beforeEach(() => {
  Object.assign(account, {
    permissions: null,
    features: null,
    isSuperAdmin: false,
    pathname: '/chat',
    servicesUp: true,
  });
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  useSidebarStore.setState({ isOpen: false });
});

describe('the bottom bar', () => {
  it.each(ACCOUNTS)(
    'shows Chat, then the side menu of a %s in its order, then More',
    (_name, permissions, features, isSuperAdmin) => {
      Object.assign(account, { permissions, features, isSuperAdmin });
      const side = renderHook(() => useSidebarVisibleItems()).result.current.items.map(
        (item) => item.href,
      );
      render(<MobileBottomNav />);
      const nav = screen.getByRole('navigation');
      const middle = within(nav).getByRole('list');

      expect(hrefsIn(middle)).toEqual(side.filter((href) => href !== ROUTES.CHAT));
      expect(hrefsIn(nav)).toEqual([ROUTES.CHAT, ...hrefsIn(middle)]);
      const controls = nav.querySelectorAll('a, button');
      expect(controls[controls.length - 1]).toHaveAccessibleName('nav.more');
    },
  );

  it('scrolls only the middle, and keeps Chat and More outside it', () => {
    render(<MobileBottomNav />);
    const middle = screen.getByRole('list');

    expect(middle.className.split(' ')).toEqual(
      expect.arrayContaining(['overflow-x-auto', 'min-w-0', 'flex-1']),
    );
    expect(middle).not.toContainElement(screen.getByRole('link', { name: 'nav.chat' }));
    expect(middle).not.toContainElement(screen.getByRole('button', { name: 'nav.more' }));
  });

  it('marks a group as current on one of its pages', () => {
    account.pathname = ROUTES.RESEARCH_PROVIDERS;
    render(<MobileBottomNav />);

    expect(screen.getByRole('link', { name: 'nav.research' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('does not link a page whose service is down, as the side menu does not', () => {
    account.servicesUp = false;
    render(<MobileBottomNav />);

    expect(screen.queryByRole('link', { name: 'nav.models' })).toBeNull();
    expect(screen.getByText('nav.models').closest('[aria-disabled="true"]')).not.toBeNull();
  });

  it('opens the menu with More and closes it with a second press', () => {
    render(<MobileBottomNav />);
    const more = screen.getByRole('button', { name: 'nav.more' });

    fireEvent.click(more);
    expect(useSidebarStore.getState().isOpen).toBe(true);
    expect(more).toHaveAttribute('aria-expanded', 'true');

    fireEvent.click(more);
    expect(useSidebarStore.getState().isOpen).toBe(false);
    expect(more).toHaveAttribute('aria-expanded', 'false');
  });
});
