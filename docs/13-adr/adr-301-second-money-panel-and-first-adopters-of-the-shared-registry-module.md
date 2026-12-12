# ADR-301: a second money panel judged six more numbers, and threads, thread-generation, file and research are the first adopters of the shared registry module

- Status: Accepted (2026-12-12). Applies [rules/76](../../rules/76-business-and-operational-numbers-are-registry-settings.md) item 14 (a money-adjacent number needs a written trade-off note and a panel). Follows [ADR-299](adr-299-money-adjacent-numbers-panel-verdicts.md) (the first panel) and fills in the "first keys" line that [ADR-300](adr-300-shared-tunable-settings-nest-module.md) left open.
- Related: [ADR-174](adr-174-threads-refuses-what-cannot-succeed-before-it-queues.md), [ADR-176](adr-176-thread-generation-runs-jobs-concurrently-and-fairly.md), [ADR-189](adr-189-thread-articles-are-typeset-by-a-guarded-format-stage-and-rendered-as-rich-safe-html.md), [ADR-262](adr-262-every-byte-path-of-file-service-is-scanned-and-the-scan-is-callable.md), [ADR-092](adr-092-site-crawl-reuses-fetchservice-no-new-fetch-path.md), [ADR-293](adr-293-deleting-an-account-wipes-every-service-and-keeps-only-the-money-trail.md), [rules/73](../../rules/73-every-byte-a-user-hands-us-is-scanned-before-use.md), [runbook](../11-runbooks/runbook-registry-settings.md)

## Status line ADR-300 asked for

Four of the five services ADR-300 named have adopted `@claw/shared-settings-nest`: **threads** (scope `threads`, three keys), **thread-generation**
(scope `thread-generation`, one key), **file** (scope `file`, one key) and **research** (scope `research`, two keys). Seven keys in all, every default equal
to the old constant. **live-service deliberately has no registry** (verdict on `LIVE_OWED_FORGIVE_AFTER_DAYS` below: there is nothing left for it to host).
Each adopter has its own `tunable_settings` and `tunable_setting_history` tables in its own database (migrations `20261212140000` for threads and
thread-generation, `20261212150000` for file, `20261212160000` for research). The migrations have not been run against PostgreSQL by the authors of these
slices; GitHub CI and the first deploy are the proof of the live wiring. The admin routes under `admin/threads`, `admin/thread-generation` and `admin/research` are reachable from a browser only through the nginx locations
added by the infra slice of the same batch (the generic `/api/v1/admin` prefix goes to auth-service).

**Scope names.** A registry scope must match `/^[a-z][a-z0-9-]{0,31}$/`: lowercase, digits and hyphens, so the scope is `thread-generation`, never
`threadGeneration`. The same string is the key prefix (`thread-generation.ownerMaxRunning`), the page (`/admin/settings/thread-generation`) and the
frontend `REGISTRY_SETTINGS_API_BASES` key. A camel-cased scope fails at boot, not at review.

## Trade-off note (rules/76 item 11)

- **Question.** Four more services adopted the shared module and each had constants next to money or to a security bound. Which may an administrator retune
  without a release, and in which direction?
- **Method.** As in ADR-299: three independent agents read the code and judged each number alone through one lens each: **billing integrity**,
  **operations**, and **security** (a compromised `ADMIN_SETTINGS_MANAGE` account). The lead took the majority and wrote the dissent down. 2026-12-12.
- **Rule of thumb (unchanged).** Convert when the damage of a wrong value is bounded by its min and max. Keep a constant when the setting itself would be
  the attack, when the value is only right in relation to another constant, or when the change cannot be undone.
- **New shapes this panel used.** _Tighten-only_ (default = maximum, the setting can only make a guard stricter: `threads.formatAttemptsPerDay`,
  `file.chunkedUploadMaxOpenSessionsPerUser`) and _raise-only_ (default = minimum, the setting can only keep something longer:
  `research.sourceRetentionDays`). In both shapes a `DELETE`, a rollback or a corrupt row lands on the default, which is the shape of the old constant, so the
  worst reset is "behaves as before this change". _Effective value = min(setting, a code ceiling)_ where a number is only right in relation to another
  constant (`thread-generation.ownerMaxRunning`).

