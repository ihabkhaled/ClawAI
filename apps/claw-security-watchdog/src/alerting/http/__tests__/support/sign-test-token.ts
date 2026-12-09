import jwt from 'jsonwebtoken';
import {
  JWT_ALGORITHM,
  USER_JWT_AUDIENCE,
  USER_JWT_ISSUER,
  USER_TOKEN_KIND,
} from '@claw/shared-constants';
import { UserRole } from '@claw/shared-types';

export const TEST_JWT_SECRET = 'test-secret-do-not-use-in-production';

/** Signs a token with the exact claims/algorithm/audience/issuer `verifyAdminAccessToken`
 *  (and every other service's `AuthGuard`) expects, for use in HTTP-layer tests only. */
export function signTestAccessToken(overrides: {
  sub?: string;
  email?: string;
  role?: UserRole;
  sessionId?: string;
  mustChangePassword?: boolean;
}): string {
  return jwt.sign(
    {
      sub: overrides.sub ?? 'user-1',
      email: overrides.email ?? 'admin@example.com',
      role: overrides.role ?? UserRole.ADMIN,
      tokenKind: USER_TOKEN_KIND,
      sessionId: overrides.sessionId ?? 'session-1',
      ...(overrides.mustChangePassword === true ? { mustChangePassword: true } : {}),
    },
    TEST_JWT_SECRET,
    {
      algorithm: JWT_ALGORITHM,
      audience: USER_JWT_AUDIENCE,
      issuer: USER_JWT_ISSUER,
      expiresIn: '1h',
    },
  );
}
