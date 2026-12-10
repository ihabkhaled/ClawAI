// The one place this module imports `jsonwebtoken` directly (rules/13: every third-party
// library is wrapped). This service has no NestJS layer (CLAUDE.md: "do not introduce
// @nestjs/* here"), so `@claw/shared-auth`'s `AuthGuard` cannot run here. This mirrors its
// verification contract instead of writing a second one from scratch: same algorithm, audience,
// issuer and payload shape as `verifyUserAccessToken` in `@claw/shared-utilities`
// (rules/16, "one JWT model") — without importing that package's root entrypoint, which pulls in
// a `@nestjs/common` `Logger` at module-load time.
import jwt from 'jsonwebtoken';
import {
  JWT_ALGORITHM,
  USER_JWT_AUDIENCE,
  USER_JWT_ISSUER,
  USER_TOKEN_KIND,
} from '@claw/shared-constants';
import { UserRole, type UserAccessTokenPayload } from '@claw/shared-types';

function isUserRole(value: unknown): value is UserRole {
  return (
    value === UserRole.ADMIN ||
    value === UserRole.USER ||
    value === UserRole.OPERATOR ||
    value === UserRole.VIEWER
  );
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function isUserAccessTokenPayload(value: unknown): value is UserAccessTokenPayload {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    isNonEmptyString(record['sub']) &&
    isNonEmptyString(record['email']) &&
    isUserRole(record['role']) &&
    record['tokenKind'] === USER_TOKEN_KIND &&
    isNonEmptyString(record['sessionId']) &&
    // A token without an expiry would be valid for ever.
    typeof record['exp'] === 'number'
  );
}

/**
 * Verifies a user access token with the exact same algorithm/audience/issuer contract every
 * other service's `AuthGuard` enforces. Throws `jwt.JsonWebTokenError` (or a `TokenExpiredError`)
 * on anything invalid — callers map that to 401, never decode the token themselves.
 */
export function verifyAdminAccessToken(token: string, secret: string): UserAccessTokenPayload {
  const decoded = jwt.verify(token, secret, {
    algorithms: [JWT_ALGORITHM],
    audience: USER_JWT_AUDIENCE,
    issuer: USER_JWT_ISSUER,
  });
  if (!isUserAccessTokenPayload(decoded)) {
    throw new jwt.JsonWebTokenError('Invalid user access token payload');
  }
  return decoded;
}
