# Service Guide: claw-auth-service

> Migrations named here with a 14-digit date are Prisma 7 history, in `apps/claw-auth-service/deprecated-prisma7-migrations/`: reference
> only, never run, edit or add to it. The schema is `prisma/contract.prisma` ([ADR-360](../13-adr/adr-360-every-service-runs-on-prisma-8.md)).

## Bought credit past a used-up token window (2026-12-25)

A user with unspent **bought** credit, while credit charging applies to them, is no longer refused by a day,
week or month token window, on any plan, Free included. A call the window has no room for (its prompt does not
fit what is left) is held from the bought credit only, never the plan credit, and the windows keep counting.
Only a model that credit pays for passes: a local or unpriced model stays refused. When the bought credit is
used up, the answer in progress ends under the credit rules and the next one is refused. Unchanged: users
without bought credit or without charging, and the monthly money limit rules.

The entitlements quota carries `boughtCreditContinues: true` (absent otherwise); `internal/quota/reserve`
(used only for platform-paid Highlight calls) keeps the day window and the
monthly money limit; runtime admission skips the token window codes;
`CreditPlanCeilingService.isTokenWindowShort` sends the hold to the bought bucket.

## Overview

| Property    | Value                               |
| ----------- | ----------------------------------- |
| Port        | 4001                                |
| Database    | PostgreSQL (`claw_auth`)            |
| ORM         | Prisma 8                            |
| Env prefix  | `AUTH_`                             |
| Nginx route | `/api/v1/auth/*`, `/api/v1/users/*` |

The auth service handles user registration, login, JWT issuance, refresh token rotation, session management, and RBAC. It is the only service that stores user credentials.

## Database Schema

### User

| Column                 | Type                     | Notes                                |
| ---------------------- | ------------------------ | ------------------------------------ |
| id                     | String (CUID)            | Primary key                          |
| email                  | String                   | Unique, indexed                      |
| username               | String                   | Unique                               |
| passwordHash           | String                   | Argon2 hash                          |
| role                   | UserRole enum            | ADMIN, OPERATOR, VIEWER              |
| status                 | UserStatus enum          | ACTIVE, SUSPENDED, PENDING           |
| mustChangePassword     | Boolean                  | Every service refuses until changed  |
| languagePreference     | UserLanguagePreference   | EN, AR, FR, IT, DE, ES, RU, PT       |
| appearancePreference   | UserAppearancePreference | SYSTEM, LIGHT, DARK                  |
| currencyPreferenceMode | CurrencyPreferenceMode   | AUTO, MANUAL — display only          |
| preferredCountryCode   | String? (2)              | ISO-3166-1 alpha-2; context for AUTO |
| preferredCurrencyCode  | String? (3)              | ISO-4217; the answer in MANUAL       |
| createdAt              | DateTime                 | Auto-set                             |
| updatedAt              | DateTime                 | Auto-updated                         |

### Session

| Column       | Type     | Notes                        |
| ------------ | -------- | ---------------------------- |
| id           | String   | Primary key                  |
| userId       | String   | FK to User, cascading delete |
| refreshToken | String   | Unique, hashed               |
| expiresAt    | DateTime | Token expiration             |
| createdAt    | DateTime | Auto-set                     |

### SystemSetting