## Verdicts

| Number                                                 | Billing               | Operations                  | Security                | Verdict                                                                                                                                           |
| ------------------------------------------------------ | --------------------- | --------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MAX_ACTIVE_GENERATIONS_PER_OWNER` (3, threads)        | convert               | convert                     | convert                 | **Setting** `threads.maxActiveGenerationsPerOwner`, int 1 to 6, default 3, Caution, Live (3 of 3 lenses)                                          |
| `FORMAT_ATTEMPTS_PER_DAY` (10, threads)                | convert, tighten-only | convert, wanted max 30      | convert, tighten-only   | **Tighten-only setting** `threads.formatAttemptsPerDay`, 3 to 10, default 10 (2 of 3; operations dissent)                                         |
| `GENERATION_OWNER_MAX_RUNNING` (2, thread-generation)  | keep                  | convert                     | convert                 | **Setting** `thread-generation.ownerMaxRunning`, int 1 to 3, default 2, Dangerous, Live, effective value capped by code (2 of 3; billing dissent) |
| `CHUNKED_UPLOAD_MAX_OPEN_SESSIONS_PER_USER` (10, file) | keep                  | convert (tighten-only form) | convert, tighten-only   | **Tighten-only setting** `file.chunkedUploadMaxOpenSessionsPerUser`, 2 to 10, default 10 (2 of 3; billing dissent)                                |
| `LIVE_OWED_FORGIVE_AFTER_DAYS` (30, live)              | keep                  | keep                        | accepts raise-only only | **Constant**, `invariant(math)` (2 of 3 keep; live-service needs no registry)                                                                     |

## Per-key trade-off notes

### `threads.maxActiveGenerationsPerOwner` (convert, 3 of 3)

- **Change.** `MAX_ACTIVE_GENERATIONS_PER_OWNER = 3` becomes an integer setting 1 to 6, default 3, Caution, Live, fails to its default. Read on every start
  by `GenerationActiveCapService`; running jobs are never stopped when it is lowered.
- **Options.** Keep the constant (a release to change a per-user queue depth); a setting with a wider ceiling (rejected: the draft window
  `ACTIVE_GENERATION_SCAN_LIMIT` is 25 and the count is taken from a user's newest drafts, so the ceiling must stay well under it); the chosen 1 to 6.
- **Lenses.** Billing: it bounds how many generations one owner can have queued or running, so the worst raise doubles queue depth and spend per owner,
  not unbounded spend. Operations: the number that needed a deploy every time capacity changed. Security: a compromised admin can lower it to 1 (a
  reversible slowdown) or raise it to 6, never past the ceiling.
- **Risk if wrong.** Too low: users see 429 `THREAD_GENERATION_TOO_MANY_ACTIVE` sooner. Too high: more queued work per user, still bounded by
  thread-generation's own running cap (below). The two caps are independent numbers (this one counts queued plus running, the other counts running);
  a mismatch costs waiting, never a lost or double-charged job (ADR-176 defers, never loses).
- **Rollback and fallback.** `DELETE` the key (default 3, audited); an older image ignores the tables. An unreadable registry serves the last good value,
  then 3.
- **Dissent.** None.

### `threads.formatAttemptsPerDay` (convert, tighten-only; operations dissent)

- **Change.** `FORMAT_ATTEMPTS_PER_DAY = 10` becomes an integer setting 3 to 10, default 10, so an administrator can only lower it. The count is per
  **Thread** (per publication), never per owner: `FormatPassRepository.reserve` compares it with that publication's attempts in the rolling day (formatted
  plus skipped). The ceiling lives in `FORMAT_ATTEMPTS_CEILING_PER_DAY`, `// invariant(security)`, so an edit can never raise a spend guard.
