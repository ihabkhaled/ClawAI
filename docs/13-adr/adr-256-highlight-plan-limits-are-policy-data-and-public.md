# ADR-256: Highlight plan limits are policy data, raised by a new policy version, and readable by visitors

- Status: Accepted (2026-12-02)
- Amends: [ADR-237](adr-237-highlight-studio.md) point 6 (plan limits) and the seeded policy table

## Context

The owner set new Highlight Studio numbers on 2026-12-02 (the old ones were 1, 2, 4, 15, 40 and 40 jobs a month,
and 15, 30, 60 minutes for Free, Starter and Plus). Two things had to be true at once:

1. **The numbers are admin-editable policy data.** A policy version is immutable (a change and a rollback each write a
   new row), so production data cannot be changed by editing a row, and the numbers cannot move to code or `.env`.
2. **Every page must show the live numbers.** The marketing page, the pricing page and the in-app Highlight pages
   used to state limits in copy. A page that states a number which the policy no longer holds is a wrong promise
   (rule 38, rule 66). Visitors are not signed in, and `GET /highlights/config` needs a user.

## Decision

### 1. The numbers

Jobs a month: Free 10, Starter 20, Plus 40, Pro 80, Team 150, Scale 300, trial 10 (the trial row takes Free's two
numbers and keeps its paid clip count and price). Longest video: Free 30 min, Starter 60, Plus 75, trial 30; Pro 120,
Team 240 and Scale 240 are kept (nobody gets less than before). `admin`, `unlimited` and every other key are not
touched. No ceiling moved: 300 is far under `HIGHLIGHT_JOBS_PER_MONTH_CEILING` (100,000) and 14,400 s is under
`HIGHLIGHT_SOURCE_SECONDS_CEILING` (21,600), so the strict schema accepts the new version unchanged.

### 2. A migration publishes a new active version

`apps/claw-live-service/deprecated-prisma7-migrations/20261202110000_highlight_plan_limits` does what an admin save does, in SQL: the same advisory lock
(`hashtextextended('highlight:policy', 0)`), the active row locked `FOR UPDATE`, version `max + 1`, the old holder's
`active_key` cleared before the insert so the unique key never has two owners, `created_by` NULL, the note
"plan limits 2026-12-02 ...". The new config is the old one with `plans[slug].jobsPerMonth` and
`plans[slug].maxSourceSeconds` changed for the listed slugs and nothing else.

Safety rules, each proven on real Postgres (`highlight-plan-limits-migration.pg.spec.ts`) and checked against the
seeder without a database (`highlight-plan-limits-migration.spec.ts`):

- **Raise only.** A number that already holds the target or more (an administrator's own choice, made before the
  owner's table) stays; a `null` `jobsPerMonth` (no limit) stays null; a missing or non-number field is not ours. This
  is how "nobody gets less than today" is kept even on an install an admin edited. Doubt for the owner: it also means
  an admin who lowered a number on purpose is not lowered further, and one who set 50 Free jobs keeps 50.
- **No new plan row.** A slug without a row is skipped, never added.
- **Idempotent.** It publishes nothing when no field would change: a second run, an install the seeder already served,
  or an empty table (left to the seeder, which writes the same numbers) all leave the table alone.
- **Reversible.** Older versions stay valid, so `POST /highlights/admin/policy/rollback` still works.

The seeder writes the same numbers on a fresh install; a spec compares the SQL's table with the seeder's.

### 3. A public read route

`GET /api/v1/highlights/plans` (`@Public()`, throttled 120 a minute per address, cached in memory 30 s per replica,
derived from the ACTIVE policy) answers `{ policyVersion, plans[] }` with each plan's `slug`, `enabled`,
`jobsPerMonth` (null is unlimited), `jobsPerDay`, `maxSourceSeconds`, `maxClips`, `maxOutputHeight` and
`concurrentJobs`, in the order free, starter, plus, pro, team, scale, then any other enabled plan by name. Shared types
`HighlightPlanLimitsView` and `HighlightPlanLimitsResponse`.

- Fields are copied by name: a price, a stored-bytes cap, a model chain or a later policy key cannot leak by being
  added to the row.
- A disabled plan, `admin` and `unlimited` are left out.
- It is **not behind the feature switch**: a visitor reads the limits while creating is off. It is the only
  `/highlights` route besides the signed-token media route that needs no sign-in (`route-gates.spec.ts` gate `PUBLIC`).
- It **says nothing when the policy is unreadable**: 503 `HIGHLIGHT_POLICY_UNAVAILABLE`, no numbers. A failure is not
  cached and no old answer is served. A client that cannot reach the route shows no number, never an invented one.
- A policy change appears within 30 s per replica (the policy service has its own few-second cache under it).

### 4. nginx

An exact-match `location = /api/v1/highlights/plans` before the `/api/v1/highlights/` prefix, in `locations.conf` and
the distributed template: GET and HEAD only, `Cache-Control: public, max-age=30` on successful answers only (no
`always`, so a 503 is never cached), the upstream cache and security headers hidden and every security header
restated. The media-token location (fixed log path, `no-store`), the job stream and the OAuth callback are untouched.
`tools/__tests__/live-nginx-routing.test.mjs` pins the new location, and `nginx -t` passes on both configs.

## Rejected

- **Editing the active row or the seeder only.** Production would keep the old numbers, and an immutable version is
  the audit record.
- **A migration that sets exact numbers.** It would lower a number an admin raised.
- **A new `.env` or constants file for the numbers.** They are product settings (policy data, admin screen).
- **Reusing `GET /highlights/config` for visitors.** It needs a signed-in user and returns the caller's plan, usage and
  categories, none of which a visitor has.
- **Serving the last good answer when the policy cannot be read.** A page would show numbers nobody can vouch for.

## Consequences

- Deploy live-service (it runs `prisma migrate deploy`, then the new version is active); the frontend pages that read
  the route can ship in either order because they show no number when the route is missing. nginx: the edge config is
  bind-mounted single files, so restart nginx after the edit.
- A new key in a plan row never reaches visitors until it is added to `toHighlightPlanLimits` and the contract.
- Marketing copy keeps no plan figure of its own: it reads this route (P2).
