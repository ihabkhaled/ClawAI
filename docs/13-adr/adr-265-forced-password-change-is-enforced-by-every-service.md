# ADR-265: A forced password change is enforced by every service

- Status: Accepted (2026-12-03, owner approved). Built and tested; deploy state is in the QA record.
- Amends: [ADR-112](adr-112-revoked-sessions-stop-at-the-guard.md) (the guard that reads session revocation now also reads this) and
  [ADR-233](adr-233-abuse-auto-suspension-and-token-hardening.md) (the refusal is not an abuse signal).
- Rules: [rule 16](../../rules/16-authentication-and-authorization.md), [rule 69](../../rules/69-security-pass-on-every-change.md).
- QA: [forced-password-change-server-side](../qa-evidence/2026-12-03-forced-password-change-server-side.md).
- Code: `packages/shared-auth/src/` (`session-revocation.guard.ts`, `password-change*.ts`, `request-token.ts`),
  `apps/claw-auth-service/src/modules/users/services/password-change-marker.service.ts`,
  `apps/claw-agent-service/src/common/guards/`; guard test `tools/__tests__/forced-password-change-enforced.test.mjs`.

## Context

`users.mustChangePassword` was enforced by the web app only. An account holding it, which means someone else knows its
password, could call every API of every service with the same token.

## Decision

1. **The access token says it.** auth-service signs `mustChangePassword: true` into the token while the flag is set,
   and omits the claim otherwise. Sign-in and refresh both go through that one signer.
2. **One enforcement point.** `SessionRevocationGuard` (`@claw/shared-auth`), already global after `AuthGuard` in every
   service, refuses a flagged token. No service registers anything new.
3. **One typed refusal.** HTTP 403 with `code` and `errorCode` `PASSWORD_CHANGE_REQUIRED`. It is not a
   `ForbiddenException`, so auth-service's abuse classifier does not count it toward automatic suspension.
4. **A short allow-list.** `@AllowDuringPasswordChange()` is on `POST /auth/logout`, `GET /auth/me` and
   `PATCH /users/me/password`, and nowhere else (a root test pins it). Public routes, sign-in and refresh included, and
   service-token routes are untouched.
5. **The change takes effect on the token already held.** auth-service writes
   `auth:password-change:satisfied:<sessionId>` for one access-token lifetime. The client does not have to refresh and
   cannot loop. If Redis cannot answer, that token stays refused until a refresh, which carries no claim.
6. **Credentials with no claim are asked by user.** Agent device tokens, legacy agent session keys, runner tokens, and
   device tokens that a sibling service accepts as the user are checked against
   `auth:password-change:required:<userId>` (TTL 300 s, rewritten at boot and every 60 s from the database, written at
   once when an administrator creates the account or sets a password, deleted on the owner's own change).
7. **The guard reads the token the way `AuthGuard` does.** It read only the `Authorization` header, so the `?token=`
   download form skipped revocation, and would have skipped this. It now reads both.

## Bounded windows

| Case                                                     | Window                                                        |
| -------------------------------------------------------- | ------------------------------------------------------------- |
| Admin sets or issues a temporary password                | None: every session is revoked at once                        |
| Same, while Redis is down                                | Up to one access-token lifetime (15 minutes), as for sign-out |
| Tokens of already-flagged accounts, issued before deploy | At most one access-token lifetime                             |
| Flag written directly in the database                    | At most one access-token lifetime; device credentials 60 s    |
| Flag cleared by a forgotten-password reset               | Device credentials stay refused for at most 300 s             |
| Redis unavailable, credential with no claim              | Admitted (fails open, like revocation)                        |

## Not covered

Machine credentials that are not the account's sign-in keep working: ops tokens, routine and channel webhooks, and
scheduled routines and recipes already set up. An open stream is not re-checked. Signed media URLs and live
close-beacon tokens work until they expire. A public route that only personalises for a viewer still does so.

## Consequences

- No lockout: the change itself, sign-out, refresh and `/auth/me` work for every role, so a flagged administrator
  recovers by changing the password.
- A script or client that signs in with an administrator-made account must change the password first.
- The web app draws only the change page while flagged and makes no call that would be refused. A refusal it still
  gets asks `GET /auth/me`, refreshes a stale token once and never signs out (`lib/password-change-gate.ts`). The
  VS Code extension has no handling of this code yet.
- Every service's global exception filter must keep this one `code` (`pickPasswordChangeRefusalCode`); the root test
  fails a filter that drops it.
- No migration and no environment variable. `shared-auth` and `shared-types` change, so every image is rebuilt. Either
  deploy order is safe.
