# 76 — Business and operational numbers are registry settings, not constants

**Status:** STRICT (owner decision, 2026-12-12) · **Owner:** platform ·
**Extends:** [rules/15](15-configuration-and-environment.md) (env vars are for secrets and bootstrap),
[rules/12](12-types-enums-constants-and-declaration-ownership.md) (what a constant is),
[rules/28](28-billing-integrity-and-api-contracts.md) (money), [rules/71](71-admins-choose-models-from-the-shared-picker.md) (model-valued settings) ·
**ADR:** [ADR-295](../docs/13-adr/adr-295-business-and-operational-numbers-are-registry-settings.md) ·
**Skill:** [convert-a-constant-to-a-setting](../skills/convert-a-constant-to-a-setting.md)

**Built status, stated plainly.** Added in this change: the package `@claw/shared-settings` (`packages/shared-settings`) and
the ratchet `tools/tunables/` with `npm run tunables:check`. The CI step that runs the ratchet is on (advisory, in the `policy` job). **Not done yet:** the conversion of the constants that already exist (they are frozen in the
baseline and move one by one, money and limits first). Anything below that says "the registry does X" describes the
package as added in this change; a service that has not been converted still reads its constant.

## Purpose

A free-turn ceiling, a retry count, a retention period or a timeout that lives in a `.constants.ts` file can only be
retuned by a release. The audit that led to this rule found a tunable-looking constant on almost every path that matters,
and the **same** $0.15 free-turn ceiling written twice, once in auth-service and once in chat-service, so retuning one
left the other behind. An admin who can see the number, change it inside safe bounds, and be audited for it needs no
release; a service that reads it through one cached reader needs no second copy.

## Applies to

Every backend service and the admin frontend. A **business or operational number**: a limit, cap, quota size, threshold,
timeout, retry count, backoff, batch size, page size, retention in days, rate, ratio, weight, TTL, a feature switch an
operator would flip. It does **not** apply to the things in "Constants that stay" below.

## Mandatory rules

1. **Every business or operational number is a registry setting.** DB-backed, admin-editable, with a seeded default,
   owned by one service, read through `@claw/shared-settings`. Not a constant, not an env var, not a column default.
2. **A setting has a typed definition**: `key`, `default`, `min`, `max`, `unit`, `description`, `danger`
   (a flag for keys that move money or safety), `appliesAt` (live, next request, or restart). The bounds contain the
   default. The definition is the only place a bound is written.
3. **Boot seeds it idempotently**: `INSERT ... ON CONFLICT DO NOTHING` for every definition. A stored value is never
   overwritten by a deploy; a new key appears with its default.
4. **Read through the cached bulk reader.** One query for all keys of the service, cached 30 to 60 seconds with jitter
   (replicas converge within the TTL), last-known-good kept in memory. A **stored value that fails its bounds or type
   falls back to the last valid value, else the default, and is reported** (log and metric). It is **never clamped**: a
   clamped number is a value nobody chose.
5. **The fail mode is decided per key, in the definition.** Money keys fail **closed** when the registry has never been
   readable and no last-known-good exists; other keys fail to their default. "Registry is down" is a case the key's trade-off
   note answers.
6. **Every change is audited.** A history table records key, old and new value, actor, reason and time. `PUT` carries
   `expectedVersion` and a `reason`; `DELETE` resets to the default (and is audited the same way). A number that only its
   editors may see says `confidential: true`, and the owning service hides it in the list, the history and the audit line
   ([ADR-343](../docs/13-adr/adr-343-a-setting-can-be-confidential-or-move-in-whole-steps.md)). A share shown in whole percents
   says `multipleOf`: `step` only guides the editor.
7. **One generic admin page.** It reads the definitions and the bounds **from the server**, so a bound is never written in
   the frontend and cannot drift. A new key shows up with no frontend change. No hand-built settings form for a number.
8. **Permissions.** `ADMIN_SETTINGS_MANAGE` (new, added with the registry) for writes, `ADMIN_SYSTEM_VIEW` for reads, and
   an optional stricter permission per key. The server checks; a hidden button is not a control.
9. **A model-valued setting uses `ModelPicker`** ([rules/71](71-admins-choose-models-from-the-shared-picker.md)) and is
   checked against the connector catalogue on write.
