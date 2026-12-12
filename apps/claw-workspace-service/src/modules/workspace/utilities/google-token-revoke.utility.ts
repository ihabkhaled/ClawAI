import {
  GOOGLE_REVOKE_URL,
  HEALTH_CHECK_TIMEOUT_MS,
} from '../../../common/constants/workspace.constants';
import { guardedFetch } from '../../../common/utilities/guarded-fetch.utility';
import type { OAuthTokenSet } from '../types/workspace.types';

/**
 * Revokes a Google grant. The refresh token is sent when there is one: Google then ends the whole
 * grant, access token included. Best effort: any failure is a plain `false`, the token is never
 * logged, and nothing is thrown.
 */
export async function revokeGoogleTokens(tokens: OAuthTokenSet): Promise<boolean> {
  const token = tokens.refreshToken ?? tokens.accessToken;
  if (token.length === 0) return false;
  try {
    const response = await guardedFetch(GOOGLE_REVOKE_URL, GOOGLE_REVOKE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token }).toString(),
      signal: AbortSignal.timeout(HEALTH_CHECK_TIMEOUT_MS),
    });
    return response.ok;
  } catch {
    return false;
  }
}
