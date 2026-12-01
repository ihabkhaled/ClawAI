import { ROUTE_PERMISSIONS } from '@/constants/route-permissions.constants';
import type { Permission, PlanFeature } from '@/enums';
import type { RouteRequirement } from '@/types';
import { stripLocaleFromPathname } from '@/utilities/locale.utility';

// Returns the requirement (Permission and/or PlanFeature) needed to view a
// given pathname, or null when the route is open to all authenticated users.
// ROUTE_PERMISSIONS is ordered longest-prefix-first, so the FIRST match is
// the most specific one. A prefix matches when the pathname equals it exactly
// OR begins with `${prefix}/`. The returned object only contains the keys
// declared on the matched entry — `permission` and `feature` are independent
// and either, both, or neither may be present.
export function requiredRequirementForPath(pathname: string): RouteRequirement | null {
  const match = ROUTE_PERMISSIONS.find(
    (entry) => pathname === entry.prefix || pathname.startsWith(`${entry.prefix}/`),
  );
  if (!match) {
    return null;
  }
  if (match.permission === undefined && match.feature === undefined) {
    return null;
  }
  return {
    ...(match.permission === undefined ? {} : { permission: match.permission }),
    ...(match.feature === undefined ? {} : { feature: match.feature }),
  };
}

/** The path of an address as ROUTE_PERMISSIONS writes it: no query, no fragment, no language. */
export function appPathOf(route: string): string {
  const path = route.split('#')[0]?.split('?')[0] ?? '';
  return stripLocaleFromPathname(path);
}

/** Whether the route gate lets an account with these checks open an address. */
export function isRouteOpenTo(
  route: string,
  canPermission: (permission: Permission) => boolean,
  canFeature: (feature: PlanFeature) => boolean,
): boolean {
  const required = requiredRequirementForPath(appPathOf(route));
  if (required === null) {
    return true;
  }
  if (required.permission !== undefined && !canPermission(required.permission)) {
    return false;
  }
  return required.feature === undefined || canFeature(required.feature);
}

// Back-compat shim: returns only the Permission required by a path, ignoring
// any feature gate. Existing callers (and the existing test suite) rely on
// this thin facade. New code should prefer `requiredRequirementForPath`.
export function requiredPermissionForPath(pathname: string): Permission | null {
  return requiredRequirementForPath(pathname)?.permission ?? null;
}
