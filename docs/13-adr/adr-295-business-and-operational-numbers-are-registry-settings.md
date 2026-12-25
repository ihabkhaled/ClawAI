# ADR-295: Business and operational numbers are per-service registry settings, not constants

- Status: Accepted (2026-12-12, owner decision). Package and ratchet added in this change; the CI step for the ratchet is on in the `policy` job (owner approved 2026-12-12); existing constants convert one by one.
- Related: [rules/76](../../rules/76-business-and-operational-numbers-are-registry-settings.md), [rules/15](../../rules/15-configuration-and-environment.md), [rules/71](../../rules/71-admins-choose-models-from-the-shared-picker.md), [rules/28](../../rules/28-billing-integrity-and-api-contracts.md), [skill](../../skills/convert-a-constant-to-a-setting.md), [ADR-294](adr-294-work-lands-in-small-slices-with-a-ledger.md)

## Context

A limit, a ceiling, a retry count or a retention period written as a constant is retuned by a code change, a review, a build and a
release. The audit found tunable-looking constants on almost every path that matters (quotas, credit, abuse limits, timeouts,
retention), and the same $0.15 free-turn ceiling written twice: `FREE_ALLOWANCE_FALLBACK_REQUEST_CEILING_MICRO_USD` in auth-service
and `CREDIT_GUARD_ALLOWANCE_COVERS_TURN_MICRO_USD` in chat-service. Retuning one left the other behind. Singleton "settings" tables
exist for a few features, each with its own bounds written in its own admin screen, and a screen's bound and the server's bound have
already drifted.

## Decision

1. Every business or operational number is a **registry setting**: DB-backed, admin-editable, with a seeded default, owned by one
   service, defined and read through the package `@claw/shared-settings` (`packages/shared-settings`).
2. A **typed definition** carries `key`, `default`, `min`, `max`, `unit`, `description`, `danger` and `appliesAt`, and a fail mode per key.
3. **Idempotent boot seeder**: `INSERT ... ON CONFLICT DO NOTHING`; a deploy never overwrites an admin's value.
4. **Cached bulk reader**: one query for the service's keys, cached 30 to 60 seconds with jitter, last-known-good kept. A stored value
   that fails its bounds or type falls back to the last valid value, else the default, and is reported. **Never clamped.** Money keys
   fail closed when the registry has never been readable.
5. **Audited**: a history table; `PUT` with `expectedVersion` and a `reason`; `DELETE` resets to the default.
6. **One generic admin page** reads definitions and bounds from the server, so a bound is written once and cannot drift.
7. **Permissions**: new `ADMIN_SETTINGS_MANAGE` for writes, `ADMIN_SYSTEM_VIEW` for reads, an optional stricter permission per key.
   A model-valued setting uses `ModelPicker` ([rules/71](../../rules/71-admins-choose-models-from-the-shared-picker.md)) and is checked
   against the connector catalogue on write.
8. **Out of scope**: plan prices (their own versioned path) and secrets (never settings).
9. **Constants remain only for invariants** (wire format, database column size, provider limit, security, unit tables, math), each with
   `// invariant(<category>): <why>`. **Env vars remain only for secrets and bootstrap.**
10. **The ratchet** (`tools/tunables/`, `npm run tunables:check`): the existing tunable-looking constants are frozen in
    `tools/tunables/baseline/<workspace>.json`. A new one fails the commit unless it is a registry key or carries an invariant note;
    retuning a baselined value fails with "make it a setting". The baseline only shrinks.
11. **A written trade-off note** (Change, Trigger, Options (2+), Cost, Risk if wrong, Rollback, Fallback if the registry is down,
    Decision, Dissent) is required for a change touching schema, money, a public contract or 10 or more files, and for those only an
    independent panel of 2 to 3 Sonnet 5.5 high-effort agents (lenses: money risk, ops and rollback, contract and migration); the lead
    merges their verdicts.

## Options considered

| Option                                                       | Why not                                                                                                                                                                                             |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A singleton table per feature**                            | The pattern that already drifted: every feature writes its own table, DTO, bounds, screen and audit. A new number costs a migration and a screen; the bounds in the screen and the server diverge.  |
| **A central settings service**                               | One more service on the hot path of every request, one more thing to be down; a billing-path read would need a network call or its own cache anyway, and every service would depend on it to start. |
| **A per-service registry through a shared package** (chosen) | Each service reads its own database (no cross-DB access), a registry outage is a service-local case with last-known-good, the package is written once, and the admin page is one generic screen.    |
| Keep constants, add a faster release                         | A faster release is still a release; the duplicated numbers still diverge; no audit of who changed what.                                                                                            |

