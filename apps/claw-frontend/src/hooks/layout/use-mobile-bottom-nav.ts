import { useCallback, useMemo } from 'react';

import { MOBILE_BOTTOM_NAV_ITEMS } from '@/constants/mobile-bottom-nav.constants';
import { usePermissions } from '@/hooks/auth/use-permissions';
import { usePlanFeatures } from '@/hooks/auth/use-plan-features';
import { useAppPathname } from '@/hooks/common/use-app-pathname';
import { useSidebarStore } from '@/stores/sidebar.store';
import type { MobileBottomNavItem, UseMobileBottomNavReturn } from '@/types';
import { filterMobileBottomNavItems } from '@/utilities/sidebar-visibility.utility';

/**
 * Controller hook for the mobile bottom navigation bar.
 *
 * Wires three pieces of state together for the renderer:
 * - `pathname`         current route (used to compute active state),
 * - `toggleSidebar`    opens the full sidebar drawer, or closes it (the "More" button),
 * - `isSidebarOpen`    whether that drawer is open now,
 * - `isActive(href)`   exact or descendant match against the current route.
 *
 * Active matching mirrors the sidebar's `SidebarNavItem` logic: a tab whose
 * href is a prefix of the current path (e.g. `/chat` for `/chat/abc-123`) is
 * still rendered active. This means the Chat tab stays highlighted on any
 * `/chat/...` sub-route.
 */
export function useMobileBottomNav(): UseMobileBottomNavReturn {
  const pathname = useAppPathname();
  const toggleSidebar = useSidebarStore((state) => state.toggle);
  const isSidebarOpen = useSidebarStore((state) => state.isOpen);
  const { can } = usePermissions();
  const { has } = usePlanFeatures();

  const items = useMemo<MobileBottomNavItem[]>(
    () => filterMobileBottomNavItems(MOBILE_BOTTOM_NAV_ITEMS, can, has),
    [can, has],
  );

  const isActive = useCallback(
    (href: string): boolean => pathname === href || pathname.startsWith(`${href}/`),
    [pathname],
  );

  return { items, pathname, toggleSidebar, isSidebarOpen, isActive };
}
