---
name: convert-a-constant-to-a-setting
summary: Turn a hard-coded business or operational number into a registry setting with a seeded default, bounds, an audited admin edit and tests, in eight steps.
task_keywords:
  [
    tunable,
    constant,
    magic number,
    limit,
    cap,
    threshold,
    timeout,
    retry count,
    retention,
    registry setting,
    shared-settings,
    tunables:check,
    make it a setting,
    admin setting,
  ]
applies_to:
  [
    backend,
    apps/claw-<service>-service,
    packages/shared-settings,
    packages/shared-settings-nest,
    apps/claw-frontend,
  ]
required_rules:
  [
    76-business-and-operational-numbers-are-registry-settings,
    15-configuration-and-environment,
    28-billing-integrity-and-api-contracts,
  ]
required_context: [ai-context-pack]
affected_workspaces:
  [apps/claw-<service>-service, packages/shared-settings, packages/shared-settings-nest]
required_tests:
  [default equals the old value, out-of-range refused and reported, a change takes effect]
required_docs: [docs/06-data/environment-variables.md]
validation_lane: the hooks (git commit, then git push) gate this change for its type — rules/23 gate matrix; npm run tunables:check
---

# Skill: Convert a Constant to a Setting

A limit, cap, threshold, timeout, retry count, retention period or rate that sits in a `.constants.ts` file is changed by a
release. [Rule 76](../rules/76-business-and-operational-numbers-are-registry-settings.md) makes it a registry setting an
admin can change inside safe bounds, audited, with no release. This skill is the conversion, one key at a time.

