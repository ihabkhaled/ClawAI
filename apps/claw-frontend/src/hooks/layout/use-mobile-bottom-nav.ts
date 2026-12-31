import { type FocusEvent, useCallback, useEffect, useRef } from 'react';

import type { SidebarItem } from '@/constants';
import { ROUTES } from '@/constants/routes.constants';
import { useAppPathname } from '@/hooks/common/use-app-pathname';
import { useSidebarVisibleItems } from '@/hooks/layout/use-sidebar-visible-items';
import { useSidebarStore } from '@/stores/sidebar.store';
import type { UseMobileBottomNavReturn } from '@/types';

/**
 * Controller hook for the mobile bottom navigation bar.
 *
 * The tabs are the side menu's own visible entries, so order, permissions, plan
 * features and service state have one source. Chat is taken out to sit first; the
 * rest scroll in the middle. A group is active on any of its pages, and the active
 * tab is scrolled into view.
 */
export function useMobileBottomNav(): UseMobileBottomNavReturn {
  const pathname = useAppPathname();
  const toggleSidebar = useSidebarStore((state) => state.toggle);
  const isSidebarOpen = useSidebarStore((state) => state.isOpen);
  const { items: visible } = useSidebarVisibleItems();
  const scrollRef = useRef<HTMLUListElement>(null);

  const chat = visible.find((item) => item.href === ROUTES.CHAT);
  const items = visible.filter((item) => item.href !== ROUTES.CHAT);

  const isActive = useCallback(
    (item: SidebarItem): boolean =>
      [item, ...(item.children ?? [])].some(
        ({ href }) => pathname === href || pathname.startsWith(`${href}/`),
      ),
    [pathname],
  );

  // A browser scrolls a focused tab into view only when it is wholly hidden.
  const revealFocused = useCallback((event: FocusEvent<HTMLElement>): void => {
    event.target.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, []);

  useEffect(() => {
    scrollRef.current
      ?.querySelector('[aria-current="page"]')
      ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [pathname, items.length]);

  return { chat, items, scrollRef, revealFocused, toggleSidebar, isSidebarOpen, isActive };
}
