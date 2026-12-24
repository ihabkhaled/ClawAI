import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MobileBottomNav } from '@/components/layout/mobile-bottom-nav';
import { MOBILE_BOTTOM_NAV_ITEMS, SIDEBAR_NAV_ITEMS } from '@/constants';
import { useSidebarStore } from '@/stores/sidebar.store';

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/hooks/common/use-app-pathname', () => ({ useAppPathname: () => '/chat' }));
vi.mock('@/hooks/auth/use-permissions', () => ({ usePermissions: () => ({ can: () => true }) }));
vi.mock('@/hooks/auth/use-plan-features', () => ({ usePlanFeatures: () => ({ has: () => true }) }));

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  useSidebarStore.setState({ isOpen: false });
});

describe('the bottom bar', () => {
  it('lists its tabs in the order, and with the labels, of the side navigation', () => {
    const tabs = MOBILE_BOTTOM_NAV_ITEMS.map((item) => item.href);
    const side = SIDEBAR_NAV_ITEMS.filter((item) => tabs.includes(item.href));

    expect(tabs).toEqual(['/chat', '/models', '/context', '/files']);
    expect(side.map(({ href, labelKey }) => ({ href, labelKey }))).toEqual(
      MOBILE_BOTTOM_NAV_ITEMS.map(({ href, labelKey }) => ({ href, labelKey })),
    );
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