**Built status.** `@claw/shared-settings` (`packages/shared-settings`) and `npm run tunables:check` are added in this
change. The CI step that runs the ratchet is **not** switched on (it needs the owner's explicit approval). Constants that
exist today are frozen in `tools/tunables/baseline/<workspace>.json`; converting one removes its entry.

## When to use

- You are about to add a number an operator might want to change, or the ratchet (`npm run tunables:check`) rejected a
  new constant or a retuned baselined value with "make it a setting".
- An owner or admin asks to change a limit, a ceiling, a retention period or a timeout without a release.

## When NOT to use

- A secret, a URL, a port, a connection string or another bootstrap value: [`add-config-value`](add-config-value.md).
- A plan price: it keeps its own versioned, audited path ([rules/28](../rules/28-billing-integrity-and-api-contracts.md)).
- An invariant (wire format, a database column size, a provider's documented limit, a security bound, a unit table, math):
  keep the constant and write `// invariant(<category>): <why>` on it. Step 1 decides this.

## Read first

- [`../rules/76-business-and-operational-numbers-are-registry-settings.md`](../rules/76-business-and-operational-numbers-are-registry-settings.md).
- [`../docs/13-adr/adr-295-business-and-operational-numbers-are-registry-settings.md`](../docs/13-adr/adr-295-business-and-operational-numbers-are-registry-settings.md).
- `packages/shared-settings` (the definition, the seeder, the cached reader) and a service that already uses it.
- [`resolve-task-context.md`](resolve-task-context.md).

## The order to convert

Money and limits first: a wrong number there costs money or lets abuse through, and an admin most needs to retune it.

1. **The two duplicated values the audit found, together (done, ADR-296: auth key `auth.freeTurnCeilingMicroUsd`, delivered to chat in
   the entitlements payload).** The $0.15 free-turn ceiling existed in both places: the auth constant
   `FREE_ALLOWANCE_FALLBACK_REQUEST_CEILING_MICRO_USD` in `apps/claw-auth-service/src/modules/credit/constants/credit-free-allowance.constants.ts` (now deleted)
   and `CREDIT_GUARD_ALLOWANCE_COVERS_TURN_MICRO_USD` in `apps/claw-chat-service/src/modules/chat-messages/constants/credit-guard.constants.ts`.
   One key, one owning service (auth), the other reads it through auth's API or event. **Done 2026-12-12 (ADR-296):** chat's
   constant is deleted and it reads `paygWallet.turnCeilingMicroUsd` from the entitlements payload. **Convert both in the same change**,
   or one service keeps a stale copy and the two disagree about what a free turn costs. This is a money change: it carries a
   trade-off note and a panel (rule 76, "The decision rule").
2. Other money and quota numbers: ceilings, caps, daily and monthly allowances, token windows
   ([rules/46](../rules/46-token-quota-enforcement-and-window-integrity.md)), abuse and rate limits.
3. Operational numbers: timeouts, retries and backoff, batch and page sizes, retention days, cache TTLs.
4. Everything else the ratchet lists, by workspace, until the baseline is empty.

## The eight steps

1. **Decide: tuning or invariant.** Would an admin ever want a different number, or would a different number break the wire
   format, a column, a provider's contract or a security property? Invariant: keep it, write the
   `// invariant(<category>): <why>` note (category: `wire`, `db-column`, `provider-limit`, `security`, `unit`, `math`; any
   other name is rejected), and remove it from the baseline. Tuning: continue. A limit in characters, a length, a size or a count is a
   number like any other.
2. **Trade-off note, if triggered.** If the change touches schema, money, a public contract or 10 or more files, write the
   note before code: Change, Trigger, Options (2+), Cost, Risk if wrong, Rollback, Fallback if the registry is down,
   Decision, Dissent. Then get the independent panel of 2 to 3 Sonnet 5.5 high-effort agents (lenses: money risk, ops and
   rollback, contract and migration); you merge their verdicts and record what you adopted.
3. **Add the registry key.** In the owning service, define the key with `default` **equal to the old value**, `min` and `max`
   that **contain** it, `unit`, `description`, `danger` (true for money and safety), and `appliesAt`. Pick bounds from the
   real limit (the provider's, the column's, the abuse threshold), not from the current value plus a margin.
4. **Seed it, idempotently.** The boot seeder inserts the key with `INSERT ... ON CONFLICT DO NOTHING`. Never an upsert: a
   deploy must not overwrite what an admin set.
5. **Read it through the cached bulk reader.** Replace every use of the constant with the reader. Decide the fail mode for
   the key: **money keys fail closed** when the registry has never been readable and there is no last-known-good value; other
   keys fall back to the default. An invalid stored value falls back to the last valid value, then the default, and is
   reported; it is never clamped. A reader call in a hot path reads the cached value, not the database.
6. **The admin field is automatic.** The generic settings page reads the definitions and bounds from the server. Write no
   screen, no frontend bound, no i18n string for the number beyond the description in the definition. A model-valued key uses
   `ModelPicker` ([rules/71](../rules/71-admins-choose-models-from-the-shared-picker.md)) and is checked against the
   connector catalogue on write. Give a dangerous key a stricter permission if only some admins may move it.
7. **Tests, three at least.**
   - The **default equals the old value** (the behaviour did not change on deploy).
   - An **out-of-range** stored value is refused on write and, if it is already stored, falls back and is reported.
   - A **change takes effect**: write a new value through the real route with `expectedVersion` and a reason, wait for or
     force a cache refresh, and see the new behaviour; `DELETE` returns to the default. Test the fail mode of the key.
8. **Delete, then prove it.** Delete the constant, its env declarations (`.env`, `.env.example`, both installers,
   `docs/06-data/environment-variables.md`, rules/15 rule 3), its tests that pinned the old constant and the docs that quoted
   it. Remove the entry from `tools/tunables/baseline/<workspace>.json`. Run `npm run tunables:check`. Then walk the QA lanes
   ([rules/60](../rules/60-qa-evidence-is-mandatory-and-machine-checked.md)) and the security pass
   ([rules/69](../rules/69-security-pass-on-every-change.md)): a setting that moves money is an attack surface (who can write
   it, is the write audited, can a low-permission admin reach it).

## New service adoption (a service with no registry yet)

A service that has no registry yet does **not** copy another service's `modules/tunable-settings`: it registers
`@claw/shared-settings-nest` ([ADR-300](../docs/13-adr/adr-300-shared-tunable-settings-nest-module.md), recipe in full there). About eight files:

1. `settings/<svc>.settings.ts` (the registry) and its spec pinning each default to the old constant.
2. `tunable-settings.module.ts`: one wrapper module that calls `TunableSettingsModule.register` (registry, prisma, actorResolver, createException, metrics,
   audit, controller, imports) and has `exports: [TunableSettingsModule]`; other modules import the wrapper and inject `CachedSettingsReader`.
3. The **actor resolver** class (required, no default: payment's rule gives an ADMIN both permissions, auth's reads its real role matrix) and the
   exception factory (the service's own `BusinessException`).
4. The two Prisma models and one migration planned by `npm run migrate:dev` (copy payment's models from `contract.prisma`, ADR-297; never SQL from
   `deprecated-prisma7-migrations/`; the actor columns carry no foreign key unless the service owns users).
5. `package.json`, `Dockerfile` and `Dockerfile.dev`: add `@claw/shared-settings` and `@claw/shared-settings-nest` (COPY, both `--workspace` stages,
   build lines after `shared-rabbitmq` and `shared-settings`).
6. A metrics class with `registerSection` serving `/api/v1/metrics` internally (prefix `claw_<service>`), the Prometheus scrape job, rules and rule tests.
7. The nginx location when the route prefix is not proxied yet, the frontend `REGISTRY_SETTINGS_API_BASES` entry and the translated
   `registry-setting-text/<scope>.ts` block.

8. Every registered key, group and unit needs text in all 13 locales, in the same change: `registry-setting-text-guard.test.ts` reads the settings file
   and fails otherwise. It reads `defineSetting({` and a local `intSetting({` wrapper; another wrapper name has to be added to the guard.

Adopted so far (ADR-301): threads, thread-generation, file and research; live-service has none. Scope names are lowercase letters, digits and hyphens
(`/^[a-z][a-z0-9-]{0,31}$/`), so `thread-generation`, never `threadGeneration`. Shapes already used: **tighten-only** (default = maximum, for a spend or
security guard), **raise-only** (default = minimum, for a retention that deletes data) and **effective value = min(setting, a code ceiling)** for a number that is
only right in relation to another constant; in every shape a `DELETE` or rollback must land on the old constant, and a value that cannot be undone once
applied (a forgiveness window) stays a constant.

Then convert constants one by one with the eight steps above. The audit line and the change metric come from the history row the request wrote;
do not read the history table to build either.

## Security considerations

- A write needs `ADMIN_SETTINGS_MANAGE` (and the key's stricter permission when it has one); a read needs `ADMIN_SYSTEM_VIEW`.
  Test a user without the permission against the real route.
- The history row records actor, old value, new value and reason. Do not put a secret in a setting; do not log a value of a
  `danger` key at info level beyond what the history row already holds.
- Bounds protect against a typo: a `max` that lets one admin set a free turn to a million dollars is a defect.

- A number that only its editors may see takes `confidential: true`. First make the service call `redactHistory` in its history
  endpoint and leave value and reason out of its audit line, then add the service to `tools/__tests__/confidential-settings.test.mjs`
  ([ADR-343](../docs/13-adr/adr-343-a-setting-can-be-confidential-or-move-in-whole-steps.md)).
- A value that must move in whole steps (a percent in basis points) takes `multipleOf`; `step` is only the editor's hint.

## Failure modes

- Converting one of the two $0.15 copies and leaving the other: the services disagree and the guard lets through a turn the
  allowance does not cover.
- A default that differs from the old value by a unit mistake (micro-USD versus USD): the first deploy changes money
  behaviour. The step 7 default test exists for this.
- An upsert seed: the next deploy resets an admin's value.
- Clamping instead of falling back: the service runs on a number nobody chose and nobody was told.
- A frontend bound copied from the definition: it drifts at the first change.
- Renaming the constant to dodge the ratchet: review reads the diff and rejects it.

## Validation commands

```bash
npm run tunables:check
# the hooks gate the change for its type (rules/23-git-commits-hooks-and-release-gates.md, gate matrix)
git add <explicit paths>
git commit -m "<type>(<scope>): <subject>" -m "Docs: updated <what>"
git push origin <branch>
```

## Documentation updates

- `docs/06-data/environment-variables.md` if an env var was removed; the service guide if the key is user-visible; the
  baseline file (smaller); an ADR line if the trade-off note decided something new.

## Definition of done

- Key defined with default equal to the old value and bounds containing it; idempotent seed; cached reader with the fail mode
  set (money closes); admin field shown by the generic page; the three tests green; constant, env declarations and docs
  deleted; baseline entry removed; `npm run tunables:check` green; QA lanes and security pass recorded.
