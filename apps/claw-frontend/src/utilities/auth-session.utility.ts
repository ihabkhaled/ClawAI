/**
 * The part of the session that lives in browser storage. It names the account and says whether it is
 * signed in. It never holds a token (ADR-279): any script on the page can read this storage.
 */
import { AUTH_STORAGE_KEY, LEGACY_STORED_TOKEN_KEYS } from '@/constants/auth.constants';
import type { AuthStoreState, StoredSession } from '@/types/store.types';
import { clearBrowserSessionMarker } from '@/utilities/auth-session-cookie.utility';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function readPersistedState(): Record<string, unknown> | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(AUTH_STORAGE_KEY) ?? 'null');
    return isRecord(parsed) && isRecord(parsed['state']) ? parsed['state'] : null;
  } catch {
    return null;
  }
}

function toStoredSession(state: Record<string, unknown> | null): StoredSession {
  const signedInAt = state?.['signedInAt'];
  return {
    isAuthenticated: state?.['isAuthenticated'] === true,
    persistent: state?.['persistent'] !== false,
    signedInAt: typeof signedInAt === 'number' ? signedInAt : null,
  };
}

/**
 * The session as storage holds it now, which is the truth shared by every tab.
 * Missing storage means another tab signed out. Null outside a browser.
 */
export function readStoredSession(): StoredSession | null {
  return typeof window === 'undefined' ? null : toStoredSession(readPersistedState());
}

/**
 * `current` as storage describes it: only the known fields, and never a token from storage. The
 * token in memory is kept only while storage still names the login it was issued to.
 */
function withStoredState<T extends AuthStoreState>(
  state: Record<string, unknown> | null,
  current: T,
): T {
  const session = toStoredSession(state);
  const sameLogin = session.isAuthenticated && session.signedInAt === current.signedInAt;
  return {
    ...current,
    ...session,
    user: (state?.['user'] ?? null) as AuthStoreState['user'],
    accessToken: sameLogin ? current.accessToken : null,
  };
}

/** Brought in line with storage before a write, so a stale tab never writes its copy back. */
export function followStoredSession<T extends AuthStoreState>(current: T): T {
  return typeof window === 'undefined' ? current : withStoredState(readPersistedState(), current);
}

/** What persist found in storage, read back into the store. Nothing stored changes nothing. */
export function mergeStoredSession<T extends AuthStoreState>(persisted: unknown, current: T): T {
  return isRecord(persisted) ? withStoredState(persisted, current) : current;
}

/**
 * Deletes a session an older web app stored with its tokens. Runs before the store reads storage,
 * so those tokens are never used again; the user signs in once.
 */
export function discardStoredTokens(): void {
  const state = readPersistedState();
  if (state === null || !LEGACY_STORED_TOKEN_KEYS.some((key) => key in state)) {
    return;
  }
  localStorage.removeItem(AUTH_STORAGE_KEY);
  clearBrowserSessionMarker();
}
