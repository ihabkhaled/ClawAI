/**
 * The access token, as the app reads it. It is held in memory only (ADR-279) and must NEVER be
 * logged, stored, included in error reports or exposed to third-party scripts.
 */
import { AUTH_STORAGE_KEY } from '@/constants/auth.constants';
import { useAuthStore } from '@/stores/auth.store';

/** Null after a reload until the refresh cookie has given a new one: see `ensureAccessToken`. */
export function getAccessToken(): string | null {
  return useAuthStore.getState().accessToken;
}

/** Signs this browser out locally. Other tabs follow the removed storage key. */
export function clearAuthStorage(): void {
  if (typeof window === 'undefined') {
    return;
  }
  useAuthStore.getState().clearAuth();
  try {
    localStorage.removeItem(AUTH_STORAGE_KEY);
  } catch {
    // Storage unavailable
  }
}
