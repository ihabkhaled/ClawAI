import type { AuthStoreState } from '@/types';

export const AUTH_INITIAL_STATE: AuthStoreState = {
  accessToken: null,
  user: null,
  isAuthenticated: false,
  persistent: true,
  signedInAt: null,
};

/** localStorage key every tab reads and writes the session under. */
export const AUTH_STORAGE_KEY = 'claw-auth-storage';

/**
 * A cookie with no expiry, so the browser drops it when it closes. A login
 * without "Remember me" ends when it is gone (ADR-106).
 */
export const AUTH_MARKER_COOKIE = 'claw-auth-token';

/** Web Locks name: one tab at a time may spend or replace the refresh cookie (ADR-106). */
export const AUTH_REFRESH_LOCK = 'claw-auth-refresh';

/** The two routes the HttpOnly refresh cookie is sent to (ADR-279). */
export const WEB_SESSION_REFRESH_PATH = '/auth/web-session/refresh';
export const WEB_SESSION_LOGOUT_PATH = '/auth/web-session/logout';

/** auth-service refuses a browser sign-in or cookie request without it: another site cannot send it. */
export const WEB_SESSION_HEADERS: Readonly<Record<string, string>> = { 'X-Claw-Web-Session': '1' };

/** A refresh that never answers must not hold the lock other tabs are waiting for. */
export const SESSION_REFRESH_TIMEOUT_MS = 30_000;

/** Waits between tries to restore the session after a reload; focus or reconnect starts them over. */
export const SESSION_RESTORE_RETRY_DELAYS_MS: readonly number[] = [1_000, 3_000, 10_000];

/** Keys an older web app persisted. Finding one means the stored session is deleted (ADR-279). */
export const LEGACY_STORED_TOKEN_KEYS: readonly string[] = ['accessToken', 'refreshToken'];

/**
 * A refresh answered with one of these means the session is over. Anything
 * else (offline after sleep, a 5xx, a timeout) says nothing about the session,
 * and logging out on it signed people out for a dropped connection.
 */
export const SESSION_ENDING_REFRESH_STATUSES: readonly number[] = [400, 401, 403];

/** sessionStorage key for the one-shot "you were banned" notice shown on the next sign-in page (ADR-200). */
export const BAN_NOTICE_STORAGE_KEY = 'claw.ban-notice';