- **Why tighten-only.** A skipped pass still costs one cheap model call (ADR-189), so this is the bound on model calls a Thread can cause for free. Raising
  it would let a settings administrator widen a spend guard without the audit trail of a release. Its minimum is `FORMAT_PASSES_PER_DAY` (3), the daily limit
  of formatted passes; below 3 the attempts cap would end a Thread's day before the pass limit does (pinned by a spec).
- **Lenses.** Billing and security: convert as tighten-only. Operations wanted a maximum of 30 so a support case with a heavy Thread could be relieved in a
  minute.
- **Why not 30.** The count is per Thread, so a maximum of 30 would allow 30 skipped model calls on one Thread per day, repeated across every
  Thread an owner has; a loosening of a spend guard is a money decision, not an operations knob. The path for a real need is a release (constant and ADR), or an owner decision.
- **Risk if wrong.** Too low: a Thread whose model cannot format gets the coded 429 `THREAD_FORMAT_DAILY_LIMIT` sooner. A reset or rollback gives 10, the old value.
- **Dissent (operations).** A legitimate heavy Thread can hit 10 and the only relief is a release. Kept as a cost; revisit if the metric shows real users at the cap.

### `thread-generation.ownerMaxRunning` (convert; billing dissent)

- **Change.** `GENERATION_OWNER_MAX_RUNNING = 2` becomes an integer setting 1 to 3, default 2, **Dangerous**, Live. The **effective value is
  `min(setting, GENERATION_OWNER_CAP_CEILING)`** where the ceiling is `floor(GENERATION_REPLICA_CONCURRENCY / 2)` (6 / 2 = 3; `invariant(math)`), so one owner can
  never take a whole replica whatever an administrator types. `effectiveOwnerMaxRunning(reader)` is read in both places that enforce the cap: the
  dispatch query (`findDispatchable`, the number is a **bound SQL parameter**, never text in the statement) and `claim` (compared under the owner advisory
  lock). A claim deferred by the cap is counted in `claw_threadgen_claim_deferred_total`.
- **Lenses.** Security and operations: convert, because the number is the fairness bound between users and the reason a single user cannot starve the rest,
  and it needed a release to tune under load. Billing wanted KEEP: the number gates how many model streams one user runs at once, and its right value depends on
  the replica concurrency (ADR-183), so an editable number invites an inconsistent pair.
- **Why convert anyway.** The relation to the replica concurrency is enforced in code at use time, not by trusting the stored value, so the inconsistent
  pair billing feared cannot be stored: the setting's own ceiling (3) already equals the code ceiling today, and a future change of the replica
  concurrency shrinks the effective value without touching the registry. Lowering never kills a running job; only a new claim reads the cap.
- **Risk if wrong.** Too low (1): queues deepen and every second job of one user waits. Too high is refused by the setting's bound and capped by the
  code ceiling. A deferred job stays QUEUED, uses no attempt and is re-published by the sweep after the 30 s lease.
- **Rollback and fallback.** `DELETE` the key (default 2); an older image ignores the tables; an unreadable registry serves the last good value, then 2.
- **Dissent (billing).** An editable concurrency number is a spend lever. Mitigation is the bound (1 to 3), the code ceiling, the Dangerous flag (a reason of
  at least 10 characters and a second confirmation) and the audit row.

### `file.chunkedUploadMaxOpenSessionsPerUser` (convert, tighten-only; billing dissent)

- **Change.** `CHUNKED_UPLOAD_MAX_OPEN_SESSIONS_PER_USER = 10` becomes an integer setting 2 to 10, default 10, tighten-only. `ChunkedUploadManager.init`
  reads it on every call, so a lowered cap applies to the next upload at once; sessions already open are kept. A refusal is counted in
  `claw_file_chunked_upload_refusals_total{reason="too_many_sessions"}`. The ceiling is the constant `CHUNKED_UPLOAD_OPEN_SESSIONS_CEILING`,
  `// invariant(security)`.
- **Why tighten-only.** Staged chunks are not scanned until `complete` ([rules/73](../../rules/73-every-byte-a-user-hands-us-is-scanned-before-use.md),
  ADR-262), so cap x 50 MB x 24 h is the bound on unscanned bytes one account can park on disk; raising it loosens a security bound. The key fails to its
  default and never refuses: a settings read failure must not lock every large upload out.
