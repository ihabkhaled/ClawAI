import {
  readAuthServiceUrl,
  readInterServiceAuthToken,
  readJwtSecret,
} from '../env/watchdog-admin-env.js';
import { WatchdogHttpError } from '../types/http-route.types.js';
import type { AuthenticatedUser } from '../types/authenticated-user.type.js';
import { fetchWatchdogEntitlements } from './watchdog-entitlements-lookup.js';
import {
  verifyWatchdogAccessToken,
  WatchdogTokenInvalidError,
} from './verify-watchdog-access-token.js';

/**
 * Must equal `@claw/shared-types` `Permission.ADMIN_SECURITY_WATCHDOG_MANAGE`
 * and `UserRole.ADMIN` exactly (plain string values — enums with string
 * members compile to their literal value on the wire). Kept as a local
 * literal instead of importing `@claw/shared-types` so this module adds no
 * dependency beyond what this one check needs; if this service later takes
 * that package as a dependency for an unrelated reason, switch these two
 * constants to the real enum members instead of leaving a second copy.
 */
const ADMIN_ROLE = 'ADMIN';
const ADMIN_SECURITY_WATCHDOG_MANAGE_PERMISSION = 'ADMIN_SECURITY_WATCHDOG_MANAGE';

function parseBearerToken(authorizationHeader: string | undefined): string {
  if (authorizationHeader === undefined) {
    throw new WatchdogHttpError(401, 'UNAUTHORIZED', 'Missing authorization header');
  }
  const parts = authorizationHeader.split(' ');
  if (parts.length !== 2 || parts[0] !== 'Bearer' || parts[1] === undefined || parts[1] === '') {
    throw new WatchdogHttpError(401, 'UNAUTHORIZED', 'Invalid authorization header format');
  }
  return parts[1];
}

/**
 * The admin-auth guard, reimplemented as a plain function because this
 * service has no NestJS DI container (`CLAUDE.md`: "do not introduce
 * `@nestjs/*` here"). It mirrors `PermissionGuard.canActivate` exactly:
 *
 * 1. Verify the bearer token (401 on anything wrong).
 * 2. An `ADMIN`-role token is let through BEFORE any network call, same as
 *    every Nest `PermissionGuard` — admins keep working even if auth-service
 *    is unreachable.
 * 3. Anyone else is checked against auth-service's own entitlements, which
 *    is the admin-editable role→permission matrix, never a local allow-list.
 * 4. A lookup failure fails CLOSED with 503, never a silent 403 or a silent
 *    allow — an outage must never read the same as "this role lacks the
 *    permission", and must never grant access either.
 */
export async function assertWatchdogAdminPermission(
  authorizationHeader: string | undefined,
): Promise<AuthenticatedUser> {
  const token = parseBearerToken(authorizationHeader);

  let user: AuthenticatedUser;
  try {
    user = verifyWatchdogAccessToken(token, readJwtSecret());
  } catch (error) {
    if (error instanceof WatchdogTokenInvalidError) {
      throw new WatchdogHttpError(401, 'UNAUTHORIZED', 'Invalid or expired token');
    }
    throw error;
  }

  if (user.role === ADMIN_ROLE) {
    return user;
  }

  const entitlements = await fetchWatchdogEntitlements(
    readAuthServiceUrl(),
    readInterServiceAuthToken(),
    user.id,
  );

  if (
    entitlements.isAdmin ||
    entitlements.permissions.includes(ADMIN_SECURITY_WATCHDOG_MANAGE_PERMISSION)
  ) {
    return user;
  }

  throw new WatchdogHttpError(
    403,
    'INSUFFICIENT_PERMISSIONS',
    `Missing permission: ${ADMIN_SECURITY_WATCHDOG_MANAGE_PERMISSION}`,
    { requiredPermissions: [ADMIN_SECURITY_WATCHDOG_MANAGE_PERMISSION] },
  );
}
