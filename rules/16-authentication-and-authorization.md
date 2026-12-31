# 16 — Authentication and Authorization

## Purpose

Auth is uniform across every service: one JWT model, one guard stack, one
permission catalog, one entitlement layer. Consistency here is a security
property — a service that rolls its own auth check is a hole.

## Applies to

Every service's HTTP surface, `@claw/shared-auth`, `@claw/shared-entitlements`,
and the frontend feature-gate hook.

## Mandatory rules

1. **Use the shared guard stack.** `AuthGuard` + `RolesGuard` from
   `@claw/shared-auth`, with `@Public`, `@Roles`, `@CurrentUser`, and permission
   decorators. Do not hand-roll token parsing in a controller/service.
2. **JWT + refresh-token rotation** (argon2 password hashing) is the auth model;
   tokens are Bearer headers, never URL query params, never logged.
3. **RBAC roles** are `ADMIN`, `OPERATOR`, `VIEWER`, `USER`. Route access is
   declared via decorators; USER defaults come from `USER_DEFAULT_PERMISSIONS` in
   `apps/claw-auth-service/src/common/constants/rbac.constants.ts`.
4. **Permissions come from the catalog** — `Permission` enum in
   `packages/shared-types/src/enums/permission.enum.ts`. Never compare against a raw
   permission string.
5. **Feature gates use entitlements.** Plan `allow*` flags (e.g. `allowCompareMode`,
   `allowJudgeMode`, `allowCriticReview`) are evaluated via `@claw/shared-entitlements`
   on the backend and `useFeatureGates` on the frontend — gate both ends.
   **Media features are gated by the service that EXECUTES them**
   ([ADR-122](../docs/13-adr/adr-122-media-features-plan-gated-at-the-executing-service.md)):
   `allowImageGeneration` in image-service before any row / PAYG hold / provider
   call (every entry: generate, retry, retry-alternate, which also checks the model it is
   given), `allowHelperVision` in
   chat-service `VisionHelperManager` (low in the turn — ordinary chat never
   403s), `allowTextToSpeech` in the TTS endpoint, `maxVideoSeconds`
   (`null` unlimited, `0` disabled) in the video path. A courtesy check upstream
   (chat) is fine; it never replaces the executor's check. Paid gates fail
   CLOSED when auth-service cannot answer.
6. **Ownership is checked in the service** (see [09](09-backend-services.md)) —
   RBAC says "may call this endpoint," ownership says "may act on this row."
   A stranger gets the same 404 as a missing id. On an `@Sse` route the check is
   a guard, because a handler runs after Nest has already sent 200 —
   worked example: image-service `ImageGenerationOwnerGuard` (2026-09-25).
7. **Internal service-to-service calls authenticate** with the service token /
   `ServiceTokenGuard`; do not leave internal endpoints open.
8. **A session outlives many tabs, windows and flaky networks**
   ([ADR-106](../docs/13-adr/adr-106-multi-tab-sessions-and-remember-me.md)).
   - **Server:** a refresh token reused within `auth.refreshReuseGraceMs` (a registry setting, default 30 s)
     (30 s) gets a sibling. Reuse after that, or of a revoked or expired
     token, revokes the family. Never widen the window without a threat
     review, and never drop reuse detection.
   - **Web client:** refresh only through `lib/session-refresh.ts`, which
     refreshes once per tab and one tab at a time, using the shared cookie.
   - **Storage is the truth** for who is signed in: a store setter that does not
     change the session reads the session fields from storage.
   - **Sign out only on a refusal** (400, 401 or 403 from
     `/auth/web-session/refresh`), never on offline, 5xx or 429.
9. **"Remember me" is a server-side lifetime, not only a UI flag.** It is
   `rememberMe` on login and `Session.persistent` in the database. Off means
   12 h sliding and signed out on browser close; on means `JWT_REFRESH_EXPIRY`.
   A client that does not send it keeps the long session.
10. **A narrow, purpose-scoped cookie (Grafana, ADR-115) is signed with a key
    DERIVED from `JWT_SECRET`, never `JWT_SECRET` itself**, under its own
    audience — so it can never verify as a user access token or vice versa.
    Its lifetime is capped at the session revocation cache's TTL (one
    access-token lifetime): a longer-lived cookie could outlive its own
    revocation entry. It is checked against the SAME revocation key every
    service's `SessionRevocationGuard` reads, and fails open on a Redis error
    exactly like that guard does.

11. **A device-credential class is default-deny** ([ADR-144](../docs/13-adr/adr-144-mobile-device-token-class.md)).
    In agent-service a `mobile` device token reaches a route only if it carries `@MobileRoute()` and names a
    mobile scope with `@RequireScopes`; `DeviceAccessGuard` refuses it everywhere else, and refuses a desktop
    token on a `@MobileRoute()` route. Every non-user token (mobile AND desktop device, ADR-269) is signed with
    its own key DERIVED from `JWT_SECRET` under its own audience, never `JWT_SECRET` itself, because twelve
    services verify a bearer by signature alone. Adding a mobile route means adding it to the allow-list in
    `mobile-token-route-inventory.spec.ts` in the same change.

