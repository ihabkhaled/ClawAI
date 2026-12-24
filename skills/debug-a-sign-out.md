# Debug a random sign-out

Use when users say they are "suddenly logged out": with two tabs open, after
the laptop sleeps, when they come back to another tab, or in the VS Code
extension. Background:
[ADR-106](../docs/13-adr/adr-106-multi-tab-sessions-and-remember-me.md),
[ADR-279](../docs/13-adr/adr-279-the-web-refresh-token-lives-in-an-httponly-cookie.md). Rule:
[rules/16 §8–9, §16](../rules/16-authentication-and-authorization.md).

## 1. Reproduce before touching code

**The API, the way racing clients hit it:**

```bash
export QA_LAB_BASE=https://claw.local/api/v1 NODE_EXTRA_CA_CERTS=./certs/rootCA.pem
export QA_LAB_EMAIL=… QA_LAB_PASSWORD=…
node scripts/qa-lab/session-refresh-experiment.mjs   # ~35 s, exits 1 on any failure
```

It covers concurrent refreshes (web and VS Code), a lost-response retry,
"Remember me" lifetimes, refusals, logout, and theft after the grace window.

**The browser: two tabs in one Playwright context**, sharing the cookie:

1. Sign in on tab A through the form, open the app on tab B.
2. Make the access token expire: it is in memory only, so swap the
   `Authorization` header for a dead value with `page.route('**/api/v1/**')`.
3. Reload both at once.
4. Each tab makes its own `/auth/web-session/refresh` call, one at a time, and
   both must answer 200 and stay in the app.
5. For "offline right after sleep",
   `page.route('**/auth/web-session/refresh', r => r.abort())`, then reload.
   The tab must stay signed in and recover when the route is removed.

**First, unregister the PWA service worker** and clear `caches`. Otherwise the
browser runs the previous bundle and you measure old code. That happened while
building ADR-106: the login sent no `rememberMe`.

## 2. Read what happened

- The auth-service log shows `rotate: refresh token reused within 30000ms;
issued a sibling in family …`. That was a race the grace absorbed.
- A 401 from a refresh after a success means the family was revoked. Find the
  second use of the old token: a tab outside the lock, or a client retrying
  after more than 30 s.
- A 403 `WEB_SESSION_REQUEST_REFUSED` means the CSRF check failed: the header
  `X-Claw-Web-Session` is missing, or the `Origin` is neither in `CORS_ORIGINS`
  nor the host the request arrived at.
- A 403 `BROWSER_TOKEN_ROUTE_REFUSED` means a web page called `/auth/refresh`
  (an old bundle, or a script that sends `Origin`).
- No `__Secure-claw_refresh` cookie after sign-in: the page is not on HTTPS, or
  the request was sent without `withCredentials`.

## 3. Where each defence lives

| Failure                                     | Defence                                                         | File                                                   |
| ------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------ |
| two tabs or windows refresh together        | 30 s reuse grace issues a sibling                               | `token-session.manager.ts`, `auth.refreshReuseGraceMs` |
| two tabs in one browser                     | Web Locks `claw-auth-refresh`; sign-in and sign-out take it too | `apps/claw-frontend/src/lib/session-refresh.ts`        |
| background tab writes an old session back   | `setUser` reads the session from storage; `storage` events      | `stores/auth.store.ts`                                 |
| offline or 5xx during refresh               | only 400/401/403 end a session                                  | `SESSION_ENDING_REFRESH_STATUSES`                      |
| a login in another tab while this one fails | retry once with the new cookie (`signedInAt` changed)           | `session-refresh.ts`                                   |
| page load with no access token yet          | bounded restore, retried on `online` and `focus`                | `lib/session-restore.ts`                               |
| "Remember me" off after browser restart     | a cookie with no expiry, plus the marker cookie                 | `web-refresh-cookie.utility.ts`, `auth.store.ts`       |

## 4. Do not

- Add a second refresh path, or refresh from a tab's own in-memory copy.
- Widen the grace window, or drop reuse detection, to make a symptom go away.
- Sign out because the refresh route could not be reached.
- Put a token back into storage to "make the reload faster".

## A browser check that lies

Enter on a focused checkbox does not submit the sign-in form. Click the button, or a working fix looks broken (2026-09-19).
