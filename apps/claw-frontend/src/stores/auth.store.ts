import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { AUTH_INITIAL_STATE, AUTH_STORAGE_KEY } from '@/constants/auth.constants';
import type { AuthStoreActions, AuthStoreState } from '@/types/store.types';
import {
  hasBrowserSessionMarker,
  markBrowserSession,
} from '@/utilities/auth-session-cookie.utility';
import {
  discardStoredTokens,
  followStoredSession,
  mergeStoredSession,
} from '@/utilities/auth-session.utility';

// Before persist reads storage: tokens an older version left there are deleted (ADR-279).
discardStoredTokens();

/**
 * The access token lives in this store's memory only. The refresh token is an HttpOnly cookie the
 * page cannot read (ADR-279). What is persisted names the account and says it is signed in.
 *
 * Every tab shares that storage, so storage is the truth and a tab's in-memory copy is only a cache
 * (ADR-106):
 * - a tab re-reads the session when another tab changes it (the `storage` event below);
 * - a setter that does not start a session takes the session fields from storage, never from its own
 *   copy. Persisting a stale copy undid another tab's login or sign-out.
 */
export const useAuthStore = create<AuthStoreState & AuthStoreActions>()(
  persist(
    (set) => ({
      ...AUTH_INITIAL_STATE,

      setAuth: ({ accessToken, user, persistent }) =>
        set({ accessToken, user, persistent, isAuthenticated: true, signedInAt: Date.now() }),

      setUser: (user) => set((state) => ({ ...followStoredSession(state), user })),

      // `signedInAt` is the login the token was asked for: a sign-out or a newer login that happened
      // meanwhile wins, and the token is dropped.
      setAccessToken: (accessToken, signedInAt) =>
        set((state) => {
          const followed = followStoredSession(state);
          return followed.isAuthenticated && followed.signedInAt === signedInAt
            ? { ...followed, accessToken }
            : followed;
        }),

      clearAuth: () => set(AUTH_INITIAL_STATE),
    }),
    {
      name: AUTH_STORAGE_KEY,
      partialize: ({ user, isAuthenticated, persistent, signedInAt }) => ({
        user,
        isAuthenticated,
        persistent,
        signedInAt,
      }),
      merge: (persisted, current) => mergeStoredSession(persisted, current),
      // "Remember me" off: the login ends with the browser session. The marker
      // cookie has no expiry, so it is gone after the browser was closed.
      onRehydrateStorage: () => (state) => {
        if (state?.isAuthenticated !== true) {
          return;
        }
        if (state.persistent) {
          markBrowserSession();
        } else if (!hasBrowserSessionMarker()) {
          state.clearAuth();
        }
      },
    },
  ),
);

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key !== AUTH_STORAGE_KEY && event.key !== null) {
      return;
    }
    // Another tab signed out: follow it rather than keep a dead session here.
    if (event.newValue === null) {
      useAuthStore.setState(AUTH_INITIAL_STATE);
      return;
    }
    void useAuthStore.persist.rehydrate();
  });
}
