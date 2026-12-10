# ADR-279: The web refresh token lives in an HttpOnly cookie, and the access token only in memory

**Status**: Accepted
**Date**: 2026-12-11

## Context

The web app kept both tokens in `localStorage` (`claw-auth-storage`). Any script
that ran in a page, injected or from a compromised dependency, could read the
refresh token, send it away and use it for up to 7 days from anywhere. ADR-106
named this (TD-008) and left it for its own change. The owner approved it,
including that every web user is signed out once.

Other clients hold their own tokens and cannot move to cookies: the VS Code
extension (Node `fetch`, `/auth/vscode/authorize/exchange` and `/auth/refresh`
with a body), headless sign-in, and API and QA scripts. The command line uses
agent-service's own routes.

## Decision

1. **The refresh token is a cookie.** `__Secure-claw_refresh`, `HttpOnly`,
   `Secure`, `SameSite=Strict`, `Path=/api/v1/auth/web-session`. The browser
   sends it to two routes only. With "Remember me" it has a `Max-Age` equal to
   the session's lifetime; without it the browser drops it on close.
2. **Two new routes**, both `@Public` and CSRF guarded:
   `POST /auth/web-session/refresh` rotates the cookie and answers with the
   access token only; `POST /auth/web-session/logout` ends the session family
   and clears the cookie. A refused refresh leaves the cookie alone, because
   another tab may have just replaced it with a new sign-in.
3. **The access token stays in memory.** Storage holds only who is signed in
   (`user`, `isAuthenticated`, `persistent`, `signedInAt`). A page load gets a
   new access token through the cookie (`lib/session-restore.ts`). Old stored
   tokens are deleted on first load (`discardStoredTokens`).
4. **A web page can never read a refresh token.** A request with an `Origin`
   header, or a page's `Sec-Fetch-Site`, is a web page. Script cannot remove
   either header.
   - `POST /auth/login` from a page sets the cookie and leaves `refreshToken`
     out of the body.
   - `POST /auth/refresh` and `/auth/vscode/authorize/exchange` refuse a page
     with 403 `BROWSER_TOKEN_ROUTE_REFUSED`.
   - A client that sends neither header gets the same request and response
     shape as before.
5. **CSRF** (`assertOwnWebAppRequest`, also applied to a login from a page):
   the custom header `X-Claw-Web-Session: 1`, not `Sec-Fetch-Site: cross-site`,
   and an `Origin` that is in `CORS_ORIGINS` or the HTTPS host the request
   arrived at. Otherwise 403 `WEB_SESSION_REQUEST_REFUSED`. `SameSite=Strict`
   is the second layer.
6. **Many tabs (ADR-106 stays true).** One refresh per tab, one tab at a time
   under the Web Lock. Each tab refreshes for itself with the shared, rotated
   cookie; no token is passed between tabs. Sign-in and sign-out take the same
   lock, so a refresh in flight cannot write over them. Storage is still the
   truth for who is signed in: a different `signedInAt` drops the tab's token.
   Only 400, 401 and 403 end a session.
7. **Every web session open at deploy time is ended once** (migration
   `20261210120000_end_script_readable_web_sessions`), because any of those
   tokens may already have been copied. Sessions of other client kinds are kept.
8. **Rate limits** (rules/58): web refresh 120 / min per IP, web sign-out 30.

## Alternatives rejected

- **A flag in the login body that selects cookie or body.** Injected script
  would simply leave the flag out. The browser-set headers cannot be left out.
- **A CSRF token (double submit).** The custom header plus the `Origin` check
  plus `SameSite=Strict` already stops a cross-site request, with no second
  value to store and rotate.
- **Passing the access token between tabs (BroadcastChannel).** It saves a
  request per tab and adds a second path a token travels on.
- **A cookie for the access token too.** Every service would need cookie
  parsing and CSRF defence. Bearer headers stay.

## Consequences

- Injected script can no longer take a session away with it. It can still act
  while the page is open, including asking the refresh route for an access
  token (15 min). XSS prevention (sanitised markdown, CSP) still matters.
- Every full page load costs one `POST /auth/web-session/refresh`. nginx limits
  `/api/v1/auth` to 60 POSTs a minute per IP (burst 30). A 429 keeps the
  session and the app retries.
- A reload while offline shows the loading state until the network is back.
- An old API client that signed in without `clientKind` before 2026-11-30 may
  have its session stored as `WEB`, so the migration ends it once.
- Deploy auth-service (with its migration) and the frontend in one release,
  auth-service first. In between, an old frontend page cannot sign in or
  refresh. Rolling back only one of the two has the same effect.
- A script that seeds a signed-in browser must sign in as the web app does
  (`tests/e2e/helpers/web-session.ts`); writing tokens to storage does nothing.

## Verified (2026-12-11, local stack)

Headless Chromium on `https://claw.local`: old stored tokens deleted; form
sign-in with no refresh token in the body; cookie flags; nothing token-like in
`localStorage`, `sessionStorage` or `document.cookie`; reload; two tabs
reloading together three times; a dead access token recovered with one refresh;
CSRF without the header, from another origin and by cross-site form refused;
sign-out followed by the other tab; replayed cookies refused. 29 / 29.
Body-token clients: `session-refresh-experiment.mjs` 23 / 23.
