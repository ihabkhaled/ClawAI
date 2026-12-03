import axios from 'axios';

import { API_BASE_URL } from '@/constants';
import { refreshSession } from '@/lib/session-refresh';
import { useAuthStore } from '@/stores/auth.store';
import type { UserProfile } from '@/types';
import { getAccessToken } from '@/utilities/api.utility';

let inFlight: Promise<string | null> | null = null;
/** The token a refresh produced for this refusal. It is never refreshed for the same reason again. */
let refreshedForRefusal: string | null = null;

export function isPasswordChangePending(): boolean {
  return useAuthStore.getState().user?.mustChangePassword === true;
}

/**
 * What to do after a 403 `PASSWORD_CHANGE_REQUIRED` (ADR-265): a token to send the request again
 * with, or null to let it fail. It never signs the user out.
 *
 * `GET /auth/me` stays open while flagged, so it decides. Flagged: the store is marked, which stops
 * background calls and sends the portal to the change page. Not flagged: the token is older than the
 * change, so it is refreshed, once.
 */
export function answerPasswordChangeRefusal(refusedToken: string | null): Promise<string | null> {
  if (isPasswordChangePending()) {
    return Promise.resolve(null);
  }
  inFlight ??= resolveRefusal(refusedToken).finally(() => {
    inFlight = null;
  });
  return inFlight;
}

async function resolveRefusal(refusedToken: string | null): Promise<string | null> {
  const current = getAccessToken();
  if (current === null) {
    return null;
  }
  try {
    const { data } = await axios.get<UserProfile>(`${API_BASE_URL}/auth/me`, {
      headers: { Authorization: `Bearer ${current}` },
    });
    if (data.mustChangePassword) {
      useAuthStore.getState().setUser(data);
      return null;
    }
    if (refusedToken !== current) {
      return current;
    }
    if (refusedToken === refreshedForRefusal) {
      return null;
    }
    refreshedForRefusal = await refreshSession(refusedToken);
    return refreshedForRefusal;
  } catch {
    // Offline or refused: the request fails with its own error and the session stays.
    return null;
  }
}