- **Lenses.** Security: convert as tighten-only. Operations: convert, in the same tighten-only form. Billing wanted KEEP.
- **Risk if wrong.** Too low: a user with several large uploads in flight gets 429 `CHUNKED_UPLOAD_TOO_MANY_SESSIONS` earlier. A reset or rollback gives 10.
- **Dissent (billing).** Keep the constant. Overruled because the tighten-only shape adds an emergency brake (lower it during an abuse wave without
  a release) and cannot loosen the security bound.

### `LIVE_OWED_FORGIVE_AFTER_DAYS` (30, live-service): KEPT as a constant, `invariant(math)`

- **Change considered.** Making the 30-day forgiveness of an unpaid owed-charge row an administrator number in live-service.
- **Lenses.** Billing and operations: keep. Security: accepted a conversion only if it were raise-only.
- **Why it stays.** **Forgiveness is irreversible.** With a setting, a raise to 90 followed by a rollback, a `DELETE` or a stale read that returns the
  default would, within one cache TTL (about a minute), make rows aged 30 to 90 days eligible and forgive them, a money loss that cannot be undone. Raise-only
  does not remove it, because the failure comes from the way back down. A constant changes only with a release, an ADR and a reviewed migration plan.
- **Consequence.** live-service needs **no registry**: no tables, seeder, routes, metrics, scrape job or frontend scope. This is the cheapest outcome and
  removes the fifth adopter ADR-300 listed.
- **Fallback.** None needed; nothing reads a setting.
- **Dissent.** Security would have accepted raise-only. Recorded; the irreversibility argument was decisive.

## Non-money keys adopted without a panel

These carry no money, so rules/76 item 14 does not require a panel; each has bounds, a default equal to the old constant and a spec pinning it.

| Key                             | Bounds, default                                                | Shape                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------- | -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `threads.commentsPerMinute`     | 1 to 30, default 5                                             | Live, Caution. The 60 s window (`COMMENT_RATE_LIMIT_WINDOW_MS`) stays a constant                                                                                                                                                                                                                                                                           |
| `research.crawlDefaultMaxPages` | 1 to 100, default 20                                           | Live, Caution. The ceiling 200 (`CRAWL_MAX_PAGES_CEILING`) stays a constant, `invariant(security)`, because it bounds outbound requests to other people's servers per crawl and per chat turn                                                                                                                                                              |
| `research.sourceRetentionDays`  | **raise-only**, min 30, max 90, default 30, Dangerous, NextRun | Below 30, a `DELETE`, a corrupt row or a rollback always gives 30 (and the sweep takes `max(min, value)`), so a rollback never deletes more than the 30 days the service always deleted. 90 is the ceiling because longer retention of user queries is a privacy decision, not an admin edit. Account deletion still hard-deletes a user's sources at once |

**Constants kept, each with an `invariant(...)` note.**

- `BOARD_LIST_RATE_LIMIT_PER_MINUTE` (120, threads) and `ARTIFACT_PUBLISH_THROTTLE` (20 per 60 s, file) are arguments of `@Throttle` decorators,
  evaluated once when the controller class loads, so a setting could never honestly be Live. Both are `invariant(security)`.
- `ACTIVE_GENERATION_SCAN_LIMIT` (25, threads), `invariant(math)`: the draft window must stay above the ceiling of 6 of
  `threads.maxActiveGenerationsPerOwner`.
- The cap ceilings: `FORMAT_ATTEMPTS_CEILING_PER_DAY` (10), `CHUNKED_UPLOAD_OPEN_SESSIONS_CEILING` (10), `CRAWL_MAX_PAGES_CEILING` (200) and
  `GENERATION_OWNER_CAP_CEILING` (3). A ceiling is what keeps a setting's maximum from being the attack, so it is never itself a setting.

## Registry-module threats raised by the security lens

The security lens read the shared module and the four adoptions as one attack surface. Each threat has a mitigation or a recorded accepted risk.