Key-value store for runtime configuration (e.g., maintenance mode, feature flags,
the PAYG kill switch and the `security.*` anti-abuse settings, see
[Anti-abuse screening](#anti-abuse-screening-incident-2026-11-27)).

### UserDevice (`user_devices`)

One row per (user, device fingerprint), written at register and at every
successful login. `fingerprintHash` and `deviceIdHash` are HMAC-SHA256 under a
server pepper (never the raw values); `firstIp`, `lastIp`, `userAgent`,
`countryCode`, `firstSeenAt`, `lastSeenAt`. Unique `(userId, fingerprintHash)`,
indexed on both hashes, cascades with the user. `users.registration_network`
(IPv4 /24 or IPv6 /48 of the registration IP) sits beside it. Both are personal
data and admin-only, like `registration_ip`.

While `mustChangePassword` is true every service refuses the account with 403 `PASSWORD_CHANGE_REQUIRED`
([ADR-265](../13-adr/adr-265-forced-password-change-is-enforced-by-every-service.md)); only sign-out, refresh,
`GET /auth/me` and the own password change answer, and the web app holds the user on the change-password page.
`PATCH /users/me/password` refuses a new password equal to the stored one (`SAME_PASSWORD_ERROR`) and clears the flag
on success; the token already held works at once.

## API Endpoints

### Auth (`/api/v1/auth`)

| Method | Path                 | Auth   | Description                                       |
| ------ | -------------------- | ------ | ------------------------------------------------- |
| POST   | /register            | Public | Create a pending account (anti-abuse screened)    |
| POST   | /login               | Public | Email + password login (bot check after failures) |
| GET    | /bot-check/config    | Public | Which bot checks to solve (site keys only)        |
| POST   | /bot-check/challenge | Public | A signed proof-of-work challenge                  |
| POST   | /refresh             | Public | Refresh token rotation                            |
| POST   | /logout              | Bearer | Invalidate session                                |
| GET    | /me                  | Bearer | Current user profile                              |
| PATCH  | /me                  | Bearer | Update own profile/prefs                          |
| PATCH  | /me/password         | Bearer | Change own password                               |

`POST /api/v1/auth/register` requires `firstName`, `lastName`, `email`,
and `password`. Names are trimmed and limited to 64 characters. The optional
`phone` field must use E.164 format (for example, `+15551234567`). The
service derives the username from the email and always assigns the `USER`
role and `PENDING` status; client-supplied role or status fields are ignored.
It also takes `botCheck` and `device` (optional in the schema, required by
policy), see [Anti-abuse screening](#anti-abuse-screening-incident-2026-11-27).

### Users (`/api/v1/users`)

| Method | Path | Auth  | Description                                                   |
| ------ | ---- | ----- | ------------------------------------------------------------- |
| GET    | /    | ADMIN | List users (paginated). `search` matches `%` and `_` as typed |
| GET    | /:id | ADMIN | Get user by ID                                                |
| POST   | /    | ADMIN | Create new user                                               |
| PATCH  | /:id | ADMIN | Update user (role, status)                                    |
| DELETE | /:id | ADMIN | Deactivate user                                               |

### Trial length and admin trial actions

The free-trial length is `Plan.trialDurationDays`, any whole number of days from 1 to
3650 on a trial plan (`NULL` otherwise), edited in the admin Plans form. Fresh databases
seed 30; re-seeding never overwrites an edited value. New trials read the length at grant
time and running trials keep their end date.

| Method | Path                                    | Role  | Purpose                                                                                                                              |
| ------ | --------------------------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------ |
| POST   | `/admin/plans/users/:userId/trial-days` | ADMIN | `{ days, reason }`: add days to the user's trial, from its end or from today if it lapsed. Audit: `plan_trial_days_added`.           |
| POST   | `/admin/plans/users/:userId/assign`     | ADMIN | `durationDays` (or `durationMonths`) plus `grantReason`. On a trial plan: "Set to Free for N days". Audit: `plan_admin_trial_grant`. |

An admin Free-for-N-days grant re-points the lifetime `PlanTrialRedemption` at the new
assignment, so it reads ACTIVE; a later Pro grant makes it SUPERSEDED and no countdown is
shown. Decision record: `docs/13-adr/adr-140-dynamic-trial-length.md`.

### Plan retirement

`DELETE /api/v1/admin/plans/:id` requires the admin role and retires a plan
without deleting financial or entitlement history. The request may provide an
optional `replacementPlanId`; otherwise the service deterministically chooses
the nearest active plan with a higher display order. The default plan is
protected until another default is selected.

Retirement first hides the source plan, then moves its users in batches of
`auth.plans.retirementBatchSize` (registry setting, default 100), one transaction
per batch. A batch locks its users' rows, expires each active source assignment,
creates a provenance-preserving replacement, updates the user's active plan and
writes one migration row per moved assignment. So no user is ever left with no
plan or two. Calling the endpoint again moves whoever is still on the plan and
changes nothing else; that is also how a run that stopped half way is finished
(nothing resumes it by itself). Before 2026-12-25 one transaction did everything
and a plan with a few hundred users hit the 5 second transaction limit.
Non-paid assignments are applied immediately. Paid assignments remain
`BILLING_SCHEDULE_PENDING` until payment-service schedules the replacement
price at the current subscription period end.

Payment-service consumes the service-token-only internal endpoints below;
neither route is exposed through nginx:

- `GET /api/v1/internal/sessions/:id/state` (security-watchdog's admin routes): `{ revoked,
passwordChangeSatisfied }` read from the revocation cache; 503 when Redis cannot answer, so the caller refuses.
- `GET /api/v1/internal/security-activity?after=N` (security-watchdog,
  [ADR-283](../13-adr/adr-283-watchdog-sets-traps-and-watches-sign-ins-secrets-bots-and-outbound-traffic.md)): sign-ins and
  session refreshes after sequence `N`, 500 a page. Kept in Redis only (last 5000, 7 days). The account is a keyed hash
  plus a masked email. Written by two interceptors on login and refresh; a write that fails never fails the sign-in.
- `GET /api/v1/internal/plans/retirement-migrations/pending?limit=50`
- `POST /api/v1/internal/plans/retirement-migrations/:id/outcome`

Outcome recording is a pending-only compare-and-set. Transient transport,
catalog, or database failures stay pending and retry during the next
owner-locked reconciliation run; deterministic user overrides are marked
superseded.

### Saving a plan's model list

`PUT /api/v1/admin/plans/:id/model-access` replaces the whole list in one transaction.

| Bound          | Value                                                               | Where                                   |
| -------------- | ------------------------------------------------------------------- | --------------------------------------- |
| Rows per save  | 5,000; a longer list is a 400                                       | `plan-model-access.constants.ts`        |
| JSON body      | 8 MB for an administrator, else 100 kB (413)                        | `app/constants/body-limit.constants.ts` |
| Exposure check | 200 pairs a call to connector-service, 5 s each, one call at a time | `ExposedModelClient`                    |

The row bound is a security invariant, not a setting. It moves with the body limit: the body must hold
that many rows at six bytes a character ([rules/11](../../rules/11-dtos-and-validation.md) rule 8).
`dailyTokenLimitOverride` may be a number, `null` or absent (no override). One pair that is not offered
(422 `PLAN_MODEL_NOT_EXPOSED`) or one batch that cannot be checked leaves the saved list unchanged.

### Effective entitlements and usage truth

`GET /api/v1/auth/me/entitlements` returns effective access, not a raw plan
assignment. An administrator always receives the virtual `admin` entitlement:
all feature gates enabled, `ALLOW_ALL` model access, and `null` daily, weekly,
monthly, and chat limits. A commercial plan assignment never narrows admin
access or makes the My Plan page present a paid tier as the effective limit.

`GET /api/v1/auth/me/usage` reads finalized raw model-token totals from the
durable `TokenUsageLedger` over inclusive UTC day, ISO-week, and month date
ranges. Redis remains the atomic reservation/enforcement store; it is not the
reporting source of truth because in-flight estimates are not consumed tokens.

Search, fetch, and extract remain explicit operation counters in
`FeatureUsageRecord`. Admin and no-plan executions are recorded in an
unlimited lifetime observation bucket without reserving or enforcing a feature
allowance. They are never converted into invented token equivalents.

The feature rows for Compare, Judge, Research, Critic, Workspaces, Memory and Context packs follow the plan's own
`allow_*` switch (`PLAN_GATE_BY_FEATURE`, 2026-12-31): a switched-off feature is `allowed: false`, so `/billing` and the
gate that refuses the request never disagree.

## JWT Flow

1. User POSTs email + password to `/auth/login`
2. Service verifies credentials with argon2
3. Issues access token (short-lived, configured via `JWT_ACCESS_EXPIRY`) and refresh token (long-lived, `JWT_REFRESH_EXPIRY`)
4. Refresh token is stored as a Session record in the database
5. On `/auth/refresh`, the old session is marked used (`usedAt`) and a replacement is created in the same family (rotation). Reuse within 30 s gets a sibling (two tabs, a lost response); reuse after that revokes the family (ADR-106)
6. On `/auth/logout`, the whole session family is revoked (`revokedAt`), so no refresh token of that sign-in works, the reuse grace included; its access token lives until it expires (≤ 15 min, TD-033). A refresh in flight at that moment cannot survive it: the refresh reads its parent session again after creating the new one, and the revoke sweeps the family twice

### The web app's session (ADR-279)

A web page (any request with an `Origin` header or a page's `Sec-Fetch-Site`) never receives a refresh token.

| Route                                  | Caller       | Refresh token                                                     |
| -------------------------------------- | ------------ | ----------------------------------------------------------------- |
| `POST /auth/login` from a page         | web app      | set as a cookie, left out of the body; needs `X-Claw-Web-Session` |
| `POST /auth/login` otherwise           | VS Code, API | in the body, as before                                            |
| `POST /auth/web-session/refresh`       | web app      | cookie in, rotated cookie out; body has the access token only     |
| `POST /auth/web-session/logout`        | web app      | ends the session family and clears the cookie (204)               |
| `POST /auth/refresh`                   | VS Code, API | body in, body out; a web page gets 403                            |
| `POST /auth/vscode/authorize/exchange` | VS Code      | body out; a web page gets 403                                     |

Cookie: `__Secure-claw_refresh; HttpOnly; Secure; SameSite=Strict; Path=/api/v1/auth/web-session`, with
`Max-Age` only when "Remember me" is on. CSRF refusal is 403 `WEB_SESSION_REQUEST_REFUSED`; the browser-token
refusal is 403 `BROWSER_TOKEN_ROUTE_REFUSED`.

## JWT Payload

```typescript
type JwtPayload = {
  sub: string; // User ID
  email: string;
  role: UserRole;
  iat: number;
  exp: number;
};
```

## Events Published

| Event                         | Trigger                       | Consumers |
| ----------------------------- | ----------------------------- | --------- |
| user.login                    | Successful login              | audit     |
| user.logout                   | Logout                        | audit     |
| user.created                  | Admin creates user            | audit     |
| user.role_changed             | Admin changes role            | none      |
| rbac.role_assigned            | Role set on create or change  | audit     |
| rbac.role_permissions_changed | Role created, edited, deleted | audit     |
| user.deactivated              | Deactivate, ban, auto-block   | research  |

## Key Dependencies

- `argon2` -- password hashing
- `@nestjs/jwt` -- JWT signing and verification
- `ioredis` -- session cache (optional, for token blacklisting)
- `jsonwebtoken` -- low-level JWT operations

## Security Considerations

- Passwords are never logged (pino redaction configured for `password`, `passwordHash`, `refreshToken`)
- Refresh tokens are rotated on every use to prevent replay attacks
- Failed login attempts should be rate-limited via `@nestjs/throttler` (100 req/min default)
- The admin seed user is created on first startup via `prisma/seed.cjs`

## The Super Administrator

One account carries `User.isSuperAdmin`. A **partial unique index** —
`users_single_super_admin_idx ... WHERE is_super_admin = true`, created in raw SQL
by the baseline migration (`prisma/migrations/app/*_baseline`) — guarantees at most
one. No HTTP path grants or clears the flag: `UpdateUserData` has no such field
and `createUserSchema` has no such field, so the only writers are the seed
(`prisma/seed.cjs`, `prisma/seed-super-admin.cjs`) and migration SQL.

**The contract does not state this index.** It lives only in the baseline migration. It is the only structural
guarantee that exactly one super administrator exists. If a planned migration ever drops it, reject it.

### Authority is two questions, answered in two places

| Question                                                       | Answered by                                    | Where                                                               |
| -------------------------------------------------------------- | ---------------------------------------------- | ------------------------------------------------------------------- |
| May this actor mutate **this row**, for **this scope**?        | `resolveSuperAdminMutability` (pure)           | `modules/users/service.utilities/super-admin-mutability.utility.ts` |
| Does this actor hold super-administrator **authority** at all? | `UsersService.assertSuperAdminActor` (DB read) | `modules/users/services/users.service.ts`                           |

They are separate because they fail differently, and they ship together because a
self-exemption on the first without a gate on the second is an escalation.

`SUPER_ADMIN_SELF_PERMITTED_SCOPES` holds `PROFILE` only. The super administrator
may rename themselves through the admin surface; role, status, plan, delete and
administrator-issued password rotation stay refused even for them, because the
partial unique index makes self-lockout unrecoverable through the product. Their
own password still changes through `/users/me/password`.

### Administrator-class mutations

These require a super-administrator actor: creating an `ADMIN`, promoting to
`ADMIN`, demoting an `ADMIN`, suspending or reactivating an `ADMIN`, and editing a
**system** role's permission set. Mutations aimed at ordinary users are
deliberately not gated.

`RolesController` requires `ADMIN_PERMISSIONS_MANAGE` on every route. Before
2026-08-27 it required nothing beyond the `ADMIN` role enum, which let one
administrator strip grants from the `ADMIN` system role and thereby degrade every
administrator — an attack on the super administrator that never touched the super
administrator's row.

### System-driven writes are exempt

`EntitlementApplierService` (RabbitMQ billing events) and the plan-retirement
transaction write `activePlanId` on any row, super administrator included, on
purpose. A legitimate event that cannot be applied does not protect anybody — it
poisons a consumer retry loop.

### Refusal codes

`SUPER_ADMIN_IMMUTABLE` (wrong actor for this target), `SUPER_ADMIN_SELF_LOCKED`
(right actor, wrong scope), `SUPER_ADMIN_REQUIRED` (actor lacks authority). All
`403`; an unknown target id is `404`. Each is logged as a structured `WARN`,
because repeated attempts are a security signal.

Full rule: [`rules/35-super-administrator-and-privilege-boundaries.md`](../../rules/35-super-administrator-and-privilege-boundaries.md) ·
Decision: [ADR-073](../13-adr/adr-073-super-administrator-authority.md)

## Why a login refusal says what it says

Sign-in has four outcomes and only two of them name a reason. The rule that
decides which is: **has the caller proved the account is theirs?**

| Case                        | Response                   | Reason                                           |
| --------------------------- | -------------------------- | ------------------------------------------------ |
| Unknown address             | `INVALID_CREDENTIALS`, 401 | Nothing proved                                   |
| Wrong password              | `INVALID_CREDENTIALS`, 401 | Nothing proved — byte-identical to the row above |
| Right password, `PENDING`   | `EMAIL_NOT_VERIFIED`, 403  | Ownership proved                                 |
| Right password, `SUSPENDED` | `ACCOUNT_SUSPENDED`, 403   | Ownership proved                                 |

That is why `AuthManager.login` verifies the password **before** any branch on
`user.status`, and why the unknown-address branch still calls
`burnPasswordVerification` — identical bodies are not enough when one branch
returns in a millisecond and the other pays for argon2id. A stopwatch is an
enumeration oracle too.

`ACCOUNT_SUSPENDED` used to be thrown before the password was ever checked, which
told any stranger that an address was registered here. If you are changing this
ordering, read [ADR-096](../13-adr/adr-096-login-failure-taxonomy-without-account-enumeration.md)
first — the ordering **is** the security property.

The frontend never renders the backend's message for any of these; it maps the
error **code** through `classifyLoginFailure` to translated copy. The backend
message says "Invalid email or password", which is the exact phrasing the product
rejected.

## What the plan catalog publishes

`PlanCatalogEntry` is an explicit field list, not a spread, so a new `Plan`
column cannot publish itself. Two categories:

**Published, because the customer is entitled to it.** Price versions, all three
token windows (`dailyTokenQuota` / `weeklyTokenQuota` / `monthlyTokenQuota`),
currency, trial terms (`isTrial` and `trialDurationDays`, any whole number of days
1..3650 set per plan; see `adr-140-dynamic-trial-length`), `isPublic` / `isActive`, and `paygCreditPercentBps` — the
share of the monthly price that becomes connector credit. Rule 37 names that
ratio as public explicitly: a customer is entitled to know what share of their
payment becomes credit. Until it was added, the public pricing page defaulted it
to `0` and advertised "0% becomes credit" on every plan.

**Never published.** `monthlyProviderCostCeilingMicroUsd` — a margin control,
not a product limit. `plan-catalog.utility.spec.ts` asserts it is absent by
serialising the projection and grepping it, so the guard survives a refactor.

Remember `null` means unlimited and `0` means disabled; they are not
interchangeable, and the projection preserves the difference.

### The public pricing page has no fallback

`usePublicPricing` used to fall back to seven hardcoded plans — names, prices
and token quotas — whenever the catalog could not be read, while reporting
`isError: false`. A backend outage therefore rendered confident prices nobody
had checked against the database in months. A wrong price shown calmly is worse
than an error, because it is a price a customer can hold us to.

That constant is deleted. If the catalog cannot be read the page says so and
offers a retry, and "we have no public plans" stays distinct from "we could not
ask". `isPublic`/`isActive` are filtered at the fetch boundary, not per page: a
retired plan must still be served to payment-service so existing subscribers
keep working, and must not be offered to anyone new.

## Transactional email

Every email to a human account holder is sent in that account's
`languagePreference`, in all 13 supported languages.

- **Copy** — `modules/auth/email/copy/<locale>.copy.ts`, one file per language,
  `en.copy.ts` is the source of truth. Text only, never markup.
- **Layout** — `modules/auth/email/utilities/auth-email-render.utility.ts` owns
  every tag and escapes every interpolated value. Tables and inline styles only,
  because every serious client strips `<style>`. `ar` and `fa` render `dir="rtl"`.
- **Locale resolution** — `AuthEmailRecipientService`. Adapter methods take an
  `AuthEmailRecipient`, never a bare address, so a send site cannot compile
  without a locale.
- **Registration** — the client sends `languagePreference` in the register
  payload. There is no session yet to read a preference from, so without it the
  very first email (the one gating sign-in) would always be English.

`AUTH_EMAIL_DICTIONARIES` is a total `Record<UserLanguagePreference, …>`: adding a
language to the enum breaks the build until its copy file exists. There is no
runtime fallback to English by locale, deliberately — a silent fallback is
indistinguishable from a translation nobody noticed was missing.

The deployment-status email is the one exception and stays English: it goes to the
operator mailbox, which belongs to no account.

### Resend rate limiting

`POST /auth/email-verification/resend` claims a 60-second cooldown in Redis for
the **submitted address**, before it looks anything up. The ordering is the
security property, not a performance choice: a cooldown that only applied to
real accounts would let anyone discover which addresses are registered by
observing which ones are rate-limited.

The key is `auth:email-verification:resend:<sha256(normalised address)>` — the
address is hashed so a keyspace dump is not a signup list, and normalised so
`Ada@Example.com` and `ada@example.com` share one window. Every response carries
`retryAfterSeconds`, including the one that actually sent an email; a field that
only appears when refusing is itself a signal.

The frontend countdown on `/check-email` mirrors that number. It is not the
limit — reload the page or open a second tab and the server still refuses.

Runbook: [skills/change-a-transactional-email.md](../../skills/change-a-transactional-email.md) ·
Rule: [rules/43](../../rules/43-account-state-disclosure-and-transactional-email.md)

## Activating a pending account

A self-registration lands in `UserStatus.PENDING` with `emailVerifiedAt = null`,
and login hard-blocks anything that is not `ACTIVE`. `PATCH /users/:id/activate`
is the administrator's way through that wall.

It is deliberately **not** `reactivate`. Reactivating lifts a suspension on an
account that has already verified its address; activating asserts that an
administrator vouched for an address the product never confirmed. So activation
is one transaction over three writes that must not be separable:

1. `status` → `ACTIVE`
2. `emailVerifiedAt` → now
3. every outstanding `EmailVerificationToken` marked **consumed**

Consumed rather than deleted, so the verify-email page can tell "already used"
from "never existed" and say which. Activating a non-`PENDING` account is refused
with `USER_NOT_PENDING` rather than silently doing the right-looking thing.

The action publishes `EventPattern.USER_ACTIVATED` and audit-service records it at
`HIGH` severity beside the temporary-password action, because vouching for an
unverified address is where an investigation would start.

Before 2026-08-27 the only ways to flip the status were `PATCH /users/:id` and
`PATCH /users/:id/reactivate`. Neither set `emailVerifiedAt`, so the account came
out `ACTIVE` but unverified; neither touched the token, so the emailed link stayed
live; and both published `USER_CREATED` with a payload satisfying no payload type
and consumed by nothing. `USER_UPDATED` and `USER_REACTIVATED` now exist so those
three events say three different things.

## Plan flags: signup versus popular

`Plan` carries two independent flags.

| Flag        | Meaning                                                                                        | Written by                          |
| ----------- | ---------------------------------------------------------------------------------------------- | ----------------------------------- |
| `isDefault` | The plan a new signup is granted. Read by `AuthManager.register` and by `UsersService.create`. | `POST /admin/plans/:id/set-default` |
| `isPopular` | The plan the public pricing page badges "Most popular". A marketing claim.                     | `POST /admin/plans/:id/set-popular` |

They were one flag until 2026-08-27, so the badge always followed the signup
plan — which meant the pricing page advertised the free tier as the most popular
one.

`Plan.popularKey` is a nullable `@unique` column emulating a partial index, the
same trick `PlanPriceVersion.activeKey` uses: it carries the literal `'popular'`
while a plan holds the badge and `NULL` otherwise, so Postgres rejects a second
badged plan rather than an application-level "unset the others" racing between
two administrators.

**Neither flag is writable through the plan DTOs**, and the migration that added
`isPopular` deliberately does not write `isDefault` on any row — moving the signup
plan is an operator decision per install, never a migration. See
[ADR-074](../13-adr/adr-074-plan-signup-flag-and-popular-badge.md).

## Module Structure

```
src/
  modules/
    auth/
      controllers/auth.controller.ts
      services/auth.service.ts
      auth.module.ts
    users/
      controllers/users.controller.ts
      services/users.service.ts
      users.module.ts
    health/
      controllers/health.controller.ts
      services/health.service.ts
      health.module.ts
```

## Email Change

The authenticated email-change flow keeps ownership scoped to the current access-token subject:

| Method   | Route                                          | Purpose                                                                           |
| -------- | ---------------------------------------------- | --------------------------------------------------------------------------------- |
| `POST`   | `/api/v1/users/me/email-change`                | Request a change and send an OTP to the current email.                            |
| `POST`   | `/api/v1/users/me/email-change/verify-current` | Verify the current-email OTP and send a confirmation link to the requested email. |
| `POST`   | `/api/v1/users/me/email-change/resend`         | Resend the active step without revealing account or delivery state.               |
| `GET`    | `/api/v1/users/me/email-change`                | Return the caller's pending request status.                                       |
| `DELETE` | `/api/v1/users/me/email-change`                | Cancel the caller's pending request.                                              |
| `POST`   | `/api/v1/auth/email-change/confirm`            | Publicly consume the one-time confirmation token and complete the swap.           |

The five `/users/me` operations require authentication, derive the user ID from the current principal, and never accept a caller-supplied user ID. Mutating operations are throttled to five requests per minute. Request and resend responses stay generic to resist account and email enumeration.

The manager stores only hashes of OTPs and confirmation tokens. OTP expiry, confirmation expiry, resend cooldowns, maximum attempts, and single-use state transitions are enforced before completion. The final email swap and request completion run transactionally so a partial update cannot leave identity state split.

### Operations

The migration runs when the new container starts; regenerate the client (`npm run prisma:generate`) before building. Rebuild through the supported repository service lifecycle command, then verify the auth-service health endpoint and the email-change flow against the rebuilt container.

**Documented deviation:** the new SMTP messages use inline English templates in the existing auth email adapter. The repository currently has no email-template or email-i18n layer; introducing one is outside Batch 09.

---

## PAYG connector credit (ADR-078)

This service owns the wallet. `modules/credit/` holds `UserCreditWallet`,
`CreditLedgerEntry`, `CreditPackage(+Version)`, the reservation manager, the
grant renewal, the reservation sweeper and the PAYG classification;
`modules/system-settings/` holds the kill switch.

| Method     | Route                                                   | Purpose                                                                                                                                                                                                                                                    |
| ---------- | ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST`     | `/api/v1/internal/credit/reserve`                       | Place a hold. Returns the `maxOutputTokens` the caller MUST send the provider.                                                                                                                                                                             |
| `POST`     | `/api/v1/internal/credit/finalize`                      | Settle a hold against measured usage. Replies `{ settled, billingMode, settledCostMicroUsd? }`; the cost is PAYG-only (F108).                                                                                                                              |
| `POST`     | `/api/v1/internal/credit/release`                       | Give a hold back. Idempotent.                                                                                                                                                                                                                              |
| `POST`     | `/api/v1/internal/credit/job-refund`                    | Return what the wallet paid under the named request ids, once per hold (ADR-280). `pending` while a hold is still open. `reason` names the wording: `NO_CLIPS` (default, "the job delivered no clips") or `NO_FILE` ("Refund: no file was made", ADR-319). |
| `GET`      | `/api/v1/internal/credit/wallet/:userId`                | Wallet snapshot for another service.                                                                                                                                                                                                                       |
| `GET`      | `/api/v1/internal/credit/packages[/:id/active-version]` | Server-side pricing for a top-up.                                                                                                                                                                                                                          |
| `GET`      | `/api/v1/credit/me`, `/me/ledger`, `/packages`          | The user's own balance, activity and buyable packages.                                                                                                                                                                                                     |
| `GET/POST` | `/api/v1/admin/credit/*`                                | Wallet inspection, manual adjustment, package catalog. `ADMIN_CREDIT_MANAGE`.                                                                                                                                                                              |

Every internal route requires `buildInterServiceAuthHeader` and Zod-bounded
input; they move dollars and deliberately do not inherit `internal/quota`'s
`@Public()` shape.

`Plan.monthlyProviderCostCeilingMicroUsd` is now the **user-visible** monthly
allowance, not a hidden margin control — a reversal of
`docs/06-data/plan-and-quota-specification.md`, recorded in ADR-078. It stays
identical to `monthlyTokenQuota` by construction, and `plan-catalog.spec.ts`
fails if they drift.

**Prompt-cache writes ([ADR-153](../13-adr/adr-153-anthropic-prompt-caching-with-cache-write-billing.md)).**
`reserve` takes an optional `cacheWritePromptTokens` (default 0): the most of the
prompt that could be billed as a cache write. `clampOutputTokensToBalance` holds those
tokens at the dearer of `cacheWritePerMillionMicroUsd` and the input rate, because
`applySettlement` charges `min(actual, held)` and an unsized premium would be
absorbed. `finalize` takes an optional `usage.cacheCreationPromptTokens` (default 0, a
subset of `promptTokens` disjoint from `cachedPromptTokens`);
`calculateCostMicroUsd` bills it at the write rate ONLY when that rate row is
positive, else as ordinary input. The count is persisted on
`weighted_usage_records.raw_cache_write_tokens`. Tests:
`credit/managers/__tests__/credit-cache-write.spec.ts`,
`credit/dto/__tests__/credit-internal-cache-write.dto.spec.ts`.

`RESERVE_QUOTA_LUA` has **nine** windows. See
`apps/claw-auth-service/CLAUDE.md` for the four things that are easy to break,
and `docs/03-architecture/payg-credit.md` for the mechanism end to end.

### Operations

Apply the migration and regenerate the client before deploying. This service
needs a **full container cycle** (stop → rm → rmi → build), not a rebuild:
`@nestjs/schedule` is a new dependency and a layer cache will serve the old
dependency set with no build error. **auth-service must be healthy before
payment-service starts** — see `docs/11-runbooks/runbook-payg-credit.md`. Both
docker entrypoints swallow a seed failure, so verify the allowances by reading
the table, never by reading the log.

## Ops access tokens (ADR-102)

| Method | Route                                | Auth                                                    |
| ------ | ------------------------------------ | ------------------------------------------------------- |
| GET    | `/api/v1/admin/ops-tokens`           | ADMIN + `ADMIN_SYSTEM_VIEW`                             |
| POST   | `/api/v1/admin/ops-tokens`           | ADMIN + `ADMIN_PERMISSIONS_MANAGE`; token returned once |
| DELETE | `/api/v1/admin/ops-tokens/:id`       | ADMIN + `ADMIN_PERMISSIONS_MANAGE`                      |
| POST   | `/api/v1/internal/ops-tokens/verify` | Service token; not proxied                              |

Table `ops_access_tokens` (migration `20260919120000_add_ops_access_tokens`).

## Sessions across tabs and "Remember me" (ADR-106, 2026-09-19)

| Field / constant                                       | Meaning                                                                                                                  |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| `Session.persistent`                                   | "Remember me". Default `true`; set from `rememberMe` on `POST /auth/login`, kept on rotation                             |
| `JWT_REFRESH_EXPIRY`                                   | refresh lifetime of a remembered session (7 d, sliding)                                                                  |
| `auth.sessionOnlyRefreshTtlSeconds` (registry setting) | refresh lifetime with remember me off (default 12 h, sliding; 1 h to 30 d); the web client also ends it on browser close |
| `auth.refreshReuseGraceMs` (registry setting)          | default 30 s (0 to 5 min): a just-used token presented again gets a sibling instead of revoking the family               |

`rememberMe` is optional and strictly boolean. VS Code and the device flow do
not send it and keep the long session.

## Metered features that refuse (ADR-110, 2026-09-19)

`POST internal/quota/features/reserve` returns `{allowed, reservationId}` or
`{allowed:false, reason, used, limit, window}`, and holds one run before the
work. `POST internal/quota/features/settle` takes `{reservationId,
outcome: CONSUME|RELEASE}` afterwards. The first user is `FILE_GENERATION`
(daily per plan; see `docs/business/plan-allowances.md`). `features/consume`
still only counts, after the fact. Admins and plan-less users are never
refused. Both these and `internal/users/:id/entitlements` require
`Authorization: Service <INTER_SERVICE_AUTH_TOKEN>` (ServiceTokenGuard) since
2026-09-20; `EntitlementsAdapter` sends it. A caller that does not is 401
(TD-035). Deploy auth-service and its callers together.

The second user is `PLUGIN_CALLS` (plugins, batch 2): the plugin service reserves one per tool call and settles it afterwards,
through the same two routes. `Plan.maxPluginCallsPerDay` is the editable cap (`null` unlimited, `0` disabled, default 20) and
`PlansRepository` writes the derived `PLUGIN_CALLS` rule in the same transaction as the plan, and every reserve counts and writes
under a per-user, per-feature advisory lock so the cap holds under concurrency; see the "Plugin calls are metered" section of
`apps/claw-auth-service/CLAUDE.md` for tiers, migrations and specs.

The third user is `FILE_TRANSFORM` (2026-12-22): files made without AI, no tokens, a count per UTC day (numbers in
`docs/business/plan-allowances.md`). It and `FILE_GENERATION` are rule rows with no plan column; admin plan create and update take
`maxFileTransformsPerDay` and `maxFileGenerationsPerDay`, and the plan view returns them.

- `features/reserve` also answers `existing`: `null` for a new hold, `RESERVED` when the same `requestId` is already running,
  `CONSUMED` when it already delivered. A caller must not run the work again for the last two.
- `features/settle` answers 200 `{settled}` (it was 204). `false` means the hold was already settled and nothing changed.
- `features/reserve` takes `leaseOwner`, a random id per run. The hold is then alive for `auth.fileReservationLeaseSeconds` and
  kept alive by `POST features/renew` `{reservationId, leaseOwner}` -> `{renewed}`. A repeat while it is alive answers `RESERVED`
  with `leaseSeconds` (null: an older hold, nobody can tell); after that it takes the same hold over (`takenOver: true`, no second
  slot), and the first run can no longer settle it.
- `features/settle` takes `reason` with RELEASE: `HANDED_OVER`, `CANCELLED` or `BUSY` (a part of the platform was full
  or away and never got the file). Only a release without a reason is a failed file for the hourly cap. `BUSY` is stored as `CANCELLED`; the debug line
  of the release names it. An auth-service that does not know a reason answers 400, and the callers then release without it.
- Callers use `runWithFileAllowance` and `fileReservationKey` from `@claw/shared-entitlements`, which do both.
- **A failed file try gives its tokens back when it was our fault (ADR-319, 2026-12-23).** `features/settle` also takes `code` (a code in capitals, at most 40
  characters; an auth-service that does not know it answers 400 and callers repeat without it). `finalize` takes an optional `chargeId`
  (`filetry:<userMessageId>:<regenerateCounter>:<tag>`) that stores one `token_call_charges` row beside the counters.
  `POST /api/v1/internal/quota/features/refund-try` (service token) takes `{ userId, userMessageId, regenerateCounter }` and answers
  `{ state: 'REFUNDED', tokens, creditMicroUsd }`, `{ state: 'NOT_OWED' }` (a file was delivered, or the cause was not ours), `{ state: 'PENDING' }`
  (a hold is still open, or the credit hold is) or `{ state: 'CAPPED' }` (`auth.fileTryRefundsPerHour`,
  counted under a per-user database lock; if it cannot be read the answer is `PENDING` and the background job settles it). It is idempotent: a repeat or a
  concurrent call answers the same figures and moves no money twice. The usage view (`GET /auth/me/usage`) adds `refunded` to each window. A sweeper
  finishes holds the caller could not.
- A failed run is free, so the failures have their own cap: past `auth.fileFailuresPerHour` a reserve is refused with
  `window: 'HOUR'` (a used-up day says `DAY`). A redelivery still passes. Administrators are not capped.
- In a plan update, `'DEFAULT'` removes the rule, so the default of the table below applies again.

| Key                                 | Default | Bounds        | Meaning                                                                                                       |
| ----------------------------------- | ------- | ------------- | ------------------------------------------------------------------------------------------------------------- |
| `auth.fileTransformsPerDayDefault`  | 20      | 0 to 100,000  | daily count for a plan with no `FILE_TRANSFORM` rule; 0 refuses                                               |
| `auth.fileGenerationsPerDayDefault` | 15      | 0 to 100,000  | the same for AI-written files                                                                                 |
| `auth.fileReservationLeaseSeconds`  | 120 s   | 15 to 3,600   | a file job silent for this long is taken to have died: a repeat of its request runs under the same slot       |
| `auth.fileReservationStaleSeconds`  | 3,600 s | 600 to 86,400 | a hold older than this is freed on the user's next file request; keep it above the longest job plus its queue |
| `auth.fileFailuresPerHour`          | 30      | 1 to 100,000  | failed runs of both features one user may have in an hour; past it a reserve is refused                       |
| `auth.fileTryRefundsPerHour`        | 10      | 1 to 100,000  | refunds of failed file tries one user may have in an hour (ADR-319); past it the tokens stay charged          |
| `auth.fileTryRefundDelaySeconds`    | 20 s    | 5 to 3,600    | how long a released hold waits before the sweeper refunds it, so the live call is first                       |
| `auth.fileTryRefundMaxAttempts`     | 40      | 1 to 10,000   | tries of the sweeper on one hold before it gives up (it stays PENDING and is logged)                          |
| `auth.fileTryRefundSweepBatch`      | 50      | 1 to 1,000    | holds the sweeper takes per round                                                                             |

## Media plan gates (ADR-122, 2026-09-25)

Four `Plan` fields, modelled like `allowCompareMode`:

| Field                  | Type (default)  | Free | Paid tiers |
| ---------------------- | --------------- | ---- | ---------- |
| `allowImageGeneration` | Boolean (false) | off  | on         |
| `allowHelperVision`    | Boolean (false) | off  | on         |
| `allowTextToSpeech`    | Boolean (false) | off  | on         |
| `maxVideoSeconds`      | Int? (60)       | 60   | 600        |

`null` video = unlimited, `0` = disabled. Exposed on `GET
/internal/users/:id/entitlements` (`plan.featureGates.*`,
`plan.limits.maxVideoSeconds`), on the plan views/catalog, and editable by
create/update plan DTOs. Migration `20260925200000_add_media_plan_gates` sets
existing rows by slug; `plan-catalog.json` `media` feeds fresh installs.
Business rationale: [`docs/business/plan-allowances.md`](../business/plan-allowances.md#media-features-per-plan-adr-122-2026-09-25).

## Free credit-connector requests (ADR-142, 2026-10-01)

`Plan.creditConnectorFreeRequestsPerMonth` (`Int?`, default 0; `null` unlimited, `0` none): free
requests per UTC month, one total across all credit connectors (counted first for a finite allowance, enforced even with the metering switch off; purchased credit bypasses it), for a token-priced call.
Free = 2, every other plan = 0. Editable through the create/update plan DTOs (`0..1,000,000` or
`null`), returned on the admin plan view and the public catalog. Enforcement is in
`CreditReservationManager` (credit first, allowance as the fallback), counted in
`credit_free_allowance_usage`, and shown to the user as `freeAllowance` on `GET /credit/me`. See
[ADR-142](../13-adr/adr-142-free-allowance-on-credit-connectors.md) and
[`payg-credit.md`](../03-architecture/payg-credit.md#free-allowance-on-credit-connectors).

## A revoked session is refused everywhere (ADR-112, 2026-09-20)

Every revoke — logout, a family revoked for refresh-token theft, an admin
action — goes through `TokenSessionManager`, which publishes the revoked
session ids to Redis (`auth:revoked-session:<id>`) with `JWT_ACCESS_EXPIRY` as
the TTL. `SessionRevocationGuard` from `@claw/shared-auth` is registered after
each service's own `AuthGuard` and refuses those tokens.

- `revokeSessionFamily` returns the ids it revoked, not a count: the ids are
  what gets published.
- The write is best-effort and the read fails open. Redis being down restores
  the old behaviour (valid until expiry), never a sign-out storm.
- Refresh was never affected: rotation reads the session row.

## Grafana behind the admin session (ADR-115, 2026-09-23)

`modules/grafana-access` is the only way into Grafana; Grafana itself has no
login. `POST /api/v1/auth/grafana-access` (ADMIN + `ADMIN_SYSTEM_VIEW`) sets a
cookie — `claw_grafana`, httpOnly, Secure, `SameSite=Lax`, `Path=/grafana` —
signed with a key **derived** from `JWT_SECRET` under its own audience
(`deriveScopedKey`/`signScopedToken` in `common/utilities/scoped-token.utility.ts`),
so it can never be confused with a user access token in either direction.
Nginx's `auth_request` calls `GET /api/v1/auth/grafana-access/verify` — public
because the caller is nginx forwarding the browser's cookie, not a Bearer
token — which checks the signature and then the SAME revocation key
`SessionRevocationGuard` reads, failing open on a Redis error like every other
revocation check. On success it names the admin in `X-Grafana-User`, which
nginx copies into the header Grafana's `auth.proxy` trusts, always
overwriting whatever the browser sent.

The cookie's life is `min(15 min, JWT_ACCESS_EXPIRY)` — never just 15 minutes:
a longer access-token lifetime does not widen it, because Redis forgets a
revoked session after one access-token lifetime and the cookie must never
outlive that. `GET /grafana-access/verify`'s successful calls are excluded
from the request log (`ROUTINE_SUCCESS_PATHS`) — one call per Grafana asset or
panel query would otherwise fill the 30-day log store with the same line.

## Deployment live progress reads both lanes (2026-09-25)

The admin deployment page's "Live deployment progress" panel comes from
`GithubActionsAdapter.latestRun()`. Production has two lanes: a manual
dispatch of `deploy-production.yml`, and the automatic lane, where
`release.yml` calls `deploy-production.yml` as a reusable workflow. The
automatic rollouts exist only as the `deploy / Deploy <sha>` job inside a
release run, so reading `deploy-production.yml`'s run list alone showed the
last manual run forever. The adapter now lists recent runs of both workflows,
prefers a queued or running one, else the newest by `created_at`, skips
release runs that deployed nothing (GitHub-skipped, or a bare skipped `deploy`
job), and for a release run returns only its deploy jobs. The view carries
`triggerSource` (`DeploymentRunLane.AUTO` / `MANUAL`) and `commitTitle` (first
line of the triggering commit) for the page to label the run. A failed job
read of the best candidate returns null (the page says "unreachable") rather
than quietly showing an older run.

## Read-aloud voice preference (2026-09-26)

- `User.ttsVoice` — nullable, validated against `TTS_VOICES_BY_PROVIDER`
  (`@claw/shared-constants`), set through `PATCH /users/me/preferences`.
- `GET /api/v1/internal/users/:id/speech-preferences` (service token) →
  `{ ttsVoice }`, read by chat-service once per read-aloud POST.
- Migration `20260926100000_add_user_tts_voice`.

## Public profiles for Threads (ADR-180, 2026-10-14)

- `POST /api/v1/internal/users/public-profiles` (service token, body `{ ids }`, max 100) -> `[{ id, username, displayName }]` for ACTIVE accounts; unknown ids are absent.
- `GET /api/v1/internal/users/by-username/:username` (service token) -> `{ id, username, displayName }` or 404; case-insensitive, ACTIVE only. Used by threads-service to name comment authors, Thread owners and to resolve `@mentions`. No email, phone, role or status is ever returned. No migration.

## Usage attribution endpoints (2026-09-30)

- `GET /auth/me/usage/breakdown?from&to`: the caller's own weighted usage by
  surface (ledger `workflow`) and by model. The default window is 30 days,
  capped at 92. Integer totals. It lives under `/auth/me` because nginx sends
  `/api/v1/usage` to audit-service. A metered call's row is its credit hold's
  (workflow, provider, model, token slices, cost; `weightedTokens` is the
  cost-normalized figure). An unmetered call settles through
  `/internal/quota/finalize`, which writes a FINALIZED zero-cost row (raw
  tokens, weight = total tokens); its `surface` is "unattributed" (finalize
  carries no workflow). Input and output here add every slice back (fresh,
  cached and cache-write input; visible and reasoning output).
- `GET /auth/me/organizations/:id/usage`: per-member and per-model totals for
  an org owner/admin. Membership comes from agent-service's internal
  usage-scope route (`AGENT_SERVICE_URL`), never from its database.

## A named token reservation (2026-12-22)

`POST internal/quota/reserve` takes an optional `requestId` and answers it as `reservationId`. `finalize` and `release` take that
`reservationId`: the hold is then settled once, by whoever comes first, against the day, week and month it was taken in, so a job
that runs past midnight does not credit the new day. Both answer 200 `{settled}`; `false` means it was settled before. The hold is
one Redis key (`quota:hold:<id>`), changed together with the counters in one script. A finalize whose hold Redis lost counts the
whole usage. Without the id both routes work as before.

## One usage row per metered call (2026-11-30)

`POST internal/quota/finalize` takes an optional `settledReservationIds` (at most 128): the credit holds that already
wrote and settled this call's `weighted_usage_records` row. The Redis day, week and month counters and the daily
`token_usage_ledger` move as always; only the second (attribution) row is skipped, and only when EVERY named id is a
FINALIZED credit or free-allowance hold of that user (`countSettledHolds`). Anything else, a failed check included,
keeps the row, so a call is never lost. An older chat-service omits the field. Before this, every metered call counted
twice in statistics. Old doubled rows were left as they are.

A credit row stores disjoint token slices. The admin usage analytics sums (`USAGE_SUMS_SQL`) and the user and
organization attribution add them back. So do the usage explorer and observability pages since M2: input is the whole
prompt (fresh, cached and cache-write) and output the whole reply (visible and reasoning), so their input plus output
equals what the quota counted. The slices stay readable as parts of those totals, and the cache hit rate is cached
divided by the whole input.

## Runtime admission only reads (2026-11-30)

`POST internal/runtime/admissions` (service token) is asked once per coding-agent start. It checks `AGENT_USE`,
`CHAT_USE`, the trial and the model, then refuses with 429 and the web's code (`QUOTA_DAILY_EXCEEDED`,
`QUOTA_WEEKLY_EXCEEDED`, `QUOTA_MONTHLY_EXCEEDED`) when any window is used up (`usedUpQuotaWindow`, the same
tightest-window selection chat's gate makes). **It writes no quota counter.** It used to add the prompt estimate plus
4,096 tokens to the day key web chat uses and never settle it. Its only write is the idempotency record: a replayed
admission is answered from it before the quota is looked at. `release` deletes the record, so a retry is judged again.
`estimatedTokens` is still accepted and echoed (the wire shape is unchanged).

**AUTO.** With the header `x-claw-runtime-plan-routing: 1` (chat-service sends it for an AUTO run, which it publishes
to routing with the plan), AUTO is admitted when the plan grants routing something: allow-all, at least one cost
class, or at least one primary model on an allow list. `DENY_ALL` and empty grants answer `RUNTIME_MODEL_DENIED`.
Without the header AUTO is judged like a named model, as before. The header never widens a named model.

## The monthly money limit (REQ-QUOTA-001, 2026-12-24)

Beside the token windows, a plan's `monthlyProviderCostCeilingMicroUsd` now limits a user. Before: stored, enforced by
nothing (`QuotaService.reserveWeighted`, which would check it, has no caller). After:

- `QuotaService.isProviderCostReached(userId, ceiling)`: `null` = false, `0` = true, else
  `SUM(actual_cost_micro_usd)` of `weighted_usage_records` for the user, the current UTC month and `is_payg = false`,
  plus `SUM(estimated_cost_micro_usd)` of its platform-paid rows still `RESERVED` (running, or never settled),
  compared with `>=`. Open credit holds and unpriced calls add nothing. Free
  credit-connector requests count (the platform paid them). It runs on every entitlements read of a non-admin and uses
  the `(user_id, month_key)` index; there is no Redis counter, so nothing can drift and a new month starts empty.
- The entitlements payload `quota` has the optional `providerCostReached: boolean` (absent for an administrator, and from
  an older auth-service). The ceiling and the spent amount are never sent.
- `POST internal/runtime/admissions` refuses with 429 `PROVIDER_COST_BUDGET_EXCEEDED` ("Monthly usage limit of your plan
  reached"). When a token window is used up too, the money limit is named (its wait is a month), as the web chat does.
- `POST internal/quota/reserve` (file translation and Highlight job holds) refuses at the ceiling with the answer it
  already gives for a used-up day (`ok: false`, `QUOTA_EXCEEDED`) plus `providerCostReached: true`, so those callers
  stop as before and name the usage limit, not tokens. A retry of a hold already taken is answered as taken. Before: tokens only.
- A failed read fails the entitlements read, the same way a token window read fails: the request is refused.
- `POST internal/credit/reserve` refuses at the ceiling too, for a call that takes **no** credit hold (the kill switch
  off, or a connector not billed in credit): 402 `PROVIDER_COST_BUDGET_EXCEEDED`, so `PaygMeter` passes the code on
  instead of reading an outage. Before: no check, so read aloud and a picture or video retry ran past the limit.
  `CreditPlanCeilingService` reads the plan and `QuotaService` (not `EntitlementsService`, which would close an import
  cycle). Never refused: administrators, an exempt provider, a `THREADS` call. A call billed in credit reads the limit too.
  Fixed-price surfaces (`reserveFixedPrice`) read it since 2026-12-25, only for a user charged credit.
- **Media cost is recorded (2026-12-24).** Before: a picture, video, sound, transcription or router call that took no
  credit hold wrote no usage row. Now reserve answers a zero-money hold (`heldMicroUsd` 0) stored as a
  `weighted_usage_records` row with `is_payg = false` and the expected cost, and finalize writes the vendor cost (the
  expected cost when there is no price or no measured amount); no wallet or ledger entry. `weighted_tokens` of that row
  holds tokens, never the cost: the user's usage breakdown shows it.
  This is every such call while credit charging is off for the user. A platform-paid call with no credit hold counts only
  when its caller reports it to `internal/credit/platform-cost` (below).
  The plan is chosen as the entitlements read chooses it: the assignment in force, else the default plan.
- **Bought credit continues (2026-12-24).** Before: every check above refused whatever the wallet held. Now the limit
  applies only when the user has no bought credit left (`boughtCreditMicroUsd`: the purchased bucket, net of holds; never
  the plan grant). `quota.providerCostReached` is false while bought credit remains (the long-job hold is not lifted:
  no credit pays its calls, so it refuses new holds at the ceiling); `POST internal/credit/reserve` holds the call on bought credit only and settles or releases it like any hold.
  A connector billed in credit follows the same path past the limit (`holdBoughtCredit`): the plan grant is not spent and
  no free allowance request is admitted. With the
  kill switch off the limit refuses, bought credit or not, because nothing would be debited.
- **Per-call input cap.** Entitlement limits now include `maxInputTokensPerCall` from the plan (`null` = none), so
  chat-service can fit agent calls to it. Before: not sent.
- **One grant per month.** `CreditGrantService.ensureCurrentPeriod` rolls the wallet through a gate
  (`CreditWalletRepository.lockForPeriodRoll`): the transaction goes on only while the wallet is the one that was read. A
  lost race returns `null`, and the caller reads and decides again, at most `CREDIT_GRANT_ROLL_TRIES` times. Before,
  parallel first calls each added a grant. Real-database proof: `credit-grant-roll.postgres.spec.ts` (`GRANT_ROLL_PG=1`).
- **Ollama cloud.** It arrives as `OLLAMA` or `OLLAMA_CLOUD`; `payg-classification.utility.ts` reads both as one
  connector. Its calls are priced from the `OLLAMA_CLOUD` rows of routing's registry
  (`priceListProvider`), so settled use counts toward the limit. A model not listed is unpriced: no cost, no charge, no
  refusal. `PaygMeter` must send `OLLAMA` to the credit reserve for a buyer past the limit to be charged for it.
- **Media adapter names.** Before: `VIDEO_GROK`, `IMAGE_GEMINI` and the like found no price, so a row got no cost and
  chat refused the pick on cost-class plans. Now `mediaPriceConnector` (`@claw/shared-utilities`) reads them under
  their connector in auth pricing and in the chat plan check, which still requires the plan's media gate. A per-second
  or per-image model that arrives on the token-only finalize is logged and recorded as unknown, never 0.
- **Plan credit rate.** `paygCreditPercentBps` is accepted by plan create and update (0 to 10000), audited as
  `plan_credit_rate_changed`. Since 2026-12-25 see "Plan shares and price versions" below. The wallet stores the plan and rate of the current grant (`period_grant_plan_id`,
  `period_grant_percent_bps`, migration `20261224150000_period_grant_rate`), so editing a rate never moves credit already
  granted. Before: the field was silently dropped.
- Tests: `quota/services/__tests__/provider-cost-limit.spec.ts`, `entitlements.service.spec.ts`,
  `runtime-admission.shared-meter.spec.ts`, `provider-cost-job-hold.spec.ts`, `provider-cost-reserve.spec.ts`, `credit-plan-ceiling.spec.ts`.

### Platform cost, may-start, tool fees and pilot users (2026-12-25)

Both routes are under `internal/credit`, need the service token and are not routed through nginx.

| Route                | Body                                                                                                                              | Answer                                                                                                                                                                           |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST platform-cost` | `userId`, `requestId`, `provider`, `model`, `surface`, `costMicroUsd` (0 to 1,000,000,000), `occurredAt` (this month or the last) | 200 `{ recorded }` (false for a true repeat), 400 `PLATFORM_COST_OUT_OF_PERIOD`, 404 `ENTITY_NOT_FOUND`, 409 `PLATFORM_COST_CONFLICT` (known request id, another user or amount) |
| `POST may-start`     | `userId`, optional `provider`, `surface`, `expectedCostMicroUsd`                                                                  | 204, 402 `PROVIDER_COST_BUDGET_EXCEEDED`, or 404 `ENTITY_NOT_FOUND`                                                                                                              |

- Before: a cost with no credit hold left no row. Now it can be recorded. The row is `is_payg = false`, unique on the new
  column `platform_cost_key` (migration `20261225030000_platform_cost_key`), and dated `occurredAt`.
- `reserve` and `finalize` take an optional `toolCostMicroUsd`. Before: a vendor search or code-run fee was charged only
  up to a hold that did not include it. Now it is in the hold, the charge and the money limit, never in tokens or
  `maxInputTokensPerCall`. A tool fee above the whole balance answers as an unaffordable request. Callers must send it:
  on reserve every fee expected, searches and code runs included; on finalize only a fee that `searchCalls` and
  `codeRuns` do not already price, or it is charged twice. Refused with a fixed price (400 `CREDIT_FIXED_PRICE_MIXED`).
- `may-start` refuses only a user whose recorded cost has reached the limit. `expectedCostMicroUsd` is used for one thing:
  whether bought credit covers the work past the limit.
- A hold is verified against the wallet the atomic step returns and undone if it no longer fits.
- A hold refused on the grant window is split again between the grant and bought credit, at most
  `CREDIT_HOLD_SPLIT_TRIES` times. Before (until 2026-12-31): parallel holds that emptied the grant between the read and
  the atomic step made it refuse a user whose bought credit covered the hold.
- `isCreditChargingOn(settings, userId)` is the one place that reads the switch: the main switch, else the pilot list.
  `planMoneyLimitMicroUsd(plan)` is the one place that reads the plan's money limit.
- The pilot list is a system setting (`PUT admin/settings/payg.credit.pilot_user_ids`), not a tunables-registry entry:
  the registry has no list type. A value that is not a list of ids is refused (400 `SYSTEM_SETTING_VALUE_INVALID`).
- With the main switch off and an empty list nothing changes for any user. Compared on a real database, old code against
  new, for 5 kinds of account, 3 states of the limit and 12 kinds of call: the same answers, usage rows, ledger and wallet.
- Tests on real databases: `credit-switch-on-proof.postgres.spec.ts` (opt-in: `PAYG_PROOF_PG_URL`,
  `PAYG_PROOF_REDIS_URL`; CI skips it).

### Plan shares and price versions (2026-12-25)

- `plan_price_versions` has `credit_percent_bps`, `cost_limit_percent_bps` (null = the plan's fixed limit) and
  `monthly_base_minor`, written when a version is published. `plans.cost_limit_percent_bps` is what the next version
  gets. `user_plan_assignments.plan_price_version_id` is what the user pays; every new assignment sets it.
  `user_credit_wallets.period_grant_price_version_id` keeps a grant's rate for the same version.
- Migration `20261225040000_plan_shares` fills today's rate and monthly price, pins every active assignment to the
  monthly version on sale, and changes no credit or limit. `prisma/seeders/price-version-shares.seeder.cjs` fills
  versions that the seeders publish, and pins active assignments that have no version, at each start.
- Credit is read in `CreditGrantService.resolvePeriodGrant`, the limit in `planMoneyLimitMicroUsd`; both through the
  plan returned by `PlansRepository.findEffectiveForUser`, which carries the pinned version.
- Admin plan create and update take `costLimitPercentBps` (0 to 10000 or null); with the credit share above 10000 it
  is 400 `PLAN_SHARES_TOO_HIGH`. A save that names a share publishes new versions of every term when they differ;
  the share and its versions are stored in one transaction.
- `GET auth/me/entitlements` adds `planTerms { priceVersion, monthlyCreditMicroUsd }` (never the limit). The admin plan
  overview adds `terms { priceVersion, monthlyCreditMicroUsd, monthlyCostLimitMicroUsd }`.
- Billing events: `planPriceVersionId` is stored on the assignment. Without it (an older producer) the user keeps the
  paid version of the same plan, else gets the one on sale.
- Proof on a real database: `plan-shares.postgres.spec.ts` (`PLAN_SHARES_PG=1`; CI skips it).

### Paid months (REQ-PLAN-CREDIT-003, 2026-12-25)

Before: the plan grant and the money limit followed the UTC calendar month for everyone.

- Migration `20261225050000_paid_periods` adds nullable `user_plan_assignments.paid_period_anchor_at`,
  `paid_through_at`, `paid_refunded_at` and `user_credit_wallets.paid_period_start_at`. All empty means calendar month.
- `findPaidWindow` (`plans/utilities/paid-window.utility.ts`) is the one place that answers which paid month a user is
  in; `paid-period.utility.ts` holds the date steps.
- The applier sets the start on a subscription's first event (`paidPeriodStart`, else the event's effective time) and
  keeps it afterwards. `paidPeriodStart` and `paidPeriodEnd` are optional on the billing events.
- The grant roll, the money-limit sum and the plan grant hold counter use that month. A paid hold stores its start in
  `billing_period_key`. The wallet's `periodKey` is the calendar month the paid month ends in, and `grantResetsAt` the
  end of the paid month.
- A subscription first seen with no start stays on the calendar month; nothing changes on release day.
- **Upgrade inside a paid month** (a default the owner has not confirmed yet). Before: the larger credit waited for the
  next month. Now `paidMonthAllowance` adds the difference between the two monthly credits, times the share of the paid
  month left (payment's proration ratio), at once. It is computed from the subscription's assignment history
  (`findPaidPlanChanges`), so repeats add nothing. A smaller plan lowers the month's credit at once, as before.
- **One writer per user.** Billing events, admin and trial plan writes and plan retirement all lock the user's row
  before the assignment rows, so they wait for each other, neither deadlocking nor leaving two ACTIVE assignments.
  Before: two events at once could leave two.
- **A failed billing or top-up event is delivered again.** Before: the consumer recorded FAILED and acked, and a
  redelivery was dropped as a duplicate, so the event was lost. Now it throws: the shared broker rule retries it (3
  times, a fixed invariant of `@claw/shared-rabbitmq`) and then dead-letters it. A redelivery reopens an event that is
  FAILED or still PENDING. The `entitlement_inbox_events` row stays FAILED with its attempts and error until it
  succeeds. A top-up whose ledger row already exists is closed without a second credit. Not covered: nothing re-sends
  a dead-lettered event by itself, and the dead-letter queue keeps it for 24 hours.
- **A reconciliation that finds nothing paid ends only a bought plan.** It ends the plan the named subscription
  bought, and also a bought plan whose own end date has passed when payment names a different, newer subscription
  row. A granted, promotional or trial plan, a bought plan with time left, and a user payment has no record of are
  left as they are.
- **A payment event never ends a given plan.** A plan an administrator or a promotion gave stays through a
  cancellation, expiry, suspension, refund or chargeback of any subscription (a returned payment is still recorded).
  A refund or chargeback ends only the plan its own subscription bought (ADR-064). An expiry also leaves a bought
  plan that another subscription paid for while it still has time. An administrator who wants a plan gone changes it.
- Every paid month is stamped on the wallet, also at zero credit, so its reset date matches the money limit's. A move to
  an admin grant takes the calendar grant when the paid month ends.
- **A payment that was not applied is recorded and alerted.** A paid event older than an assignment no payment made
  (an administrator's grant or downgrade, or a trial) does not replace it. When the paid time still runs, the
  `entitlement_inbox_events` row gets `last_error` starting `PAYMENT_NOT_APPLIED` and the server logs get an ERROR
  with action `payment_not_applied` (user, event, plan, subscription ids). Nothing is changed for the user: an
  administrator decides. An old event after a refund or cancellation, or for time that has ended, is silent.
  Proof: `plan-retirement.postgres.spec.ts` (`PLAN_RETIRE_PG=1`; CI skips it).

- A calendar-month plan counts what the ledger shows was used since the 1st when its grant on the wallet is zero, so a
  plan that has credit gets the rest of its month once.
- Proof on a real database: `paid-period.postgres.spec.ts` (`PAID_PERIOD_PG=1`; CI skips it).

## Admin usage analytics (2026-10-05)

`modules/admin-statistics/` also serves per-user model/tool/credit-connector
breakdowns (`GET /admin/users/:userId/usage-breakdown`) and the platform-wide
Observability view (`GET /admin/usage-analytics`). Audit result: the per-request
owner is `weighted_usage_records` (provider, model, workflow, input/output tokens,
`tool_call_count`, `is_payg`, `is_free_allowance`, wallet micro-USD, actual/estimated
cost); gated tools live in `feature_usage_records`; the free-request counter in
`credit_free_allowance_usage` (one `*` row per user and month). No new data is
stored; migration `20261005090000` adds indexes only. Range cap 90 days, hourly up
to 7 days, daily beyond, `limit` max 50. Missing dimension: per-tool names for
in-turn tool calls (only a count) and image generation as a named tool; the
`workflow` column is the closest proxy.

`GET /admin/users/:userId/usage-statistics` also returns `providerCost` (2026-12-24, REQ-QUOTA-001): `spentMicroUsd`
(this UTC month's settled platform cost, own-credit calls left out), `ceilingMicroUsd` (`null` = none, `"0"` = blocked),
`planName` (`null` = no plan limits the account, including administrators). Strings. Admin only with
`ADMIN_USAGE_VIEW`; no user-facing route carries these figures. Before: tokens and credit spend only.

## Free allowance meter (ADR-162)

`CreditFreeAllowanceService.tryAdmit` now also refuses a model above the plan's price limit (`MODEL_NOT_COVERED`, thrown as `PAYG_MODEL_NOT_IN_FREE_ALLOWANCE`) and holds a request's worst-case cost against the month's meter in the same atomic statement as the count (`CreditFreeAllowanceRepository.tryConsume(key, limit, hold, budget)`). `finalize` settles the hold to the real cost (`settleSpend` -> `adjustSpend`); `release` gives count and hold back (`giveBack`). `GET /credit/me` carries `freeAllowance.meterUsedPercent`. Entitlements expose `freeCreditMaxModelOutputMicroUsd` for AUTO routing.

## Notifications (ADR-164, 2026-10-08)

`modules/notifications`: consumes `user.notification_requested`, writes `user_notifications` (idempotent on user + dedupe key), emails through `AuthEmailAdapter.sendThreadNotification` in the person's language, and serves the signed-in person's list, read marks and channel preferences under `/api/v1/notifications` (own nginx location). Email kinds `THREAD_READY_FOR_REVIEW`, `THREAD_PUBLISHED`, `THREAD_FAILED` and the community kinds `THREAD_COMMENTED`, `THREAD_COMMENT_REPLIED`, `THREAD_MENTIONED`, `THREAD_REACTED`, `THREAD_COMMENT_REACTED`, `THREAD_CHANGE_REQUESTED` (ADR-180) exist in all 13 copy files. The community kinds carry `params { actorName, actorUsername, title, excerpt }` and a link ending in `#comment-<id>` for comment kinds. See ADR-164 and ADR-180. research-service sends `DEEP_RESEARCH_NEEDS_ANSWER` when a job waits at its accepted limit (deploy auth first), `DEEP_RESEARCH_EXPIRING` some days before a report is deleted (off by default), and `DEEP_RESEARCH_READY` and `DEEP_RESEARCH_FAILED` when a background research job ends: fixed copy, no params, link `/deep-research` ([ADR-281](../13-adr/adr-281-a-finished-deep-research-job-asks-academic-apis-writes-a-cited-report-and-tells-its-owner.md)).

### Web Push (ADR-166, 2026-10-11)

`WebPushAdapter` (the only `web-push` import) sends to every row of `push_subscriptions` for a person whose `pushEnabled` is on, from `NotificationsService.receive` after the in-app row and email. Text is the localized email subject and preheader (`buildPushMessage`), so push has no strings of its own. Routes: `GET /notifications/push/config` (enabled and public key), `POST` and `DELETE /notifications/push/subscriptions` (own rows only, 204). Config: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, all three or push is off. A 404 or 410 from the push service deletes the subscription. Since web-push 4.0.0 (pure ESM, no default export) the adapter uses `import * as webpush from 'web-push'`; the old default import crash-looped auth-service and rolled back the v1.239.0 deploy (2026-11-23).

## Admin usage explorer

Paginated users table, per-user consumption, leaderboards and time series under `/api/v1/admin/usage-explorer/*`
(full email, audited): see [admin usage explorer endpoints](admin-usage-explorer-endpoints.md).

The split Observability pages read `/api/v1/admin/observability/*` (every user paginated, providers, models, plans, workflows,
hub overview with previous-period deltas): see the Observability section of
[admin usage explorer endpoints](admin-usage-explorer-endpoints.md) and
[ADR-169](../13-adr/adr-169-observability-is-split-into-pages-and-lists-every-user.md).

## Threads job budget (ADR-159 addendum, 2026-10-14)

Routes (service token, `/api/v1/internal/threads/budgets`): `reserve`, `calls/reserve`, `calls/finalize`, `calls/release`, `summary`, `close`. What changed after local QA of the Pro and Free paths:

| Defect found                                                                                     | What the service does now                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Parallel author calls: a Serializable conflict (`P2034`) surfaced as "credit checks unavailable" | Every budget transaction retries on `P2034` (8 attempts, full-jitter backoff 20 ms up to 400 ms). A transaction that still conflicts answers `503 THREAD_BUDGET_BUSY`; a genuinely spent cap answers `CAP_EXCEEDED` with what is left.                                                                                                         |
| A retried job attempt re-reserved the same request id and got a false "credit exhausted"         | `calls/reserve` is idempotent by request id: same hold = `ALREADY_RESERVED`; a finished row with a new hold is reopened; a duplicate of a finished hold answers `ALREADY_FINALIZED` / `ALREADY_RELEASED`. Body `detailed: true` returns `{reserved, outcome, remainingMicroUsd}`; without it the old boolean.                                  |
| Budget settled at the hold (about 5x too high)                                                   | The credit finalize settles the budget call at the amount CHARGED (0 for a free-allowance call). The caller's `calls/finalize` is a no-op once settled.                                                                                                                                                                                        |
| An unpriced model held 511k micro-USD against a 300k cap                                         | `credit/reserve` accepts `threadJobBudgetId`; the hold is clamped to the cap left, so the answer is shortened rather than refused.                                                                                                                                                                                                             |
| Cancelled job left the budget ACTIVE for ever (a call stayed RESERVED)                           | `close` releases in-flight calls in the same transaction, gives their credit holds back and settles the plan allowance; repeating it is safe.                                                                                                                                                                                                  |
| A failed enqueue leaked a budget and a Free allowance hold                                       | `reserve` releases its plan holds in `finally`; a lost create race adopts the winner without releasing the shared holds; `ThreadJobBudgetSweeperService` closes budgets ACTIVE for more than 12 h and releases allowance holds stranded on closed budgets.                                                                                     |
| A platform-failed Free Thread (no draft) used up the meter and the one lifetime Thread           | `close` accepts `PLATFORM_FAILED`: the lifetime plan hold is released and `ThreadJobBudgetFreeMeterRepository.refundFinishedCalls` returns the finished free calls' cost to the month meter exactly once (marker `free_refunded_at`, same transaction). `summary` adds `freeAllowanceMicroUsd`. Migrations `20261014090000`, `20261014090100`. |

Free plan: `THREADS` is allowance-eligible; its calls ride the monthly money meter and price limit (when the plan has them) but never the monthly request count, under every plan shape (ADR-162 addendum, D-P5-01). A refused Thread allowance answers 403 `THREAD_ALLOWANCE_UNAVAILABLE` with `feature`, `used`, `limit`, `window`; since [ADR-242](../13-adr/adr-242-one-feature-access-rule-and-a-monthly-thread-allowance.md) the allowance is the plan's two Thread numbers. No new environment variable, table or migration.

## Per-plan call limits (ADR-197, 2026-10-30)

`plans.max_input_tokens_per_call`, `max_output_tokens_per_call` and `max_cost_per_call_micro_usd` bound ONE call the
platform pays for. NULL means no cap and 0 means refuse. `CreditReservationManager.reserve` applies them in its
unmetered branches (`NOT_PAYG`, `METERING_DISABLED`) through `applyPlanCallLimits`: the output ceiling is clamped, and a
prompt that is too long, or that alone costs more than the cap, is refused with `PLAN_CALL_LIMIT_EXCEEDED` (HTTP 402,
no figure). A credit-wallet call, an administrator and a local provider are not limited. The administrator exemption holds in
every branch, including `METERING_DISABLED` (the production default while `payg.credit.enabled` has no row): that branch
used to apply the limits before looking at the role, so an admin with no active plan fell back to the Free plan's 16k-token
and $0.03 per-call limits and Highlight Studio paused as "needs credit" (2026-12-05). The `plan-call-limits` seeder
fills NULLs only, from the table in `docs/03-architecture/model-price-ledger-2026-10-30.md`.

## Credit fallback mode is a PREFERENCE (ADR-161 amendment, 2026-11-02)

- `User.creditFallbackMode` (enum `CreditFallbackMode`, `@claw/shared-types`): `ASK` (default for new accounts since 2026-12-12), `FALLBACK` (shown as Auto-free; every earlier account keeps it) or `STOP`. Column added by the idempotent migration `20261102100000_add_user_credit_fallback_mode`; `ASK` and the new default by `20261212100000_credit_fallback_mode_add_ask` and `20261212100100_credit_fallback_mode_new_accounts_ask`. The entitlements payload also carries `paygWallet` (allowance still free net of holds, purchased credit) for the AUTO credit guard.
- Written through `PATCH /users/me/preferences` (`creditFallbackMode`, validated in `update-preferences.dto.ts`), returned on `/auth/me` and in `GET /internal/users/:id/entitlements` as the optional `UserEntitlements.creditFallbackMode`. Absent means `FALLBACK`, so an old caller keeps today's behaviour.
- Entitlements are read fresh per call; nothing caches the mode. chat-service reads it only after the first 402 of a turn.
- `STOP` ends the turn with the original credit refusal; `FALLBACK` answers from an included model with a notice. See [ADR-161](../13-adr/adr-161-used-up-credit-falls-back-to-an-included-model.md).
- Honest gap: not run against a live database or API yet (QA record `2026-11-02-credit-fallback-user-setting`).

## Anti-abuse screening (incident 2026-11-27)

A bot farm registered over a hundred accounts with disposable addresses from rotating residential IPs,
posting straight to `/auth/register`, and every account got the free trial. Decision record:
[ADR-222](../13-adr/adr-222-sign-up-abuse-defences-and-internal-surfaces.md). Code: `src/modules/anti-abuse/`
(the two public bot-check routes live on `AuthModule`'s `BotCheckController`, because they use the auth route
rate limiter).

### Route rate limiter (fails closed)

`@AuthRateLimit(policy)` budgets (rules/58) are counted in Redis before validation. When Redis errors, is silent for
250 ms or returns a malformed reply, the guard answers 503 `AUTH_RATE_LIMITER_UNAVAILABLE` with `Retry-After: 30`
(ADR-230): a Redis outage blocks sign-in by design. The repository returns `null`, the service throws
`AuthRateLimitUnavailableError`, and `RedisService.incrementWindowStrict` is what throws on a malformed reply.

### Public routes

- `GET /auth/bot-check/config[?action=register|login]` -> `{ pow: { enabled: true, difficulty }, turnstile:
{ siteKey } | null, recaptcha: { siteKey, action } | null }`. Site keys only, never a secret. Policy
  `BOT_CHECK_CONFIG` (60 / 15 min per IP).
- `POST /auth/bot-check/challenge` -> `{ token, salt, difficulty, expiresAt }`. Stateless: the token is
  `base64url(json).base64url(HMAC-SHA256)` over `{ v, salt, difficulty, exp }`, key derived from `JWT_SECRET`
  (`deriveScopedKey`, context `claw:anti-abuse:pow-challenge:v1`), 5-minute life. Solve: a decimal `nonce` such that
  SHA-256 of the UTF-8 text `salt + nonce` has `difficulty` leading zero BITS. Policy `BOT_CHECK_CHALLENGE`
  (30 / 15 min per IP).

### Register and login bodies

Both take `botCheck: { pow?: { token, nonce }, turnstileToken?, recaptchaToken? }` and `device: { fingerprint
(64 hex), deviceId, signals? }`, optional in the Zod schema and required by policy, so an old client gets a coded
refusal instead of a 400. `signals` are bounded and ignored (never stored).

### What register checks, in order (`RegistrationScreeningService`)

| Check                                                                                               | Refusal                                                                                | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bot check: proof of work always; Turnstile / reCAPTCHA v3 when both of that provider's keys resolve | `BOT_CHECK_REQUIRED` 428 (missing) / `BOT_CHECK_FAILED` 403                            | All required tokens must be present before any is verified. A solved challenge is single use (Redis `SET NX` on the salt). A challenge minted below the difficulty now in force is refused. A provider that cannot be reached is allowed, because the proof of work passed (logged). reCAPTCHA must carry `success`, the flow's `action` and `score >= minScore`. Siteverify calls reach only `challenges.cloudflare.com` and `www.google.com` (`CAPTCHA_VERIFY_HOSTS`, `assertSafeRequestUrl`); any other URL is refused before the secret leaves. |
| Email domain                                                                                        | `DISPOSABLE_EMAIL` 400 / `EMAIL_DOMAIN_UNDELIVERABLE` 400, both with `field: "email"`  | Admin blocklist, then admin allowlist (skips the bundled list and DNS), then the bundled list, subdomains always included. DNS: NXDOMAIN, a null MX, or no MX and no A/AAAA is undeliverable; anything else, or the whole check running past 3 s, is allowed.                                                                                                                                                                                                                                                                                       |
| Velocity                                                                                            | `SIGNUP_TEMPORARILY_LIMITED` 429 + `Retry-After` (and `retryAfterSeconds` in the body) | Fixed Redis windows: more than `maxPerDevicePerDay` per fingerprint or device id in 24 h (counted first), more than `maxPer10Min` across the platform in 10 min. Counted only after the bot and email checks pass.                                                                                                                                                                                                                                                                                                                                  |
| Trial decision                                                                                      | none (the account is created)                                                          | Trial NOT granted when there is no device object, when any account seen on the same fingerprint OR device id already holds a `PlanTrialRedemption`, or when the registration /24 (IPv6 /48) produced 3 redemptions in 24 h. A refused trial is written with `expiresAt = startedAt`, so the entitlement read treats it like a trial that ran out (`PLAN_TRIAL_EXPIRED`).                                                                                                                                                                            |

None of these refusals depends on whether the address has an account, so none is an enumeration oracle
(rules/43 §1); `DUPLICATE_ENTITY` stays the one deliberate exception and is answered after all of them.

### Login

Bot checks are required only after 5 failed sign-ins (`INVALID_CREDENTIALS`) for the IP or for the typed address
in 15 minutes. These are their OWN Redis windows (`auth:abuse:login-fail:*`, hashed keys), not the route rate
limiter's: the limiter counts every attempt and has no address-only window, and adding one there would create a
lockout a stranger could trigger. A success clears the address window and records the device. Every Redis read
fails open.

### Devices, network, linked accounts

- `fingerprintHash` / `deviceIdHash` = HMAC-SHA256 under a pepper derived from `ENCRYPTION_KEY` (context
  `claw:anti-abuse:device-pepper:v1`). `ENCRYPTION_KEY` is never rotated in place (it would also void every
  encrypted column), so device hashes stay comparable across a `JWT_SECRET` rotation.
- `users.registration_network` is written at sign-up in the exact text Postgres prints for
  `network(set_masklen(ip::inet, 24|48))`; migration `20261127120000_anti_abuse_user_devices` backfilled existing
  rows, so the accounts already in the table appear in the linked-accounts view by network.
- `GET /api/v1/admin/users/:userId/linked-accounts` (ADMIN + `ADMIN_USERS_MANAGE`) -> `{ accounts: [{ id, email,
status, bannedAt, createdAt, reasons: ('DEVICE' | 'DEVICE_ID' | 'REGISTRATION_IP')[] }] }`, newest first, at most 100. No hash or address is returned. 404 for an unknown user.
- `GET /api/v1/admin/security/sign-up/status` (ADMIN + `ADMIN_SYSTEM_VIEW`) -> `{ turnstile, recaptcha:
{ active, siteKey, siteKeySource, secretKeySource }, builtInDisposableDomainCount }`. A source is `SETTING`
  (saved on the page, wins), `ENVIRONMENT` (server env fallback, which the settings rows never show) or `NONE`.
  The page reads it so env-provided keys do not look "Not configured". Never returns a secret.
- `GET /api/v1/admin/security/sign-up/email-check?value=<address or domain>` (ADMIN + `ADMIN_SYSTEM_VIEW`) ->
  `{ domain, verdict, reason }`, the exact rules a sign-up runs (`EmailDomainPolicyService.explain`): reason
  `ADMIN_BLOCKED`, `ADMIN_ALLOWED`, `BUILT_IN_LIST`, `NO_MAIL_SERVER`, `MAIL_SERVER_FOUND` or
  `MAIL_CHECK_INCONCLUSIVE`. A value that is not an address or a host name answers 400 `VALIDATION_FAILED`.

### Security events

Every refusal writes a structured log event (server-logs pipeline) with `action` = `signup_refused_bot_check`,
`signup_refused_disposable`, `signup_velocity_limited`, `trial_denied_shared_device` or
`login_bot_check_required`, `errorCode`, and `metadata: { ip, countryCode, userAgent, emailDomain,
fingerprintPrefix, reason }`. Only the email DOMAIN and the first 8 characters of the PEPPERED fingerprint hash
are written.

### Settings (`SystemSetting`, admin settings API)

| Key                                                                  | Default                                           | Notes                                                                            |
| -------------------------------------------------------------------- | ------------------------------------------------- | -------------------------------------------------------------------------------- |
| `security.turnstile.siteKey` / `security.turnstile.secretKey`        | env `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` | Provider on only when both resolve.                                              |
| `security.recaptcha.siteKey` / `security.recaptcha.secretKey`        | env `RECAPTCHA_SITE_KEY` / `RECAPTCHA_SECRET_KEY` | Same.                                                                            |
| `security.recaptcha.minScore`                                        | 0.5                                               | 0..1                                                                             |
| `security.pow.difficulty`                                            | 18                                                | 12..24 leading zero bits                                                         |
| `security.email.blockedDomains` / `security.email.allowedDomains`    | empty                                             | Comma, semicolon or whitespace separated; `@x.com` and `.x.com` read as `x.com`. |
| `security.signup.maxPer10Min` / `security.signup.maxPerDevicePerDay` | 30 / 3                                            | 1..100000                                                                        |

- A non-empty stored value wins over the environment; an empty one means unset. A value outside its bounds reads
  as the default. Values are cached per process for 15 s (`SystemSettingService`).
- The admin settings API (`GET/PUT /api/v1/admin/settings[/:key]`, view `ADMIN_SYSTEM_VIEW`, save
  `ADMIN_CREDIT_MANAGE`, unchanged) accepts camelCase keys only under `security.` (every other key stays
  lowercase), and an empty value only for `security.*` keys (any other key: 400 `SYSTEM_SETTING_VALUE_REQUIRED`).
- `security.*.secretKey` is write-only: list, get and the reply to a save return `value: ''` plus
  `configured: true | false`.

### Refreshing the domain list

`constants/disposable-email-domains.constants.ts` is generated from the CC0
[disposable-email-domains](https://github.com/disposable-email-domains/disposable-email-domains) blocklist
(`disposable_email_blocklist.conf`; the revision is in the file header). To refresh it, replace the array with the
new file's lowercase domain lines, sorted. Domains seen in an incident but missing upstream go in
`INCIDENT_DISPOSABLE_EMAIL_DOMAINS` (`anti-abuse.constants.ts`), never in the generated file.

### Tests

`src/modules/anti-abuse/**/__tests__/` (utilities, every service, both repositories, controllers, DTOs),
`app/filters/__tests__/anti-abuse-refusal.filter.spec.ts`, the auth service/controller/manager specs, the plans
repository spec (refused trial) and the system-settings specs (masking, camelCase keys, clearing).

## Abuse defence (ADR-233)

Decision record: [ADR-233](../13-adr/adr-233-abuse-auto-suspension-and-token-hardening.md). Code:
`src/modules/abuse-defense/`. It sits below `AuthModule`, `AntiAbuseModule` and `UsersModule` (all import it), so it
imports none of them and re-provides the stateless pieces it shares (`UsersRepository`,
`SessionRevocationCacheService`, `AntiAbuseCounterRepository`, `UserDeviceRepository`).

**The rule:** a victim is never punished. Only a signal produced by the actor's OWN valid access token counts toward
suspending that account. A failed sign-in, a bad token, a flood on a public route or a replayed refresh token never
suspends anyone.

### Flow

`AbuseSignalService.record({ userId, code, source })` is the one entry point. It never throws (it sits in the exception
filter and in sign-in paths). One Redis fixed-window hit (`auth:abuse:sig:<code>:<sha256(userId)>`, window
`security.abuse.windowMinutes`) decides everything:

1. Below the code's threshold: stored as a per-minute bucket in `abuse_signals`, at most once a minute per (account,
   code) (`auth:abuse:sig-persist:*`), carrying the window count. The exact crossing is always stored.
2. At or past it with the kill switch ON: `AbuseSuspensionService.suspend` (after a per-minute Redis lock,
   `auth:abuse:sig-suspend:*`). It refuses administrators, super administrators and accounts already banned, picks the
   rung from the count of this account's un-lifted suspensions inside `escalationWindowDays`, writes the ban columns and
   the `abuse_suspensions` row in ONE transaction (`AbuseSuspensionRepository.apply`), closes every session, publishes
   the ids to the revocation cache, writes the audit event and publishes `user.deactivated` and `user.updated` (actor
   `system:abuse-defence`). The account's counters are then reset.
3. With the kill switch OFF: stored and logged once at the crossing, nothing else.
4. `TOKEN_REUSE` and `BANNED_DEVICE_SIGNIN` are UNCOUNTED: stored and flagged, never suspending.
5. Redis down: nothing can be counted, the outcome says so, the request is untouched (fails open, like the other
   anti-abuse counters).

Where signals come from today: the `GlobalExceptionFilter` (a 429 or a plain `ForbiddenException` on a request whose
`request.user` is set), `TokenSessionManager.rotate` (replay after the 30 s grace, and a lost rotation race that turns
out to be a replay), `LoginScreeningService.recordSuccess` (a banned device), and the internal route
`POST /api/v1/internal/abuse/attack-block` (service token, never proxied by nginx), body
`{ ip, attackKind, blockDays, lookbackDays }`: every account seen on that address in sessions or
device rows within `lookbackDays` is banned for `blockDays` (`AUTO_ABUSE:ATTACK_BLOCK`), signed
out, and its devices get `ATTACK_BLOCK` marks expiring with the ban. Administrators are skipped;
an already banned account still gets marks; the ordinary unban lifts both. Answer:
`{ blockedUserIds, accountIds, markedDevices }` (`accountIds`: every account acted on, for the undo). Accounts sharing an address (office, mobile carrier) are all
blocked: the owner chose this on 2026-12-28.

`POST /api/v1/internal/abuse/attack-unblock` (service token, never proxied), body
`{ ip, blockedAt, actorUserId, accountIds? }` (at most 200 ids; without them the accounts are found by address), undoes
one block: the bans that started within a minute of `blockedAt` and those accounts' `ATTACK_BLOCK` marks. Bans from
another block, another rule or an administrator stay. Safe to repeat. Answer: `{ unblockedUserIds, liftedDevices }`; a
failure is an error, never a silent partial success.

`POST /api/v1/internal/abuse/signals` (service token, never proxied by nginx):

```json
{
  "userId": "<account id>",
  "code": "RATE_LIMIT_TRIPPED | FORBIDDEN_PROBE | SSRF_REFUSED",
  "source": "chat-service"
}
```

202 `{ "accepted": true }` always. `TOKEN_REUSE` and `BANNED_DEVICE_SIGNIN` are refused (400): only auth-service raises
them. `.strict()` refuses any extra field, so a token or an address cannot ride along. Only the account's own
authenticated token may be reported: a service must never report an account because of what a caller did TO it.

### Settings (`SystemSetting`, `security.abuse.*`)

Defaults live in code (`abuse-defense.constants.ts`) and the `abuse-defense` seeder v2 writes the same rows once
(v2 added `signalRetentionDays`; rows that exist are never overwritten); a spec keeps the two equal. A cleared value
(`''`) or an out-of-range one reads as the default.

| Key                                      | Default | Bounds        |
| ---------------------------------------- | ------- | ------------- |
| `security.abuse.autoSuspendEnabled`      | true    | kill switch   |
| `security.abuse.windowMinutes`           | 15      | 1 - 1440      |
| `security.abuse.rateLimitTrips`          | 300     | 1 - 1,000,000 |
| `security.abuse.forbiddenProbes`         | 200     | 1 - 1,000,000 |
| `security.abuse.ssrfRefusals`            | 10      | 1 - 1,000,000 |
| `security.abuse.firstSuspensionMinutes`  | 60      | 1 - 525,600   |
| `security.abuse.secondSuspensionMinutes` | 1440    | 1 - 525,600   |
| `security.abuse.thirdSuspensionMinutes`  | 10,080  | 1 - 525,600   |
| `security.abuse.escalationWindowDays`    | 30      | 1 - 365       |
| `security.abuse.signalRetentionDays`     | 90      | 0 - 3,650     |

An administrator edits them on **`/admin/security/abuse`** ("Abuse protection"): read needs `ADMIN_SYSTEM_VIEW`, save
needs `ADMIN_CREDIT_MANAGE`, the settings API's own permissions. The API itself accepts any text up to 2,048
characters; the screen enforces the bounds above, because anything outside them reads as the default without an error.

### Retention of stored signals

`AbuseSignalRetentionService` runs every 6 hours and deletes `abuse_signals` rows whose `created_at` is older than
`signalRetentionDays`. `0` keeps them for ever and the run then touches no row. It takes the Redis lock
`auth:abuse:retention-lock` (300 s, released with its owner token), so one replica runs at a time; if Redis is down the
run is skipped, never run unlocked. A run is bounded: it reads at most 1,000 expired ids oldest first (the
`created_at` index), deletes them by id, and stops after a short batch or after 50 batches (50,000 rows); the next run
carries on. `abuse_suspensions` (which keeps its own evidence counts) is never touched. The two all-time flags on the
admin view (`bannedDeviceSignins`, `tokenReuseEvents`) are sums over the stored rows, so they count only what is still
kept. The first run is 6 hours after the process starts.

### Admin

- `GET /api/v1/admin/users/:userId/abuse` (ADMIN + `ADMIN_USERS_MANAGE`) -> `{ autoSuspendEnabled, suspensions: [{ id,
level, reasonCode, evidence: { <code>: <count> }, startedAt, endsAt, liftedAt, liftedByUserId, active }], signals:
[{ code, source, count, counted, bucketStart }], bannedDeviceSignins, tokenReuseEvents }`. Counts and ids only.
- Lifting is the existing `POST /users/:id/unban`. It also marks the running suspension lifted (who, when) and lifts
  the account's banned-device marks. The users page shows "Auto-suspended" (a system-written `ban_reason` with the
  `AUTO_ABUSE:` prefix and no admin actor) beside the end date.

### Banned devices

`banned_device_marks (hash_kind FINGERPRINT | DEVICE_ID, hash_value, source_user_id, reason_code, lifted_at)`. A lifetime
admin ban marks every hash in the account's `user_devices` rows (`BannedDeviceService.markForLifetimeBan`, best effort,
never throws). `RegistrationScreeningService` refuses a NEW sign-up on a marked device with `403 SIGNUP_UNAVAILABLE`
(after the bot check, before the email-domain check); `LoginScreeningService` flags an existing account's sign-in on one.
No foreign key on `source_user_id` on purpose (deleting the account must not free its device).
The unique key is `(hash_kind, hash_value, source_user_id, reason_code)`. Raw SQL with `ON CONFLICT` (the seeder's
backfill) must name those four columns: Postgres refuses any other list, which stops the seed on a fresh install
before the Deep research plan facts, the price-version shares and the first administrator.

### What the user sees

An automatic suspension is an `ACCOUNT_BANNED` 403 with `bannedUntil`, `banPermanent: false` and `autoSuspended: true`
(`AccountBanGateService` decides from the same two columns the admin list uses). The sign-in page and the post-refresh
notice say "temporarily suspended ... unusual activity ... until {date}" (`auth.loginSuspendedAuto*`). No signal, count
or threshold is on the wire.

### Token, JWT and session audit (2026-11-28)

| Item                         | Finding                                                                                                                                                                                                            | Where                                                                                                                              | Status                                                                  |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Algorithm pinned             | HS256 only, in both signing and verifying; no `none`, no alg confusion                                                                                                                                             | `shared-constants/src/index.ts:69`, `shared-utilities/src/jwt/jwt-verifier.utility.ts:73-77`, `common/utilities/jwt.utility.ts:22` | OK                                                                      |
| Issuer, audience, expiry     | `verifyUserAccessToken` checks `iss`, `aud`, `exp` and the payload shape (`tokenKind`, `sessionId`). The generic `verifyAccessToken<T>` checks the algorithm only                                                  | `jwt-verifier.utility.ts:33-46, 72-84`                                                                                             | OK for user tokens; **recommended**: add iss/aud to the generic variant |
| Secret length and source     | `JWT_SECRET` min 32 chars, from the environment through `AppConfig` only; narrow tokens (Grafana cookie, PoW challenge, device pepper) use DERIVED keys. Length is checked, entropy is not                         | `app/config/app.config.ts:9`, `scoped-token.utility.ts:20`                                                                         | OK; **recommended**: reject low-entropy secrets at boot                 |
| Access token lifetime        | 15 min (`JWT_ACCESS_EXPIRY`), and a revoked session is refused at every service's guard (ADR-112)                                                                                                                  | `app.config.ts:10`, `token-session.constants.ts:4`                                                                                 | OK                                                                      |
| Refresh token                | 48 random bytes (hex), stored only as HMAC-SHA256 with a `JWT_SECRET`-derived pepper, rotated on every use                                                                                                         | `jwt.utility.ts:43`, `token-session.manager.ts:277`                                                                                | OK                                                                      |
| Reuse detection              | Replay after the 30 s grace revokes the whole family and now also flags the account for an administrator; the grace is the ADR-106 trade-off                                                                       | `token-session.manager.ts:100-103, 181-186`                                                                                        | OK                                                                      |
| Session lifetime             | Refresh slides on every rotation with no absolute cap: a session used at least weekly never expires                                                                                                                | `token-session.constants.ts:21-27`                                                                                                 | **Recommended**: absolute cap (e.g. 90 d), user impact                  |
| Revocation honoured          | Logout, ban, admin close and reuse publish the ids. **Gaps fixed**: password reset (hard delete, nothing published), deactivation, temporary password and rename published nothing                                 | `password-reset.manager.ts:64-84`, `users.service.ts:258, 289, 463, 548`                                                           | **Fixed**                                                               |
| Password change              | Closed no other session, so a stolen session survived the change meant to shut it out                                                                                                                              | `users.service.ts:463`                                                                                                             | **Fixed** (other logins closed; user-visible)                           |
| Single-use reset token       | Password was written before the token was claimed; two requests with one token both rewrote it                                                                                                                     | `password-reset.manager.ts:64`                                                                                                     | **Fixed** (claim first)                                                 |
| Cookies                      | The only cookie is the Grafana one: `httpOnly`, `Secure`, `SameSite=Lax`, `Path=/grafana`, 15 min, signed with a derived key and checked against the revocation key                                                | `grafana-access-cookie.utility.ts:40-43`                                                                                           | OK                                                                      |
| CSRF posture                 | Every API route authenticates by `Authorization: Bearer`, which a cross-site request cannot attach. The one cookie route (`GET grafana-access/verify`) changes no state; minting the cookie needs the Bearer token | `grafana-access.controller.ts`                                                                                                     | OK                                                                      |
| Logout                       | Revokes the session family and publishes the ids; a sibling from the ADR-106 grace ends with it                                                                                                                    | `token-session.manager.ts` `revokeCurrent`                                                                                         | OK; fixed 2026-12-31 (only the current row was revoked before)          |
| Password hashing             | argon2id, 64 MiB, 3 passes, 4 lanes (above the OWASP minimum); no rehash when the parameters later rise                                                                                                            | `hashing.constants.ts:1-3`, `hashing.utility.ts:11`                                                                                | OK; **recommended**: `argon2.needsRehash` on sign-in                    |
| Timing-safe compares         | The service token uses `timingSafeEqual` (length leaks only); bearer secrets are looked up by their HMAC, never compared in application code                                                                       | `constant-time-equal.utility.ts`, `service-token.guard.ts:27`                                                                      | OK                                                                      |
| Enumeration on sign-in       | Password verified first; an unknown address burns an equal argon2 verification                                                                                                                                     | `auth.manager.ts:176-182`                                                                                                          | OK                                                                      |
| Enumeration on reset request | Cooldown claimed before the lookup (OK), but the reset email is awaited for a known address only, so the response is slower for a registered one                                                                   | `password-reset.service.ts:44`                                                                                                     | **Recommended**: send through a queue (design change)                   |
| Account JWT claims           | `role` is signed into the token and stays until the next refresh (ADR-112 "staleness"); no `isSuperAdmin` claim by design                                                                                          | `token-session.manager.ts:240-246`                                                                                                 | Known, documented                                                       |

### Abuse defence tests

`src/modules/abuse-defense/__tests__/` (signal service, suspension ladder, settings, banned devices, audit redaction,
utilities, controllers and DTO, admin view, repositories, retention job), `app/filters/__tests__/abuse-signal.filter.spec.ts` (the
victim is never punished), `app/__tests__/app-module-wiring.spec.ts` (compiles the real module graph),
`managers/__tests__/password-reset.manager.spec.ts`, the token-session, screening, users and filter specs, and
`prisma/seeders/__tests__/abuse-defense.seeder.spec.ts`.

## One client dimension (2026-11-30, ADR-238)

`ClientSurface` (`@claw/shared-types`): `WEB`, `VSCODE`, `CLI`, `UNKNOWN`. **Analytics only**: the client names itself,
so nothing reads it for a permission, a limit, a plan gate or a price.

**Where it comes from.** `sessions.client_kind` (enum `SessionClientKind`, now with `CLI` and `UNKNOWN`). `POST
/auth/login` accepts `WEB`, `VSCODE` or `CLI`; naming none stores `UNKNOWN` (never `WEB`). `POST
/auth/vscode/authorize/init` accepts an optional `clientKind` of `VSCODE` or `CLI`. Approval passes the approving
session's app (`resolveAuthorizedClientKind`): a command-line approval (the CLI approving its own password session)
makes a `CLI` session; anything else makes a `VSCODE` one, never a web one. The access token carries
`clientSurface` from the session row; every guard copies it and reads a missing or unrecognised claim as `UNKNOWN`.

**Presence.** `user_client_presence(user_id, client, last_seen_at)`, primary key `(user_id, client)`, cascades with the
account. `UserPresenceService.touch(userId, client)` claims `auth:presence-touch:<userId>:<client>` for 60 s, upserts
the pair (the SQL itself refuses a pair younger than 60 s), then moves `users.last_seen_at` forward, so it stays the
latest of all. `POST /users/me/heartbeat` (no body) uses the session's app. **Rule for unattended work:** a `CLI`
sign-in and a `CLI` token refresh mark nobody online, because the server cannot tell a CI job or a runner from a
person; only the CLI heartbeat does, which the CLI sends during an interactive run. Every other kind keeps marking
presence on sign-in and refresh (`HEARTBEAT_ONLY_PRESENCE_KINDS`).

**Admin.** User rows carry `onlineClients` (seen within 5 minutes) and `clientPresence` (every app with its last
time). `GET /users?client=VSCODE` lists the accounts online on that app. `GET /users/presence-summary` adds
`onlineByClient` (one account can count on several apps). `toSafeUser` carries none of it.

**Usage rows.** `weighted_usage_records.client_kind` is nullable; NULL means unknown (every older row, and calls by
services that name no app). Credit reserve and quota finalize accept an optional `clientKind`; an unrecognised value
is dropped, never refused.

**Usage by app.** `AdminUsageClientLine` rows (requests, whole input and output tokens, weighted tokens, cost; rows with
no app are `UNKNOWN`) are returned by `GET /admin/users/:id/usage-breakdown` (`clients`), `GET
/admin/usage-explorer/users/:userId` (`clients`) and `GET /admin/observability/clients` (all shared filters), all
`ADMIN_USAGE_VIEW`. `GET /auth/me/usage/breakdown` adds `byClient` for the caller only; the organization view has no
per-app split.

**Sign-in events.** `user.login` is published by password login (now with the address and user agent) and by the VS
Code code exchange, both with `client`; `user.logout` names the app too. The device-code flow is not wired into any
module, so it publishes nothing.

**Metrics.** `GET /api/v1/metrics` (public inside the Docker network, no nginx route, not request-logged):
`claw_auth_online_users{client}` (gauge read from the database; every replica answers the same, so use `max`) and
`claw_auth_model_requests_total{client}` (per replica counter of quota records; use `sum`). Job `claw-auth-clients`.

## Web search and web fetch rules (2026-11-30)

research-service now reserves `WEB_SEARCH` and `WEB_FETCH` through `internal/quota/features/reserve`, so a plan's rule
for them decides whether the work happens. `features/consume` is unchanged (still 204, no verdict), so an older
research-service keeps working against this auth.

- A plan with **no rule** for either feature is counted and uncapped. Before enforcement nothing refused it. Every
  other feature still fails closed without a rule.
- A configured `LIMITED` or `DISABLED` rule now refuses.
- `PlansRepository.create` writes an `ENABLED`, uncapped, `MONTH` rule for both, in the plan's transaction.
- Migration `20261130150000_research_allowance_rules` inserts the same rule for every plan that lacked one
  (`ON CONFLICT DO NOTHING`; no existing row is changed). Seeded plans already had it: the seed catalog allows both
  without a cap on all seven.
- Limits can only be set by a migration, the seed catalog or the database: no admin API edits these rules.
- **Deploy auth-service before research-service.** An older auth answers a reserve for a rule-less plan with
  `FEATURE_DISABLED`, which the new research-service refuses.
- Tests: `modules/quota/services/__tests__/research-allowance.spec.ts`.
- **`WEB_EXTRACT` joined the list later the same day** (`RESEARCH_ALLOWANCE_FEATURES`): research-service reserves it
  per extracted page. No new migration: the fallback above already makes a missing rule behave as before, and all
  seven seeded plans allow it without a cap. A plan created by this auth also gets an uncapped `WEB_EXTRACT` rule.
  Deploy auth-service first here too, or plans made in the admin editor would be refused extraction.

## Role assignment and role permissions (ADR-240)

Decision and migration notes: [ADR-240](../13-adr/adr-240-a-role-change-is-one-locked-write-that-ends-the-sessions.md).

| Route                              | Body                                      | Notes                                                    |
| ---------------------------------- | ----------------------------------------- | -------------------------------------------------------- |
| `PATCH /users/:id/role`            | exactly one of `role`, `roleId`           | answers the admin user view, which now carries `roleId`  |
| `POST /users`                      | `role` or `roleId` (neither means VIEWER) | both is 400                                              |
| `PATCH /users/:id`                 | optional `role` or `roleId`               | both is 400; other fields commit in the same transaction |
| `PUT /admin/roles/:id/permissions` | `permissions[]`                           | a custom role with users gaining admin class: super only |

A custom role slug is `^[A-Z0-9_]+$`, 2 to 50 characters; the admin form (`role.schema.ts`) mirrors it.
A manual credit adjustment for a user id that does not exist answers 404 and creates no wallet.

- Refusals: `SUPER_ADMIN_REQUIRED` (403), `SUPER_ADMIN_IMMUTABLE` / `SUPER_ADMIN_SELF_LOCKED` (403),
  `ENTITY_NOT_FOUND` (404, unknown role id), `ROLE_NOT_ASSIGNABLE` (400), `ROLE_HAS_USERS` (409 on delete).
- A change of either column revokes every session of that user (`ACCOUNT_CHANGED`); every service then answers 401
  `Session revoked`. The same role saved again changes nothing and signs nobody out.
- `RolesGuard` reads the account row on each permission-gated request.
- `roles.offered_permissions` is the ledger the three reconcilers use. To hand a removed default back, grant it in
  the role editor.
- `/admin/plans` routes need `ADMIN_PLANS_MANAGE`.
- Audit rows are in audit-service: `USER_ROLE_ASSIGNED`, `ROLE_PERMISSIONS_CHANGED`.

## Feature access and the Thread allowance (ADR-242)

Decision, rollout and rollback: [ADR-242](../13-adr/adr-242-one-feature-access-rule-and-a-monthly-thread-allowance.md).
Rule: `allowed = platformOpen AND (isAdmin OR (role permission AND plan state ENABLED))`, for new work only.

| Product feature     | Permission              | Plan column                |
| ------------------- | ----------------------- | -------------------------- |
| `LIVE_VIDEOS`       | `LIVE_USE`              | `live_videos_access`       |
| `HIGHLIGHTS`        | `HIGHLIGHTS_USE`        | `highlights_access`        |
| `THREAD_GENERATION` | `THREAD_GENERATION_USE` | `thread_generation_access` |

| Route                                                               | What it carries                                                                                                                                                                 |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /admin/plans`, `PATCH /admin/plans/:id`                       | optional `featureAccess` (any subset, `ENABLED` / `LOCKED` / `HIDDEN`, unknown key = 400), `maxThreadGenerationsPerMonth`, `maxThreadGenerationsLifetime` (0..100000 or `null`) |
| `GET /admin/plans`, `GET /admin/plans/:id`                          | `featureAccess` (all three) and both Thread numbers                                                                                                                             |
| `GET /internal/plans/catalog`                                       | the same, per public plan                                                                                                                                                       |
| `GET /auth/me/entitlements`, `GET /internal/users/:id/entitlements` | top-level `featureAccess` (the PLAN's state); both Thread numbers in `plan.limits`                                                                                              |
| `GET /auth/me/usage`                                                | a `features[]` row `THREAD_GENERATION`: the cap that leaves the least (`window` `MONTH` or `LIFETIME`)                                                                          |

All `/admin/plans` routes need the ADMIN role and `ADMIN_PLANS_MANAGE`.

**Clearing a limit (`PATCH /admin/plans/:id`).** An omitted field is unchanged. `null` clears `description`,
`weeklyTokenQuota`, `monthlyTokenQuota`, `maxChatsPerDay`, `maxMessagesPerDay`, `maxWorkspaceConnections`,
`maxContextPacks` and `maxMemoryItems` back to unlimited (no description). `dailyTokenQuota` cannot be `null`.

### Deep research allowance on the plan (2026-12-17, not launched)

Two columns on `plans`: `deepResearchJobsPerMonth` (`Int?`: `null` no cap, `0` none; DEFAULT 0) and
`deepResearchJobSize` (`STANDARD` | `LARGE`; DEFAULT `STANDARD`). Migrations `20261217110000` (the
`PlanFeatureKey.DEEP_RESEARCH` value, alone, because Postgres cannot use a new enum value in the transaction that adds
it) and `20261217110100` (columns, then the seven system plans by slug: free 5 at rollout (2 since the 2026-12-18 launch, see below), starter 10, plus 15, pro 20 as
`STANDARD`; team 25 and scale 30 as `LARGE`; unlimited no cap as `LARGE`; table in `docs/business/plan-allowances.md`). Only a row still on the default
is filled, so a number an administrator already set is never rewritten; custom plans stay 0 and `STANDARD`. The same
numbers sit in `prisma/seeders/plan-catalog.json` (`deepResearch` block, not in the checksummed payload) and the parity spec
`deep-research-allowance.parity.spec.ts` ties JSON, seeder and migration together. **Public launch 2026-12-18:** Free is 2 jobs a
month in the JSON (a fresh install); the rollout migration is history and keeps its 5 (the parity spec pins both), and
production was changed through the audited admin API, so no migration rewrites an edited row. A trial gets Free's numbers.
Starter 10, Plus 15, Pro 20, Team 25, Scale 30, Unlimited no cap are unchanged.

- `POST/PATCH /admin/plans` take both fields (`0..100000` or `null`; size enum); `GET /admin/plans` returns them
  and an audit line `plan_feature_access_changed` records a change.
- `/auth/me/entitlements`: `plan.limits.deepResearchJobsPerMonth` and `deepResearchJobSize` (always present).
- `GET /internal/plans/catalog` (payment service and the public pricing page) carries them **only while the system
  setting `deep_research.public` is `true`** (absent = false). Until the feature launches no plan card may name it;
  turn the setting on in the same release as the main Deep research switch. The admin plan view is never gated.
- Counting (reserve, consume, release) and the overage price are the allowance slice's, not this one.
- **2026-12-31:** `POST/PATCH /admin/plans` also take `deepResearchStartAllowed` (boolean or `null`) and
  `deepResearchRetentionDays` (`0..3650` or `null`; 0 = never deleted, null = the plan's setting), and the audit line
  records them. Once the price-rule cutover marker exists, the public catalogue adds `deepResearchPayAsYouGo` (never
  true for the default or a trial plan) and the effective `deepResearchRetentionDays`; before that it adds neither.

### Thread budget `reserve` refusals (403)

| `code`                         | When                                                    | Extra fields                                   |
| ------------------------------ | ------------------------------------------------------- | ---------------------------------------------- |
| `FEATURE_NOT_PERMITTED`        | the role lacks `THREAD_GENERATION_USE`                  | `feature`, `featureState: HIDDEN`, `reason`    |
| `FEATURE_NOT_IN_PLAN`          | the plan says `LOCKED` or `HIDDEN`, or there is no plan | `feature`, `featureState`, `reason`            |
| `THREAD_ALLOWANCE_UNAVAILABLE` | the monthly allowance or an older rule                  | `feature`, `reason`, `used`, `limit`, `window` |

- The Thread allowance is the only plan number checked: `maxThreadGenerationsPerMonth` and
  `maxThreadGenerationsLifetime` (`null` no cap, `0` none). Research, judge and critic rules are not touched.
- An ACTIVE budget asked for again with the same request id is answered without the check: a running job finishes.
- A `RELEASED` or `PLATFORM_FAILED` close returns the run; `FINALIZED` counts it.
- Only these codes carry the extra fields (`pickFeatureRefusalFields`). Before this change none reached the wire.

### Accounts with administrator-class custom roles

Cutting off or re-keying one (deactivate, reactivate, activate, status, ban, unban, passwords, sessions) answers
`403 SUPER_ADMIN_REQUIRED` to an ordinary administrator. `PATCH /users/:id` with a status other than `ACTIVE`
revokes every session (`ACCOUNT_DEACTIVATED`) and, for a new suspension, publishes `user.deactivated`. An admin ban, an
automatic suspension and an attack block publish it too: research-service removes the account's public share links.

## Account standing and revocation writes (2026-12-03, ADR-269)

[ADR-269](../13-adr/adr-269-agent-credentials-stay-in-agent-service-and-end-with-the-account.md).

- `POST /api/v1/internal/users/blocked` (service token, not routed by nginx) takes `{ ids }` (1 to 200, strict) and
  returns `{ blocked }`: ids with a live ban, a status other than `ACTIVE`, or no row. agent-service uses it to end
  the machine credentials of such accounts. research-service asks it about the owner of a public Deep research link
  on every read (ADR-355).
- Sessions are closed in the database before any Redis write. Every revocation and password-change marker write is
  bounded to 2 s (`REVOCATION_WRITE_TIMEOUT_MS`), and startup does not wait for the markers.
- Self-deletion publishes the closed session ids, so the old web token stops at once.
- `user.deleted` is published with a broker confirm; the user id is erased from the outbox only after it.

## Unbilled thinking records (2026-12-03, ADR-267)

[ADR-267](../13-adr/adr-267-hidden-gemini-thinking-is-recorded-and-never-billed.md), narrowed by [ADR-357](../13-adr/adr-357-the-user-pays-for-thinking-once-on-every-provider.md):
the user pays for the thinking of an answer, so new rows are only calls that gave no answer and the research gate.
`POST /api/v1/internal/quota/unbilled-thinking` (service token, 204, not routed by nginx) takes
`{userId, provider, model, thinkingTokens (1..10,000,000), estimatedCostMicroUsd (integer or null), context, answered}`
and writes one row of `unbilled_thinking_records`. It moves no quota, credit or usage row, and no billing or statistics
query reads the table (a spec scans the source for any other reader). There is no read route or screen.

Totals for an operator:

```sql
SELECT model, count(*), sum(thinking_tokens), sum(estimated_cost_micro_usd)
FROM unbilled_thinking_records
WHERE created_at >= now() - interval '30 days'
GROUP BY model;
```

## Account deletion (ADR-293)

[ADR-293](../13-adr/adr-293-deleting-an-account-wipes-every-service-and-keeps-only-the-money-trail.md) is the whole policy
(who deletes what, what is kept). This is auth's part.

**Flow.** `DELETE /users/me` (current password) -> `UsersService.deleteOwnAccount` -> `UserDeletionOutboxRepository.deleteAccount`,
one transaction: open sessions read and closed, `users` row deleted (cascade: sessions, devices, client presence, abuse signals
and suspensions, plan assignments, trial redemption, thread job budgets, notifications and preferences, push subscriptions,
reset, verification and e-mail-change tokens), `UserErasureRepository.erase`, outbox row (`round` 0). The closed session ids
are then published to the revocation cache. The super administrator cannot delete themselves.

**Erased in the same transaction** (`UserErasureRepository`):

| Table                                                                                                                                                                                                                                                                                                                 | What happens                                 | Why                                                                                               |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `token_usage_ledger`, `feature_usage_records`, `entitlement_inbox_events`, `credit_free_allowance_usage`, `plan_retirement_migrations`                                                                                                                                                                                | deleted                                      | counters and bookkeeping; nothing needs them without the person (payment-service keeps the money) |
| `weighted_usage_records`, `unbilled_thinking_records`                                                                                                                                                                                                                                                                 | `user_id` -> `deleted:<uuid>`                | settled spend and the platform's own provider cost: accounting                                    |
| `user_credit_wallets`, `credit_ledger_entries` (`user_id` and `actor_user_id`)                                                                                                                                                                                                                                        | `deleted:<uuid>`                             | append-only money ledger: a balance and its history are an accounting record                      |
| `session_admin_audit` (actor and target), `banned_device_marks`                                                                                                                                                                                                                                                       | `deleted:<uuid>`                             | security trail; a ban of an abusive account must outlive the account                              |
| `users.banned_by_user_id`, `sessions.terminated_by_user_id`, `abuse_suspensions.lifted_by_user_id`, `user_plan_assignments.assigned_by_user_id`, `device_authorization_grants.approved_by_user_id`, `deployment_credentials.updated_by_user_id`, `plan_price_versions` / `credit_package_versions.created_by_user_id` | set to null on other people's rows           | an administrator's own deletion must not leave their id on shared rows                            |
| `ops_access_tokens` the account minted                                                                                                                                                                                                                                                                                | revoked, `created_by_user_id` -> placeholder | a deleted administrator's token must stop working                                                 |

The placeholder is random per account (no mapping is stored), so kept rows cannot be linked back to the person.

**Redis.** Before every delivery `UserRedisPurgeService` deletes the account's quota keys (`user-redis-keys.utility.ts`: windows, cost,
concurrency, chats, messages, feature counters, credit holds, legacy ledger) by exact prefix with SCAN, 9 prefixes, bounded
(200 scans of 200), 3 s timeout, never throws. Revocation keys are not touched (they must keep working).

**Delivery.** `UserDeletionOutboxPublisher` (10 s poll, claim, publish confirmed) sends the event, then
`scheduleNextRound` re-arms the row for +1 h and +24 h counted from `deleted_at`; only the last delivery nulls `user_id` and
`user_id_digest`. A failed publish retries with the existing backoff on the same round. `round` is in the payload
(`UserDeletedPayload.round`); consumers must be idempotent. Migration `20261212110000_user_deletion_outbox_rounds` adds the
column (default 0; rows already published stay published).

**Operating.** To see where a deletion is: `select event_id, status, round, available_at, user_id is not null from user_deletion_outbox_events order by created_at desc`.
To replay a round now (dev or a stuck production row): `update user_deletion_outbox_events set available_at = now() where event_id = '<id>' and status = 'PENDING'`.

## Admin-tunable settings (rule 76, ADR-295)

auth-service is the first service wired to `@claw/shared-settings`. `modules/tunable-settings/` hosts the registry for the `auth.*` keys:
the definitions (`settings/auth.settings.ts`), a Prisma-backed `SettingsStore` (`TunableSettingsRepository`), the boot seeder, one process-wide
`CachedSettingsReader` that other auth modules inject, and the admin API.

**Tables** (migration `20261212120000_tunable_settings`, idempotent, no seeded rows): `tunable_settings` (`key` unique, `value` as canonical text,
`version`, `default_hash`, `updated_at`, `updated_by_user_id`) and the append-only `tunable_setting_history` (key, action `update` or
`reset`, old and new value, version, reason, actor, time). The two user links are `ON DELETE SET NULL`, so deleting an administrator account
(ADR-293) keeps the trail without the person. No row for a key means "the registry default".

**The four pilot keys** (default = the value of the constant they replaced; bounds are the real limit, not default plus a margin):

| Key                                 | Default     | Bounds             | Danger    | Applies at | Fail mode |
| ----------------------------------- | ----------- | ------------------ | --------- | ---------- | --------- |
| `auth.refreshReuseGraceMs`          | 30,000 ms   | 0 to 300,000       | dangerous | live       | default   |
| `auth.sessionOnlyRefreshTtlSeconds` | 43,200 s    | 3,600 to 2,592,000 | caution   | next run   | default   |
| `auth.pushMaxSubscriptionsPerUser`  | 10 browsers | 1 to 50            | none      | live       | default   |
| `auth.githubReadTimeoutMs`          | 8,000 ms    | 1,000 to 60,000    | none      | live       | default   |

All four fail to their default, never closed: none moves money, quota or an entitlement. `refreshReuseGraceMs` is dangerous because a longer
grace is a longer replay window for a stolen refresh token, so a write needs a reason of at least ten characters.

**Nine more keys (second conversion under rule 76, 2026-12-12).** The old constants `NETWORK_TRIAL_LIMIT`, `NETWORK_TRIAL_WINDOW_MS`,
`LOGIN_BOT_CHECK_FAILURE_THRESHOLD`, `LOGIN_FAILURE_WINDOW_SECONDS`, `CAPTCHA_VERIFY_TIMEOUT_MS`, `PAYMENT_ENTITLEMENT_TIMEOUT_MS`,
`EMAIL_CHANGE_MAX_REQUESTS_PER_DAY`, `SECURITY_ACTIVITY_TTL_SECONDS` and `SECURITY_ACTIVITY_MAX_ENTRIES` are gone. All fail to their default
(none moves money or an entitlement; the abuse numbers only decide when a bot check or an over trial is asked for):

| Key                                  | Default       | Bounds                   | Danger    |
| ------------------------------------ | ------------- | ------------------------ | --------- |
| `auth.networkTrialLimit`             | 3 trials      | 1 to 50                  | dangerous |
| `auth.networkTrialWindowMs`          | 86,400,000 ms | 3,600,000 to 604,800,000 | dangerous |
| `auth.loginBotCheckFailureThreshold` | 5 failures    | 2 to 20                  | dangerous |
| `auth.loginFailureWindowSeconds`     | 900 s         | 300 to 3,600             | caution   |
| `auth.captchaVerifyTimeoutMs`        | 4,000 ms      | 1,000 to 15,000          | caution   |
| `auth.paymentEntitlementTimeoutMs`   | 5,000 ms      | 1,000 to 30,000          | caution   |
| `auth.emailChangeMaxRequestsPerDay`  | 5             | 1 to 20                  | caution   |
| `auth.securityActivityTtlSeconds`    | 604,800 s     | 86,400 to 7,776,000      | none      |
| `auth.securityActivityMaxEntries`    | 5,000         | 500 to 50,000            | none      |

Each is read on the call that uses it, never at module load.

**The two Redis counter lifetimes (money-adjacent; panel of two lenses, 2026-12-12).** `CREDIT_HOLD_TTL_SECONDS` and `CONCURRENCY_SLOT_TTL_SECONDS` are now keys, and `buildReserveArgv` stays pure (the callers read the settings once per reserve and pass them in; all 21 ARGV positions are unchanged):

| Key                              | Default | Bounds          | Danger    | Applies at |
| -------------------------------- | ------- | --------------- | --------- | ---------- |
| `auth.creditHoldTtlSeconds`      | 1,800 s | 1,500 to 7,200  | dangerous | next run   |
| `auth.concurrencySlotTtlSeconds` | 3,600 s | 1,800 to 14,400 | caution   | next run   |

Trade-offs recorded: (1) the hold floor is the sweeper's reclaim age (900 s) plus two sweeps (300 s each), because below it the counter forgets holds that are still open and concurrent requests can over-hold; a registry spec reads the two sweeper constants so changing either fails the spec; (2) both fail to their default, because `Refuse` would turn an unreadable setting into refusing every paid request, which costs more than the TTL risk; (3) the TTL is set only when a counter is created, so an edit reaches counters created after it (hence "next run"); (4) the slot floor is above the longest ordinary request (an agent turn at its output cap is about 27 minutes, estimated); (5) a too-long value only locks a user out after a crash, never another user, because the keys are per user; (6) `PAYG_RESERVATION_TTL_MS` and the sweep interval stay constants; making either a setting needs a cross-key check first.

**Two money keys (ADR-296, first conversion under rule 76).** The old constants `FREE_ALLOWANCE_FALLBACK_REQUEST_CEILING_MICRO_USD` and
`THREAD_FREE_REFUNDS_PER_DAY` are gone; their numbers are keys in the same registry:

| Key                            | Default                   | Bounds              | Danger    | Applies at | Fail mode                |
| ------------------------------ | ------------------------- | ------------------- | --------- | ---------- | ------------------------ |
| `auth.freeTurnCeilingMicroUsd` | 150,000 micro-USD ($0.15) | 10,000 to 1,000,000 | dangerous | next run   | **refuse** (fail closed) |
| `auth.threadFreeRefundsPerDay` | 5                         | 0 to 20             | caution   | live       | default                  |

- **`auth.freeTurnCeilingMicroUsd` is one number with two readers.** Here it is the fallback per-request ceiling of a free credit-connector
  request: `computeFreeRequestCeilingMicroUsd(planCeiling, limit, fallback)` still returns `min(setting, planCeiling / limit)`, so a global
  setting never lifts liability above a plan's own ceiling. `CreditFreeAllowanceService.resolvePolicy` reads it through the cached reader once per
  policy resolution (one per admit) and converts it with `BigInt(value)`. chat-service's AUTO credit guard receives the same number as
  `paygWallet.turnCeilingMicroUsd` in the entitlements payload (a plain positive safe integer; `null` wallet stays `null` and carries no
  ceiling) and compares the allowance bucket with it, so one edit moves both and they cannot disagree. The key refuses before the registry's
  first load: the admit throws, and the entitlements wallet resolves to `NO_PAYG_WALLET` (no figures, no `hasPaygCredit`), never a guessed number.
  After the first load the reader keeps the last good value. A hold already taken settles and releases on the amount stored on its own row,
  whatever the setting says later (`credit-free-allowance.service.spec.ts`).
- **`auth.threadFreeRefundsPerDay` is read at close time** by `ThreadJobBudgetService.effectiveCloseStatus`: a user with that many refunds in the
  rolling 24 h (`THREAD_FREE_REFUND_WINDOW_MS`, an invariant of the window) has a `PLATFORM_FAILED` close stored as `FINALIZED`. `0` refunds none.
  Before the first load it serves the default 5, the conservative cap.
- **Mixed-version rule.** Deploy auth first (the payload field is additive and optional). Do not edit the ceiling until chat-service is on the
  build that reads `turnCeilingMicroUsd`, or the guard and the admit disagree for a short time (a routing preference, never a charge).
- **Rollback.** `DELETE /admin/tunable-settings/auth.freeTurnCeilingMicroUsd` returns the seeded default, audited, no deploy.

**Admin API** (under the proxied `/api/v1/admin` prefix, no new nginx route; ADMIN role on every route):

| Route                                            | Permission              | Notes                                                                                                            |
| ------------------------------------------------ | ----------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `GET /admin/tunable-settings`                    | `ADMIN_SYSTEM_VIEW`     | `{ scope, items }`: per key min, max, step, unit, description, default, value, version, source, danger, canEdit  |
| `GET /admin/tunable-settings/:key/history?limit` | `ADMIN_SYSTEM_VIEW`     | newest first; default 50, at most 200                                                                            |
| `PUT /admin/tunable-settings/:key`               | `ADMIN_SETTINGS_MANAGE` | body `{ value, reason, expectedVersion }`; 400 out of bounds or wrong type, 409 stale version (`currentVersion`) |
| `DELETE /admin/tunable-settings/:key`            | `ADMIN_SETTINGS_MANAGE` | body `{ reason, expectedVersion? }`; resets to the default by deleting the row                                   |

Refusals carry the shared codes (`SETTING_OUT_OF_BOUNDS`, `SETTING_WRONG_TYPE`, `SETTING_VERSION_CONFLICT`, `SETTING_REASON_REQUIRED`,
`SETTING_NOT_PERMITTED`, `SETTING_UNKNOWN_KEY`) and, for bounds and conflicts, `min`, `max` and `currentVersion` in the body (the exception filter
copies those three fields). A value outside its bounds is refused, **never clamped**. The actor is the signed-in account.
`ADMIN_SETTINGS_MANAGE` is a new permission: in the enum, the admin catalogue (`seed.cjs`, `seed-permissions.cjs`), granted to ADMIN by the boot
reconciler, never in the USER defaults.

**Seeding.** `TunableSettingsSeederService.onModuleInit` inserts every missing default with `INSERT ... ON CONFLICT DO NOTHING` (never an
upsert), reports orphan rows and rows on a superseded default, and loads the reader. It soft-fails: a database blip at boot leaves the reader on
the registry defaults, and the reader retries every 5 s.

**Reading.** `CachedSettingsReader` loads the whole table in one query, caches 60 s (plus or minus 20 %), keeps the last good value when the
database fails, and never clamps: a stored value that fails its bounds falls back to the last valid value, else the default, and is counted
(`settings_invalid{key}`) and logged. A write refreshes the replica that took it at once; the others converge within the TTL. The
counters live in `TunableSettingsMetricsSink` and reach `GET /api/v1/metrics` through `TunableSettingsMetricsExporter` (see **Metrics and alerts**).

**Metrics and alerts (ADR-295 addendum, 2026-12-12).** The exporter registers itself on `AuthMetricsService.registerSection` and writes, per
replica: `claw_auth_settings_invalid_total{key}` (counter, every registry key zero filled), `claw_auth_settings_load_failures_total`,
`claw_auth_settings_changes_total{key,danger}` (counter, +1 on every update or reset that really changed or removed a row; the danger level
is the registry's, never the caller's), and the gauges `claw_auth_settings_stale_seconds` (read at scrape time, 0 when healthy),
`claw_auth_settings_invalid_keys` (settings invalid right now), `claw_auth_settings_loaded_rows`, `claw_auth_settings_loaded_max_version`,
`claw_auth_settings_loaded_timestamp_seconds` and `claw_auth_settings_loaded_info{fingerprint}` (always 1; the fingerprint is the hash of the
loaded `key:version` pairs, so it is the same on every replica serving the same table). Labels are a registry key, a danger level or the
fingerprint; a value is never a label, a sample or a log field. Alerts are in `infra/prometheus/rules/settings.rules.yml`:
`ClawSettingsInvalidValue` (invalid keys above 0 for 5 minutes), `ClawSettingsStale` (above 300 s), `ClawSettingsLoadFailing` (more than one
failed load in 10 minutes), `ClawSettingsDangerousKeyChanged` (any change of a `dangerous` key, for 10 minutes; who, why and the values are in
the `settings.changed` audit line and the key history) and `ClawSettingsReplicasDiverge` (two fingerprints for 15 minutes). All are
`warning`, evaluated and shown on `/alerts`; there is no Alertmanager. Rule tests: `infra/prometheus/rule-tests/settings.rules.test.yml`.
No auth Grafana dashboard exists, so no panel was added.

**Audit.** Every change and reset writes the history row in the same transaction, then the structured audit line `settings.changed` (actor id,
key, change, version, reason, old and new value of a number; never the value of a secret-like or confidential key, nor a confidential key's
reason). The line is best effort; the history row is the record.

**Rollback.** `DELETE` a key to return it to its default. An older image ignores both tables and reads the constants it still has.

**Keys of the next Deep research price rule (2026-12-30, no route reads them yet).**

| Key                                         | Default    | Bounds                   | Danger    | Fail mode |
| ------------------------------------------- | ---------- | ------------------------ | --------- | --------- |
| `auth.deepResearchWalletPolicyEnabled`      | off        | on or off                | dangerous | refuse    |
| `auth.deepResearchGrossMarginBps`           | 0, not set | 0 to 9,999, confidential | dangerous | refuse    |
| `auth.deepResearchOptionRefundThresholdBps` | 3,000      | 0 to 10,000, whole %     | dangerous | refuse    |
| `auth.deepResearchOptionFullPriceBps`       | 5,000      | 0 to 10,000, whole %     | dangerous | refuse    |
| `auth.deepResearchSuccessCoverageBps`       | 3,000      | 0 to 10,000, whole %     | dangerous | refuse    |

- `auth.deepResearchUserDailyChargeCapMicroUsd` (50,000,000 micro-USD, 0 to 1,000,000,000; dangerous, refuse) limits what one
  user is charged in a day; 0 refuses every paid start. `auth.deepResearchMaxExtensionsPerJob` (5, 0 to 50; caution, fails to
  its default) limits the top-ups of one job. `readDeepResearchLimits` reads both; a null daily limit means refuse. Used by
  the start and the [top-up](#topping-up-a-running-job-2026-12-30-dark) of a wallet job.
- `auth.deepResearchPricePhase` (`TRIAL` default, or `FINAL`; caution, fails to its default) says whether the new rule's prices
  are announced as a trial. It does not drive any notice yet.
- `auth.deepResearchOptionFullPriceBps` covers the job itself, and a cancel, since 2026-12-31. The key keeps its older name so a stored
  value survives.
- The good-result line cannot sit above the full-price line: the registry relation refuses a save that crosses them. The limit
  range of a job stays `auth.deepResearchBudgetMinMicroUsd` and `auth.deepResearchBudgetMaxMicroUsd`.
- `readDeepResearchPriceRule` (`deep-research-allowance/utilities/`) reads the settings through `toDeepResearchPriceTerms` and
  adds the success line. null means a new paid job must be refused: the margin is not set, or the table has never been read.
- `DEEP_RESEARCH_ELIGIBILITY_REASON_BY_REFUSAL` gives each start refusal its shared wire word.

**Confidential values ([ADR-343](../13-adr/adr-343-a-setting-can-be-confidential-or-move-in-whole-steps.md)).** A key with
`confidential: true` answers a viewer without `ADMIN_SETTINGS_MANAGE` with no value and `redacted: true`, in the list and in the
history (the written reason goes too). Its audit line has neither value nor reason. Only auth-service honours the flag, and
`tools/__tests__/confidential-settings.test.mjs` refuses it elsewhere. Never set the margin from a migration, seed or script, and
not while a rollback could reach an image that does not know the key: that image lists the row as an orphan, with its value.

### Money-adjacent constants that stay constants (ADR-299)

A three-lens panel judged ten numbers next to money. In auth these four stay constants, each with an `invariant(...)` note naming why:
`MODEL_COST_TIMEOUT_MS` and `CONNECTOR_PAYG_POLICY_TIMEOUT_MS` (the caller gives reserve 5 s in total, so raising either fails the
reserve), `THREAD_FREE_REFUND_WINDOW_MS` (the denominator of `auth.threadFreeRefundsPerDay`), `CREDIT_GRANT_RENEWAL_INTERVAL_MS` (bound by
`@Interval` at boot) and `PLAN_TRIAL_DEFAULT_DAYS` (only a fallback; the length is `Plan.trialDurationDays`). Do not turn them into settings
without reading the ADR.

## Update 2026-12-30 - storage for a versioned Deep research price policy

Storage and one seeder. **Nothing reads or writes the new columns, tables or value in this release**: admit, settle and the
catalogue behave as before.

- `DeepResearchAdmissionBilling` gains `WALLET`, alone in its migration.
- `deep_research_admissions` gains the terms one admission freezes, all NULL on every existing row (`price_policy_version`
  NULL = the existing rules), and `keep_micro_usd`, what a settlement keeps (written since the section on several charges below).
- New tables `deep_research_admission_lines` (one per admission, attempt and line: the customer price, planned and done
  units, and the internal cost, which never appears in a customer answer) and `deep_research_budget_extensions` (one per
  top-up, unique by approval key, by number and by credit request). Both go with their admission.
- `Plan.deepResearchStartAllowed` (NULL = not decided) and `Plan.deepResearchRetentionDays` (NULL = the setting below,
  0 = never expires).
- Seeder `plan-deep-research-access` fills only a NULL switch, so a value an administrator typed stays. It logs every paid
  plan it switched off (`paidOff=`). A plan created after it ran keeps NULL.
- Report retention per plan is a registry setting, not a seeded number: `auth.deepResearchRetentionDays` followed by
  `Starter`, `Plus`, `Pro`, `Team`, `Scale` or `Unlimited` (group Retention, 0 to 3650, 0 = never). Free and custom plans
  have none and use research-service's platform-wide retention.
- Read since 2026-12-31: a wallet admission freezes `deep_research_admissions.report_retention_days` (plan column, else
  the setting, else NULL) and answers it as `reportRetentionDays`; the quote answers `retentionDays`. A replay answers
  from the row.

Going back past `WALLET`: [runbook](../11-runbooks/runbook-deep-research-storage-rollback.md).

## Deep research allowance (ADR-307, 2026-12-17)

Per-plan price (2026-12-17): `Plan.deepResearchOveragePriceMicroUsd` (additive migration `20261217140000_plan_deep_research_overage_price`,
null = the global `auth.deepResearchOveragePriceMicroUsd`, bounds 100,000 to 50,000,000). Admins set it on the plan form beside the
job size, which also shows what Standard and Large mean today from `research.deepAdmission.*`. The admission quote, the consent
dialog and the catalogue all carry the effective price. The money matrix spec (`deep-research-money-matrix.spec.ts`) proves every
plan and situation on a real Postgres and Redis; see the billing threat model.

`modules/deep-research-allowance/` decides who may start a Deep research job and what pays for it. research-service calls three
internal routes behind `ServiceTokenGuard`:

- `POST internal/deep-research/admit` `{userId, requestId, confirmedPaid}` answers `INCLUDED`, `PAID`, `EXEMPT`, `NEEDS_CONSENT` or
  `REFUSED` (`PLAN_OFF`, `NO_CREDIT_OR_LIMIT`, `EMAIL_NOT_VERIFIED`, `ACCOUNT_TOO_NEW`, `PLAN_UNREADABLE`) with size, price, used,
  limit, remaining and the credit available. Errors: 404 for an unknown user, 409 `DEEP_RESEARCH_ADMISSION_IN_PROGRESS` when the
  same id is still being decided (retry).
- `POST internal/deep-research/settle` `{userId, requestId, settlement: CONSUME | RELEASE}` answers
  `{applied, state, settlement, billing, refundedMicroUsd}`. `applied: false` means nothing changed (a repeat, or the job was
  already settled the other way). A RELEASE of a request nobody holds anything for (unknown, another user's, only quoted) answers
  `{applied: false, state: null, billing: null}`: nothing held, not an error. A RELEASE of a claim that never finished (the worker died
  between the hold or charge and the saved answer) is 409 `DEEP_RESEARCH_ADMISSION_IN_PROGRESS` while the claim is younger than
  60 s, and after that takes it over and gives back the slot and the dollar it took. 404 for a CONSUME of an unknown id, 409
  `DEEP_RESEARCH_NOT_ADMITTED` to consume a job that was only quoted or never finished. The settle result type is local to auth-service; it is not yet in `@claw/shared-types`.
- `GET internal/deep-research/allowance/:userId` answers the `DeepResearchAllowanceSnapshot` (also the usage page row).

**Decision order:** administrator (`EXEMPT`, no count, no money) -> plan (`deepResearchJobsPerMonth` 0 = `PLAN_OFF`; an unreadable
column, a negative or fractional count or an unknown size = `PLAN_UNREADABLE`) -> Free guards (verified email, then
`auth.deepResearchFreeMinAccountAgeHours`, default 24; they apply to the default plan and to a trial) -> the monthly included count
-> consent -> credit. `null` = unlimited, answered `INCLUDED` with `limit: null` and still counted for the usage row. A trial plan
lends nothing: its holder gets the default plan's number and guards. Months are UTC; a job counts in the month it was admitted.

**What pays, by state** (one job is paid by exactly one of the three):

| State of the request                                                 | Count                                            | Credit                                      | Who pays          |
| -------------------------------------------------------------------- | ------------------------------------------------ | ------------------------------------------- | ----------------- |
| `INCLUDED` (count left)                                              | one slot held, kept on CONSUME, freed on RELEASE | untouched                                   | the plan          |
| `NEEDS_CONSENT` (count used, credit covers the price, not confirmed) | none                                             | none; the price is only quoted              | nobody yet        |
| `PAID` (count used, confirmed, credit covers it)                     | none                                             | price charged at admit; returned on RELEASE | the user's credit |
| `EXEMPT` (administrator)                                             | none (recorded for the admin's own count)        | none                                        | the platform      |
| `REFUSED`                                                            | none                                             | none                                        | nobody            |

**Idempotency.** `deep_research_admissions` has one row per `(userId, requestId)` and is the memory. The first caller claims it
(unique key); a parallel caller with the same id polls for the decision (then 409); a claim older than the stale time belongs to a
crashed worker and is taken over. The three timings are registry settings: `auth.deepResearchClaimStaleSeconds` (60, floor 30),
`auth.deepResearchClaimWaitSeconds` (3) and `auth.deepResearchClaimPollMs` (100). No value can lose money, because of the fence below. While ACTIVE or CONSUMED the same id answers the same
outcome and never holds again. **After a RELEASE the id is decided afresh** as a new attempt (`attempt` + 1): count, guards,
consent and credit are checked again, with a new usage record (`<id>#<attempt>`) and a new credit request id (`dr:<row>:<attempt>`),
so a re-admitted paid job is charged again and each attempt is refunded once. The old attempt's owed refund or slot is settled
first. research-service never admits a request key whose attempt is still pending. NEEDS_CONSENT keeps only a QUOTED row with the price; REFUSED keeps
nothing, so the same id can be asked again. Two different ids racing for the last included job are ordered by
`FeatureUsageRepository.reserveWithinCaps` (per-user advisory lock): one wins, the other is asked for consent.

**A RELEASE that arrives first.** A RELEASE for a request nobody admitted still answers "nothing held" and stores a tombstone row
(`tombstone`, RELEASED, no slot, no money), so a late admit with that key is refused with 409 `DEEP_RESEARCH_REQUEST_RELEASED` instead of
taking a hold no job will settle. A CONSUME of an unknown or burned key is 404 with the body code `DEEP_RESEARCH_REQUEST_UNKNOWN`, so
the research side can tell it from a missing route. A user that does not exist gets no tombstone.

**Crashes and slow workers (the money rules).** Every claim carries `(attempt, claimedAt)`. `markActive`, `markQuoted` and `dropClaim`
match on both and on PENDING, and `markActive` says whether it moved. A worker that lost its claim (taken over, or abandoned by a
RELEASE) does not overwrite the new owner: it undoes what it took itself (releases its slot, refunds its own credit id) and answers 409. A stale PENDING claim is first abandoned to RELEASED (it can then never be saved by its owner) and then undone by its derived
keys, BOTH the slot (`<id>#<attempt>`) and the dollar (`dr:<row>:<attempt>`), whatever its billing says, because a worker that
died after the charge leaves the row INCLUDED. Then the id is decided again as a new attempt (chosen over resuming the old charge:
it is one rule for every outcome, and the new decision may be included, a quote or a refusal). The same undo runs on RELEASE of
the stale claim and on admit again, so the wallet comes out equal in every crash case (`deep-research-allowance.crash.spec.ts`,
`.postgres.spec.ts`). A refund whose hold is still open answers `refundPending: true` and moves nothing yet: repeat the RELEASE; the
credit sweeper also reclaims an open hold after 15 minutes.

**Why the dollar is charged at start, not held.** A job runs up to 24 hours; the credit sweeper reclaims any open hold after 15
minutes (`PAYG_RESERVATION_TTL_MS`), so a held dollar would come back mid-job and the job would run free. Options weighed: a longer
hold for this surface (needs a surface-aware sweeper cutoff and a longer Redis counter lifetime, which weakens the over-hold guard
for every user) or settle at start and refund on failure. Chosen: `DeepResearchCreditService.charge` reserves and finalizes the fixed
price in one call and RELEASE refunds it through `CreditJobRefundService`, which returns each hold once. If the refund cannot move
yet, `refundedMicroUsd` stays null on the row and a repeated RELEASE completes it. A sources-only outcome (the writer's source list, or a Compare or lab card that could not ask its models) reaches here as the same RELEASE as a job with no report: the count and any paid dollar go back once (2026-12-18). A charge the ledger already shows (a crash after
the money moved) is not repeated. Metering off (the kill switch) means no credit exists: the count used then answers
`NO_CREDIT_OR_LIMIT`.

**Price between consent and charge.** The price is the setting `auth.deepResearchOveragePriceMicroUsd` (default 1,000,000, 100,000 to
50,000,000, fails closed). A NEEDS_CONSENT answer stores the price shown. A confirmed request is charged the current price only if it
is not higher than the shown one; a higher price answers NEEDS_CONSENT again with the new price; a lower one is charged lower. A
confirmed request with no earlier quote is charged the current price (the caller attests the user saw it). Plan pages read the same
number from the plan catalog (`deepResearchOveragePriceMicroUsd` on every catalog entry).

**Usage page.** `UsageViewService` takes the `DEEP_RESEARCH` row from this service (used, limit, remaining, month window); an
administrator reads as exempt. **Not launched yet:** the row and the catalogue's `deepResearchOveragePriceMicroUsd` are shown only
while the system setting `deep_research.public` is on (`SystemSettingService.isEnabled(..., false)`, the same switch as the plan
columns); admit, settle and allowance do not read it. All money here is BigInt micro-USD; numbers appear only at the wire.

Tests use an in-memory stand-in for the database that keeps the unique key and the conditional updates
(`__tests__/deep-research-allowance.fixture.ts`); `deep-research-allowance.postgres.spec.ts` runs the races against a real
Postgres when `DEEP_RESEARCH_PG_URL` names a throwaway database (skipped otherwise).

**Pinned behaviour (2026-12-30).** These specs fix today's rules number by number, so a change to any of them shows up as a
failing test (tag `DR-101`):

- `deep-research-budget.spec.ts`: the spend cap (rounded down) and the kept amount (rounded up, never above the budget) at
  several margins, the margin setting's bounds, and a budget row with no stored margin (only the spend is kept).
- `deep-research-allowance.decision.spec.ts`: a plan count of 0 is `PLAN_OFF` before the Free guards and before any credit,
  a trial follows the Free count, and a job admitted before the switch-off still replays and settles.
- `deep-research-money-matrix.spec.ts` (opt-in: `DEEP_RESEARCH_MATRIX=1`, throwaway containers): now also buys a budget on
  every plan and checks the ledger.

Update 2026-12-17: `PUT /admin/settings/:key` records the actor through `SystemSettingAuditService` (action `system-setting.changed`; `security.*` values never logged). `deep_research.public` is switched from the Deep research hub.

## Deep research bought budget (ADR-311, 2026-12-18)

The plan column `deepResearchMaxCostMicroUsdPerJob` (migration `20261218100000`) is each included job's money cap; the allowance decision returns it to research-service only. It is in neither the plan catalogue nor the entitlements answer, and the budget terms carry no margin and open on the lowest budget (2026-12-30). `admit` also takes `budgetMicroUsd`: range check (three settings: min, max, margin bps, defaults $1, $20, 1060), then a charge at start, stored with the frozen margin. `settle` CONSUME takes `spentMicroUsd` and refunds `budget - keep` once (`refundUnused`), RELEASE refunds all. Plan numbers: [plan-allowances](../business/plan-allowances.md); decision: [ADR-311](../13-adr/adr-311-a-deep-research-is-bought-with-a-budget-and-stops-at-its-money-cap.md).

### One refund for a job with several charges (2026-12-30)

A budget and its top-ups are separate charges in the ledger. The [top-up](#topping-up-a-running-job-2026-12-30-dark) writes them; no released image does yet.

- **The kept amount is stored once.** `settleBudget` moves the row to CONSUMED and writes `keep_micro_usd` in one transaction, over
  the budget plus the APPLIED top-ups. Every repeat uses the stored amount, whatever spend it names. A row an earlier image
  ended has none; it is worked out from the spend, as before.
- **The refund is one batch.** `refundUnused` names every charge and the key `dr-settle:<admission>:<attempt>`. The planner sorts the
  charges, keeps plan credit of all of them first, then bought credit, and plans nothing when any charge was already returned.
  The first ledger row of the batch carries `job-refund:<that key>`, so a second batch is refused whole.
- **One charge keeps its old key** (`job-refund:<reservationId>`). An earlier image that settles the same job during a rollout
  writes that key too, so only one of them lands. Do not "tidy" this into the job key.
- **An undecided (PENDING) top-up** makes a CONSUME answer `refundPending` and move nothing. RELEASE returns the settled charges at
  once, each whole under its own key, and answers pending until the top-up is decided.
- `keepMicroUsd` and `batchKey` go together in `CreditJobRefundInput`: a refund that keeps a part without a key does not compile.
- **A top-up must** join only a row it has locked and found ACTIVE, and give its own charge back when it ends REFUSED.

Tests: `credit-job-refund.service.spec.ts`; on a real database `deep-research-topup-refund.postgres.spec.ts` (opt-in, same
variables as the money matrix) and, beside the previous release, `deep-research-row-compat.postgres.spec.ts`.

## Deep research second price policy (2026-12-30, not in use)

Pure functions in `modules/deep-research-allowance/utilities/`, tested and not called by any route, setting or row. The policy of
ADR-311 above still decides, charges and settles every job. All money is BigInt micro-USD.

**Price** (`deep-research-price-policy.utility.ts`)

- `toDeepResearchPriceTerms` checks the three terms (margin, good-result line, full-price line, in basis points). Anything missing,
  fractional or out of range answers null, and null means no paid job. A margin of 0 is "not set", never "sell at cost".
- The margin is a share of the price, so it is not the markup of ADR-311: `cap = floor(price * (10000 - m) / 10000)` and
  `charge = min(ceiling, ceil(cost * 10000 / (10000 - m)))`.
- `priceDeepResearchJob` prices a whole job from its lines: one base line, and one line for each option the user added.

| End of the job         | A line at or below the full-price line | A line above it |
| ---------------------- | -------------------------------------- | --------------- |
| Delivered              | its used work                          | its full price  |
| Cancelled by the owner | its used work                          | its full price  |
| Our fault              | nothing                                | nothing         |

- The base line is the job itself (2026-12-31): its price is the accepted limit plus the top-ups, less the option prices. Each line
  is compared with its own price only, so a dear option cannot push the job over the line, nor the other way round.
- `failedOnUs` keeps a line at its used work even above the full-price line. The wallet sets it when the whole job is at or under the
  success line, or when none of that line's own units was answered.
  It never lifts the limit of the line: work worth more than the price still pays the price, and the platform carries the rest.

- The line is compared in whole numbers before rounding: `cost * 10000 * 10000 > price * line * (10000 - m)`. Exactly on the line
  still pays only the used work. The good-result line changes a word on the screen, never an amount.
- The job is rounded once. Options show their part rounded down and the base line carries the leftover micro-dollars.
- A line that cost more than its own cap pays its price and no more. The rest is `overrunCostMicroUsd`: the platform carries it, and
  a value above 0 means a cap was passed.
- Null means the numbers do not add up (no base line, a repeated key, a cost on a line that never ran, prices above the budget):
  move no money.

**Start** (`deep-research-start-policy.utility.ts`), three questions asked in this order:

1. `startEligibility`: account active, email verified, a plan that is neither the default nor a trial, and the plan's own start
   switch. A switch nobody has set refuses. The monthly included count and the credit are not asked.
2. `paymentModeOf`: an administrator is exempt; everyone else pays a confirmed budget inside the allowed range from credit. No
   confirmed budget answers `BUDGET_NEEDED`, which is a question to the user.
3. `safetyLimitRefusal`: the user's daily limit, then credit that covers the whole budget. It only reads; the charge itself
   decides a race between two starts. Active-job, platform and vendor limits stay in research-service.

**Which rule a row follows** (`deep-research-price-policy.service.ts`, 2026-12-30)

- A row says its rule in `price_policy_version`; empty means the rules of ADR-311. This image runs rule 1 only
  (`DEEP_RESEARCH_IMPLEMENTED_PRICE_POLICIES`). Nothing starts a job of a newer rule yet.
- `admit` and `settle` take an optional `pricePolicyVersion`. A newer rule is written as `WALLET` with its number at the first
  insert, before any money moves, so a process that dies later leaves a row an older image cannot take for a normal one.
- 409 `DEEP_RESEARCH_PRICE_POLICY_UNKNOWN`: this image does not run the rule. 409 `DEEP_RESEARCH_PRICE_POLICY_MISMATCH`: the caller
  settles under another rule than the row. Both come before the state changes, so the row stays owed. A RELEASE is never
  refused for its rule: giving everything back needs no price.
- 409 `DEEP_RESEARCH_SETTLE_FACTS_MISSING`: a `WALLET` row is consumed without why it ended and what it used. Refused before any
  write, so it stays owed. Spending above such a budget keeps the budget and logs an alert.
- **After the switch** (any stored value under `deep_research.price_policy_cutover_at`) a start under the old rules is refused as
  `PLAN_UNREADABLE`, which research-service shows as "try again"; an administrator's own job still starts. Nothing writes the key yet.

Tests: `deep-research-price-policy-fence.spec.ts`, and `deep-research-row-compat.postgres.spec.ts` on a real database with the previous
release's own code (`DEEP_RESEARCH_COMPAT_PG_URL`, `DEEP_RESEARCH_COMPAT_REDIS_URL`, `DEEP_RESEARCH_PREVIOUS_AUTH_SRC`; throwaway only).

Tests: `deep-research-price-policy.spec.ts` (10,000 random amounts for each margin and 10,000 random jobs, checked without the
formula) and `deep-research-start-policy.spec.ts`.

### Update 2026-12-30 - a wallet job from start to refund (dark)

No released image answers rule 2, so nothing below runs yet. `deep-research-wallet.service.ts` decides,
`deep-research-wallet.utility.ts` computes and the allowance service moves the money.

- **Start.** `admit` with rule 2, a confirmed budget and optional `options` (`{key, priceMicroUsd, plannedUnits}`, inside the
  budget, never on top). The whole budget is charged; terms, three percentages and one row per price line are copied to
  the job, so a later settings change never reaches it. The daily limit is counted again under a per-user lock. A
  refusal carries `eligibility`, and a missing price rule or daily limit refuses every start. The setting
  `auth.deepResearchWalletPolicyEnabled` must also be on.
- **End.** A CONSUME needs `cause` and `lines` (`{key, usedCostMicroUsd, ran, countedUnits, doneUnits}`): facts, never an amount.

| End                                               | Charged                                                                        | Returned   |
| ------------------------------------------------- | ------------------------------------------------------------------------------ | ---------- |
| The owner cancels                                 | the work used; the job itself or an option past the full-price line: its price | the rest   |
| Report delivered, answered above the success line | the work used; the job itself or an option past that line: its price           | the rest   |
| Report delivered, answered at or under that line  | nothing (our fault)                                                            | everything |
| No report, a failure, a stop by the platform      | nothing (RELEASE)                                                              | everything |

- **A cancel** is never compensated. Its price is the price of a delivered report, except when the answers failed on us: at or under the
  success line (job searches and option units together) every part pays only its use, and so does a part with no unit of its own answered.
- **"Used" is settled work only.** A call that failed, timed out or has no known end is not in the facts, so a failure of ours cannot
  carry a job over the line ([research guide](service-guide-research.md#update-2026-12-30---ending-and-showing-a-job-with-an-accepted-limit)).
- `chargedInFull` of the money view is true for the base line as well: while the job runs it means "past the line now".
- In a delivered report an option that never ran, was not reported, or whose every unit failed costs nothing.
- The three shares are admin settings: `auth.deepResearchSuccessCoverageBps`, `auth.deepResearchOptionFullPriceBps`,
  `auth.deepResearchOptionRefundThresholdBps` (only decides the words "good result").
- 409 `DEEP_RESEARCH_SETTLE_FACTS_MISSING` (no cause or lines) and `DEEP_RESEARCH_SETTLE_FACTS_INVALID` (they do not add up)
  replace `DEEP_RESEARCH_SPEND_MISSING`. Both come before any write: the job stays owed.
- **`POST internal/deep-research/money`** (service token) `{userId, requestId, pricePolicyVersion, heldCostMicroUsd, lines}` answers
  `{money: DeepResearchMoneyView | null}`: limit, used, held, left, each line, and what was charged and returned once
  settled. All at the customer's price; no margin and no vendor cost. It only reads.
- Tests: `deep-research-wallet.spec.ts`, `deep-research-wallet.postgres.spec.ts`.

### Quote, options and a cap for each (2026-12-30, dark)

- **`POST internal/deep-research/quote`** (service token) `{userId, pricePolicyVersion}` answers `{quote, reason}`: the options
  on sale, the limits this person can accept now (never above their credit or what is left of today's limit; the suggestion is the
  smallest) and their credit. Both null when the rule is not on for this caller or for an administrator. It only reads.
- **On sale** = listed in `DEEP_RESEARCH_IMPLEMENTED_OPTIONS` (what the search can run; **empty today**) and priced above 0 in
  `auth.deepResearchOption{Video,Languages,Exhaustive,SecondReview}PriceMicroUsd` (default 0 = not offered; 0 to 100,000,000;
  dangerous, refuse). A setting alone never sells an option.
- **At the start** every chosen option must be on sale at exactly the price and units shown, else `OPTIONS_CHANGED` and nothing is
  taken. The smallest budget must remain for the job itself on top of the options.
- **Caps.** The admit answer of a wallet job with options carries `optionCaps` (each option's price less the frozen margin), for
  research-service only.
- Tests: `deep-research-quote.spec.ts`.

### Topping up a running job (2026-12-30, dark)

**`POST internal/deep-research/extend`** (service token) `{userId, requestId, pauseId, approvalKey, addMicroUsd,
expectedTotalMicroUsd}`. Only a running `WALLET` job can be topped up. Code: `deep-research-extension.service.ts` and
`deep-research-extension.repository.ts`.

- **200 is a decision**: `{applied: true, totalBudgetMicroUsd, maxCostMicroUsd, optionCaps?}` or `{applied: false, refusal}`.
  **A 5xx is not one** (`DEEP_RESEARCH_EXTENSION_UNDECIDED`, 503): ask again with the same key.
- **Steps.** Lock the user's day and the admission, check, write the row PENDING; charge under `dr:<row>:<attempt>:x<n>`; lock the
  admission again: still ACTIVE gives APPLIED, else REFUSED and the charge goes back.
- **One key, one decision, at most one charge.** Only the call that wrote the row charges. Equal calls wait
  (`auth.deepResearchClaimWaitSeconds`), then get the stored answer. A refusal is stored too (`refusal`, migration
  `20261231100000`), so **after a refusal a new approval needs a new key**, also when credit was added meanwhile.
- **The new limits** come from the terms frozen on the row and the whole new budget. The top-up goes to the base line; option caps do
  not move. `budget_micro_usd` on the row is never raised: the settlement adds the APPLIED top-ups to it.

| Refusal       | When                                                                                                                                                                                 |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `NOT_ACTIVE`  | no such job for this user, an included, flat-price, older budget or administrator job, a job that ended (also while the charge was taken), a key of an earlier attempt               |
| `CONFLICT`    | another total than the row gives, a used key with other figures, or the first call died before it charged                                                                            |
| `NO_CREDIT`   | the wallet cannot pay, or credit is not charged for this account (metering off, now an administrator)                                                                                |
| `NOT_ALLOWED` | the account is not active any more, or its plan has no Deep research; read again for every top-up                                                                                    |
| `LIMIT`       | less than `auth.deepResearchTopUpMinMicroUsd`, a whole budget above `auth.deepResearchBudgetMaxMicroUsd`, `auth.deepResearchMaxExtensionsPerJob` APPLIED top-ups, or the daily limit |

- **The daily limit** counts a top-up on the day it was made, from PENDING on, under the lock a start takes. The refund of a job
  that started on an earlier day comes off today's top-ups first.
- **A dead call.** A PENDING row older than `auth.deepResearchClaimStaleSeconds` is decided from the ledger: paid is APPLIED while the
  job runs, unpaid is refused. It is never charged again, because its first caller may only be slow; that one finds the
  refusal and returns its own charge.
- **At settlement** a stale PENDING top-up is refused and every refused one, of earlier attempts too, returns its charge again
  (it moves money once). A young one, or a hold still open, answers `refundPending`; a repeat finishes it.
- **The sweep** (`DeepResearchTopUpSweeperService`, every 5 minutes, one replica) looks once at every refused top-up that is older than the
  stale time plus the life of a credit hold, and returns a charge that landed after the refusal. `refund_checked_at` marks it done
  (migration `20261231110000`); an open hold or a failure is tried again in the next pass.
- **At the start** `admit` takes an optional `secondLimitMicroUsd`; outside the budget range, or not above the budget, it answers
  `BUDGET_OUT_OF_RANGE` before anything is taken.
- **A released job stays released.** Any later settlement of it only finishes the same refund and answers `RELEASED`; it never keeps money.
- Tests: `deep-research-extension.postgres.spec.ts` (opt-in, the variables of the money matrix),
  `deep-research-internal.endpoint.spec.ts`.

## Late settle, media margin and the media quote (2026-12-24)

- **One margin, one place.** `auth.mediaMarginBps` (default 2000, 0..10000, Live, Dangerous) is read in `CreditReservationManager.mediaMarginBps()` and nowhere else. `utilities/media-margin.utility.ts` holds the math: `isMediaCall` (surface IMAGE or VIDEO, or counted pictures or video seconds; music is one picture on the speech surface), `ratesWithMediaMargin` (the hold), `chargeWithMediaMargin` (the charge, ceil, never above the hold). Never applied to chat tokens, voice characters, transcription or tool calls. No other service multiplies a margin.
- **What is stored.** `weighted_usage_records.actual_cost_micro_usd` = VENDOR cost; `media_margin_bps` and `charged_micro_usd` = the margin in force and the amount taken (media calls only; NULL otherwise). Migration `20261224130000_media_margin_columns` (additive).
- **Late settle.** A finalize that finds its hold RELEASED by the sweeper (reason TIMEOUT only) books through `CreditLateSettleService.book` (table `credit_late_settles`, migration `20261224120000_credit_late_settles`; unique per reservation; ledger key `late-settle:<reservationId>`). Capped at the hold and the wallet; the rest stays in state SHORT. `CreditSweeperService` calls `retryUnfinished` on every sweep. Admin read: `GET admin/credit/late-settles` (ADMIN_CREDIT_MANAGE).
- **Quote.** `POST internal/credit/media-quote` (service token; `CreditMediaQuoteService`) prices counted units (pictures, video seconds, speech characters) of up to 64 items with the margin and answers `UNPRICED` for a model or size with no usable row. image-service, chat and the video card call it through `PaygMeter.quoteMedia`; none of them holds a margin setting.
- **Cost 0 fix.** The plain quota path (`QuotaInternalController`) prices the settled usage through `SettledUsagePricingService`, so `cost` is the real vendor cost or unknown (null), never 0 for a priced model.
- **One transaction, token-price check, code runs (2026-12-24).** `markFinalized` (RESERVED to FINALIZED) and `markReleased` run as the `gate` of `CreditWalletRepository.applyMovements`: state change and wallet move commit together or not at all; a gate that matches no row writes nothing and `applySettlement`/`applyRelease` return null (replay or lost race). `usesTokensWithoutTokenPrice` refuses a chat call on a per-unit-only card at the hold and charges the hold at finalize. `codeRuns` (0 to 1000) settle at `codeRunPerUnitMicroUsd` from the routing row, no margin, capped at the hold; a null rate with runs charges the hold and logs, 0 is a known zero. Tests ran in Linux (check.mjs): `credit-wallet.repository.spec.ts`, `credit-reservation.manager.spec.ts`, `credit-unit-metering.spec.ts` (code runs).
- **Tests (specs):** `credit-media-margin.spec.ts`, `media-margin.utility.spec.ts`, `credit-media-quote.service.spec.ts`, `credit-media-quote.dto.spec.ts`, `credit-late-settle.service.spec.ts`.

## Free plan credit notice (2026-12-25)

`GET /api/v1/credit/notice` is public and read only. It answers `{ charging, startDate }`: the global
`payg.credit.enabled` switch (never the pilot list) and the setting `auth.freeCreditNoticeDate` (YYYYMMDD, 0 = not set).
The pricing page reads it server side and the Free user billing page from the browser. Business rule:
[rollout and notice](../business/rollout-and-notice.md).

## Testing and tuning phase notice (2026-12-30)

`GET /api/v1/credit/pricing-stage` is public and read only, with the usual rate limit. It answers `{ notice, deepResearchRule }`. `notice` is the
value of `auth.billing.pricingStageNotice.enabled` (Bool, default on, Billing group, Live). Off hides the notice on every
public and in-app surface within about a minute (the settings reader's cache). `deepResearchRule` is null until `deep_research.price_policy_cutover_at` exists (read from the database, not the
cache), then `{ goodResultBps, fullPriceBps, deliveredBps }` from the two option shares and
`auth.deepResearchSuccessCoverageBps`; an unreadable value also gives null. Changing any of the three changes what
every page says; a job already running keeps the numbers it froze at its start.
The rule also carries the price facts, all from settings: `limitMinMicroUsd` and `limitMaxMicroUsd`
(`auth.deepResearchBudgetMin/MaxMicroUsd`), `optionsPriced` (any option price above 0) and `trialPrices`
(`auth.deepResearchPricePhase` is TRIAL). The same cutover makes the plan catalogue serve
`deepResearchJobsPerMonth: 0` and `deepResearchOveragePriceMicroUsd: 0`, so no plan card promises included jobs.
The setting changes words only: no price,
limit or entitlement. It reuses the `/api/v1/credit` nginx location. The web app shows the notice when the route cannot be
read ([ADR-342](../13-adr/adr-342-one-admin-switch-shows-the-testing-phase-notice.md)). Deploy auth-service with or before
the web app; an older auth-service answers 404, which also shows the notice.

## What a buyer is charged (2026-12-25)

`GET /api/v1/internal/plans/price?planId&billingInterval&buyerUserId` (service token) answers the price version one
buyer pays. payment-service names the buyer at checkout; `BuyerPriceService` in `modules/plans` decides.

| Buyer                                                                                 | Version answered               |
| ------------------------------------------------------------------------------------- | ------------------------------ |
| No bought term of this plan still running (new, granted, trial, refunded, grace over) | On sale                        |
| Bought term running, price not higher now, or another currency                        | On sale                        |
| Bought term running, price higher now, no `SENT` notice for this plan and length      | The one the term was bought at |
| Same, and a `SENT` notice named a price between the two                               | The one the mail named         |
| Same, and a `SENT` notice named the price on sale or more                             | On sale                        |

- "Running" is `entitlementValidUntil` in the future, so it includes grace. No setting widens it.
- For another length than the one bought no mail named a price: it is the lowest that length had on sale since the
  buyer's version was published.
- The answered version may be retired. Activation already pins a retired version of the plan, with its own credit
  and limit shares.
- A plan change asks for the target plan the same way, so a plan the buyer still holds a running term of (left for a
  dearer one, say) keeps its price too; a plan never bought is at the price on sale. A change of billing length on the
  same plan is not a plan change: payment-service refuses the quote (`SUBSCRIPTION_CHANGE_CONFLICT`), and the length
  is chosen at the next purchase, where the rules above apply. Credit top-ups are never gated.
- `GET /api/v1/internal/plans/buyer-prices?buyerUserId` (service token) lists the versions that buyer pays instead of
  those on sale (usually none). payment-service lays them over the catalogue for `GET /api/v1/billing/plans`, so the
  billing page and the billing checkout page show the amount that will be charged. The public pricing pages have no
  buyer and show the price on sale.
- Deploy auth-service first: an older one ignores `buyerUserId` at checkout but has no `buyer-prices`, and the billing
  plan list then answers an error until it is updated.

## Ended trial on bought credit (2026-12-25)

`GET /internal/users/:id/entitlements?creditPays=true` answers an ended trial when charging is on and bought credit is
left; without the flag it still refuses. At the credit reserve every metered call of an ended trial is held on bought
credit only, and a call with no published price is refused. With charging off the reserve treats it like any account. A caller sends the flag only when it reserves every paid step.

## Price change email (2026-12-25)

Module `src/modules/price-change-notice/`. It tells a paying user, before the term ends, that the next term costs
more. It never charges anybody: no renewal is automatic. Off by default.

- **Job.** Hourly, one replica (Redis lock). It does nothing while the setting is off or mail is not configured.
- **Who gets it.** An ACTIVE `PAID_SUBSCRIPTION` assignment with a payment-service subscription id, ending inside the
  window, on a plan still on sale, for an active account that is not banned, whose price for the same term rose after
  the one paid. A grant, a promotion, a migration, a free plan and a trial pay nothing and get nothing.
- **The term.** Asked from payment-service at send time (`GET /internal/payments/subscriptions/:id/status`): the
  length bought, the paid end (`currentPeriodEnd`, without grace; the date in the mail) and whether it was cancelled.
  Cancelled, or still collected by a gateway, gets no mail; resumed before the date is due again. No answer means no
  mail now.
- **Once.** A row in `price_change_notices` is written before the send. A run that dies between the two leaves
  `SENDING`, never retried: that person gets no mail rather than two. A refused send is retried.
- **Mail server down.** The run first asks whether the server answers and takes the login; if not, nobody is claimed
  and no attempt is used. A send that fails with the server gone stops the run.
- **Admin read.** `GET /api/v1/admin/plans/price-change-notice/status` (ADMIN and `ADMIN_PLANS_MANAGE`) answers
  `{ enabled, mailConfigured, daysBeforeEnd, recipients }`. It claims and sends nothing and works while off.
  `recipients: 0` is a normal answer. It also reads 0 when payment-service cannot be reached.

| Setting (`auth.billing.priceChangeNotice.`) | Default | Range     |
| ------------------------------------------- | ------- | --------- |
| `enabled`                                   | off     | on, off   |
| `daysBeforeEnd`                             | 14      | 1 to 60   |
| `batchSize`                                 | 200     | 1 to 2000 |
| `maxAttempts`                               | 3       | 1 to 10   |

**Follow-up (2026-12-25, after review).**

- `maxRefusalsInRow` (3, 1 to 50) stops a run; `retryBaseHours` (6) doubles after each refusal up to
  `retryMaxHours` (24). Column `attempted_at` holds the last try.
- The same price published again retries a `FAILED` row at once, with fresh tries.
- `SENDING` older than the run lock (15 minutes) is never resent: the run logs a warning and the admin read
  answers `stuck`.
- The admin read also answers `notTold`: running bought terms (any end date, cancelled ones included,
  payment-service is not asked) with no mail sent since the term started.
- Every mail says that another currency is charged as the converted amount at that day's rate.
- Erasing an administrator now leaves a placeholder, not null, on the plan prices they published, so those
  prices still count.

Runbook: [runbook-price-change-notice.md](../11-runbooks/runbook-price-change-notice.md).

## Ended trial on bought credit (2026-12-25)

`GET /internal/users/:id/entitlements?creditPays=true` answers an ended trial when charging is on and bought credit is
left; without the flag it still refuses. At the credit reserve every metered call of an ended trial is held on bought
credit only, and a call with no published price is refused. With charging off the reserve treats it like any account. A caller sends the flag only when it reserves every paid step.

## Search and page read holds (`PaygSurface.RESEARCH`)

`/internal/credit/reserve` with surface `RESEARCH` is a fixed price stated by research-service (provider `RESEARCH`),
settled and released like every fixed price. It holds only past the plan's monthly money limit, from bought credit:

- price 0, or under the limit: `{ metered: false, reason: 'NOT_PAYG' }`; administrator: `ADMIN_BYPASS`;
- past the limit: the hold, or 402 (`PROVIDER_COST_BUDGET_EXCEEDED`) with too little bought credit or charging off;
- model `unpriced-search` (`RESEARCH_UNPRICED_MODEL`): refused past the limit, unheld under it.

auth-service must be live before research-service sends this surface: an older one refuses the value.

## Expiring attack marks (`ATTACK_BLOCK`, 2026-12-28)

`banned_device_marks` now carries a nullable `expires_at` and a new reason, `ATTACK_BLOCK`. A device with an
unexpired `ATTACK_BLOCK` mark is refused sign-in **after the password check and before a session exists**, except for an
administrator, who is never blocked, and refused sign-up. The refusal is the same generic one as before, so it names no
device and gives no reason. A request with no `device` is refused when a blocked device was used by that account or was
last seen on that address. Lifetime-ban marks behave as they did:
they refuse sign-up and only flag existing accounts. Unbanning the source account lifts the marks.

Migration: `20261228150000_banned_device_mark_expiry` (adds `expires_at`; one mark per device hash, source account and
reason, so an attack block and a lifetime ban never overwrite each other). The marks are created by
`internal/abuse/attack-block` (above), which the security watchdog calls when it blocks an attacking address automatically. Known limits: a script or a
faked browser sends no matching signature, so it can go unmarked; identical devices can share a fingerprint, so a
mark can catch an innocent device alongside the abuser.

A release of an ACTIVE `WALLET` admission gives the money back like a `PAID` one (2026-12-30). Admit writes `WALLET`
only for a job of a price rule above 1, and no image runs such a rule yet.

## Plan model affordability (2026-12-30)

[ADR-350](../13-adr/adr-350-a-plan-shows-the-models-its-credit-can-afford.md), off by default. `GET /api/v1/admin/plan-model-affordability?tokens&inputShareBps&periodDays` previews every live
plan; `PUT /api/v1/admin/plan-model-affordability/:planId/overrides` `{show, hide}` saves the overrides. Both need
`ADMIN_PLANS_MANAGE`. The entitlements answer carries `hiddenModels` (`PROVIDER/bare-model`, or `*` for every model
when no price list was ever read) and `creditUnlockedModels`: every model open only because of unspent bought
credit, inside the plan's cost classes or outside them. `PlanAffordabilityService.accessFor` computes both on every read from the plan's monthly
credit plus `readBoughtCredit`, which answers 0 when the wallet is unreadable or credit charging is off. A model outside
the plan's cost classes opens only when the bought credit alone buys the rule's tokens (2026-12-31). The admin
preview shows plans, so it counts no bought credit. Prices come from
routing's `internal/router-models/costs/token-prices`, reused for 60 seconds; a failed refresh keeps the last list.

A model forced off stays hidden with no price row or price list, and under its media adapter names.

**Models switched off on the plan's model-access page (2027-01-01).** `allowedModels` carries only `isAllowed` rows, so on
an `ALLOW_COST_CLASSES` or `ALLOW_LIST` plan the switched-off ones travel on `hiddenModels` too (`switchedOffModelKeys`),
whether the price rule is on or off. Runtime admission refuses them through the same list.

## Entitlements: default plan flag (2026-12-30)

The entitlements plan now carries `isDefault`. research-service counts a trial or default plan as Free for the Deep
research queue cap ([ADR-341](../13-adr/adr-341-deep-research-jobs-run-first-come-first-served-and-never-pay-for-each-others-wait.md)).

Bought credit opens no model on a provider that takes no credit hold or is not metered (ADR-350).

## Update 2026-12-31 - the top-up range on the money view (dark)

`GET internal/deep-research/money` answers `topUp {minMicroUsd, maxMicroUsd} | null` for a running wallet job: the least of
the largest budget, what the day still allows and the usable credit, null under the smallest amount or after the last
allowed top-up. It is a hint for the screen; the top-up itself checks everything again.
