import { createHash, randomBytes } from 'node:crypto';

import {
  HIGHLIGHT_OAUTH_RANDOM_BYTES,
  HIGHLIGHT_YOUTUBE_CALLBACK_PATH,
  HIGHLIGHT_YOUTUBE_DOWNLOAD_SCOPE,
  HIGHLIGHT_YOUTUBE_SCOPES,
} from '../constants/highlight-youtube.constants';
import {
  HIGHLIGHT_SESSION_URL_MAX_CHARS,
  HIGHLIGHT_UPLOAD_PATH,
} from '../constants/highlight-youtube-http.constants';
import type { HighlightAuthorizationRequest } from '../types/highlight-google.types';

/** 32 random bytes as 43 URL-safe characters: an OAuth state or a PKCE verifier. */
export function highlightOauthRandom(): string {
  return randomBytes(HIGHLIGHT_OAUTH_RANDOM_BYTES).toString('base64url');
}

/** PKCE S256. */
export function highlightCodeChallenge(verifier: string): string {
  return createHash('sha256').update(verifier, 'ascii').digest('base64url');
}

/** The one redirect address this install accepts, built from CLAW_HOSTNAME. */
export function highlightRedirectUri(hostname: string): string {
  return `https://${hostname}${HIGHLIGHT_YOUTUBE_CALLBACK_PATH}`;
}

/** The permissions a sign-in asks for: the two we need, plus the optional download one when on. */
export function highlightRequestedScopes(includeDownloadScope: boolean): readonly string[] {
  return includeDownloadScope
    ? [...HIGHLIGHT_YOUTUBE_SCOPES, HIGHLIGHT_YOUTUBE_DOWNLOAD_SCOPE]
    : HIGHLIGHT_YOUTUBE_SCOPES;
}

export function highlightAuthorizationUrl(request: HighlightAuthorizationRequest): string {
  const url = new URL(request.authorizeUrl);
  url.search = new URLSearchParams({
    client_id: request.clientId,
    redirect_uri: request.redirectUri,
    response_type: 'code',
    scope: highlightRequestedScopes(request.includeDownloadScope === true).join(' '),
    access_type: 'offline',
    prompt: 'consent select_account',
    include_granted_scopes: 'false',
    state: request.state,
    code_challenge: request.codeChallenge,
    code_challenge_method: 'S256',
  }).toString();
  return url.toString();
}

/**
 * True when every scope we need was granted (a user may grant only some). The optional download
 * permission is never part of this: a user who unticks it still connects.
 */
export function highlightScopesGranted(scopes: readonly string[]): boolean {
  return HIGHLIGHT_YOUTUBE_SCOPES.every((scope) => scopes.includes(scope));
}

/** True when the user also granted the experimental download permission. */
export function highlightDownloadScopeGranted(scopes: readonly string[]): boolean {
  return scopes.includes(HIGHLIGHT_YOUTUBE_DOWNLOAD_SCOPE);
}

/**
 * An upload session address is followed only on the upload origin, on the upload path and without
 * credentials: the access token goes with every request to it.
 */
export function isHighlightSessionUrl(value: string, uploadOrigin: string): boolean {
  if (value.length > HIGHLIGHT_SESSION_URL_MAX_CHARS) return false;
  try {
    const url = new URL(value);
    return (
      url.origin === new URL(uploadOrigin).origin &&
      url.pathname === HIGHLIGHT_UPLOAD_PATH &&
      url.username === '' &&
      url.password === ''
    );
  } catch {
    return false;
  }
}
