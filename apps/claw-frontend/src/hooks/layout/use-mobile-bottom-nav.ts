import { type FocusEvent, useCallback, useEffect, useRef } from 'react';

import type { SidebarItem } from '@/constants';
import { ROUTES } from '@/constants/routes.constants';
import { useAppPathname } from '@/hooks/common/use-app-pathname';
import { useSidebarVisibleItems } from '@/hooks/layout/use-sidebar-visible-items';
import { useTranslation } from '@/lib/i18n';
import { useSidebarStore } from '@/stores/sidebar.store';
import type { UseMobileBottomNavReturn } from '@/types';
import { resolveNavStripPosition } from '@/utilities/nav-strip-scroll.utility';

/**
 * Controller hook for the mobile bottom navigation bar.
 *
 * The tabs are the side menu's own visible entries, so order, permissions, plan
 * features and service state have one source. Chat is taken out to sit first; the
 * rest scroll in the middle. A group is active on any of its pages. The strip opens
 * at its start; when the active tab is further along, it rests on a tab's leading edge.
 */
export function useMobileBottomNav(): UseMobileBottomNavReturn {
  const pathname = useAppPathname();
  const toggleSidebar = useSidebarStore((state) => state.toggle);
  const isSidebarOpen = useSidebarStore((state) => state.isOpen);
  const { items: visible } = useSidebarVisibleItems();
  const scrollRef = useRef<HTMLUListElement>(null);
  const { locale, dir } = useTranslation();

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

  // Not `scrollIntoView`: it stops as soon as the tab shows, which leaves another one
  // half cut at the leading edge. Tabs change width with the language and the screen.
  useEffect(() => {
    const strip = scrollRef.current;
    if (!strip) {
      return undefined;
    }
    const align = (): void => {
      strip.style.paddingInlineEnd = '';
      const box = strip.getBoundingClientRect();
      const rtl = dir === 'rtl';
      const scrolled = Math.abs(strip.scrollLeft);
      const tabs = Array.from(strip.children, (tab) => {
        const rect = tab.getBoundingClientRect();
        const fromStart = rtl ? box.right - rect.right : rect.left - box.left;
        return { start: fromStart + scrolled, width: rect.width };
      });
      const activeIndex = Array.from(strip.children).findIndex((tab) =>
        tab.querySelector('[aria-current="page"]'),
      );
      const { offset, padEnd } = resolveNavStripPosition(
        tabs,
        activeIndex,
        strip.clientWidth,
        scrolled,
      );
      strip.style.paddingInlineEnd = padEnd > 0 ? `${padEnd}px` : '';
      strip.scrollLeft = rtl ? -offset : offset;
    };
    align();
    if (typeof ResizeObserver === 'undefined') {
      return undefined;
    }
    // A rotation, or the bar appearing on a narrowed window, changes what fits.
    const observer = new ResizeObserver(align);
    observer.observe(strip);
    return () => observer.disconnect();
  }, [pathname, items.length, locale, dir]);

  return { chat, items, scrollRef, revealFocused, toggleSidebar, isSidebarOpen, isActive };
}
