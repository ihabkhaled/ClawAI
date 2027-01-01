# Claw Auth Service - Development Rules

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../rules/65-akinator-runs-on-every-change.md)).**

> **Migrations, VERY STRICT:** `deprecated-prisma7-migrations/` is REFERENCE ONLY: never used, run, edited, added to,
> copied or named by a script (old migration names below are that history). Change `prisma/contract.prisma`, then
> `npm run migrate:dev -- --name x` (`prisma/migrations/app`). [Rule 52](../../rules/52-every-schema-ships-a-migration.md), [ADR-360](../../docs/13-adr/adr-360-every-service-runs-on-prisma-8.md).

## Service Overview

This is the Auth microservice for the Claw platform. It owns all authentication, user management, and session handling.

## Ownership

- **Users**: CRUD operations, role management, status management
- **Sessions**: Refresh token storage, session lifecycle
- **Authentication**: Login, logout, JWT token issuance, token refresh

## Tech Details

- **Port**: 4001
- **Database**: PostgreSQL (`claw_auth`)
- **Cache**: Redis (shared)
- **Message Broker**: RabbitMQ (shared)

## Events Published

- `user.created` — when a new user is created
- `user.login` — when a user successfully logs in
- `user.logout` — when a user logs out

## Baseline rules

Baseline rules for every backend service (commands, absolute rules, declarations, library wrapping, Docker rebuild, workflow phases, checklists, output format): [docs/04-backend/backend-service-baseline.md](../../docs/04-backend/backend-service-baseline.md). This file adds only what is specific to `claw-auth-service`.