10. **Plan prices stay out of this system**: they have their own versioned, audited path
    ([rules/28](28-billing-integrity-and-api-contracts.md)). **A secret is never a setting** (rules/21).
11. **Env vars are only for secrets and bootstrap** (URLs, ports, credentials, the database connection the registry itself
    needs). A tunable number is not an env var ([rules/15](15-configuration-and-environment.md) rule 8).
12. **A number owned by two services is one key, in one service.** The other reads it through that service's API or event,
    or both services convert it in the same change with one owner named. Two copies of one number is the defect this rule
    was written for.
    A program with no database (the convert worker) defines its settings in a shared package; the service that calls it hosts them and sends
    the values with each request. It never reads them from env and never keeps a second default.
13. **The ratchet.** Every tunable-looking constant that already exists is frozen in
    `tools/tunables/baseline/<workspace>.json`. A **new** one fails the commit unless it is a registry key or carries an
    invariant note. **Retuning a baselined value fails** with "make it a setting". The baseline only shrinks;
    one exception: a stricter detector may list a number that already stood in the same file with the same value.
14. **The decision rule for a risky change.** A change that touches **schema, money, a public contract, or 10 or more
    files** carries a written trade-off note before code, and gets an independent panel (see "The decision rule").

## Constants that stay

A constant is right when the value is not a business choice. It carries a one-line note the ratchet reads:

```ts
// invariant(wire): the provider's id header is exactly 36 characters
```

