import { UserRole } from '@claw/shared-types';
import { getJwtSecret } from '../config';
import type { AuthenticatedAdmin } from '../types/alerting.types';
import { HttpError } from './http-error';
import { verifyAdminAccessToken } from './verify-admin-token.utility';

/**
 * Framework-free equivalent of `@claw/shared-auth`'s `AuthGuard` + `RolesGuard` stacked with
 * `@Roles(UserRole.ADMIN)` (rules/16, item 1 — "use the shared guard stack"). This service has
 * no NestJS layer to host those guards (see CLAUDE.md), so this reuses their verification
 * primitive directly and enforces the same role check.
 *
 * No finer-grained `@RequirePermissions` check runs here: no watchdog-specific entry exists yet
 * in the shared `Permission` enum (`packages/shared-types`, outside this module's scope), and
 * this service has no reachable `EntitlementsAdapter` HTTP client to resolve one even if it did.
 * Every admin route in this module is gated on the ADMIN role alone — a real, enforced check,
 * just a coarser one than the rest of the platform's permission catalog.
 */
export function authenticateAdminRequest(
  authorizationHeader: string | undefined,
): AuthenticatedAdmin {
  if (authorizationHeader === undefined) {
    throw new HttpError(401, 'UNAUTHORIZED', 'Missing authorization header');
  }
  const parts = authorizationHeader.split(' ');
  const token = parts[1];
  if (parts.length !== 2 || parts[0] !== 'Bearer' || token === undefined || token === '') {
    throw new HttpError(401, 'UNAUTHORIZED', 'Invalid authorization header format');
  }

  const secret = getJwtSecret();
  // Comparing a *reference* to the configured secret against `null` is a config-presence check,
  // not a value comparison that could leak timing information; the actual HMAC comparison runs
  // inside `jwt.verify` (a constant-time library routine). False positive for this rule.
  // eslint-disable-next-line security/detect-possible-timing-attacks
  if (secret === null) {
    throw new HttpError(503, 'AUTH_UNAVAILABLE', 'Authentication is not configured');
  }

  let payload: { sub: string; email: string; role: UserRole };
  try {
    payload = verifyAdminAccessToken(token, secret);
  } catch {
    throw new HttpError(401, 'UNAUTHORIZED', 'Invalid or expired token');
  }

  if (payload.role !== UserRole.ADMIN) {
    throw new HttpError(403, 'FORBIDDEN', 'Admin role required');
  }

  return { id: payload.sub, email: payload.email, role: payload.role };
}