- Library wrapping here: `src/common/utilities/hashing.utility.ts` wraps `argon2`; services import `{ hashPassword, verifyPassword }` from the wrapper.
- The entitlements payload carries `hasPaygCredit` (metering on and wallet available > 0, fail closed); it unlocks `allowImageGeneration` only (ADR-139, rule 37 item 21).
- Plan model access uses `allowedCostClasses`; Free defaults to `FREE`, `CHEAP`, and `STANDARD`, while every paid catalog plan includes all five classes. Class access is an upper bound: explicit model rows cannot grant a class excluded by the plan. The versioned catalog migration preserves plans with explicit access rows. See [plan and quota specification](../../docs/06-data/plan-and-quota-specification.md#5-model-access).
- Saving a plan's model list takes up to 5,000 rows (`PLAN_MODEL_ACCESS_MAX_ROWS`, a security invariant). `ExposedModelClient` asks connector-service 200 pairs at a time (its per-call limit), and any unknown pair or failed batch writes nothing. The route's 8 MB body limit admits an administrator's token only, and must still hold the row bound if either changes.

## Per-plan call limits (ADR-197, 2026-10-30)

`plans.max_input_tokens_per_call`, `max_output_tokens_per_call` and `max_cost_per_call_micro_usd` (NULL = no
cap, 0 = refuse). `CreditReservationManager.reserve` applies them to a request the PLATFORM pays for (the
`NOT_PAYG` and `METERING_DISABLED` branches) through `applyPlanCallLimits`: output clamped, request refused with
`PLAN_CALL_LIMIT_EXCEEDED` (HTTP 402, no figure) when the prompt is too long or the prompt alone costs more than
the cap. Not applied to a credit-wallet call, an administrator or a local provider. Values come from the
`plan-call-limits` seeder (fills NULL only); the admin plan editor does not show them yet.

## PAYG connector credit — this service owns it (ADR-078)

`modules/credit/` holds the wallet, the ledger, the reservation and the PAYG
classification. Four new tables: `user_credit_wallets`, `credit_ledger_entries`,
`credit_packages`, `credit_package_versions`, plus three columns on
`weighted_usage_records`.

Four things here are easy to break by accident:

1. **`RESERVE_QUOTA_LUA` has NINE windows, not seven.** `CREDIT_GRANT` and
   `CREDIT_PURCHASED` were appended. They INVERT the encoding of the other
   seven: the "limit" is the wallet bucket balance read from Postgres, and the
   counter holds only outstanding holds. Settled spend is subtracted in
   Postgres and never accumulated in Redis, because production Redis is
   RDB-only — losing its tail must cost a safety margin, never a balance.
   Any assertion on the adjust ARGV must derive its offset from the key count
   (see `adjustArgv` in `quota.service.spec.ts`), never a literal index.
2. **`credit_ledger_entries` is append-only.** A correction is a new
   compensating row. The invariant is
   **`(grant + purchased) − reserved = SUM(ledger)`** — NOT `wallet = SUM(ledger)`.
   A RESERVATION row is negative the moment a hold is taken, but the money has
   not left the buckets yet; it sits in `reserved_micro_usd` until the hold
   settles or is released. Comparing gross buckets against the ledger reports a
   "drift" exactly equal to the outstanding holds, which is how a live audit
   raises a false alarm mid-request. A spec asserts the real invariant after a
   concurrency run.
3. **Money is `BigInt` micro-USD.** No float touches this module. `Math.round`
   and `parseFloat` are banned in payment-service by Oxlint; extending that ban
   here is an open follow-up recorded in `rules/37`.
4. **Never log a balance next to a `userId`.** Rule 19's redaction list, and
   rule 37 rule 4.

The kill switch is `SystemSetting` key `payg.credit.enabled`, checked once
inside `reserve` rather than at each call site. `modules/system-settings/` is
its read path — the model had existed with zero consumers.

**Every reserve reply carries `maxOutputTokens`, including an unmetered one.**
The unmetered branch echoes `input.requestedMaxOutputTokens` — an unmetered
request has no balance to clamp against, so the requested maximum IS the answer.
Do not "simplify" it back to `{ metered: false, reason }`: `PaygMeter` reads
`hold.maxOutputTokens` off every outcome without branching on `metered`, and
when this field was missing the client read the whole reply as malformed and
failed CLOSED. The switch therefore inverted — turning PAYG **off** refused
every paid model on every install that had not armed it, which is the default.
Pinned by the short-circuit cases in `credit-reservation.manager.spec.ts` and by
`payg-meter-wire.spec.ts` in shared-entitlements.

**Finalize reply and billing mode (F108, rule 37 item 23).** `POST internal/credit/finalize`
answers 200 `{ settled, billingMode, settledCostMicroUsd? }` (it was a bodiless 204; callers that
ignore the reply are unaffected). `CreditBillingModeService.resolve` names the user from
`PlansRepository.findEffectiveProvenance` through the pure `billingModeForAssignment`: a
non-trial `FREE_DEFAULT` is `PAYG`, `PAID_SUBSCRIPTION` is `SUBSCRIPTION`, EVERYTHING else
(trial, admin grant, promotion, migration, no assignment, administrator, failed lookup) is
`UNKNOWN`. `settledCostMicroUsd` is the CHARGED amount (not the priced cost), attached only for
`PAYG` and only when a safe integer; a replay or unknown reservation answers `settled: false`
with no cost and no lookup. Pinned by `credit-reservation.manager.spec.ts` ("finalize outcome"),
`credit-billing-mode.{utility,service}.spec.ts`.

**Charge-once reserve (2026-12-25).** `POST internal/credit/reserve` takes an optional
`oncePerRequestId`. When that `(userId, requestId)` has already been charged, the manager answers
`{ metered: false, reason: 'ALREADY_CHARGED' }` before anything else; a hold released uncharged does
not count. Only file-service attachment transcription sends it.

**Job debit lookup (Highlight Studio, 2026-11-30).** `POST internal/credit/job-debits`
`{ userId, since, groups: [{ key, requestIds }] }` -> `{ items: [{ key, debitedMicroUsd }] }`
(`CreditDebitLookupService`, service token; at most 50 groups and 2,000 ids). It sums that user's `CONSUMPTION` rows
(net of `PROVIDER_FAILURE_REFUND`; an unused bought Deep research budget returns as `BUDGET_REFUND`, ADR-311) under the holds those request ids took: read only, totals only, the same debits
`credit/me/ledger` lists. Never add a rate, a priced cost or another user's rows. Deploy auth before live-service.
Pinned by `credit-debit-lookup.service.spec.ts`.

**Unit metering (rule 37 item 17).** Reserve and finalize accept optional
`imageUnits` (≤ 10), `audioSeconds` (≤ 7,200, seconds of INPUT audio) and
`ttsCharacters` (≤ 100,000), defaulted to 0 in `credit-internal.dto.ts`. The
hold is sized on the EXPECTED units (`clampOutputTokensToBalance`) and settled
on the MEASURED ones (`toRawTokenBreakdown`) against `imagePerUnitMicroUsd`,
`audioPerUnitMicroUsd` and `ttsPerCharacterMicroUsd`. `ModelRateClient`'s
local-fallback shape check counts the per-unit columns: a per-image row has
zero token rates on purpose and must not be refused as "free local". The units
are NOT persisted on `weighted_usage_records` (no column) — the ledger amount
carries the cost. Pinned by `credit-unit-metering.spec.ts`,
`credit-internal-units.dto.spec.ts`, `clients/__tests__/model-rate.client.spec.ts`.

**Live Enhance is not Live Intelligence (2026-11-29).** `LIVE_ENHANCE` is token-priced like chat and not
free-allowance eligible. It exists because Enhance billed as `LIVE_INTELLIGENCE` and was refused every time.

**Fixed-price surfaces (rule 37 item 25, ADR-221).** `FIXED_PRICE_SURFACES`
(`credit.constants.ts`, today `LIVE_INTELLIGENCE` and `HIGHLIGHT_STUDIO`, see "Highlight Studio" below) are priced by the CALLER's
versioned policy: reserve and finalize carry `fixedCostMicroUsd` (integer,
≤ `CREDIT_FIXED_COST_MICRO_USD_MAX` = $100) with every count 0, enforced in the
manager by `credit-fixed-price.utility.ts` with coded 400s
(`CREDIT_FIXED_PRICE_NOT_ALLOWED` / `_REQUIRED` / `_MIXED`). Reserve
(`reserveFixedPrice`) checks kill switch, admin, idempotency, then holds exactly
the amount through the same Lua + `persistHold`; no rate lookup, no connector
policy (the provider is a label, e.g. `CLAW_LIVE`), no free allowance, refusal
`PAYG_CREDIT_EXHAUSTED` with `requiredMicroUsd`. Finalize reads the surface from
the RESERVATION ledger row (no schema column) and settles
`min(fixedCostMicroUsd, held)`. Pinned by `credit-fixed-price.spec.ts`.

**The disabled path is the default path.** It is what a fresh install runs and
what rollback lever #1 selects, so it needs more testing than the enabled one,
not less. Test a PAID model with the switch off.

`ScheduleModule` and `@nestjs/schedule` are NEW here. The reservation sweeper
and the grant renewal each take a distinct Redis lock and run on staggered
intervals; they take the lock even at one replica, so raising
`AUTH_SERVICE_REPLICAS` stays a config change rather than a double-refund
incident.

Deploy: **this service must be healthy before payment-service starts.** See
`docs/11-runbooks/runbook-payg-credit.md`.

## Web search and web fetch rules (2026-11-30)

[Guide](../../docs/04-backend/service-guide-auth.md#web-search-and-web-fetch-rules-2026-11-30).

- research-service reserves `WEB_SEARCH` / `WEB_FETCH`, so their rules are enforced.
- **No rule for these two = uncapped** (`RESEARCH_ALLOWANCE_FEATURES` in `FeaturePolicyService.ruleFor`). Every
  other feature still fails closed without a rule.
- `PlansRepository.create` writes both rules; migration `20261130150000_research_allowance_rules` backfilled them.
- Deploy auth-service before research-service.

## One meter for web and agent (2026-11-30)

- **Runtime admission only reads.** Never `INCRBY` a quota key there; real tokens are counted per call by
  chat-service. It refuses with the web's `QUOTA_*` code when any window is used up, and admits AUTO only with the
  `x-claw-runtime-plan-routing` header and a plan that grants routing something.
- **One usage row per metered call.** `quota/finalize` skips its attribution row only when every id in
  `settledReservationIds` is a FINALIZED credit or free-allowance hold of that user; any doubt keeps the row.
- **A credit row's token columns are disjoint slices.** A view with only input and output must add cached,
  cache-write and reasoning back.

Full contract: [service guide](../../docs/04-backend/service-guide-auth.md#runtime-admission-only-reads-2026-11-30).

**Which app (ADR-238, 2026-11-30).** [Guide](../../docs/04-backend/service-guide-auth.md#one-client-dimension-2026-11-30-adr-238).

- **`ClientSurface` is analytics only.** Never read it for a permission, a limit, a plan gate or a price.
- **A silent login is `UNKNOWN`, never `WEB`.** Every path that signs a token takes the app from the session row.
- **A CLI sign-in or refresh marks nobody online** (it also runs unattended); only its heartbeat does.
- **The CLI chain stays CLI:** approval carries the approving session's app into the exchanged session.
- **`clientKind` on credit reserve and quota finalize is dropped, never refused,** when unrecognised.
- **Usage statistics count whole tokens:** `ROW_INPUT_TOKENS_SQL` / `ROW_OUTPUT_TOKENS_SQL`. The cached and
  cache-write slices are inside input, so the cache hit rate is `cached / input`.
- **Rollback:** an older image cannot read a session row holding `CLI` or `UNKNOWN`.

## Admin per-user statistics live in their own module (2026-09-06)

`modules/admin-statistics/` serves the two panels the admin users page opens per
row. It exists as its own module rather than hanging off `credit` or `quota`
because it reads the token ledger (quota) and the credit ledger (credit)
together, and neither module owns the pair.

- `GET /api/v1/admin/users/:userId/usage-statistics` → tokens for the UTC day,
  ISO week and calendar month, plus settled credit spend per month and `providerCost` (2026-12-24: this month's platform cost against the plan ceiling, the paid month for a paying user; admin only).
- `GET /api/v1/admin/users/:userId/plan-overview` → plan, entitlement grant and
  free-trial standing.
- `GET /api/v1/admin/users/:userId/usage-breakdown?hours|from&to` → models
  (provider/connector, requests, input/output tokens, micro-USD cost), gated tools
  (`feature_usage_records`, CONSUMED), workflows, credit-connector use and the
  free allowance (`limit`/`used`/`remaining`, `null` = unlimited, `0` = disabled).
- `GET /api/v1/admin/usage-analytics?hours|from&to&userId&limit` → platform-wide
  totals, `today` (UTC), hourly/daily series, models, top users (masked email),
  tools, workflows. Both are `ADMIN_USAGE_VIEW`, admin-only.

Usage analytics rules (2026-10-05): everything aggregates EXISTING rows
(`weighted_usage_records`, `feature_usage_records`, `credit_free_allowance_usage`);
nothing new is stored except three indexes. Range hard cap 90 days (rejected, not
clamped), hourly grain up to 7 days else daily, every GROUP BY has a LIMIT (max
50). RELEASED rows are excluded; cost is `COALESCE(actual, estimated)` in integer
micro-USD, shipped as a string. Known gap: tools are counted only for
`PlanFeatureKey` features (web search/fetch/extract, file generation, compare...);
image and other in-turn tool calls appear only as `toolCallCount` and by
`workflow`, never named per tool.

Three things here are easy to get wrong:

1. **The two routes carry DIFFERENT permissions on purpose.** The controller
   defaults to `ADMIN_USAGE_VIEW`; `plan-overview` overrides it to
   `ADMIN_PLANS_MANAGE` (`RolesGuard` resolves with `getAllAndOverride`, so the
   handler wins). Plan and trial are subscription facts, and payment-service
   gates the other half of that same modal on `ADMIN_PLANS_MANAGE` — splitting
   them would make one modal half-load for anyone holding only one permission.
   Neither is `ADMIN_USERS_MANAGE`, which gates the PAGE: the frontend must gate
   each button on the permission its own endpoint enforces, or it ships a
   control that 403s on every click.
2. **CONSUMPTION ledger rows are stored NEGATIVE** (`amountMicroUsd: -charge`).
   `aggregateMonthlyConsumption` negates the SUM so the panel reports a positive
   figure; rendering the raw sum shows every month's spend as a refund. Only
   `CONSUMPTION` is counted — grants, expiries, top-ups, reservations and admin
   adjustments all move a wallet without the user having spent anything.
3. **Micro-USD leaves this service as a STRING.** `bigint` does not survive JSON,
   and a wallet figure silently truncated past `Number.MAX_SAFE_INTEGER` is the
   exact failure the integer-money rule exists to prevent. The frontend renders
   it with `formatMicroUsd`, which takes a string.

`AdminUserStatisticsService` deliberately does not verify the user exists: the
ledgers are the truth for consumption, and an id with no rows is
indistinguishable from a real user who never spent anything. Both are honestly
reported as zero.

## Display currency is a PREFERENCE, not a profile field (2026-09-12)

`User.currencyPreferenceMode` / `preferredCountryCode` / `preferredCurrencyCode`
live on the ordinary `PATCH /users/me/preferences` endpoint, alongside language
and appearance — NOT on the sensitive profile mutation that demands the current
password. Choosing which symbol a price prints in cannot move money, change an
entitlement or reveal anything, and making someone re-enter a password for it
would teach them to type their password more often for no security.

Three things this service must keep straight:

1. **Country and currency are stored separately.** A country can share a
   currency, hold several, or change one. Country is context for AUTO; the
   currency is the answer.
2. **The MANUAL invariant is checked against the MERGED state, not the payload.**
   A request can switch to MANUAL without naming a currency because one is
   already stored, and it can clear the stored currency while leaving the mode
   alone. Only the merged result says whether MANUAL ends up with nothing to
   show — `CURRENCY_PREFERENCE_INCOMPLETE`.
3. **Switching to AUTO keeps the stored choice.** Clearing it on every switch
   means toggling AUTO off and on silently forgets what the user picked.

Never infer currency from `languagePreference`. Arabic is not EGP and English is
not USD. Conversion itself belongs to payment-service's `modules/display-fx`;
this service owns the preference and nothing more — see ADR-097 and
`rules/45-display-currency-versus-settlement-currency.md`.

## Read-aloud voice is a PREFERENCE too (2026-09-26)

`User.ttsVoice` (`tts_voice VARCHAR(32)`, nullable; migration
`20260926100000_add_user_tts_voice`) rides `PATCH /users/me/preferences`
(`ttsVoice: string | null`, trimmed, validated against `TTS_VOICES_BY_PROVIDER`
in `@claw/shared-constants`, case-sensitive — "Kore", "alloy"; null = each
provider's default). Returned on `/auth/me` and `SafeUser`. chat-service reads it
through `GET /internal/users/:id/speech-preferences` → `{ ttsVoice }`
(`UsersInternalController`, `@Public()` + `ServiceTokenGuard`, never proxied by
nginx). Nothing else of the profile leaves on that route.

## Commands

```bash
npm run dev              # Start with hot reload
npm run build            # Production build
npm run typecheck        # Type check
npm run lint             # Oxlint
npm run test             # Unit tests
npm run migrate          # Run migrations (production)
npm run migrate:dev      # Create + run migration (dev)
npm run seed             # Seed admin user + system roles + plans (full seed)
npm run seed:permissions # Reconcile system-role permissions ONLY (no users/plans)
npm run prisma:generate  # Regenerate Prisma client
```

## Calling another service

- `*_SERVICE_URL` holds only scheme, host and port. Every path constant carries the global prefix
  `/api/v1`, and the client spec asserts the whole address (the payment entitlement read missed it).

## Role-Permissions Auto-Sync (drift correction)

`PermissionsSeederService` (`src/modules/roles/services/permissions-seeder.service.ts`) runs on every auth-service boot via `OnModuleInit`. It diffs the canonical `SYSTEM_ROLE_SEED` in `src/common/constants/rbac.constants.ts` against the in-DB `role_permissions` rows for the two system roles (ADMIN, USER) and reconciles drift:

- **Adds** a seed permission that is missing AND was never offered to the role (`Role.offeredPermissions`), so a permission newly appended to `USER_DEFAULT_PERMISSIONS` arrives once and **a default an administrator removed stays removed** (ADR-240). The same decision runs in `prisma/role-permission-reconcile.cjs` for `seed.cjs` and `seed-permissions.cjs`; change both, `system-role-reconcile.utility.spec.ts` runs them over the same cases.
- **Removes** extras gated by `SEED_RECONCILE_PERMISSIONS` (default `false` = ADD-only, so admin-granted extras like `JUDGE_USE` on USER survive every `docker up`). Set to `true` to hard-reconcile both system roles back to the canonical seed (adds AND removes).
- Emits a structured warn log per role on drift: `roleSlug=… added=[…] removed=[…] finalGrantCount=…`
- Custom (non-system) roles are NEVER touched — admins manage those via the role→permission matrix UI.
- `onModuleInit` soft-fails: a transient DB error logs but does not crash auth-service startup.

Operators can run the reconciler standalone (no full deploy) via `npm run seed:permissions` (backed by `prisma/seed-permissions.cjs`). Useful for rolling a permission catalog change out to an existing install.

## Role assignment and role permissions (ADR-240, 2026-11-30)

[Service guide](../../docs/04-backend/service-guide-auth.md#role-assignment-and-role-permissions-adr-240).

- **`users.role` and `users.role_id` move only together, through `UserRoleRepository`**: one transaction, row locks,
  every open session closed (`ACCOUNT_CHANGED`), ids published to the revocation cache. Never put `role` in
  `updateById`.
- A request names `role` (enum, the system role) or `roleId` (any role). A custom role stores the enum `USER`.
- **Admin-class** = enum `ADMIN`, any `ADMIN_*` permission or `PLUGINS_ADMIN`. Giving or taking it needs the super
  administrator, and so does a custom role with users gaining it.
- `RolesGuard` resolves permissions from the account row (`resolvePermissionsForRequest`), not the token's role.
- `/admin/plans` needs `ADMIN_PLANS_MANAGE`.
- Audit: `rbac.role_assigned` / `rbac.role_permissions_changed` to audit-service. Ids, slugs, permission names only.

## Super-Administrator Authority (2026-08-27)

One account carries `User.isSuperAdmin`, guaranteed unique by a **raw-SQL partial
index** that `contract.prisma` cannot express (it lives in the baseline migration) — never accept a migration diff that
proposes dropping `users_single_super_admin_idx`.

Authority is two questions, deliberately answered in two places:

- **May this actor mutate this row, for this scope?** →
  `resolveSuperAdminMutability` (pure, in `modules/users/service.utilities/`).
  Never re-derive this from `user.isSuperAdmin` at a call site, and never write a
  second predicate.
- **Does this actor hold super-administrator authority?** →
  `UsersService.assertSuperAdminActor` (DB read). Do **not** add an
  `isSuperAdmin` JWT claim — already-issued tokens would lack it until expiry.

`SUPER_ADMIN_SELF_PERMITTED_SCOPES` = `PROFILE` only. Adding a scope is a product
decision with an unrecoverable failure mode, not a code-review call.

Administrator-class mutations (create/promote/demote/suspend/reactivate an
`ADMIN`, and editing a **system** role's permissions) require a super-admin actor.
Ordinary-user mutations must stay ungated.

Cross-module target reads use `PlansRepository.findUserMutabilityFacts` and
`RolesRepository.isSuperAdminActor` — **not** `UsersService`, because
`UsersModule` imports `RolesModule` and `PlansModule` and the reverse is a cycle.

System-driven writers (billing entitlement events, plan retirement) are exempt on
purpose and state it at the write site.

Full rule: `rules/35-super-administrator-and-privilege-boundaries.md` ·
ADR: `docs/13-adr/adr-073-super-administrator-authority.md`

## Quota windows must widen as they lengthen (2026-08-27)

A plan's daily cap may not exceed its weekly cap, nor weekly its monthly. A
shorter window that allows more is not a stricter plan — the longer ceiling
binds first, so the shorter number is unreachable, and the shorter number is
what the pricing card leads with.

This was live: the Free plan advertised **300,000 tokens a day against a 20,000
weekly ceiling**. A visitor read fifteen times the allowance the account
actually grants and would hit the wall on the first afternoon.

`findQuotaWindowConflicts` (`modules/plans/utilities/`) is the single predicate;
`PlansService.createPlan` and `updatePlan` refuse with
`PLAN_QUOTA_WINDOWS_INCOHERENT`. Update merges the partial DTO onto the stored
row first — raising the weekly cap alone would otherwise be judged with no daily
cap to compare against.

`null` is unlimited and `0` is disabled; neither is "a smaller number" here, and
conflating them is how an unlimited window would start failing validation.

Existing rows are not migrated: the replacement numbers are a pricing decision,
so the guard surfaces them by refusing the next edit rather than picking values.

## Admin plan grants carry duration, reason and provenance (2026-09-02)

`PlansRepository.assignUserToPlan` used to serve two callers with genuinely
different intent under one signature: an administrator deliberately putting a
user on a plan, and a brand-new signup landing on the platform's default plan.
Forcing both through one method meant a signup grant had to fabricate an
`assignedByUserId`, a `grantReason` and a `durationMonths` that describe
nothing real about the event — or the admin-grant path had to make all three
optional and quietly do the wrong thing when they were missing. Neither is
acceptable for a table (`UserPlanAssignment`) that downstream billing and
support tooling reads as an audit trail.

The split: `assignDefaultPlan(userId, planId)` preserves the old signup
behavior byte-for-byte — no admin actor, `grantType` defaults to
`FREE_DEFAULT`, `entitlementValidUntil` stays null (never expires) — and is
the only method `AuthManager.register()` and `UsersService.assignSignupPlan()`
call. `assignUserToPlan` is now exclusively the admin-grant path: it always
requires `assignedByUserId`, a validated `durationMonths`, and a non-empty
`grantReason`, and always writes `grantType: 'ADMIN_GRANT'`. A signup is not
an administrator's discretionary decision, and an admin grant is not an
anonymous default — collapsing them back into one method would either force a
fake reason onto every signup or silently drop the audit trail off every real
grant.

`PlansService` validates before the repository ever sees a grant:
`PLAN_GRANT_DURATION_INVALID` when `durationMonths` is missing, not a whole
number, below 1, or above `PLAN_GRANT_MAX_DURATION_MONTHS` (60 — a ceiling
against a typo like `240` silently granting two decades, not a real expected
value), and `PLAN_GRANT_REASON_REQUIRED` when the trimmed `grantReason` is
empty. Both are `BusinessException`s with `HttpStatus.BAD_REQUEST`, refused
before any write.

`entitlementValidUntil` is computed once, at grant time
(`addCalendarMonths(now, durationMonths)`), and stored on the
`UserPlanAssignment` row — it does **not** get its own expiry sweep. The
existing lazy-expiry read in `findEffectiveForUser` already filters on
`OR: [{ entitlementValidUntil: null }, { entitlementValidUntil: { gt: now } }]`,
which an admin grant now simply participates in the same way a payment-service
entitlement event already did. An expired admin grant does not need a cron job
to "notice" — the next read of the user's effective plan already excludes it,
and the row itself is left in place as the historical record of what was
granted, by whom, and why.

### A plan with a price is never "upgraded" by the catalog seeder

`plan-catalog` brings a row forward only when it matches the old seed figures AND has no monthly price
version (`isPreBillingRow`). Before, the figures alone decided: a version bump wrote the catalog price and
quotas over an edited, priced plan whose daily quota happened to equal the old one, so `plans.price_monthly`
no longer matched the price on sale. Checkout and the pricing pages read only `plan_price_versions`;
`price_monthly` and `price_yearly` are display copies returned by the admin API. To bring them back in step,
save the plan's term discounts unchanged: it rewrites both and mints no version when the terms are equal.

### The QUARTERLY/SEMIANNUAL pricing backfill is a separate seeder, not a version bump

The 4-way checkout term selector (1/3/6/12 months) needs a `PlanPriceVersion`
row for `QUARTERLY` and `SEMIANNUAL` on every plan, in addition to the
`MONTHLY`/`YEARLY` rows that already existed. `plan-catalog.seeder.cjs` is
where those rows are created (`upsertPrices`), but it is versioned `2` and
`seed-runner.cjs`'s run-once guard means its `run()` — `upsertPrices` included
— never executes again once an install's `plan-catalog` v2 has already
completed. That is every install seeded before this feature shipped,
production included. Bumping `plan-catalog` to v3 would not fix this: v3's
`run()` would re-evaluate `matchesLegacyFingerprint` for every plan, find it
false (v2 already moved every plan off the legacy baseline), and fall through
to the branch that writes only `modelAccessMode` and a null
`weeklyTokenQuota` — the same trap already documented for the PAYG allowance
migration, applied to a different pair of columns.

`plan-quarterly-semiannual-pricing.seeder.cjs` exists for exactly this reason,
mirroring `plan-payg-allowance.seeder.cjs`'s pattern: a new, independently
versioned seeder that targets EXISTING installs, reads plans and their
currently-active `MONTHLY` price LIVE from the database (never the static
`plan-catalog.json`, since an operator may have re-priced a plan or added a
new one since that file shipped), and is keyed on `PlanPriceVersion.activeKey`
existence so running it twice is a no-op.

**This seeder must run before any deploy that expects all four checkout terms
to be selectable on an existing install.** Without it, `QUARTERLY` and
`SEMIANNUAL` render as "unavailable for this interval" on every install that
seeded before this feature shipped — not because the frontend or the checkout
flow is broken, but because the price rows simply do not exist yet. It is
registered in `seed.cjs` immediately after `planCatalogSeeder`, since it
depends on the plans (and their active monthly prices) already existing.

## Team plan description is rewritten by its own seeder (2026-09-29)

The seeded Team description promised pooled team billing and a shared account,
neither of which exists (REQ-POS-005). `plan-catalog.json` carries the accurate
text for fresh installs; `plan-team-description.seeder.cjs` (v1) rewrites
existing rows. It writes **only** `description`, keyed on the old text, so an
administrator's own wording survives and a rerun is a no-op. Same reason as the
seeders above: `plan-catalog`'s else branch never writes `description`, and the
catalog checksum payload does not include it. Prices, quotas and feature rules
are untouched.

## A trial is superseded, not merely expired (2026-09-06)

`PlanTrialRedemption` is written once per user (`userId` unique) and
deliberately outlives the assignment that created it, so an operator can still
reconstruct "when did they trial" long after a paid or admin grant replaced it.
That is the right model, and it makes `expiresAt` a trap: it keeps counting
down forever, whatever else has happened to the account.

Reported: an operator granted a user Pro for a year, and the admin panel went on
showing **"Free trial — 23 days left"** beside the grant, plus **"This is an
ordinary free account. Nothing has been bought and nothing is owed."** Both were
read from a single field in isolation.

- `AdminUserPlanService.toTrial` now takes the assignment as well and reports
  `state: ACTIVE | EXPIRED | SUPERSEDED`. The test is **identity** —
  `redemption.assignmentId` against the assignment in force — not plan slug or
  grant type, so it does not have to enumerate everything that can replace a
  trial. SUPERSEDED beats EXPIRED when both hold: the user did not lose
  anything on that date, they hold the replacement.
- **No assignment at all is EXPIRED, not SUPERSEDED.** Nothing replaced it, and
  SUPERSEDED would assert a replacement that does not exist.
- `isExpired` is kept and still means only "the clock passed `expiresAt`". A
  SUPERSEDED trial is routinely `isExpired: false`.

**Entitlements were never affected, and this is worth knowing before hunting for
a bigger bug.** Access comes from the ACTIVE assignment:
`findActiveTrialState` reads that row's `plan.isTrial`, so a Pro grant reports
no trial, `resolveTrialPresentation` nulls `trialEndsAt` for a non-trial plan,
and `PLAN_TRIAL_EXPIRED` can only fire when the plan in force is itself a
trial. The end user saw the correct thing throughout; only the admin panel lied.

## Trial length is per plan; admins can extend it (adr-140-dynamic-trial-length, 2026-10-01)

- `Plan.trialDurationDays` (1..3650, NULL off a trial plan) is the only source of
  a trial's length. `assignTrialPlanOnce` reads it; there is no `30` in the grant
  path. The seeder's 30 is a fresh-database default and an edited plan row is
  never overwritten. DTO, plan form and the DB CHECK share the 1..3650 range.
- `POST /admin/plans/users/:userId/trial-days { days, reason }` adds days to the
  user's trial (`PlansService.extendUserTrial`): from the current end, or from
  today if it lapsed. Refused with `PLAN_TRIAL_NOT_FOUND` (no redemption) or
  `PLAN_TRIAL_SUPERSEDED` (another grant replaced it). Audit action
  `plan_trial_days_added`.
- `POST /admin/plans/users/:userId/assign` takes `durationDays` OR
  `durationMonths`. `durationDays` on a trial plan is "Set to Free for N days": it
  also works for a spent trial and re-points the lifetime `PlanTrialRedemption`
  at the new assignment (so it reads ACTIVE). A later Pro grant names a
  different assignment, so it reads SUPERSEDED and no countdown is shown. Audit
  action `plan_admin_trial_grant`. A reason is required.
- Known gap: `EntitlementApplier.revoke` still writes a 30-day trial for a user
  with no redemption; it should read the free plan's `trialDurationDays`.

Rule: [28-billing-integrity-and-api-contracts](../../rules/28-billing-integrity-and-api-contracts.md)
§9 and §10.

## Sessions across tabs and "Remember me" (ADR-106, 2026-09-19)

- **A refresh token may be reused for 30 s** (setting `auth.refreshReuseGraceMs`, default 30 s), and
  gets a sibling in the same family. Two tabs, two VS Code windows or a lost
  response do this; every one of them used to revoke the family and sign the
  user out everywhere. Reuse after 30 s, or of a revoked or expired token,
  still revokes the family.
- A lost `rotateSession` race re-reads the session (`findSessionById`) before
  deciding. A logout that won the race still revokes.
- **Logout revokes the whole family** (`revokeCurrent`, 2026-12-31), so the grace never outlives a sign-out.
- `Session.persistent` is "Remember me": `rememberMe` on login, kept on every
  rotation. Off means 12 h (setting `auth.sessionOnlyRefreshTtlSeconds`); on means
  `JWT_REFRESH_EXPIRY`. Absent means on, which covers VS Code, the device flow
  and old clients.
- Prove any change with `scripts/qa-lab/session-refresh-experiment.mjs`
  ([skills/debug-a-sign-out.md](../../skills/debug-a-sign-out.md)).

## The web refresh token is a cookie (ADR-279, 2026-12-11)

- A request with `Origin` (or a page's `Sec-Fetch-Site`) is a web page. It gets the refresh token only as the
  `__Secure-claw_refresh` cookie (HttpOnly, Secure, SameSite=Strict, `Path=/api/v1/auth/web-session`).
- Any route that returns a refresh token in the body calls `assertNotWebPageRequest(request.headers)`.
- Any route that sets or spends the cookie passes `WebSessionCsrfGuard`; login calls `assertOwnWebAppRequest`.
- VS Code, headless and API clients send no `Origin` and keep the old shapes. Never make them depend on a cookie.
- A QA script that sends `Origin` is treated as a browser.

## A failed file try gives its tokens back when it was our fault (ADR-319, 2026-12-23)

Module rules are in `src/modules/quota/CLAUDE.md`; the wiring is here.

- **Where it lives.** `entitlements/services/file-try-refund.service.ts` (the refund of one turn), `file-try-refund-sweeper.service.ts` (the durable retry,
  `@Interval` 15 s behind the Redis lock `claw:job:file-try-refund-sweep`), `quota/repositories/token-call-charge.repository.ts` (the per-call rows),
  `quota/utilities/file-try-turn.utility.ts` (the verdict over a turn's holds) and `fileTryEndVerdict` in `@claw/shared-types` (which code is ours).
  auth-service cannot depend on `@claw/shared-entitlements`, so the vocabulary is in shared-types.
- **Money moves in this order, per charge row:** Redis `GIVE_BACK_TOKENS_LUA` (marker `quota:refunded:<rowId>` with NX, day/week/month keys only
  if they still exist, floor 0), then one database transaction (`refunded_at IS NULL` claim, `token_usage_ledger.total_tokens` down with `GREATEST(..., 0)`,
  `refunded_tokens` up). A crash between the two is repaired by the repeat: the marker is already set, the claim is not. Never edit `weighted_usage_records`.
- **Credit:** `CreditJobRefundService.refund({ reason: 'NO_FILE' })` on the union of charge ids and the credit ledger RESERVATION request ids with the
  turn's prefix. `pending` (a hold still open) keeps the turn `PENDING`.
- **The cap `auth.fileTryRefundsPerHour`** is claimed, not read: `FeatureUsageRepository.claimTryRefundPlace` counts and marks the turn
  (`try_refund_at` on a `PENDING` slot) in one transaction under a per-user advisory lock, so it holds across chats and replicas. If the claim
  cannot be made, nothing is given back and the slots stay `PENDING` for the sweeper (after `fileTryRefundMaxAttempts`, settle by hand).
- **Rollback to v1.327.x:** the change is additive (table `token_call_charges`, columns `refunded_tokens`, `release_code`, `try_refund_*`, no enum value).
  `total_tokens` stays the net figure, so an older image shows correct usage.
- **Not covered:** the free credit-connector request count of a refunded call, translation jobs, a turn with no file hold.

## Media plan gates (ADR-122, 2026-09-25)

`Plan.allowImageGeneration` / `allowHelperVision` / `allowTextToSpeech`
(`DEFAULT false`) and `Plan.maxVideoSeconds` (`Int? DEFAULT 60`; `null`
unlimited, `0` disabled) ride the entitlements payload as
`plan.featureGates.*` and `plan.limits.maxVideoSeconds`. Free: off / 60 s;
every paid slug: on / 600 s. Fresh installs take them from the `media` block of
`plan-catalog.json` (`mediaGateProjections` in the seeder, deliberately NOT in
the checksummed payload); existing rows from migration
`20260925200000_add_media_plan_gates`, by slug. The admin entitlement plan has
all on and `maxVideoSeconds: null`. Deploy auth-service before image-service
and chat-service: an old payload reads as "gate off" and refuses paid users.

## Plugins plan gate (plugins-and-mcp-design.md section 5, 2026-10-13)

`Plan.allowPlugins` is `DEFAULT true` (every other gate is opt-in): the module is ON for every plan, Free and custom
plans included. `Plan.maxInstalledPlugins` (`Int? DEFAULT 5`) and `Plan.maxUserMcpServers` (`Int? DEFAULT 0`) are
`null` unlimited, `0` disabled, so the column defaults are the Free values and a row can never land on unlimited by
omission. Tiers (installs / own servers): free and trial 5 / 0, starter 10 / 3, plus 25 / 5, pro 50 / 10, team and scale
100 / 25, unlimited null / null. They ride the entitlements payload as `plan.featureGates.allowPlugins` and
`plan.limits.maxInstalledPlugins` / `maxUserMcpServers`; the admin entitlement plan has the gate on and both caps
`null`. Fresh installs take them from the `plugins` block of `plan-catalog.json` (`pluginGateProjections`, not in
the checksummed payload); existing rows from migration `20261013100000_add_plugins_plan_gate`, whose cap updates only
touch a row still holding the column default, so a tuned number survives a re-run. Permissions `PLUGINS_USE`,
`PLUGINS_INSTALL`, `PLUGINS_MANAGE_OWN_SERVERS` are USER defaults (the boot reconciler back-fills them);
`PLUGINS_ADMIN` is ADMIN only. Deploy auth-service before the plugin service: an old payload reads as "gate off".

### Plugin calls are metered as `PLUGIN_CALLS` (batch 2, 2026-10-13)

`PlanFeatureKey.PLUGIN_CALLS` (window `DAY`) is reserved by claw-plugin-service per tool call through the existing
`POST internal/quota/features/reserve` and settled (`CONSUME` when the call ran, `RELEASE` when it failed) through
`features/settle`; no per-feature code exists, the feature key is the only input. `Plan.maxPluginCallsPerDay`
(`Int? DEFAULT 20`, `null` unlimited, `0` disabled) is the one value an administrator edits (create and update plan DTOs, admin
plan view, public catalog, `plan.limits.maxPluginCallsPerDay` in the entitlements payload; the admin entitlement plan is
`null`). The `plan_feature_rules` row the reservation reads is DERIVED from it, and the two are written in ONE transaction:
`PlansRepository.create` always writes the rule and `update` rewrites it whenever the update carries the field (`toPluginCallsRule`:
`null` ENABLED, `0` DISABLED, `n` LIMITED `DAY`; the shared writer is `upsertFeatureRuleOn`, which `PlanBillingRepository.upsertFeatureRule`
also uses), so the payload and the enforced rule cannot disagree and a failed rule write rolls the plan write back. A plan with no
rule fails closed (the plan reads as disabled), which is why a custom plan can never be created without one.
The daily cap cannot be overshot by concurrent calls: `FeaturePolicyService.reserve` hands the whole decision to
`FeatureUsageRepository.reserveWithinLimit`, which counts and writes inside one transaction under
`pg_advisory_xact_lock(hashtext(userId || feature))`. Retries are keyed by `requestId`: a RESERVED or CONSUMED row is returned as is
with no cap check, a RELEASED row is revived to RESERVED only after the cap check passes, and a new request is checked then inserted.
This covers every metered feature, not only plugin calls.
Tiers (calls per day): free and trial 20, starter 100, plus 300, pro 1000, team and scale 5000, unlimited null. Fresh installs take
the `plugins.maxCallsPerDay` and `features.PLUGIN_CALLS` blocks of `plan-catalog.json` (they must agree; a spec checks it);
existing databases take migrations `20261013120000_add_plugin_calls_feature` (enum value alone) and
`20261013120100_plugin_calls_plan_limits` (column, per-tier numbers only where the column still holds 20, then one rule row per
plan with `ON CONFLICT DO NOTHING`, so a re-run never re-enables or overwrites an administrator's value). Specs:
`plugin-calls-plan-gate.spec.ts`, `plugin-calls-reservation.spec.ts`, `plans.service.plugin-calls.spec.ts`,
`plans.repository.plugin-calls.spec.ts` (one-transaction rollback), `feature-usage.repository.spec.ts` (serialised interleaving,
with a no-lock control, and the retry cases), `plan-billing.repository.spec.ts`.

### Files made without AI are metered as `FILE_TRANSFORM` (2026-12-22)

A count per UTC day, no tokens: free 20, starter 60, plus 150, pro 500, team, scale and unlimited 2000. It has no plan column: the
rule row is the only copy, written by `PlansRepository` from `maxFileTransformsPerDay` (and `maxFileGenerationsPerDay` for
`FILE_GENERATION`). A plan with no rule uses the `auth.file*PerDayDefault` settings, not a refusal. Fresh installs take
`plan-catalog.json`; existing ones the migrations `20261222100000_add_file_transform_feature` and
`20261222100100_plan_file_transform_allowance`. Real-Postgres spec: `file-allowance.postgres.spec.ts` (needs `FILE_ALLOWANCE_PG_URL`,
a throwaway database). The first migration ships one release before the second, so the image a rollback lands on reads the rows:
`docs/06-data/auth-database-schema.md`. Module rules: `src/modules/quota/CLAUDE.md`.

## Free credit-connector requests (ADR-142, 2026-10-01)

`Plan.creditConnectorFreeRequestsPerMonth` (`Int? DEFAULT 0`; `null` unlimited, `0` none) lets a user
make N requests per UTC month in TOTAL across all credit connectors (one counter row `(user, '*', month)`), absorbed by the platform. Amended 2026-10-02: a finite N is counted FIRST for a user with no purchased credit and is enforced even with `payg.credit.enabled` off or missing (count only, no wallet charge); a spent cap is 402 `PAYG_FREE_ALLOWANCE_EXHAUSTED`. The catalogue seeds Free = 10 (fresh installs only; upgraded installs
got 2 from the migration below); production gives Free 1 a month (checked 2026-12-24). Every other plan = 0. Create/update plan DTOs take `0..1,000,000` or `null`; the admin plan view and
the public catalog return it. Fresh installs: `creditAllowanceProjection` in
`plan-catalog.seeder.cjs` (NOT in the checksummed payload; an administrator-edited row is never
rewritten). Existing installs: migration `20261001150000_credit_connector_free_allowance`, which seeds
Free = 2 only when it creates the column.

- Lives in `modules/credit`: `CreditFreeAllowanceService` (policy, clamp, counter),
  `CreditFreeAllowanceRepository` (the guarded single-statement upsert on
  `credit_free_allowance_usage`), eligibility and ceiling maths in
  `utilities/credit-free-allowance.utility.ts`, surfaces and constants in
  `constants/credit-free-allowance.constants.ts`.
- `CreditReservationManager` tries credit FIRST and calls the allowance only when credit cannot cover
  the call. The record is a `WeightedUsageRecord` with `isFreeAllowance`; `finalize` moves no money;
  `release` gives the slot back once (gated on `markReleased`) and appends a `FREE_ALLOWANCE` row.
- Only token-priced surfaces are eligible; never image, video, transcription or TTS.
- `GET /credit/me` adds `freeAllowance: { limit, used, remaining, resetsAt } | null`.
- A new `PaygSurface` is NOT free until it is added to `FREE_ALLOWANCE_ELIGIBLE_SURFACES`.
- Raising the allowance shrinks each free request's cost budget (`ceiling / allowance`); raise
  `monthlyProviderCostCeilingMicroUsd` with it.

## Sign-up failures have stable codes (2026-10-02)

`POST /auth/register` never answers an expected failure with a raw 500. The web
client maps each code to translated copy (`utilities/signup-failure.utility.ts`).

| Failure                                                                     | Status  | Code                                                                 |
| --------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------- |
| Field format (email, password rules, names, phone E.164)                    | 400     | `VALIDATION_FAILED` + `errors: { field: [RegisterValidationIssue] }` |
| Weak password (manager defence in depth)                                    | 400     | `WEAK_PASSWORD`                                                      |
| Address already registered (incl. a concurrent unique violation on `email`) | 409     | `DUPLICATE_ENTITY`                                                   |
| Throttled (route budget or global throttler)                                | 429     | `RATE_LIMITED` + `Retry-After` header (rules/58)                     |
| Bot check missing / failed (anti-abuse, 2026-11-27)                         | 428/403 | `BOT_CHECK_REQUIRED` / `BOT_CHECK_FAILED`                            |
| Disposable or undeliverable email domain                                    | 400     | `DISPOSABLE_EMAIL` / `EMAIL_DOMAIN_UNDELIVERABLE` + `field: "email"` |
| Sign-up velocity exceeded                                                   | 429     | `SIGNUP_TEMPORARILY_LIMITED` + `Retry-After` header                  |
| Default plan could not be assigned                                          | 503     | `SIGNUP_PLAN_ASSIGNMENT_FAILED`                                      |
| Anything else                                                               | 500     | none (client shows the generic copy + `x-request-id`)                |

- **Duplicate email stays `DUPLICATE_ENTITY`.** It is the one enumeration surface
  ADR-096 / rules/43 §1 keep on purpose. Do not add a second.
- **Zod messages in `register.dto.ts` are `RegisterValidationIssue` codes, not prose.**
  The frontend mirrors the enum in `src/enums/register-validation-issue.enum.ts`.
- **Plan assignment is compensated, not transactional:** the user row and the plan
  are written by two repositories, so on failure `AuthManager` deletes the user
  (`AuthRepository.deleteUserById`, relations cascade) and throws the 503. A retry
  can never hit `DUPLICATE_ENTITY` on a half-made account.
- **A failed verification email does not fail sign-up.** The account is complete;
  the response says `verificationEmailSent: false` and `/check-email` shows a
  notice beside the resend button. Phone is not unique; there is no registration
  toggle. Bot checks, email-domain rules and sign-up velocity are the anti-abuse
  screening (section at the end of this file). `/auth/register` has its own budget
  (5/h per IP, 3/h per address) on top of the global throttler — see the next section.

## Sign-in / sign-up route budgets (rules/58, ADR-147, 2026-10-02)

Every public route in `AuthController` and `VscodeAuthorizationController` carries
`@AuthRateLimit(AuthRateLimitPolicy.X)` (`modules/auth/decorators/`). The guard
counts Redis fixed windows (`RedisService.incrementWindow`, one Lua call) BEFORE the
Zod pipe and before any account lookup, then answers 429 + `Retry-After` +
`RATE_LIMITED`. Budgets: `constants/auth-rate-limit.constants.ts` — the only place.
If the limiter cannot count (Redis error, 250 ms timeout, malformed reply via
`incrementWindowStrict`) the route fails CLOSED: 503 `AUTH_RATE_LIMITER_UNAVAILABLE` +
`Retry-After: 30` (ADR-230, rules/58 item 7). Anti-abuse checks below still fail open.

- Login: 10 / 15 min per IP + address, 30 / 15 min per IP. Register: 5 / h per IP,
  3 / h per address. Confirms: 10 / 15 min per IP. Reset request and resend keep
  `EmailDispatchCooldownService` and add 5 / h per IP. Refresh 60 / min per IP.
- Address = trim + lowercase only (keep `+tags` and dots). Every key part is SHA-256
  hashed: `auth:rl:<policy>:<ip|email|ip-email>:<hash>`. Never log a key or address.
- IP = `resolveClientAddress` from `@claw/shared-auth`: X-Real-IP only when the peer
  IS nginx (loopback, docker name `nginx`, or `TRUSTED_PROXY_ADDRESSES`), else the
  peer. A private peer is NOT enough (LAN client on :4001). Never X-Forwarded-For.
- **Only failed logins spend the login budget.** `AuthRateLimitSuccessInterceptor`
  (added by the same decorator) calls `AuthRateLimitService.settle` after a 2xx:
  rules with `onSuccess: RESET` delete their key, `REFUND` gives one hit back via
  `RedisService.refundWindow` (never below zero). Only login sets `onSuccess`.
- **Fails open**: Redis error or no reply in 250 ms → request allowed + warning. The
  ioredis client has `maxRetriesPerRequest: null`; without the timeout an outage hangs login.
- No lockout. A new public auth route needs a policy in the same commit.
- Runbook (see 429s, raise a limit, clear a key): `docs/11-runbooks/runbook-auth-rate-limits.md`.

## Email Change (Batch 09)

The email-change API comprises authenticated `/api/v1/users/me/email-change` request, verify-current, resend, status, and cancel operations plus the public `/api/v1/auth/email-change/confirm` token endpoint. Authenticated handlers must derive ownership from the current principal; never accept a user ID for these routes. Keep mutation throttles at five requests per minute and preserve generic request/resend responses so account or delivery state cannot be enumerated.

Persist only OTP and confirmation-token hashes. Enforce expiry, resend cooldown, attempt ceilings, single-use transitions, and a transactional final email swap. Operational delivery requires applying the Prisma migration (`npm run migrate`), regenerating the Prisma client, rebuilding the auth-service through the supported repository lifecycle command, and verifying service health plus the workflow against the rebuilt container.

**Batch deviation:** inline English SMTP templates intentionally follow the existing auth email adapter because this repository has no email-template or email-i18n layer. Do not invent a parallel template system as part of this batch.

## Ops access tokens (ADR-102)

- `modules/ops-tokens` mints read-only `claw_ops_` tokens. Only the SHA-256 is
  stored, and the token is shown once.
- Endpoints: `admin/ops-tokens` (list, create, revoke) and
  `internal/ops-tokens/verify` (service token).
- Never log a token or its hash.
- Never add a write scope. A new read surface gets a new scope.

## Grafana access cookie (ADR-115)

- `modules/grafana-access` mints and checks the cookie nginx's `auth_request`
  asks about for every `/grafana/*` request. `POST /auth/grafana-access`
  (ADMIN + `ADMIN_SYSTEM_VIEW`) sets `claw_grafana` — httpOnly, Secure, Lax,
  `Path=/grafana`. `GET /auth/grafana-access/verify` is `@Public` (nginx is
  the caller, carrying the cookie, not a Bearer token) and answers 204 or
  401, with the admin's email in `X-Grafana-User`.
- The cookie is signed with a key **derived** from `JWT_SECRET`
  (`deriveScopedKey`, `common/utilities/scoped-token.utility.ts`) under its
  own audience — never `JWT_SECRET` directly, so an access token and a
  Grafana cookie can never verify as each other.
- Its lifetime is `min(15 min, JWT_ACCESS_EXPIRY)` — never widen past that
  without checking `REVOCATION_CHECK_TIMEOUT_MS`'s TTL assumption in
  `@claw/shared-auth`: a longer cookie could outlive its own revocation entry.
- `verify` checks the session id against the SAME Redis revocation key every
  service's `SessionRevocationGuard` reads, and fails OPEN on a Redis error
  like every other revocation check here — Grafana is what an operator opens
  during an incident.
- Never add a second cookie or reuse this one for another purpose. A new
  narrow surface gets its own `deriveScopedKey` context string.

## Deployment live progress (modules/deployment)

- `GithubActionsAdapter.latestRun()` reads TWO lanes: `deploy-production.yml`
  runs (manual dispatches only) and `release.yml` runs (the automatic lane —
  release calls deploy-production as a reusable workflow, so those rollouts
  never show in deploy-production's own run list). Reading one lane pinned the
  admin panel on the last manual run.
- Selection lives in `utilities/deployment-run.utility.ts`
  (`rankRunCandidates`, `selectDeployJobs`): active run first, then newest
  `created_at`; skipped runs dropped; for a release run only jobs named
  `deploy / …` (`GITHUB_RELEASE_DEPLOY_JOB_PREFIX`) are shown; a finished
  release run with no deploy job is passed over. Job reads per poll are capped
  by `GITHUB_MAX_RUN_PROBES` — it is on the page's poll path.
- Renaming the `deploy` job id in `release.yml` changes the job-name prefix and
  silently hides every automatic rollout — update the constant with it.

## Trial length has no database constant (incident 2026-10-01)

No CHECK may pin a trial day count: `plan_trial_redemptions_duration_check` is now
`expires_at > started_at` (migration `20261002090000`). The guard spec
`src/modules/plans/__tests__/trial-length-constraints.spec.ts` enforces it. The dev
database had drifted and lacked the old constraint, so test schema changes against
a migrated database, not only the dev one.

## Prompt-cache writes in the credit path (2026-10-01, ADR-153)

- `reserve` `cacheWritePromptTokens` and `finalize` `usage.cacheCreationPromptTokens` are additive,
  default 0. The write is priced by `calculateCostMicroUsd` from `cacheWritePerMillionMicroUsd` ONLY
  when that rate is positive, else as ordinary input. Never bill a write at zero or at a guessed premium.
- `applySettlement` is `min(actual, held)`: the hold MUST be sized for the premium
  (`estimateInputCostMicroUsd` 4th argument) or it is absorbed. `credit-cache-write.spec.ts` proves
  both directions; keep it green.
- `weighted_usage_records.raw_cache_write_tokens` attributes the write slice per settled row.

## Web Push (ADR-166)

`modules/notifications` also sends browser push. `web-push` is imported only in `WebPushAdapter`, as `import * as webpush` (v4 has no default export; a default import crashes boot). VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT are all-or-nothing; never log a subscription endpoint. Push text comes from the email dictionaries (`buildPushMessage`), never from new strings.

## Observability pages (ADR-169)

`GET /api/v1/admin/observability/*` (`overview`, `filter-options`, `health`, `users`, `users/export`, `providers[/:provider]`,
`models[/detail]`, `plans`, `workflows`) lives in `modules/admin-statistics`, ADMIN role plus `ADMIN_USAGE_VIEW`. Lists are
`page` + `limit` (max 100) over ALL matching rows, never a top-N. Only `users` (EVERY request, any page) and `users/export` return
full emails and are audited; everything else masks. Settle time is `finalized_at - created_at`, NOT provider latency; settle / refund rate is
settled vs released holds, NOT an HTTP success rate. Only the health queries read RELEASED rows. Every window read runs under `SET LOCAL statement_timeout`, in batches of at most six per page. A row's plan is `COALESCE(w.plan_id, u.active_plan_id)` (nothing fills `plan_id`); settle-time metrics skip legacy rows (`request_id = reservation_id`); series are zero-filled. Wire types are `AdminObs*` in
`@claw/shared-types`. Details: `docs/04-backend/admin-usage-explorer-endpoints.md`.

## Threads job budget (ADR-159, addendum 2026-10-14)

`modules/entitlements/repositories/thread-job-budget.repository.ts` is the aggregate spend cap of one Threads job; every transaction is SERIALIZABLE on one budget row, so parallel authors of the same job conflict by design.

- **Every transaction is wrapped in `retryOnSerializationFailure`** (bounded 8 attempts, full-jitter backoff, `isTransactionConflict`; `reserveCall` also retries `isUniqueViolation`). Only a transaction that still conflicts surfaces, as a `503 THREAD_BUDGET_BUSY`. Never map a conflict to a refusal: it used to reach the user as "credit checks unavailable".
- **`reserveCall` answers an outcome, not a boolean** (`ThreadCallReserveOutcome`): `RESERVED`, `ALREADY_RESERVED` proceed; `CAP_EXCEEDED` (with `remainingMicroUsd`), `BUDGET_CLOSED`, `BUDGET_NOT_FOUND`, `ALREADY_FINALIZED`, `ALREADY_RELEASED` do not. The wire stays `true`/`false` unless the body sets `detailed: true`, so an older meter keeps working. Money is integer micro-USD end to end.
- **A request id is idempotent.** Same id and same credit hold: answered from the row. A FINALIZED/RELEASED row asked for again with a NEW hold is a genuine retry and is reopened; what it already spent stays counted (`settledMicroUsd` accumulates). A RESERVED row asked for with a new hold follows it and the old hold is released by `ThreadJobBudgetService`.
- **The budget counts what was CHARGED.** `CreditReservationManager.finalize` calls `ThreadJobBudgetCreditLinkService.settleForReservation(hold, chargedMicroUsd)` (0 for a free-allowance call), because the finalize reply withholds the cost from non-PAYG billing modes. The meter's own `calls/finalize` is only the fallback, at the hold. Do not read the budget's spend from the finalize reply.
- **A Threads hold is sized to the cap left.** `credit/reserve` takes an optional `threadJobBudgetId`; the manager clamps the hold to `cap - reserved - spent` (`spendCeilingMicroUsd`), so a long answer is shortened instead of being refused. A model with no published price (routing answers `isFallbackRate: true`, the provider's dearest rate) is refused for a Threads call with `PAYG_MODEL_UNPRICED` BEFORE any hold (D06-b); a plain chat is still held at the fallback rate. The fallback price itself is routing-service's.
- **`close` releases in-flight calls** in the same transaction (a cancelled job's calls are abandoned), gives their credit holds back, then consumes (FINALIZED) or returns (RELEASED) the plan allowance. A repeated close re-runs the idempotent allowance step; a failed one answers 503 so the caller retries.
- **`ThreadJobBudgetSweeperService`** (Redis-locked, bounded) closes ACTIVE budgets older than 12 h as RELEASED and releases plan-allowance holds stranded on an already-closed budget. It is the backstop for a job that died without closing; the caller still closes on failure.
- `POST internal/threads/budgets/summary` returns `{status, capMicroUsd, reservedMicroUsd, spentMicroUsd, settledMicroUsd, remainingMicroUsd, freeAllowanceMicroUsd}` for the generation service's spend display. `settledMicroUsd` (D-L2-03, read-only, no schema change) is the budget row's settled total whatever the billing mode, so a Pro plan-wallet job shows its real figure without chat-service reporting it. A Free included-plan call settles at 0 by design (the user is charged nothing), so a Free job reads 0 here; the Free meter is the figure for that.
- **Platform-failed jobs (ADR-162 addendum 2026-10-14).** `close` also accepts `PLATFORM_FAILED` (`ThreadJobBudgetCloseStatus`, Prisma `ThreadJobBudgetState`): the models ran or the platform broke and NO draft completed. It closes like RELEASED (in-flight calls released, credit holds given back, the plan-feature holds - including the Free user's one lifetime Thread - settled RELEASE) and ALSO refunds the Free meter money of the job's FINISHED free calls: `ThreadJobBudgetFreeMeterRepository.refundFinishedCalls` claims `thread_job_budgets.free_refunded_at` and lowers `credit_free_allowance_usage.spent_micro_usd` (never below 0, per month the call was charged to) in ONE transaction, so it happens exactly once however often the close is retried or raced. Request slots are not touched (a Thread takes none). A refund that fails still releases the lifetime hold, then answers `503 THREAD_BUDGET_BUSY` so the caller retries (idempotent). The caller decides what is platform-caused (the code list lives in thread-generation); REVIEW_NOT_PASSED and owner/billing refusals close RELEASED/FINALIZED as before. The stale-budget sweeper still closes as RELEASED (no refund of finished calls); a late finalize of a call whose credit release failed can leave up to one call's cost on the meter.
- `summary` also returns `freeAllowanceMicroUsd`: what the Free meter currently charges for the job (finished calls at real cost, in-flight at their hold; 0 for non-free jobs and after the refund), read from the free usage rows linked through the budget calls' `credit_reservation_id`. Progress shows it for Free jobs, whose `settledMicroUsd` is 0 by design. An unreadable meter reports 0, never an error.
- **Refusal codes inside a Thread (D-L2-06).** `takeHold` tells three 402s apart: the job's cap has money but less than the call needs and the wallet could pay -> `PAYG_CAP_TOO_LOW` (`availableMicroUsd` is the cap left); the wallet is genuinely empty or the cap is fully spent -> `PAYG_CREDIT_EXHAUSTED`; a model with no usable price -> `PAYG_MODEL_UNPRICED` (refused in `classify` before any hold). The meter (`readThreadCallVerdict`) maps a `CAP_EXCEEDED` outcome with cap left to `PAYG_CAP_TOO_LOW` too. The wire is unchanged for older callers (a bare boolean unless `detailed: true`).
- Free + Threads: `PaygSurface.THREADS` is in `FREE_ALLOWANCE_ELIGIBLE_SURFACES` and in `FREE_ALLOWANCE_COUNT_WAIVED_SURFACES`: its calls are bounded by the money meter and the price limit and take NO slot on the monthly request count under EVERY Free plan shape, with or without a meter (D-L2-04: one Thread had driven the counter to 12 of 10; D-P5-01 2026-10-14: production's Free plan had NO meter and a lower count, so the waiver that required a meter let the count end the first Thread at its Nth call with `PAYG_FREE_ALLOWANCE_EXHAUSTED`, 402, spent 6,475, no refund). The admission carries `countsSlot`, the usage ledger row is written `FREE_ALLOWANCE_USED:UNCOUNTED`, and a release reads that row (`findFreeAllowanceCountsSlot`) so it gives back the hold and no slot. See the ADR-162 addendum.
- **Plan-config assumptions for Threads on Free (D-P5-01, ADR-162 addendum 2026-10-14).** Read from `plans`: `credit_connector_free_requests_per_month` (count; `0` = allowance off, so a Free Thread is refused `PAYG_CREDIT_EXHAUSTED`, `null` = unlimited), `credit_connector_free_budget_micro_usd` (meter, optional), `credit_connector_free_max_model_output_micro_usd` (price limit, optional), `monthly_provider_cost_ceiling_micro_usd` (per-request ceiling = min($0.15, ceiling / count)). The ADR-162 migration sets the meter ONLY on a Free row whose count is exactly 10 and whose meter and limit are unset, so a production row with another count (5, the 2 of ADR-142) has NO meter. Every shape must finish its one Thread: a Threads call is count-waived (limit lifted, no slot) whether or not a meter exists; what bounds it is the meter when present, else the plan's lifetime Thread allowance, the job's spend cap and the per-request ceiling. Chat on the same plan is still held to the count. The table-driven specs in `credit-free-allowance.service.spec.ts` pin five shapes. An admin who wants a hard monthly dollar bound on Free Threads must set the meter. The generation service closes a job that failed with `PAYG_FREE_ALLOWANCE_EXHAUSTED` as `PLATFORM_FAILED` (a Thread takes no slot, so that code is the platform's accounting), which returns the lifetime Thread and the meter money.
- **Allowance refusal body.** When the plan's Thread allowance is none, used up or held by a running generation, `reserve` answers 403 `{code: THREAD_ALLOWANCE_UNAVAILABLE, message, feature: THREAD_GENERATION, reason, used, limit, window}` (`threadAllowanceRefusal`); `window` is `MONTH` or `LIFETIME`, and only a month is said to renew.
- Specs: `entitlements/repositories/__tests__/thread-job-budget.repository.spec.ts` runs real `Promise.all` interleavings against `helpers/fake-thread-budget-prisma.helper.ts` (a snapshot-and-conflict stand-in for SERIALIZABLE Postgres).

- Platform-failure refunds are capped at the setting `auth.threadFreeRefundsPerDay` (default 5, 0 to 20, ADR-296) per user per rolling 24 h (`THREAD_FREE_REFUND_WINDOW_MS`). Past the cap a `PLATFORM_FAILED` close is stored as `FINALIZED` (the attempt is used, no money refund), so deliberately failing jobs cannot be turned into unlimited free model calls (security review, 2026-10-14). A retried close of such a budget is answered as done.

## Public profiles for Threads and community notifications (ADR-180, 2026-10-14)

- **`POST /api/v1/internal/users/public-profiles`** (service token, body `{ ids: string[] }`, 0-100 ids, strict) -> `[{ id, username, displayName }]` and **`GET /api/v1/internal/users/by-username/:username`** (case-insensitive, 404 when unknown or malformed) are in `UsersInternalController`, declared before the `:id/...` routes. They return ACTIVE accounts only; unknown, pending and suspended ids are simply absent. `displayName` = first + last name when set, else the username (`toPublicProfile`). Never add an email, phone, role or status to `PublicProfile`.
- **Six new notification kinds** (`THREAD_COMMENTED`, `THREAD_COMMENT_REPLIED`, `THREAD_MENTIONED`, `THREAD_REACTED`, `THREAD_COMMENT_REACTED`, `THREAD_CHANGE_REQUESTED`) follow exactly how `THREAD_PUBLISHED` works: `UserNotificationKind` (shared-types), `AuthEmailKind`, `NOTIFICATION_EMAIL_KIND`, copy in all 13 `auth/email/copy/*.copy.ts` (the email uses only `{value}` = the Thread title), push text from the same copy. The request DTO accepts any `UserNotificationKind` and `params` of up to 8 values of 200 characters; the community params are `actorName`, `actorUsername`, `title`, `excerpt`. A new kind needs the enum, the email kind, the map and 13 translations or the completeness spec fails. `MCP_SERVER_APPROVED` and `MCP_SERVER_REJECTED` (sent by plugin-service, ADR-187) follow the same path; the email uses `{value}` = the server name and the rejection reason travels only in the in-app and push text (`excerpt`).
- **Three more kinds for reader change requests (ADR-188):** `THREAD_CHANGE_ACCEPTED`, `THREAD_CHANGE_APPLIED`, `THREAD_CHANGE_DECLINED`, sent to the person who suggested the change. Same path as above (enum, `AuthEmailKind`, `NOTIFICATION_EMAIL_KIND`, 13 copy files; `{value}` = the Thread title; the accepted and declined emails open "My suggestions"). No schema change: the `kind` column is a string.
- **Free refund cap can overshoot (known, by design).** `auth.threadFreeRefundsPerDay` (default 5) is checked by counting recent refunds and then writing the refund; the count and the write are not atomic across concurrent closes. Several `PLATFORM_FAILED` closes of the same user that run at the same moment can all read a count below the cap, so the cap can be exceeded by at most `MAX_ACTIVE_GENERATIONS_PER_OWNER - 1` (active-generations cap 3 minus 1 = 2) refunds. Each refund is still exactly-once per job (`free_refunded_at` claim) and bounded by the Free meter, so the overshoot is capped and harmless; do not "fix" it with a global lock without a decision.

- **Per-call plan limits are admin-editable (ADR-197).** `maxInputTokensPerCall`, `maxOutputTokensPerCall` (int 0..10,000,000) and `maxCostPerCallMicroUsd` (int 0..1,000,000,000, BigInt column, returned as a number) are accepted by the create/update plan DTOs and returned in `PlanView`. `null` = no cap, `0` = refuse every call; an update that omits a field leaves it untouched, `null` clears it.

## Highlight Studio: notifications, permissions, role lists (2026-11-29)

- **Three notification kinds**: `HIGHLIGHTS_READY`, `HIGHLIGHTS_FAILED`, `YOUTUBE_REAUTH_REQUIRED` (sent by live-service). Same
  path as the Thread kinds: `UserNotificationKind`, `AuthEmailKind`, `NOTIFICATION_EMAIL_KIND` and the 13 `copy/*.copy.ts`
  files (39 strings). **Counts only**: `HighlightNotificationParams` is `{ readyCount }` (a decimal string; "0" for
  `HIGHLIGHTS_FAILED`, none for the reauth kind). A notification never carries a video title, channel name, link or
  token, because a title is chosen by whoever uploaded the video and a stored row or sent email outlives the job the user
  later deletes. The email intros therefore have no `{value}`; `auth-email-highlight-notices.spec.ts` proves a hostile
  title never reaches the mail.
- **The "ready" notice states the deadline (ADR-249).** `HIGHLIGHTS_READY` also carries `params.availableUntil`
  (ISO). `formatNotificationDeadline` writes it in the reader's language **in UTC** (an email cannot know their zone)
  into `{expiry}` of `expiryNote`; a note whose time is missing is left out, never printed as `{expiry}`. The push
  text is the preheader and says the results are deleted soon. Deploy auth before live-service.
- **Rules the sender follows**: `HIGHLIGHTS_FAILED` only when a job ended FAILED, never for a cancel or a delete (a deleted
  job's link is a 404). Auth keeps `(userId, dedupeKey)` unique and silently drops a repeat, so the keys are
  `hl:<jobId>:finished` for the two job kinds and `hl-yt-reauth:<accountId>:<tokenVersion>` for the reauth kind, which
  lets a channel that needs reconnecting a second time notify again.
- **Role permission lists are capped at the catalogue size.** `ROLE_PERMISSIONS_MAX = Object.values(Permission).length`
  (`modules/roles/constants/role-permissions.constants.ts`) bounds `permissions` in `create-role.dto.ts` and
  `set-permissions.dto.ts`. It was a fixed 100 against a 98-entry catalogue, so two more permissions would have made
  saving a role that holds everything (ADMIN, or any "all" custom role) fail with 400. Pinned by
  `role-permissions-max.spec.ts` (a role with every permission validates; one longer than the catalogue is refused).
- **`HIGHLIGHTS_USE` never opens the feature by itself.** It is in `USER_DEFAULT_PERMISSIONS` (every user). Since ADR-240
  an admin who unticks it keeps it removed, but live-service does not use that as the off switch.
  The switch is live-service's policy (`featureEnabled`, `killSwitch`, `plans[slug].enabled`, fail closed). ADMIN holds
  `HIGHLIGHTS_USE` and `ADMIN_HIGHLIGHTS_MANAGE` (admin role = every permission). The admin role matrix lists the two new
  permission codes.
- **Billing surfaces.** `HIGHLIGHT_STUDIO` (source minutes, renditions) is in `FIXED_PRICE_SURFACES`; `HIGHLIGHT_MODELS`
  (the user's picks) is token priced and must never be added there; neither is free-allowance eligible
  (`credit-highlight-surfaces.spec.ts`). **Deploy auth before live-service emits either surface.** An older auth refuses a
  fixed `HIGHLIGHT_STUDIO` reserve (`CREDIT_FIXED_PRICE_NOT_ALLOWED`). That spec also pins that a hold is reused by
  requestId only while `RESERVED`: live-service's no-double-charge rule depends on it.

## Admin ban, password set, registration origin, presence (ADR-200, 2026-10-31)

- **Ban** is columns on `users` (`banned_at`, `banned_until`, `ban_reason`, `banned_by_user_id`), not a
  status; `NULL` `banned_until` with `banned_at` set is lifetime. Always decide through
  `resolveBanState` (clock based, a timed ban lifts itself). `AccountBanGateService` is called by
  `TokenSessionManager.issue` and `rotate`; do not add a sign-in path that skips it. Ban and admin password
  set revoke sessions AND publish the ids (`SessionRevocationCacheService`), or other services keep
  accepting the token.
- `toAdminUser` (IP, country, presence, ban notes) is for admin endpoints only. Never put those fields in
  `toSafeUser`, `/auth/me`, a token or a public profile. The registration IP is personal data.
- Client address: `resolveRegistrationOrigin` (shared trusted-proxy rule). Country: offline `geoip-country`
  through `common/utilities/geoip.utility.ts`; importing it loads 8 MB, so it is not in the utilities barrel.
- Presence: `UserPresenceService.touch(userId, client)`, throttled 60 s per (user, app) pair, in
  `user_client_presence`; `users.last_seen_at` is the latest of all. `/users/me/heartbeat` is a routine route.
- Generated passwords exist only in the `POST /users/:id/password` reply; never log or store one.

## Admin sessions and the system-wide kill (ADR-204, 2026-10-31)

- `modules/sessions/` owns the admin view (`SessionAdminRepository` raw SQL, one row per refresh **family**),
  per-user end/clear (`SessionAdminService`) and the super-administrator-only system-wide actions
  (`SessionGlobalService` + `SessionGlobalGuardService`: own password -> one-time token in Redis, then token +
  typed phrase). Routes: `/users/:id/sessions...` and `/auth/session-security/...`.
- A session row's origin (`ip_address`, `country_code`, `user_agent`, `os`, `browser`, `device_kind`) is written
  at login and **copied** on rotate/sibling (`originOf`); never read it from the refresh request. Parse agents
  only with `common/utilities/user-agent.utility.ts` (no AGPL `ua-parser-js`).
- Every closer of a session must write the termination record: use `buildTerminationData(reason, at, actor)`;
  `revokeSessionFamily`, `revokeSessionsByUserId` and `revokeSessionsReturningIds` now require a
  `SessionTerminationReason`. A revoked row with a reason makes a refresh answer `SESSION_TERMINATED`.
- Anything that ends sessions must also publish the ids (`SessionRevocationCacheService.revoke`, or
  `revokeBatch` for large sets) or the old access token lives until expiry.
- "Clear logs" deletes inactive families inside one `DELETE` (never active ones). `session_admin_audit` holds
  counts only; never put a token, hash, password or address in it or in a log line.

## Credit fallback mode is a PREFERENCE (ADR-161 amendment, 2026-11-02)

- `User.creditFallbackMode` (enum `CreditFallbackMode`, `@claw/shared-types`): `ASK` (default for new accounts since 2026-12-12), `FALLBACK` (shown as Auto-free; every account that existed before keeps it) or `STOP`. Column, value and default are part of the Prisma 8 baseline. A later enum value used as a default goes in its own migration: a value added in a transaction cannot be used in it.
- Written through `PATCH /users/me/preferences` (`creditFallbackMode`, validated in `update-preferences.dto.ts`), returned on `/auth/me` and in `GET /internal/users/:id/entitlements` as the optional `UserEntitlements.creditFallbackMode`. Absent means `FALLBACK`, so an old caller keeps today's behaviour.
- Entitlements are read fresh per call; nothing caches the mode. chat-service reads it only after the first 402 of a turn.
- `STOP` ends the turn with the original credit refusal; `FALLBACK` answers from an included model with a notice; `ASK` does the same swap and tells the user. The payload also carries `paygWallet` (`grantAvailableMicroUsd` = grant bucket net of holds, `purchasedMicroUsd`; null for an admin, with metering off or unreadable) for chat-service's AUTO credit guard (`utilities/payg-wallet-figures.utility.ts`). See [ADR-161](../../docs/13-adr/adr-161-used-up-credit-falls-back-to-an-included-model.md).
- Honest gap: not run against a live database or API yet (QA record `2026-11-02-credit-fallback-user-setting`).

## Anti-abuse screening (incident 2026-11-27, ADR-222)

`modules/anti-abuse/` screens `POST /auth/register` and, after repeated failures, `POST /auth/login`. Full
reference: [service guide, "Anti-abuse screening"](../../docs/04-backend/service-guide-auth.md#anti-abuse-screening-incident-2026-11-27).

- **Register order:** bot check (proof of work always; Turnstile / reCAPTCHA v3 only when both of a provider's
  keys resolve) -> email domain (admin block, admin allow, bundled CC0 list, DNS) -> velocity -> trial decision.
  Codes: `BOT_CHECK_REQUIRED` 428, `BOT_CHECK_FAILED` 403, `DISPOSABLE_EMAIL` / `EMAIL_DOMAIN_UNDELIVERABLE` 400
  with `field: "email"`, `SIGNUP_TEMPORARILY_LIMITED` 429 + `Retry-After`. Every refusal writes a security event
  (email DOMAIN and an 8-char prefix of the PEPPERED fingerprint hash only).
- **One trial per device:** no device object, a fingerprint or device id that already has a trial on any account,
  or 3 trials from the registration /24 (IPv6 /48) in 24 h -> the redemption is written already over
  (`expiresAt = startedAt`; `assignTrialPlanOnce(..., grantTrial = false)`). The CHECK is `expires_at >= started_at`
  since migration `20261127120000_anti_abuse_user_devices`.
- **Fail open, deliberately:** a Redis error (pow single-use claim, velocity, login-failure windows), a DNS
  timeout (3 s for the whole check) and an unreachable captcha provider (once proof of work passed) all ALLOW.
  Proof of work is the floor that never fails open.
- **Keys:** the challenge HMAC key derives from `JWT_SECRET`; the device pepper from `ENCRYPTION_KEY` (so a
  `JWT_SECRET` rotation does not orphan device hashes). No new secret env var. The four captcha keys are optional
  env vars (`TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, `RECAPTCHA_SITE_KEY`, `RECAPTCHA_SECRET_KEY`); a non-empty
  `security.*` SystemSetting wins.
- **Settings API:** camelCase keys only under `security.`; an empty value clears a `security.*` key and is refused
  (400 `SYSTEM_SETTING_VALUE_REQUIRED`) for any other key; `security.*.secretKey` reads back as `''` +
  `configured`. Permissions unchanged (view `ADMIN_SYSTEM_VIEW`, save `ADMIN_CREDIT_MANAGE`).
- **Login failure windows are not the rate limiter's.** They count `INVALID_CREDENTIALS` only, per IP and per typed
  address, for any address (known or not), so "checks required" is not an enumeration oracle. Do not fold them
  into `AUTH_RATE_LIMIT_POLICIES`: an address-only limiter window is a lockout a stranger can trigger.
- **Admin page companions:** `GET /admin/security/sign-up/status` (is each captcha provider on, are its keys from a
  saved setting or the server env, built-in list size) and `GET /admin/security/sign-up/email-check?value=` (verdict
  - reason from `EmailDomainPolicyService.explain`, the same rules `evaluate` runs). ADMIN + `ADMIN_SYSTEM_VIEW`.
- **Local tests:** Windows Smart App Control blocks `@swc/core`, so the suite cannot start on the host; it runs in
  a Linux container from the dev image with `vite` added (vitest 5 has it as a peer and the image lacks it).

## Abuse auto-suspension and banned devices (ADR-233, 2026-11-28)

`modules/abuse-defense/` reacts to an AUTHENTICATED account that hammers, probes or scans. Full reference:
[service guide, "Abuse defence"](../../docs/04-backend/service-guide-auth.md#abuse-defence-adr-233) (flow, settings,
admin route, and the token and session audit table).

- **A victim is never punished.** Only a signal from the actor's OWN valid access token counts. The
  `GlobalExceptionFilter` reports a 429 or a plain `ForbiddenException` only when `request.user` is set, so a failed
  sign-in, a bad token or a flood on a public route can never be charged to the account it targets. `TOKEN_REUSE` (a
  replayed refresh token) and `BANNED_DEVICE_SIGNIN` are UNCOUNTED: stored and flagged for an administrator, never
  suspending. Do not make either count. Do not add a signal that an attacker can cause against someone else.
- **The suspension IS the ban.** `AbuseSuspensionRepository.apply` writes `users.banned_*` (`ban_reason =
'AUTO_ABUSE:<code>'`, `banned_by_user_id = NULL`) and the `abuse_suspensions` audit row in ONE transaction, and only
  while the account has no live ban (`updateMany` with that condition): an admin ban set after the check is never
  downgraded, and `apply` returns null (`ALREADY_BLOCKED`). The ladder
  is 1 h, 24 h, 7 d (settings, never permanent), skips administrators and the super administrator, closes every session
  and publishes the ids. Lifting is the existing `POST /users/:id/unban`; do not add a second lift control.
- **`AbuseSignalService.record` never throws.** It runs inside the exception filter and the sign-in paths. Redis down
  means nothing is counted and nobody is suspended.
- **Settings are `security.abuse.*` rows** (kill switch `autoSuspendEnabled`, window, three thresholds, three durations,
  escalation window, `signalRetentionDays`). Defaults live in `abuse-defense.constants.ts`; the `abuse-defense` seeder
  (v2) writes the same rows; a spec keeps them equal. Change a default in both, never one, and bump the seeder version
  when a row is added. No new env var. The admin screen is `/admin/security/abuse`; its form copies these bounds and a
  frontend test fails if they drift, because an out-of-range value reads as the default without any error.
- **Retention:** `AbuseSignalRetentionService` (`@Interval`, 6 h) deletes `abuse_signals` rows older than
  `signalRetentionDays` (default 90, `0` = keep for ever) under the Redis lock `auth:abuse:retention-lock`: 1,000 ids
  per batch, at most 50 batches a run, by the indexed `created_at`. Redis down skips the run; it never runs unlocked.
  `signalRetentionDays()` is deliberately not part of `resolve()`, which runs on every signal. It never touches
  `abuse_suspensions`.
- **Banned devices.** A LIFETIME admin ban marks the account's peppered device hashes (`banned_device_marks`, no foreign
  key on purpose). A new sign-up on a marked device is `403 SIGNUP_UNAVAILABLE` (after the bot check); other existing
  accounts are flagged, never banned. Unban lifts the marks.
- **Attack blocks never stop an administrator** (owner rule). The device check of `LoginScreeningService` runs after the
  password, where the account is known; never move it before. Use `isAdministrator`, never a role test of your own. A
  missing `device` is checked by account and address, not skipped. `attack-unblock` must undo all `attack-block` does.
- **DI trap:** a constructor parameter typed `Pick<...>` or an interface is emitted as `Object` and Nest cannot resolve
  it (the dev container crash-looped on `GlobalExceptionFilter`, 2026-11-28). Name the token with `@Inject(Class)`.
  `app/__tests__/app-module-wiring.spec.ts` compiles the real module graph; keep it green.
- **Every closer of a session publishes the ids** (`SessionRevocationCacheService.revoke`). Password reset,
  deactivation, temporary password and rename did not, until now; `UsersRepository.revokeSessionsByUserId` and
  `AuthRepository.deleteSessionsByUserId` are gone so the mistake cannot be repeated. Changing your own password closes
  every OTHER login.
- The `POST /internal/abuse/signals` route is for other services. Since 2026-11-28, live, plugin, research and
  workspace report `SSRF_REFUSED` when a URL the user typed points at an internal address (ADR-233 amendment "signal
  reporters": what each one reports and why chat-pasted links are not counted yet). Their own 429s and 403s are not wired.

## Audio input in the credit path (2026-11-29)

`reserve` takes `audioPromptTokens` and `finalize` takes `usage.audioPromptTokens` (default 0). The hold
prices that slice at the dearer of the audio and input rates, because settlement is capped at the hold; the
settle prices it at `audioInputPerMillionMicroUsd` (else the input rate). `rawInputTokens` on the ledger row
still counts audio, so reports keep every token. Live: `scripts/qa/live-audio-input-rate.mjs`.

## Cached audio in the credit path (2026-11-30)

`finalize` takes `usage.cachedAudioPromptTokens` (default 0): audio served from the prompt cache, part of BOTH
`cachedPromptTokens` and `audioPromptTokens`. `toRawTokenBreakdown` takes it out of both, so it is billed once, at
`cachedAudioInputPerMillionMicroUsd` (else the cached rate, else the input rate). `rawCachedTokens` on the ledger row
still counts it. The rate client defaults a missing rate to null. A caller that does not send the count is billed as
before. Tests: `credit-cache-write.spec.ts` ("cached audio"), `model-rate.client.spec.ts`.

## Feature access and the Thread allowance (ADR-242, 2026-11-30)

[Service guide](../../docs/04-backend/service-guide-auth.md#feature-access-and-the-thread-allowance-adr-242).

- **One rule:** `resolveFeatureAccess` (`@claw/shared-types`). Never write a second predicate, and never read
  `featureAccess` alone: it is only the plan's side. It gates new work, never reading or managing old content.
- **Only `maxThreadGenerationsPerMonth` and `maxThreadGenerationsLifetime` limit a Thread** (`ThreadAllowanceService`).
  Never reserve, count or check `RESEARCH_MODE`, `JUDGE_MODE` or `CRITIC_REVIEW` for a Thread, and never create a
  `THREAD_GENERATION` feature rule.
- **The lifetime cap counts rows with window `LIFETIME` and a plan id** (`toThreadAllowanceCaps`). Counting every
  row would take a lifetime Thread from a user who made Threads on a paid month.
- **`ADD VALUE` to `PlanFeatureKey` needs its own migration**, and the plan-catalog spec lists every key.
- **Deep research plan columns (2026-12-17):** `deepResearchJobsPerMonth` (`null` no cap, `0` none, DEFAULT 0) and
  `deepResearchJobSize`. The catalogue output (`toCatalogEntry`) leaves both out until the system setting
  `deep_research.public` is on, so no plan card names an unlaunched feature; entitlements and the admin view always carry
  them. The migration only fills rows still on the default. `PlanFeatureKey.DEEP_RESEARCH` has its own migration.
- **A new refusal field needs the filter:** `GlobalExceptionFilter` copies only reviewed fields
  (`pickFeatureRefusalFields`).
- **Administrator authority is the role, not the enum:** use `assertSuperAdminForAdminTarget`, never
  `user.role === ADMIN`, before cutting off or re-keying an account.
- Run `prisma format` on nothing: it realigns the whole schema file. Edit the lines by hand.

## Long-prompt price tier in the credit path (2026-11-30)

`modelCostResponseSchema` and `ModelRateClient.toSnapshot` carry the four `longContext*` fields (default null). Do not
drop them: the shared calculator holds at the tier from 80% of the threshold and settles at it above, and a missing
field silently bills a long prompt at the short-prompt price. Pinned by `credit-long-context.spec.ts`.

## Own password change (2026-12-03)

`UsersService.changePassword` refuses a new password that verifies against the stored hash (`SAME_PASSWORD_ERROR`, 400),
for forced and ordinary changes alike: a forced change must not "rotate" to the password the administrator knows.

## Forced password change (ADR-265, 2026-12-03)

- `mustChangePassword` is refused server-side by every service (403 `PASSWORD_CHANGE_REQUIRED`). The signer puts the
  claim in the access token; `SessionRevocationGuard` enforces it.
- `@AllowDuringPasswordChange()` is on logout, `GET /auth/me` and `PATCH /users/me/password` only. A root test fails
  a fourth.
- Whatever SETS the flag must also call `SessionRevocationCacheService.requirePasswordChange`; whatever clears it on
  the user's own change calls `passwordChangeCompleted` (the token already held works at once).
  `PasswordChangeMarkerService` rewrites the per-user markers every 60 s for credentials that carry no claim.
- The refusal is not a `ForbiddenException`: it must never feed the abuse classifier.

## Revocation never waits on Redis (ADR-269, 2026-12-03)

- Close sessions in the database first, then publish. `SessionRevocationCacheService` bounds every write (2 s): the
  client queues commands for as long as Redis is down, so an unbounded await hangs the request.
- `POST internal/users/blocked` tells agent-service and research-service (public Deep research links, ADR-355) which
  accounts are banned, not `ACTIVE` or gone. A new way to block an account must show up in `findBlockedIds`.
- Publish `user.deleted` with `publishConfirmed`, never `publish`.

## Unbilled thinking records (ADR-267, narrowed by ADR-357)

`POST internal/quota/unbilled-thinking` writes `unbilled_thinking_records`: provider cost nobody is billed for (since
2026-12-31 only calls that gave no answer, and the research gate; users pay for the thinking of an answer). Never
read that table from quota, credit, billing or statistics code; `unbilled-thinking.endpoint.spec.ts` fails if a second
file touches it.

## Account deletion (ADR-293, 2026-12-12)

[Guide](../../docs/04-backend/service-guide-auth.md#account-deletion-adr-293). `DELETE /users/me` is one transaction:
close the sessions, delete the user (the database cascades the rest), **erase what no foreign key reaches**
(`UserErasureRepository`), write the outbox event.

- **Wiped:** token ledger, feature usage, entitlement inbox, free-allowance counters, plan-retirement rows.
- **Kept without the person** (id -> one random `deleted:<uuid>` per account): credit wallet and the append-only credit
  ledger (both user and actor id), `weighted_usage_records`, `unbilled_thinking_records`, `session_admin_audit` (actor and
  target), `banned_device_marks` (a ban must survive deleting the account). Administrator-authorship columns on other
  people's rows (`banned_by_user_id`, `terminated_by_user_id`, `assigned_by_user_id`, `approved_by_user_id` and the
  like) are nulled; the ops access tokens the account minted are revoked.
- **A new table with a user id and no foreign key goes in `UserErasureRepository`** in the same change (wipe it, or keep
  it with the placeholder and say why in ADR-293). A new Redis key for a user goes in `user-redis-keys.utility.ts`.
- **The event goes out three times** (`USER_DELETION_DELIVERY_DELAYS_MS`: now, +1 h, +24 h, same `eventId`, `round` 0/1/2)
  from the outbox row (`round` column). The row keeps the user id until the last delivery. Never publish it unconfirmed,
  never skip a round, never make a consumer skip a repeated `eventId`. Before each delivery the publisher clears the
  user's quota keys in Redis, best effort (3 s bound, never blocks).
- Tests: `user-erasure.repository.spec.ts`, `user-deletion-outbox.{repository,publisher}.spec.ts`,
  `user-redis-purge.service.spec.ts`, `user-redis-keys.utility.spec.ts`.

## A model is picked from the chat dropdown, never typed (rules/71)

A setting here that names a model is chosen in the UI with the chat dropdown (`ModelPicker`), never a text box or a
list built by the screen, and the route that saves it checks the model against the connector catalogue, not only its
shape. Steps: [`skills/pick-a-model-with-the-chat-dropdown.md`](../../skills/pick-a-model-with-the-chat-dropdown.md).

## Admin-tunable settings live here (rule 76, ADR-295, 2026-12-12)

[Guide](../../docs/04-backend/service-guide-auth.md#admin-tunable-settings-rule-76-adr-295). auth-service is the first service on
`@claw/shared-settings`: `modules/tunable-settings/` owns the `auth.*` keys.

- **A number an admin may retune is a key in `settings/auth.settings.ts`, not a constant.** Read it with
  `reader.get(authSettingsRegistry.settings.<name>)` from the injected `CachedSettingsReader` (import `TunableSettingsModule`).
  Today: `refreshReuseGraceMs`, `sessionOnlyRefreshTtlSeconds`, `pushMaxSubscriptionsPerUser`, `githubReadTimeoutMs`, `freeTurnCeilingMicroUsd`, `threadFreeRefundsPerDay`, `networkTrialLimit`, `networkTrialWindowMs`, `loginBotCheckFailureThreshold`, `loginFailureWindowSeconds`, `captchaVerifyTimeoutMs`, `paymentEntitlementTimeoutMs`, `emailChangeMaxRequestsPerDay`, `securityActivityTtlSeconds`, `securityActivityMaxEntries`, `creditHoldTtlSeconds`, `concurrencySlotTtlSeconds`. Their old constants are gone;
  the definition's `default` is the old value, pinned by `auth.settings.spec.ts`.
- **Routes are `/api/v1/admin/tunable-settings`** (not `admin/settings`, which is the older `SystemSetting` store): `GET` list and
  `GET :key/history` need `ADMIN_SYSTEM_VIEW`; `PUT :key` and `DELETE :key` need the new `ADMIN_SETTINGS_MANAGE` (ADMIN only), a written
  reason and `expectedVersion`. Out of bounds is a 400, never clamped; a stale version is a 409 with `currentVersion`.
- **The boot seeder is `INSERT ... ON CONFLICT DO NOTHING`** (`TunableSettingsSeederService`). Never turn it into an upsert: a deploy would
  overwrite what an admin set. It soft-fails; the reader then serves the registry defaults.
- **Every change writes a history row (`tunable_setting_history`, append-only) and the audit line `settings.changed`**, ids and keys,
  never the value of a secret-like key. A secret is never a setting.
- **`confidential: true` (ADR-343)** hides a value and its history from a viewer who may not change it and keeps it out of the audit
  line. Today only `auth.deepResearchGrossMarginBps`; never write its value in a migration, seed, script, log or test fixture name.
  A new route that returns stored values must call `redactHistory` or `toSettingView`.
- A change is live on the replica that took it at once and on the others within the cache TTL (60 s, plus or minus 20 %).
- **The registry is observable** (ADR-295 addendum): `TunableSettingsMetricsExporter` adds `claw_auth_settings_*` series to the auth scrape
  (invalid, load failures, staleness, changes by `key` and `danger`, loaded version fingerprint) and `infra/prometheus/rules/settings.rules.yml`
  alerts on them. Never put a setting value in a label or log. A new section on the scrape goes through `AuthMetricsService.registerSection`.
- **A version never goes backwards.** A reset deletes the row; the next write or boot seed re-creates it at
  `MAX(version in tunable_setting_history) + 1`, so a page that read an older version cannot match the new row.
- Rollback: `DELETE` the key (back to its default); an older image ignores the two tables.

## The free-turn ceiling is one auth-owned setting (ADR-296, 2026-12-12)

[Guide](../../docs/04-backend/service-guide-auth.md#admin-tunable-settings-rule-76-adr-295).

- **`auth.freeTurnCeilingMicroUsd`** (150,000, 10,000 to 1,000,000, dangerous, **fail closed**) replaces
  `FREE_ALLOWANCE_FALLBACK_REQUEST_CEILING_MICRO_USD`. `computeFreeRequestCeilingMicroUsd` takes it as a parameter; keep
  `min(setting, planCeiling / limit)`. `CreditFreeAllowanceService.resolvePolicy` reads it once per resolution and converts with
  `BigInt(value)`; never put it back in a constants file.
- **The same number goes to chat-service** as `paygWallet.turnCeilingMicroUsd` (`toPaygWalletFigures(wallet, ceiling)`, a positive safe
  integer, absent with a null wallet). The type is declared here and in `@claw/shared-entitlements` (auth does not depend on it);
  `payg-wallet-figures.utility.spec.ts` reads that file and fails if the fields drift. An unreadable ceiling makes the wallet
  `NO_PAYG_WALLET`: no guess.
- **A hold already taken is never repriced.** Settle and release use the amounts on the row; no code on those paths reads the setting.
- **`auth.threadFreeRefundsPerDay`** (5, 0 to 20, caution) replaces `THREAD_FREE_REFUNDS_PER_DAY`, read at close time; the window
  (`THREAD_FREE_REFUND_WINDOW_MS`) stays a constant.
- Specs that build these services need a LOADED reader (`createLoadedSettingsReader`): a fail-closed key throws before the first load.
- Deploy auth before chat-service, and do not edit the ceiling until chat is on the new build.

## Deep research allowance (ADR-307)

`modules/deep-research-allowance/` is the one place that decides who may start a Deep research job and what pays for it (routes
`internal/deep-research/admit|settle|allowance/:userId`, `ServiceTokenGuard`). Easy to break:

1. **The dollar is charged at start, never held.** `PaygSurface.DEEP_RESEARCH` reserves and finalizes in one call; a job lasts up to
   24 hours and the sweeper reclaims any open hold after 15 minutes. A job that delivers nothing is refunded through
   `CreditJobRefundService`. Do not turn it into a long hold without changing the sweeper for this surface.
2. **`deep_research_admissions` is the memory.** One row per `(userId, requestId)`; only INCLUDED, PAID and EXEMPT are holds. A replay
   of an ACTIVE or CONSUMED id answers the stored outcome and never holds again; a RELEASED id is a new attempt (`attempt` + 1, new
   `<id>#n` usage record, new `dr:<row>:<n>` credit id). RELEASE of a stale PENDING claim gives back what it took; unknown = nothing held. NEEDS_CONSENT stores the quote only; REFUSED stores nothing.
3. **A job is paid by exactly one of count, credit or nothing.** An included job never calls the wallet; a paid job never takes a slot.
4. **A trial gets Free's number and Free's guards.** The price and the account age are registry settings
   (`auth.deepResearchOveragePriceMicroUsd`, `auth.deepResearchFreeMinAccountAgeHours`).
5. **`deep_research.public` hides the Usage row and the catalogue price** until launch (same switch as the plan columns,
   `SystemSettingService.isEnabled(DEEP_RESEARCH_PUBLIC_SETTING_KEY, false)`); admit, settle and allowance never read it.
6. **Claims are fenced.** `markActive`, `markQuoted` and `dropClaim` match `(attempt, claimedAt)` and PENDING; a loser undoes its own slot or dollar and
   answers 409. A stale PENDING claim is abandoned, then undone by derived keys for BOTH slot and dollar, then decided as a new attempt.
   The stale time, wait and poll are settings (`auth.deepResearchClaim*`). Settle answers `refundPending` when the refund cannot move yet.
7. **A RELEASE of an unknown request leaves a tombstone** (`tombstone` column): a late admit with that key answers 409
   `DEEP_RESEARCH_REQUEST_RELEASED`; a CONSUME of an unknown key is 404 `DEEP_RESEARCH_REQUEST_UNKNOWN` (code in the body).
8. **A plan may carry its own price** (`Plan.deepResearchOveragePriceMicroUsd`, null = `auth.deepResearchOveragePriceMicroUsd`); the
   catalogue publishes the effective price only while `deep_research.public` is on and never the raw override. A trial gets Free's price.
9. **`DeepResearchCreditService.refund` re-asks once on a unique violation** (parallel RELEASEs of one paid job); one refund row only.
   `__tests__/deep-research-money-matrix.spec.ts` runs every plan against every situation on a real Postgres and Redis
   (`DEEP_RESEARCH_MATRIX=1` with docker, or `DEEP_RESEARCH_MATRIX_PG_URL` plus `DEEP_RESEARCH_MATRIX_REDIS_URL`; skipped otherwise). It has its own env names on purpose: sharing `DEEP_RESEARCH_PG_URL` with `deep-research-allowance.postgres.spec.ts` ran two specs on one database at once and failed both.

## Deep research price-policy storage (2026-12-30)

[Guide](../../docs/04-backend/service-guide-auth.md#update-2026-12-30---storage-for-a-versioned-deep-research-price-policy).
Admit, settle and money read and write `WALLET`, its frozen terms and its line rows for a caller that names a newer rule (none does yet). Pauses
and the expiry month of plan credit have no writer yet.

- **This image runs price rule 1 only** (`DEEP_RESEARCH_IMPLEMENTED_PRICE_POLICIES`). Ask `DeepResearchPricePolicyService` before any new code
  keeps money for a row, and before the row's state changes. Never check the rule on a RELEASE. A `WALLET` row never takes a slot.
- A NULL `pricePolicyVersion` means the existing rules. Never treat it as a version.
- A new rule number is also raised in `LABEL claw.deep-research.price-rules` of the Dockerfile, in the same change
  ([price floor](../../docs/PRODUCTION_DEPLOYMENT.md#25b-the-price-floor-images-that-may-never-run-again)).
- `deep_research_admission_lines.used_cost_micro_usd` is internal: it never goes into a customer answer.
- `plan-deep-research-access` fills the start switch only, and only where NULL. Never make it overwrite.
- Report days per plan are settings (`deep-research-retention.settings.ts`), never seeder constants. A number on the plan
  wins; 0 means never deleted.
- **A wallet job is priced only from facts** (`cause`, `lines`) by `DeepResearchWalletService`. The owner's cancel keeps exactly what was
  used and is never given back later; facts that do not add up settle nothing and leave the job owed. Never read a setting at the
  end of a job: the terms are frozen on its row. [Guide](../../docs/04-backend/service-guide-auth.md#update-2026-12-30---a-wallet-job-from-start-to-refund-dark).
- An image from before `WALLET` cannot read such a row: [runbook](../../docs/11-runbooks/runbook-deep-research-storage-rollback.md).

## Admin audience for a notification (search providers, 2026-12-17)

- `user.notification_requested` may carry `audience: 'ADMINS'` (and an empty `userId`): `NotificationsService.receive` then delivers it to every active admin (`findActiveAdminIds`), each with the same dedupe key, so one outage tells each admin once. A request with neither a `userId` nor an audience is dropped. First use: `SEARCH_PROVIDER_OUT_OF_CREDIT`, sent by research-service when a vendor says it is out of credit (fixed copy, no params, 13 email copies, link `/research/providers`).

## Deep research budget purchase (ADR-311, 2026-12-18)

1. **The money cap is a plan column** (`deepResearchMaxCostMicroUsdPerJob`, CHECK 100000..50000000, migration `20261218100000`). It is internal (2026-12-30): never put it in the entitlements projection, the plan catalogue or a budget term. Admit returns it as `maxCostMicroUsd` and research-service uses it as the job's cap; the research bounds row is the fallback only.
2. **A budget is an admit with `budgetMicroUsd`.** Range-checked first (`BUDGET_OUT_OF_RANGE`), never takes an included slot, charged at start through the same reserve+finalize call, stored with the margin in force on `deep_research_admissions`. Settle CONSUME carries `spentMicroUsd`; `refundUnused` (own unique-violation retry, not `refund`) gives back `budget - keep` once through `CreditJobRefundService`, whose `keepMicroUsd` takes the kept part from the grant bucket first. RELEASE refunds all. The keep is stored when the job ends (`keep_micro_usd`) and all charges (budget and top-ups) go back in one batch under `settleBatchKeyFor`; a single charge keeps the `job-refund:<reservationId>` key, because an older image writes it too.
3. **Three settings:** `auth.deepResearchBudgetMinMicroUsd`, `...MaxMicroUsd`, `...MarginBps` (default 1060). They are the only places these numbers live; `auth.settings.spec.ts` counts them.
4. **Never compute the cap or the keep outside `deep-research-decision.utility.ts`** (`budgetSpendCap`, `budgetKeep`): one formula for the hold, the cap and the refund.
5. **The second price policy is built but nothing calls it.** `deep-research-price-policy.utility.ts` owns its cap, charge and
   per-line rule; `deep-research-start-policy.utility.ts` asks who may start, how it is paid and which money limit stops it. Never
   mix the two policies on one job, never read the monthly included count to decide who may start under the second one, and
   settle nothing when `priceDeepResearchJob` answers null. Rules: [service guide](../../docs/04-backend/service-guide-auth.md#deep-research-second-price-policy-2026-12-30-not-in-use).

## Email footer carries the copyright (ADR-316)

`renderAuthEmail` prints the fixed `COPYRIGHT_NOTICE` and `https://claw-ai.co` from `@claw/shared-constants`, then
the translated `chrome.rightsReserved`. The address never comes from `PUBLIC_SITE_URL`.

## Late settle, media margin and the media quote (2026-12-24)

- **One margin, one place.** `auth.mediaMarginBps` (default 2000, 0..10000, Live, Dangerous) is read in `CreditReservationManager.mediaMarginBps()` and nowhere else. `utilities/media-margin.utility.ts` holds the math: `isMediaCall` (surface IMAGE or VIDEO, or counted pictures or video seconds; music is one picture on the speech surface), `ratesWithMediaMargin` (the hold), `chargeWithMediaMargin` (the charge, ceil, never above the hold). Never applied to chat tokens, voice characters, transcription or tool calls. No other service multiplies a margin.
- **What is stored.** `weighted_usage_records.actual_cost_micro_usd` = VENDOR cost; `media_margin_bps` and `charged_micro_usd` = the margin in force and the amount taken (media calls only; NULL otherwise). Migration `20261224130000_media_margin_columns` (additive).
- **Late settle.** A finalize that finds its hold RELEASED by the sweeper (reason TIMEOUT only) books through `CreditLateSettleService.book` (table `credit_late_settles`, migration `20261224120000_credit_late_settles`; unique per reservation; ledger key `late-settle:<reservationId>`). Capped at the hold and the wallet; the rest stays in state SHORT. `CreditSweeperService` calls `retryUnfinished` on every sweep. Admin read: `GET admin/credit/late-settles` (ADMIN_CREDIT_MANAGE).
- **Quote.** `POST internal/credit/media-quote` (service token; `CreditMediaQuoteService`) prices counted units (pictures, video seconds, speech characters) of up to 64 items with the margin and answers `UNPRICED` for a model or size with no usable row. image-service, chat and the video card call it through `PaygMeter.quoteMedia`; none of them holds a margin setting.
- **Cost 0 fix.** The plain quota path (`QuotaInternalController`) prices the settled usage through `SettledUsagePricingService`, so `cost` is the real vendor cost or unknown (null), never 0 for a priced model.
- **One transaction, token-price check, code runs (2026-12-24).** `markFinalized` (RESERVED to FINALIZED) and `markReleased` run as the `gate` of `CreditWalletRepository.applyMovements`: state change and wallet move commit together or not at all; a gate that matches no row writes nothing and `applySettlement`/`applyRelease` return null (replay or lost race). `usesTokensWithoutTokenPrice` refuses a chat call on a per-unit-only card at the hold and charges the hold at finalize. `codeRuns` (0 to 1000) settle at `codeRunPerUnitMicroUsd` from the routing row, no margin, capped at the hold; a null rate with runs charges the hold and logs, 0 is a known zero. Tests ran in Linux (check.mjs): `credit-wallet.repository.spec.ts`, `credit-reservation.manager.spec.ts`, `credit-unit-metering.spec.ts` (code runs).
- **Tests (specs):** `credit-media-margin.spec.ts`, `media-margin.utility.spec.ts`, `credit-media-quote.service.spec.ts`, `credit-media-quote.dto.spec.ts`, `credit-late-settle.service.spec.ts`.

## Price change email

`modules/price-change-notice`: off by default, never charges. Only bought terms that will renew; the claim row is
written before the send. See the section in `docs/04-backend/service-guide-auth.md`.

`BuyerPriceService` (`modules/plans`) answers checkout: a subscriber with a running bought term pays their old price
until a `SENT` notice names the new one. Never answer a checkout price from `findActivePrice` for a buyer.

The price change status answer also carries `lastRun` (kept in Redis; losing it loses nothing). Calls to
payment-service carry `/api/v1` in the path constant, never in `PAYMENT_SERVICE_URL`.

## Search holds (surface `RESEARCH`)

`reserveFixedPrice` holds a `RESEARCH` unit only past the monthly money limit (bought credit only); see
`researchWithoutHold` and the service guide. Keep `CreditPlanCeilingService.isReached` the one predicate.

- `HIGHLIGHT_SOURCE_FETCH_LIMITED` (ADMINS audience, from live-service) is emailed like any other notification kind.

## Deep research quote and options (2026-12-30, dark)

`POST internal/deep-research/quote` reads only. An option is sold only when it is in `DEEP_RESEARCH_IMPLEMENTED_OPTIONS` (empty)
and its price setting is above 0; add one only with the search step that books on its price line.

## Deep research top-up (2026-12-30, dark)

`POST internal/deep-research/extend` ([guide](../../docs/04-backend/service-guide-auth.md#topping-up-a-running-job-2026-12-30-dark)). Easy to break:

- Only the call that inserted the PENDING row may charge. Never charge on a takeover: `charge` is not safe for two callers with one id.
- Lock order is the user's day, then the admission row. APPLIED only under the admission lock while it is ACTIVE.
- Never raise `budgetMicroUsd` on the row. Anything not decided is a 5xx, never a 4xx or `applied: false`.