## Consequences

- An admin changes a number inside its bounds, with a reason and an audit row, and it takes effect within the cache TTL, with no release.
- A number is defined once; the second copy of the $0.15 ceiling is a defect the rule names, and it converts together with the first.
- A new setting is a definition, a seed and a reader call; the admin field appears by itself.
- Every converted service gains a table (the values and the history) and a boot seed. That is a migration per service, tracked as part of
  each conversion and subject to the decision rule when it touches schema or money.
- Env vars shrink to secrets and bootstrap.

## Trade-offs and residual risks

- **Renaming evades the token list.** The ratchet matches tunable-looking names and shapes. A renamed or split constant slips past it;
  review reads the diff, and the rule lists it as prohibited. The ratchet is a floor, not the whole check.
- **Some names still pass without a note.** `CHARS` passed from the first version with no recorded reason, so limits in
  characters were never judged; that was removed on 2026-12-25 and the existing ones were frozen. An unknown note
  category now fails whatever the name, and a label word (`STATUS`, `CODE`, `TEST`, ...) no longer hides a duration, a
  byte size or an item count. Later the same day the `LENGTH` exemption was removed too, and `LENGTH`, `SIZE`, `BYTES`,
  `COUNT`, `LIMITS`, `THRESHOLDS`, `CONCURRENCY` and `DEPTH` became words that make a constant judged; the existing ones
  were frozen (702 entries added, none removed or changed). `DIGITS`, `INDEX` and unit tables still pass by name, and a
  name with none of the trigger words is still not judged (rule 76 lists the lists).
- **A baseline of about 4,600 entries.** That is the amount of existing code the ratchet freezes rather than converts. It is large on
  purpose (a ratchet that fails on day one is switched off), and it only shrinks; converting is a long, ordered program, money and limits first.
- **The registry is a new runtime read.** A setting is read through a cache of 30 to 60 seconds with jitter with last-known-good and a per-key fail
  mode; a cold start with an unreadable registry fails money keys closed and others to their default. The note per key answers "what if the
  registry is down".
- **Multi-replica convergence is within the TTL.** With several replicas of a service, an admin's change reaches the last replica within one
  cache TTL (plus jitter), so for a short time two replicas answer differently. Keys whose two answers could disagree dangerously say so in
  `appliesAt`.
- **Bounds drift is removed, not moved.** The server ships the bounds to the page; there is no second copy in the frontend. A wrong bound
  in the definition is one bug in one place.
- **The CI ratchet is advisory.** The `policy` job it runs in is `continue-on-error`, so a failing ratchet shows red there without blocking
  `CI success`; the pre-commit hook is the blocking check, and review catches what slips past.
- **An admin can set a bad value inside the bounds.** The bounds are a safety net, not a policy; a `danger` key gets a stricter permission and a
  reason on every write.

## Rollback

Per key: `DELETE` the setting (returns to the seeded default), or restore the constant from git and the baseline entry with it. Per service:
the registry tables and the seed are additive; an older service image ignores them and reads its constant. The package and the ratchet are
additive; stop running `tunables:check` to drop the ratchet. A bad stored value needs no deploy: it falls back to the last valid value or the
default and is reported.

## Status

Accepted. `@claw/shared-settings` (`packages/shared-settings`) and `tools/tunables/` with `npm run tunables:check` are added in this change.
The CI step that runs the ratchet is on (advisory). **First service wired (2026-12-12):** auth-service hosts the registry for its own keys (`modules/tunable-settings`, tables `tunable_settings` and `tunable_setting_history`, `/api/v1/admin/tunable-settings`, permission `ADMIN_SETTINGS_MANAGE`) and converted four low-risk constants as the pilot (`auth.refreshReuseGraceMs`, `auth.sessionOnlyRefreshTtlSeconds`, `auth.pushMaxSubscriptionsPerUser`, `auth.githubReadTimeoutMs`); see the auth service guide. **Second conversion (2026-12-12):** nine more auth numbers (network trial limit and window, login bot-check threshold and window, captcha and payment-entitlement timeouts, email-change daily cap, security-activity TTL and size) came from a ranked audit; **the two Redis counter lifetimes (credit hold and concurrency slot) followed the same day after a two-lens panel** (floor = sweeper age plus two sweeps; both fail to default; see the auth guide); chat and routing keys are not done (chat and routing need their own registry first). Not done: converting the remaining existing constants; the first two are the duplicated
$0.15 free-turn ceiling in auth-service and chat-service, converted together.