| Threat                                                                                                                                               | Mitigation or accepted risk                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **One `ADMIN_SETTINGS_MANAGE` writes every scope** (auth, payment, routing, chat and now four more), so one stolen admin session reaches all of them | Mitigated by bounds, not by splitting the permission: every key has a min and max in code, a value outside it is a 400 and never clamped, money-adjacent keys are tighten-only or raise-only so the loosening direction is closed, a reason is mandatory (10 characters on a Dangerous key) and every write is audited with its history row. **Accepted:** the available harm is the safe direction (lower caps are a reversible slowdown; a longer retention is bounded at 90 days). A per-scope permission is not built and is an owner decision |
| **`DELETE` of a tighten-only key resets to the loosest default**                                                                                     | The default of a tighten-only key is the old constant, so a reset is "as before this change", never looser than a release would have been. `DELETE` needs the same `ADMIN_SETTINGS_MANAGE`, a reason, is audited and counted by the same change metric, so the existing unexpected-change-burst alert covers it. For raise-only retention the reset is the minimum (30), the safe direction. Accepted: the loosest reachable value equals the shipped behaviour                                                                                    |
| **Cross-service invariants**: two services each hold a number that is only right in relation to the other                                            | Enforced only at use time by `min()`, never by trusting a stored pair: `thread-generation.ownerMaxRunning` is capped by a code ceiling derived from the replica concurrency, and the threads cap and the generation cap are independent (a mismatch costs waiting). A second service's registry is never read for a limit. Accepted: no cross-service validation at write time                                                                                                                                                                     |
| **Direct database writes bypass the audit** (an operator or attacker with the settings table in hand)                                                | The reader validates a stored value against the registry bounds and serves the last good value or the default for an out-of-range or wrong-typed row, so a direct write cannot escape the bounds; a value inside the bounds written directly has no history row. **Accepted:** the control is database access itself (rules/21, database ownership per service), not the registry                                                                                                                                                                  |
| **Shared-code bug blast radius**: one defect in `@claw/shared-settings-nest` now sits on the write path of eight registries                          | The package has 148 tests with 100 % line coverage, and each adopter adds a Nest wiring spec over an in-memory Prisma client. Adoption is per service and revertible per service (same tables as the copies, no data moves); the seed is `ON CONFLICT DO NOTHING`; the hot-path reader is `@claw/shared-settings`, unchanged. Four adopters landing in one batch widens the radius; the per-service commits keep each one separately revertible                                                                                                    |

## Consequences

- Seven new keys across four databases; defaults equal the old constants, so the first deploy changes nothing. Eight constants leave (or must leave) the
  `tools/tunables/baseline/<workspace>.json` files (`MAX_ACTIVE_GENERATIONS_PER_OWNER`, `FORMAT_ATTEMPTS_PER_DAY`, `COMMENT_RATE_LIMIT_MAX`,
  `GENERATION_OWNER_MAX_RUNNING`, `CHUNKED_UPLOAD_MAX_OPEN_SESSIONS_PER_USER`, `CRAWL_DEFAULT_MAX_PAGES`, `RESEARCH_SOURCE_RETENTION_DAYS` and `_MS`).
- Four more services serve `/api/v1/metrics` series `claw_threads_settings_*`, `claw_threadgen_settings_*`, `claw_file_settings_*` and
  `claw_research_settings_*`. The admin routes sit under `admin/threads`, `admin/thread-generation`, `files/admin` (already proxied through
  `/api/v1/files`) and `admin/research`; the three `admin/*` prefixes need their own nginx locations because `/api/v1/admin` goes to auth-service.
- Account erasure nulls the settings actor ids in each adopter (the history rows stay), as ADR-293 requires.
- The next numbers in these services follow the eight steps of [skills/convert-a-constant-to-a-setting.md](../../skills/convert-a-constant-to-a-setting.md).
- Rollback per service: revert that service's adoption commit (its tables are unchanged and an older image ignores them); delete a key in the admin page to
  return to its default.
