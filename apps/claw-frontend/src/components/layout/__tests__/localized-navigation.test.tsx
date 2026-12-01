import { render, renderHook, screen } from '@testing-library/react';
import { Globe, Search } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';

import { SidebarNavItem } from '@/components/layout/sidebar-nav-item';
import type { SidebarItem } from '@/constants/sidebar.constants';
import { useAppPathname } from '@/hooks/common/use-app-pathname';

// What the browser really reports: the address carries the language, the navigation does not.
vi.mock('next/navigation', () => ({ usePathname: () => '/ar/research/governance' }));
vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const RESEARCH: SidebarItem = {
  labelKey: 'nav.research',
  href: '/research/runs',
  icon: Search,
  children: [
    { labelKey: 'nav.researchGovernance', href: '/research/governance', icon: Globe },
    { labelKey: 'nav.researchRuns', href: '/research/runs', icon: Search },
  ],
};

describe('navigation on a language-prefixed address', () => {
  it('compares paths without the language', () => {
    const { result } = renderHook(() => useAppPathname());

    expect(result.current).toBe('/research/governance');
  });

  // WCAG 1.3.1 / 4.1.2: the current page must be exposed, not only coloured.
  it('opens the group of the current page and marks exactly that entry', () => {
    render(<SidebarNavItem item={RESEARCH} />);

    const current = screen.getAllByRole('link').filter((link) => link.hasAttribute('aria-current'));
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveAttribute('href', '/research/governance');
    expect(current[0]).toHaveAttribute('aria-current', 'page');
  });
});
