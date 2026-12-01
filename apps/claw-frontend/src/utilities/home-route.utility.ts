import { CHAT_HOME, DASHBOARD_HOME } from '@/constants/home-route.constants';
import { ROUTES } from '@/constants/routes.constants';
import { Permission } from '@/enums';
import type { UserProfile } from '@/types';
import type { HomeDestination } from '@/types/home-route.types';
import { localizeHref, parseLocaleFromPathname } from '@/utilities/locale.utility';
import { hasPermission } from '@/utilities/permissions.utility';
import { appPathOf } from '@/utilities/route-permission.utility';

/**
 * The one rule for "take me to the dashboard": it needs VIEW_DASHBOARD, which the ordinary USER
 * role does not hold, so everyone without it goes to Chat. Every link, button and redirect that
 * could lead to `/dashboard` asks here.
 */
export function resolveHomeDestination(canViewDashboard: boolean): HomeDestination {
  return canViewDashboard ? DASHBOARD_HOME : CHAT_HOME;
}

/** A remembered address (`returnTo`) as this account may follow it, in the same language. */
export function resolveRouteForUser(route: string, user: UserProfile | null): string {
  const path = appPathOf(route);
  const leadsToDashboard = path === ROUTES.DASHBOARD || path.startsWith(`${ROUTES.DASHBOARD}/`);
  if (!leadsToDashboard || hasPermission(user, Permission.VIEW_DASHBOARD)) {
    return route;
  }
  return localizeHref(CHAT_HOME.href, parseLocaleFromPathname(route));
}
