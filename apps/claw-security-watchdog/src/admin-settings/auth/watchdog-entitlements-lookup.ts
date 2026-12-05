import { assertSafeRequestUrl } from '@claw/shared-utilities/url-guard';

import { WatchdogHttpError } from '../types/http-route.types.js';

/**
 * The exact wire contract `@claw/shared-entitlements`'s `EntitlementsAdapter`
 * (every Nest service's `PermissionGuard`) calls —
 * `GET /api/v1/internal/users/:id/entitlements?enforceTrial=false`, service
 * token auth, `{ isAdmin, permissions }` on the answer.
 *
 * Reimplemented inline, rather than depending on `@claw/shared-entitlements`,
 * because that package's barrel also exports a Nest `PermissionGuard` that
 * imports `@nestjs/common`/`@nestjs/core` — and this service's own CLAUDE.md
 * is explicit that no `@nestjs/*` package may be introduced here. The
 * BEHAVIOUR is the same reuse: same endpoint, same query, same service-token
 * header, same fields read off the answer, same fail-closed-on-outage
 * semantics as `PermissionGuard.resolveMissing`.
 */

type EntitlementsLookupResult = {
  isAdmin: boolean;
  permissions: readonly string[];
};

function isEntitlementsLookupResult(value: unknown): value is EntitlementsLookupResult {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return typeof candidate['isAdmin'] === 'boolean' && Array.isArray(candidate['permissions']);
}

export async function fetchWatchdogEntitlements(
  authServiceUrl: string,
  interServiceAuthToken: string,
  userId: string,
  timeoutMs = 5_000,
): Promise<EntitlementsLookupResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, timeoutMs);
  try {
    // `@claw/shared-utilities/url-guard` only — the package root also exports a Nest-coupled
    // HTTP client (`@nestjs/common`), which this service's CLAUDE.md forbids introducing.
    const safeUrl = assertSafeRequestUrl(
      `${authServiceUrl}/api/v1/internal/users/${encodeURIComponent(userId)}/entitlements?enforceTrial=false`,
    );
    const response = await fetch(safeUrl, {
      method: 'GET',
      headers: { Authorization: `Service ${interServiceAuthToken}` },
      signal: controller.signal,
      redirect: 'error',
    });
    if (!response.ok) {
      throw new WatchdogHttpError(
        503,
        'ENTITLEMENTS_UNAVAILABLE',
        'Permissions could not be checked right now. Please try again.',
      );
    }
    const payload: unknown = await response.json().catch(() => null);
    if (!isEntitlementsLookupResult(payload)) {
      throw new WatchdogHttpError(
        503,
        'ENTITLEMENTS_UNAVAILABLE',
        'Permissions could not be checked right now. Please try again.',
      );
    }
    return payload;
  } catch (error) {
    if (error instanceof WatchdogHttpError) {
      throw error;
    }
    throw new WatchdogHttpError(
      503,
      'ENTITLEMENTS_UNAVAILABLE',
      'Permissions could not be checked right now. Please try again.',
    );
  } finally {
    clearTimeout(timer);
  }
}
