import { verifyAdminAccessToken } from '../../alerting/http/verify-admin-token.utility.js';
import type { AuthenticatedUser } from '../types/authenticated-user.type.js';

/**
 * This module no longer calls `jsonwebtoken` directly. It used to verify a bearer token with
 * `jwt.verify(token, secret)` and no algorithm/audience/issuer pinning and no closed-role check —
 * a sibling asymmetry with `alerting/http/verify-admin-token.utility.ts`'s hardened contract, and
 * a real auth-bypass risk: any token signed with the same shared `JWT_SECRET` for an unrelated
 * purpose, as long as it carried a `sub` and a `role` string, would have been accepted here.
 * Delegating to `verifyAdminAccessToken` gives this module the same algorithm/audience/issuer
 * pinning, the same `tokenKind`/`sessionId` requirement and the same closed `UserRole` set every
 * other service's `AuthGuard` enforces — one JWT model, not two.
 */
export class WatchdogTokenInvalidError extends Error {
  constructor() {
    super('Invalid or expired token');
    this.name = 'WatchdogTokenInvalidError';
  }
}

/**
 * Verifies a bearer access token against this platform's `JWT_SECRET`, the same secret and the
 * same hardened contract every other service's access token verification enforces. Throws
 * `WatchdogTokenInvalidError` on any failure (expired, wrong signature, wrong algorithm, wrong
 * audience/issuer, malformed, wrong claim shape) — never returns a partial or best-effort
 * identity.
 */
export function verifyWatchdogAccessToken(token: string, secret: string): AuthenticatedUser {
  try {
    const payload = verifyAdminAccessToken(token, secret);
    return { id: payload.sub, role: payload.role, email: payload.email };
  } catch {
    throw new WatchdogTokenInvalidError();
  }
}
