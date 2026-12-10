/**
 * The browser's session (ADR-279). The refresh token lives only in this
 * HttpOnly cookie, so page script — injected script included — cannot read it.
 * `__Secure-` makes the browser refuse the name over plain HTTP.
 */
export const WEB_REFRESH_COOKIE_NAME = '__Secure-claw_refresh';

/** The only two routes the browser ever sends the cookie to: refresh and logout. */
export const WEB_REFRESH_COOKIE_PATH = '/api/v1/auth/web-session';

/** A refresh token is 64 hex characters; anything longer than this is not one. */
export const WEB_REFRESH_TOKEN_MAX_LENGTH = 256;

/**
 * Required on every request that sets or spends the cookie. A page on another
 * origin cannot send it without a CORS preflight, which is refused.
 */
export const WEB_SESSION_HEADER = 'x-claw-web-session';
export const WEB_SESSION_HEADER_VALUE = '1';

/**
 * `Sec-Fetch-Site` values that only a web page produces. `none` is left out on
 * purpose: it is what a desktop runtime or a typed address sends, never a
 * page's `fetch`.
 */
export const WEB_PAGE_FETCH_SITES: readonly string[] = ['same-origin', 'same-site', 'cross-site'];

export const CROSS_SITE_FETCH_SITE = 'cross-site';

/** A cookie request that did not come from our own web app. */
export const WEB_SESSION_REFUSED_ERROR_CODE = 'WEB_SESSION_REQUEST_REFUSED';
export const WEB_SESSION_REFUSED_ERROR_MESSAGE = 'This request is not allowed';

/** A web page asked for a route that hands the refresh token to the caller. */
export const BROWSER_TOKEN_REFUSED_ERROR_CODE = 'BROWSER_TOKEN_ROUTE_REFUSED';
export const BROWSER_TOKEN_REFUSED_ERROR_MESSAGE = 'This route is not available to web pages';
