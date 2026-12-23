import { type Response } from 'express';

import { OAUTH_COOKIE_OPTIONS } from '../constants/oauth.constants';
import { type OAuthCookie } from '../types/oauth.types';

/** Sets the browser cookie that binds a sign-in to the browser that started it. Every start must call this. */
export function applyOAuthCookie(response: Response, cookie: OAuthCookie): void {
  response.cookie(cookie.name, cookie.value, { ...OAUTH_COOKIE_OPTIONS, maxAge: cookie.maxAgeMs });
}
