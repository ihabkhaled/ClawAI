import type { Response } from 'express';

import {
  WEB_REFRESH_COOKIE_NAME,
  WEB_REFRESH_COOKIE_PATH,
  WEB_REFRESH_TOKEN_MAX_LENGTH,
} from '../constants/web-session.constants';
import type { TokenPair } from '../types/token-session.types';
import type { WebRefreshCookieOptions, WebTokenPair } from '../types/web-session.types';

/**
 * The refresh token from a raw `Cookie` header, or null. Hand-parsed like the
 * Grafana cookie (ADR-115): this service has no cookie middleware and no other
 * cookie's value is read.
 */
export function readWebRefreshCookie(cookieHeader: string | undefined): string | null {
  for (const part of (cookieHeader ?? '').split(';')) {
    const separator = part.indexOf('=');
    if (separator !== -1 && part.slice(0, separator).trim() === WEB_REFRESH_COOKIE_NAME) {
      const value = part.slice(separator + 1).trim();
      return value.length > 0 && value.length <= WEB_REFRESH_TOKEN_MAX_LENGTH ? value : null;
    }
  }
  return null;
}

/** "Remember me" keeps the cookie for the session's lifetime; without it the browser drops it on close. */
export function setWebRefreshCookie(
  response: Response,
  tokens: TokenPair,
  persistent: boolean,
): void {
  response.cookie(WEB_REFRESH_COOKIE_NAME, tokens.refreshToken, {
    ...webRefreshCookieOptions(),
    ...(persistent ? { maxAge: tokens.refreshExpiresIn * 1000 } : {}),
  });
}

export function clearWebRefreshCookie(response: Response): void {
  response.clearCookie(WEB_REFRESH_COOKIE_NAME, webRefreshCookieOptions());
}

/** Everything of a token pair a web page may see. */
export function toWebTokenPair({
  refreshToken: _refreshToken,
  ...tokens
}: TokenPair): WebTokenPair {
  return tokens;
}

/** SameSite=Strict: no request started by another site ever carries the cookie. */
function webRefreshCookieOptions(): WebRefreshCookieOptions {
  return { httpOnly: true, secure: true, sameSite: 'strict', path: WEB_REFRESH_COOKIE_PATH };
}
