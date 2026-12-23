import { INCIDENT_ADMIN_ROUTE } from '../../incidents/constants/incident-routes.constants';
import { INCIDENT_ADMIN_DENIED_TARGET_MAX } from '../constants/incident-admin.constants';

/** Whether an exception is a 403: the answer of the role and permission guards. */
export function isForbidden(exception: unknown): boolean {
  return (
    typeof exception === 'object' &&
    exception !== null &&
    'getStatus' in exception &&
    typeof exception.getStatus === 'function' &&
    exception.getStatus() === 403
  );
}

/**
 * `METHOD route-pattern`, from the matched route and never from the URL the caller typed, so no caller text reaches the
 * audit table. A request that matched no pattern is named by the admin prefix.
 */
export function adminDeniedTarget(method: unknown, route: unknown): string {
  const path =
    typeof route === 'object' && route !== null && 'path' in route ? route.path : undefined;
  const pattern = typeof path === 'string' ? path : INCIDENT_ADMIN_ROUTE;
  const verb = typeof method === 'string' ? method.toUpperCase() : 'UNKNOWN';
  return `${verb} ${pattern}`.slice(0, INCIDENT_ADMIN_DENIED_TARGET_MAX);
}