12. **A route that costs compute is never `@Public()`** ([ADR-146](../docs/13-adr/adr-146-model-inference-requires-auth.md)).
    Model inference (ollama `generate`/`chat`, llama.cpp `v1/chat/completions`/`v1/completions`)
    takes a user JWT OR the inter-service token. In ollama-service and llamacpp-service the
    global `AuthGuard` accepts `Authorization: Service <INTER_SERVICE_AUTH_TOKEN>` only on a
    route marked `@AllowServiceToken()`; on any other route it is a 401. `/internal/*` there is
    `@UseGuards(ServiceTokenGuard)` (service token only). A caller of these routes sends
    `buildInterServiceAuthHeader()`. Only health stays public.

13. **A pending password change is refused on the server** ([ADR-265](../docs/13-adr/adr-265-forced-password-change-is-enforced-by-every-service.md)).
    `SessionRevocationGuard` answers 403 `PASSWORD_CHANGE_REQUIRED`. Add `@AllowDuringPasswordChange()` to no new
    route. A new guard that admits a credential without the user claim calls `assertNoPendingPasswordChange(userId)`;
    a new exception filter keeps the code with `pickPasswordChangeRefusalCode`.

14. **A blocked account loses its machine credentials** ([ADR-269](../docs/13-adr/adr-269-agent-credentials-stay-in-agent-service-and-end-with-the-account.md)).
    Banned, suspended, deactivated or deleted: no refresh, and every long-lived credential is revoked. A new
    long-lived credential (one that outlives an access token) is added to that revocation in the same change.
    Unknown standing issues nothing and revokes nothing.

15. **Revoke in the database first; never wait on Redis to do it** (ADR-269). Every revocation or marker write is
    time-bounded, because the client queues a command for as long as Redis is down.

16. **A web page never holds a refresh token** ([ADR-279](../docs/13-adr/adr-279-the-web-refresh-token-lives-in-an-httponly-cookie.md)).
    It lives in the `HttpOnly`, `Secure`, `SameSite=Strict` cookie scoped to
    `/api/v1/auth/web-session`; the access token lives in memory only. A route
    that returns a refresh token in its body calls `assertNotWebPageRequest`. A
    route that sets or spends the cookie passes `WebSessionCsrfGuard` (login:
    `assertOwnWebAppRequest`). Clients that send no `Origin` keep the body shape.

## Prohibited patterns

- Decoding/verifying a JWT inline instead of via `AuthGuard`.
- `if (permission === 'chat:use')` — string comparison instead of the enum.
- Gating a feature on the FE only (or BE only) — both are required.
- Trusting the caller's claimed userId over the authenticated principal.
- A second refresh path, or a refresh outside the cross-tab lock. Two
  refreshes of one token signed every tab out.
- A token of any kind in `localStorage`, `sessionStorage`, a script-readable
  cookie or a URL.
- A route that hands a refresh token to a caller with an `Origin` header.
- Persisting a tab's in-memory session from a setter that did not change it.
- Clearing auth storage because a refresh request failed to reach the server.
- `@Public()` on an inference, generation or other compute route "because auth
  happens at the previous hop" — nothing stops a caller from skipping that hop.

## Correct pattern

```ts
// apps/claw-audit-service/src/modules/feedback/controllers/feedback.controller.ts (abridged)
@Controller('feedback')
@RequirePermissions(Permission.FEEDBACK_SUBMIT)
export class FeedbackController {
  @Get('mine/:id')
  getMine(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<FeedbackTicketDocument> {
    return this.feedbackService.getOwn(user.id, id); // ownership checked in the service, never trusted from the client
  }
}
```

## Enforcement

- **Architecture test** — every non-`@Public` route resolves a guard.
- **Root test** — `tools/__tests__/session-revocation-guard-registered.test.mjs`:
  every service with a global `AuthGuard` also registers
  `SessionRevocationGuard` after it, so a revoked session is refused instead of
  working until its token expires (TD-033, ADR-112).
- **Root test** — `tools/__tests__/internal-controllers-guarded.test.mjs`:
  every internal controller in every service (`internal/...` route or
  `*-internal.controller.ts`) carries a class-level `@UseGuards(ServiceTokenGuard)`.
  Several once had no credential at all and relied on nginx not routing
  `/api/v1/internal` (TD-035; 2026-11-27 audit, rules/68).
- **Unit test** — permission/entitlement/ownership branches (401/403) asserted.
- **Knowledge check** — `.ai/manifests/permissions.json` mirrors the enum.

## Related skills

- [05-qa-toolkit](../skills/05-qa-toolkit.md) — 401/403 negative-path coverage.
- [debug-a-sign-out](../skills/debug-a-sign-out.md) — reproduce random sign-outs
  (two tabs, lost responses, offline, stale service worker) before touching code.

## Related context

- Root `CLAUDE.md` — "Security", "Permission catalog", "Plan feature gates".

## Definition of done

- [ ] Routes protected by the shared guard stack + permission decorators.
- [ ] Permissions referenced via the enum, never string literals.
- [ ] Feature gated on both FE and BE via entitlements.
- [ ] Ownership verified in the service; internal calls authenticated.
