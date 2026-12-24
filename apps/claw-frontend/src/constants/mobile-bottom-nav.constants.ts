import { ROUTES } from '@/constants/routes.constants';
import { SIDEBAR_NAV_ITEMS } from '@/constants/sidebar.constants';
import type { MobileBottomNavItem } from '@/types/mobile-bottom-nav.types';

/** The primary destinations of the bottom bar. Their order here does not matter. */
const MOBILE_BOTTOM_NAV_HREFS: ReadonlySet<string> = new Set([
  ROUTES.CHAT,
  ROUTES.MODELS,
  ROUTES.CONTEXT,
  ROUTES.FILES,
]);

/**
 * The bottom bar's tabs, taken from the side navigation, so both menus always share one order, one
 * label and one icon. The renderer appends a "More" button for the full menu: it is not a route.
 */
export const MOBILE_BOTTOM_NAV_ITEMS: readonly MobileBottomNavItem[] = SIDEBAR_NAV_ITEMS.filter(
  (item) => MOBILE_BOTTOM_NAV_HREFS.has(item.href),
).map(({ href, icon, labelKey }) => ({ id: href, labelKey, icon, href }));
