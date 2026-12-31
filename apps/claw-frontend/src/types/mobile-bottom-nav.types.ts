import type { FocusEvent, RefObject } from 'react';

import type { SidebarItem } from '@/constants/sidebar.constants';

/**
 * Return shape for the mobile bottom-nav controller hook.
 */
export type UseMobileBottomNavReturn = {
  revealFocused: (event: FocusEvent<HTMLElement>) => void;
  /** The Chat entry, fixed first. Absent when the side menu does not list it. */
  chat: SidebarItem | undefined;
  /** Every other entry the side menu lists for this user, in its order. */
  items: readonly SidebarItem[];
  /** The scrolling list, so the active tab can be brought into view. */
  scrollRef: RefObject<HTMLUListElement | null>;
  /** Opens the full sidebar, or closes it when it is open (the "More" button). */
  toggleSidebar: () => void;
  /** Whether the full sidebar is open now. */
  isSidebarOpen: boolean;
  /** Whether an entry, or one of its pages, is the current route. */
  isActive: (item: SidebarItem) => boolean;
};

/**
 * Props for a single tab inside the mobile bottom nav. The "More" button
 * does NOT use this shape — it is rendered separately because it triggers a
 * sidebar open rather than navigating to a route.
 */
export type MobileBottomNavLinkProps = {
  item: SidebarItem;
  isActive: boolean;
};

/** One tab of the scrolling strip, measured from the strip's reading-order start. */
export type NavStripTab = {
  start: number;
  width: number;
};

/** Where the strip should rest, and the room it needs after its last tab to get there. */
export type NavStripPosition = {
  offset: number;
  padEnd: number;
};