Categories: `wire-format`, `db-column` (a column size), `provider-limit` (the provider's documented maximum),
`security` (a bound that must not be operator-tunable), `unit-table` (bytes per MB, micro-USD per USD), `math`. The note
says **why** the value cannot be a business choice. A note that says only "constant" or "do not change" is rejected in
review. The ratchet rejects any other category name, also on a constant whose name would need no note.

**Names that need no note.** Only a name with `DIGIT(S)` or `INDEX`/`IDX`, a unit table (`X_PER_Y`), and a label word
(`STATUS`, `CODE`, `TEST`, `SPEC`, `MOCK`, `FAKE`, `STUB`, `FIXTURE`, `ARR`, `ARRAY`, `E2E`) pass by name. A label word
stops passing when the name also has a duration, `BYTES`, `ITEMS`, a length, a size, a count, a limit, a threshold, a
concurrency or a depth (`DEVICE_CODE_TTL_SECONDS` and `CODE_LENGTH` are judged). `LENGTH`, `SIZE`, `BYTES`, `COUNT`,
`LIMITS`, `THRESHOLDS`, `CONCURRENCY`, `DEPTH` and `CHARS` limits are judged like any other limit. The lists are in
`tools/tunables/config.json`. A name that passes is still under this rule: review reads it.

## The decision rule

For a change that touches schema, money, a public contract, or 10 or more files, write a **trade-off note** before the
code, in the ADR or the QA record:

| Field                     | What it says                                                             |
| ------------------------- | ------------------------------------------------------------------------ |
| Change                    | One sentence: what moves.                                                |
| Trigger                   | Why now: the incident, the owner order, the number that was wrong.       |
| Options (2+)              | The real alternatives, including "do nothing".                           |
| Cost                      | Work, risk, runtime cost, what it slows down.                            |
| Risk if wrong             | What breaks and who sees it first, in money terms where it is money.     |
| Rollback                  | The exact steps and how long they take.                                  |
| Fallback if registry down | What the service does when the registry cannot be read (rule 76 rule 5). |
| Decision                  | The option chosen and the one sentence that decided it.                  |
| Dissent                   | The strongest argument against, kept, not deleted.                       |

For **those changes and only those**, an independent **panel of 2 to 3 Sonnet 5.5 high-effort agents** reviews it, each
with one lens: **money risk**, **ops and rollback**, **contract and migration**. Each gives a verdict (approve, approve
with changes, reject) with reasons; the **lead merges** the verdicts and records which were adopted. Agents on the panel
are read-only, never run git, and are not the author of the change. A change outside the trigger gets no panel:
the note and the panel are for decisions, not for every edit ([rules/64](64-subagent-model-selection.md),
[rules/34](34-gate-economy-and-machine-resources.md)).

## Prohibited patterns

- A new `const FOO_LIMIT = 50`, `_TTL_`, `_TIMEOUT_`, `_MAX_`, `_RETRIES`, `_DAYS`, `_THRESHOLD` or any tunable-looking number
  that is not a registry key and has no `invariant(...)` note.
- A new env var that holds a limit, a threshold, a timeout, a count or a switch an operator would flip.
- Renaming or splitting a baselined constant to dodge the token list. The ratchet is a floor, not the whole check: review
  reads the diff for it.
- A frontend that hard-codes a bound, a default or a unit of a setting; a settings screen built by hand for one number.
- Clamping a stored out-of-range value instead of falling back and reporting it.
- Seeding with `UPSERT` (a deploy would overwrite what an admin set).
- A money key that fails open when the registry is unreadable and nothing was ever cached.
- A typed model name in a setting ([rules/71](71-admins-choose-models-from-the-shared-picker.md)).
- The same number defined in two services.
- A panel of agents for a one-file edit, or no note for a schema or money change.

## Correct pattern

```ts
// definition: the only place the bound is written (service-owned, registered with the registry)
export const FREE_TURN_CEILING_MICRO_USD = defineSetting({
  key: 'credit.free_turn_ceiling_micro_usd',
  default: 150_000,
  min: 0,
  max: 1_000_000,
  unit: 'micro-USD',
  description:
    'Highest estimated cost a free turn may carry before the credit guard asks for credit.',
  danger: true,
  failMode: 'closed',
  appliesAt: 'next-request',
});

// use: one cached bulk reader, never a constant and never process.env
const ceiling = await this.settings.get(FREE_TURN_CEILING_MICRO_USD);
```

(Names are illustrative of the shape the package exposes; the typed definition and reader are in `packages/shared-settings`.)

## Enforcement

- **The ratchet**: `npm run tunables:check` reads `tools/tunables/baseline/<workspace>.json` and fails on a new
  tunable-looking constant without a registry key or an `invariant(<category>): <why>` note, and on a retuned baselined
  value. Added in this change. It also runs in the CI `policy` job (advisory, owner approved 2026-12-12) and in the pre-commit hook (blocking).
- **Unit tests** in `@claw/shared-settings` (seed idempotence, bounds fallback and report, last-known-good, TTL and
  jitter, `expectedVersion` conflict, reset to default) and per converted key (the skill's three tests).
- **Review checklist** for the cases a token list cannot see: a renamed constant, a number inside a template, a number
  that is a switch in disguise.
- **Architecture test** that no screen of a setting holds a bound (the page reads definitions from the server).

- Mechanism: `tools/tunables/ratchet.mjs` - a new tunable constant fails.

## Related skills

- [convert-a-constant-to-a-setting](../skills/convert-a-constant-to-a-setting.md) — the eight steps, and the order to convert.
- [add-config-value](../skills/add-config-value.md) — only for a secret, a bootstrap value or a URL.
- [pick-a-model-with-the-chat-dropdown](../skills/pick-a-model-with-the-chat-dropdown.md) — a model-valued setting.
- [secure-every-change](../skills/secure-every-change.md) — a setting that moves money or safety gets the security pass.

## Related context

- [ADR-295](../docs/13-adr/adr-295-business-and-operational-numbers-are-registry-settings.md) — why a per-service registry.
- [rules/46](46-token-quota-enforcement-and-window-integrity.md) — quota windows (the keys that move first).
- [environment variables](../docs/06-data/environment-variables.md) — what stays an env var.

## Definition of done

- [ ] The number is a registry key with a default equal to the old value and bounds that contain it, or it carries an
      `invariant(<category>): <why>` note.
- [ ] The seed is idempotent and the reader is the cached bulk reader; the fail mode is set per key (money closes).
- [ ] The change is audited (history row with actor and reason) and the admin page shows the key with no frontend edit.
- [ ] Tests: the default equals the old value, an out-of-range stored value is refused and reported, a change takes effect.
- [ ] The old constant, its env declarations and its docs are deleted; the baseline entry is removed.
- [ ] A change touching schema, money, a public contract or 10+ files has its trade-off note and its panel verdicts.
- [ ] `npm run tunables:check` is green; the QA lanes and the security pass are recorded.
