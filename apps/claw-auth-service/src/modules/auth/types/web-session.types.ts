import type { LoginResult } from './auth.types';
import type { TokenPair } from './token-session.types';

/** What the web app receives: the refresh token travels only in the cookie. */
export type WebTokenPair = Omit<TokenPair, 'refreshToken'>;

export type WebLoginResult = Omit<LoginResult, 'tokens'> & { tokens: WebTokenPair };

export interface WebRefreshResult {
  tokens: WebTokenPair;
}

/** One cookie rotation: the new pair, and whether the cookie outlives the browser session. */
export interface WebSessionRotation {
  tokens: TokenPair;
  persistent: boolean;
}

export interface WebRefreshCookieOptions {
  httpOnly: boolean;
  secure: boolean;
  sameSite: 'strict';
  path: string;
}
