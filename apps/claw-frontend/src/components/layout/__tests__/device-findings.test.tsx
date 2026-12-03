import { ProductFeature } from '@claw/shared-types';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { AdminRoleFeatureAccess } from '@/components/admin/feature-access/admin-role-feature-access';
import { HighlightTermsNotice } from '@/components/highlights/highlight-terms-notice';
import { Breadcrumb } from '@/components/layout/breadcrumb';
import { GpuBadge } from '@/components/layout/gpu-badge';
import { Topbar } from '@/components/layout/topbar';
import { Toaster } from '@/components/ui/toaster';

// Defects found by production device testing on 2026-12-03 (landscape phones and tablets).

const hasGpu = vi.fn(() => false);

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key, locale: 'en', dir: 'ltr' }),
}));
vi.mock('next/link', () => ({
  default: ({ children, href, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock('@/hooks/layout/use-breadcrumb', () => ({
  useBreadcrumb: () => [
    { label: 'Administration', href: '/admin', isCurrent: false },
    { label: 'Highlight Studio', href: '/admin/highlights', isCurrent: true },
  ],
}));
vi.mock('@/hooks/layout/use-gpu-badge', () => ({
  useGpuBadge: () => ({ canView: true, hasGpu: hasGpu(), vendor: 'nvidia', vramGb: 8 }),
}));
vi.mock('@/hooks/admin/feature-access/use-admin-role-feature-access', () => ({
  useAdminRoleFeatureAccess: () => ({
    t: (key: string) => key,
    canReadRoles: true,
    isLoading: false,
    isError: false,
    retry: vi.fn(),
    rows: [{ roleId: 'r1', name: 'Editors', href: '/admin/roles/r1', isAllowed: true }],
  }),
}));
vi.mock('@/hooks/layout/use-topbar-title', () => ({ useTopbarTitle: () => 'Highlight Studio' }));
vi.mock('@/stores/sidebar.store', () => ({ useSidebarStore: () => ({ toggle: vi.fn() }) }));
vi.mock('@/components/common/currency-switcher', () => ({ CurrencySwitcher: () => null }));
vi.mock('@/components/layout/global-search', () => ({ GlobalSearch: () => null }));
vi.mock('@/components/layout/locale-switcher', () => ({ LocaleSwitcher: () => null }));
vi.mock('@/components/layout/theme-switcher', () => ({ ThemeSwitcher: () => null }));
vi.mock('@/components/layout/topbar-feedback-button', () => ({
  TopbarFeedbackButton: () => null,
}));
vi.mock('@/components/layout/topbar-overflow-menu', () => ({ TopbarOverflowMenu: () => null }));
vi.mock('@/components/layout/user-menu', () => ({ UserMenu: () => null }));
vi.mock('@/components/notifications/notification-bell', () => ({
  NotificationBell: () => null,
}));
vi.mock('@/components/tour/tour-launcher', () => ({ TourLauncher: () => null }));

describe('the top bar on a touch screen', () => {
  // `.truncate` is relaxed to wrap-anywhere on touch, which stacked the title one letter per line.
  it('clips the page title on one line instead of wrapping it', () => {
    render(<Topbar />);
    const title = screen.getByRole('heading', { level: 1 });

    expect(title).toHaveClass('truncate-fixed', 'min-w-0');
    expect(title).not.toHaveClass('truncate');
  });

  it('clips each breadcrumb link the same way', () => {
    render(<Breadcrumb />);
    const link = screen.getByRole('link', { name: 'Administration' });

    expect(link).toHaveClass('truncate-fixed');
    expect(link).not.toHaveClass('truncate');
  });

  it('names the breadcrumb landmark in the language of the page', () => {
    render(<Breadcrumb />);

    expect(
      screen.getByRole('navigation', { name: 'accessibility.breadcrumb' }),
    ).toBeInTheDocument();
  });

  it('names the toast region in the language of the page', () => {
    render(<Toaster />);

    expect(
      screen.getByRole('region', { name: 'accessibility.notifications (F8)' }),
    ).toBeInTheDocument();
  });
});

describe('tap targets of at least 44px on touch', () => {
  const expectTouchTarget = (element: HTMLElement): void => {
    expect(element).toHaveClass('touch:inline-flex', 'touch:min-h-11', 'touch:items-center');
  };

  it('covers the three YouTube terms links', () => {
    render(<HighlightTermsNotice t={(key: string) => key} />);
    const links = screen.getAllByRole('link');

    expect(links).toHaveLength(3);
    for (const link of links) {
      expectTouchTarget(link);
    }
  });

  it('covers a role link on the admin feature access page', () => {
    render(<AdminRoleFeatureAccess feature={ProductFeature.HIGHLIGHTS} />);

    expectTouchTarget(screen.getByRole('link', { name: 'Editors' }));
  });

  it.each([false, true])('covers the sidebar GPU pill (gpu: %s)', (present) => {
    hasGpu.mockReturnValue(present);
    render(<GpuBadge />);

    expect(screen.getByTestId('sidebar-gpu-pill')).toHaveClass('touch:min-h-11');
  });
});
