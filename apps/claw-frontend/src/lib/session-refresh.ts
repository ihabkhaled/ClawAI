import axios from 'axios';

import { API_BASE_URL } from '@/constants/api.constants';
import {
  AUTH_REFRESH_LOCK,
  SESSION_ENDING_REFRESH_STATUSES,
  SESSION_REFRESH_TIMEOUT_MS,
  WEB_SESSION_HEADERS,
  WEB_SESSION_REFRESH_PATH,
} from '@/constants/auth.constants';
import { useAuthStore } from '@/stores/auth.store';
import type { RefreshResponse } from '@/types/auth.types';
import { getAccessToken } from '@/utilities/api.utility';
import { readStoredSession } from '@/utilities/auth-session.utility';
import { banNoticeFromResponse, storeBanNotice } from '@/utilities/ban-notice.utility';

let inFlight: Promise<string | null> | null = null;

/**
 * A working access token after a 401 or a reload, or null when the session really ended. The
 * refresh token is an HttpOnly cookie: the browser sends it, this code never sees it (ADR-279).
 *
 * Every open tab shares that cookie, and the server rotates it on use. Two tabs spending it
 * together used to look like theft and signed both out (ADR-106). So:
 * - one refresh per tab (callers join the one in flight);
 * - one tab at a time, through the Web Locks API, so the next tab sends the rotated cookie;
 * - a token this tab already got is used instead of refreshing again.
 *
 * Throws when the refresh could not be attempted, for example offline or on
 * a 5xx. The session is not over then, and the caller keeps it.
 */
export function refreshSession(staleAccessToken: string | null): Promise<string | null> {
  inFlight ??= withSessionLock(() => refreshUnderLock(staleAccessToken)).finally(() => {
    inFlight = null;
  });
  return inFlight;
}

/**
 * The token to send now. After a reload there is none in memory, so it is asked for first. Null when
 * nobody is signed in, or the server cannot be reached.
 */
export async function ensureAccessToken(): Promise<string | null> {
  const current = getAccessToken();
  if (current !== null || readStoredSession()?.isAuthenticated !== true) {
    return current;
  }
  return refreshSession(null).catch(() => null);
}

/** The token a request was sent with, from its Authorization header. */
export function bearerTokenOf(header: unknown): string | null {
  return typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7) : null;
}

/** One tab at a time: a sign-in, a sign-out and a refresh all replace the same cookie. */
export function withSessionLock<T>(task: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && 'locks' in navigator) {
    return navigator.locks.request(AUTH_REFRESH_LOCK, task);
  }
  return task();
}

async function refreshUnderLock(staleAccessToken: string | null): Promise<string | null> {
  const current = getAccessToken();
  if (current !== null && current !== staleAccessToken) {
    return current;
  }
  const session = readStoredSession();
  if (session?.isAuthenticated !== true) {
    return null;
  }
  return attemptRefresh(session.signedInAt, true);
}

async function attemptRefresh(
  signedInAt: number | null,
  mayRetry: boolean,
): Promise<string | null> {
  try {
    return await requestAccessToken(signedInAt);
  } catch (error) {
    if (!endsSession(error)) {
      throw error;
    }
    keepBanNotice(error);
    // Another tab signed in again while this refresh was failing: its cookie is in place now.
    const latest = readStoredSession();
    if (mayRetry && latest?.isAuthenticated === true && latest.signedInAt !== signedInAt) {
      return attemptRefresh(latest.signedInAt, false);
    }
    return null;
  }
}

async function requestAccessToken(signedInAt: number | null): Promise<string | null> {
  const { data } = await axios.post<RefreshResponse>(
    `${API_BASE_URL}${WEB_SESSION_REFRESH_PATH}`,
    undefined,
    { headers: WEB_SESSION_HEADERS, withCredentials: true, timeout: SESSION_REFRESH_TIMEOUT_MS },
  );
  const { accessToken } = data.tokens;
  useAuthStore.getState().setAccessToken(accessToken, signedInAt);
  return getAccessToken() === accessToken ? accessToken : null;
}

// A ban ends the session with a coded reply; keep it so the sign-in page can explain (ADR-200).
function keepBanNotice(error: unknown): void {
  const ban = axios.isAxiosError(error) ? banNoticeFromResponse(error.response?.data) : null;
  if (ban !== null) {
    storeBanNotice(ban);
  }
}

function endsSession(error: unknown): boolean {
  return (
    axios.isAxiosError(error) &&
    error.response !== undefined &&
    SESSION_ENDING_REFRESH_STATUSES.includes(error.response.status)
  );
}
