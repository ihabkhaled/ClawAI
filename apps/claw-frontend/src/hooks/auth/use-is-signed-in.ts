import { useSyncExternalStore } from 'react';

import { useAuthStore } from '@/stores/auth.store';

const subscribe = (listener: () => void): (() => void) => useAuthStore.subscribe(listener);

const readSignedIn = (): boolean => useAuthStore.getState().isAuthenticated;

// The server and the hydration pass always see "signed out", so a page that
// is rendered statically (the marketing tree) produces identical HTML for
// everyone. The persisted session is read from local storage only after
// hydration, and a render that happens later on the client reads it directly.
// No network call: a marketing page does not fetch a token just to draw its navbar; the first
// API request does (ADR-279).
export function useIsSignedIn(): boolean {
  return useSyncExternalStore(subscribe, readSignedIn, () => false);
}
