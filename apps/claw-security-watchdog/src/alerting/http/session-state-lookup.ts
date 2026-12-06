import { assertSafeRequestUrl } from '@claw/shared-utilities/url-guard';
import { getAuthServiceUrl, getInterServiceAuthToken } from '../config';
import { HttpError } from './http-error';

/** What a signed token cannot say about itself: auth-service's live view of its session. */
export interface SessionState {
  revoked: boolean;
  passwordChangeSatisfied: boolean;
}

export type SessionStateLookup = (sessionId: string) => Promise<SessionState>;

const LOOKUP_TIMEOUT_MS = 3_000;

function unavailable(): HttpError {
  return new HttpError(
    503,
    'SESSION_CHECK_UNAVAILABLE',
    'The session could not be checked right now. Please try again.',
  );
}

function isSessionState(value: unknown): value is SessionState {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate['revoked'] === 'boolean' &&
    typeof candidate['passwordChangeSatisfied'] === 'boolean'
  );
}

/**
 * Asks auth-service whether a session was revoked and whether its password change is satisfied
 * (`GET /api/v1/internal/sessions/:id/state`, service token). The watchdog holds no Redis access
 * and no revocation keys; auth-service owns them. Unlike the shared guard's Redis check, which
 * fails open, an admin surface that cannot get an answer refuses (503), never admits.
 * `@claw/shared-utilities/url-guard` only: the package root pulls in `@nestjs/common`.
 */
export async function lookupSessionState(
  sessionId: string,
  timeoutMs = LOOKUP_TIMEOUT_MS,
): Promise<SessionState> {
  const authServiceUrl = getAuthServiceUrl();
  const token = getInterServiceAuthToken();
  if (authServiceUrl === null || token === null) {
    throw unavailable();
  }
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, timeoutMs);
  try {
    const safeUrl = assertSafeRequestUrl(
      `${authServiceUrl}/api/v1/internal/sessions/${encodeURIComponent(sessionId)}/state`,
    );
    const response = await fetch(safeUrl, {
      method: 'GET',
      headers: { Authorization: `Service ${token}` },
      signal: controller.signal,
      redirect: 'error',
    });
    if (!response.ok) {
      throw unavailable();
    }
    const payload: unknown = await response.json().catch(() => null);
    if (!isSessionState(payload)) {
      throw unavailable();
    }
    return payload;
  } catch (error) {
    throw error instanceof HttpError ? error : unavailable();
  } finally {
    clearTimeout(timer);
  }
}
