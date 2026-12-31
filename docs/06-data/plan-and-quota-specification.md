# Plan, Quota and Feature Specification

Canonical description of the seven public plans, how allowances are measured,
and how each ceiling is enforced. The machine-readable source of truth is
[`apps/claw-auth-service/prisma/seeders/plan-catalog.json`](../../apps/claw-auth-service/prisma/seeders/plan-catalog.json);
this document explains it.

> Prices are **never** environment variables. They live in the database as
> immutable `PlanPriceVersion` rows so a repricing creates a new version instead
> of silently rewriting what existing subscriptions and historical invoices were
> charged.

---

## 1. Units

| Concept       | Unit                    | Example                              |
| ------------- | ----------------------- | ------------------------------------ |
| Money         | integer **minor units** | `$5.00` → `500`                      |
| Provider cost | integer **micro-USD**   | `$0.75` → `750000`                   |
| Allowance     | **weighted tokens**     | `1,000,000 weighted tokens == $1.00` |

No floating-point value ever touches a billing path. Provider cost is widened to
`BigInt`, which is why the JSON carries `costCeilingMicroUsd` as a **string** —
JSON has no BigInt, and parsing it as a `Number` would reintroduce a float.

### Why weighted tokens

Raw token count is not an economic unit: providers charge different rates for
input, output, cached reads, reasoning tokens, images and tool calls. A plan
priced in raw tokens would be wildly profitable on one model and loss-making on
another. Normalising to cost means one number stays fair across every model:

```
weightedTokens = ceil(actualProviderCostMicroUsd)
```

### `null` vs `0`

These are **not** interchangeable anywhere in this system:

- `null` — genuinely unlimited (not enforced, still counted for reporting)
- `0` — disabled (any positive request is rejected)

Conflating them would either lock the most expensive plan out of chatting or
hand the cheapest plan an unbounded allowance.

---

## 2. Plan matrix

> **AMENDED by [ADR-078](../13-adr/adr-078-payg-connector-credit.md)
> (2026-08-29).** The numbers below are no longer maintained here — they drifted
> from the database the moment the allowances were raised. The single source of
> truth is the seeder (`apps/claw-auth-service/prisma/seeders/plan-catalog.json`
> plus `plan-payg-allowance.seeder.js`); the authoritative human-readable copy is
> **[docs/business/plan-allowances.md](../business/plan-allowances.md)**.
>
> Two statements in this section were also REVERSED by ADR-078 and are corrected
> in place below rather than left to mislead.

Longer terms are `monthly x months x (1 - discount)`: 10% quarterly, 15% semiannual, 20% yearly by default, editable per plan ([ADR-135](../13-adr/adr-135-term-discounts-derive-price-versions.md)).

> **AMENDED 2026-10-31 ([ADR-209](../13-adr/adr-209-monthly-connector-credit-is-fifty-percent-of-plan-price.md)):** the connector credit is 50% of the plan price (`paygCreditPercentBps` 5000) and is no longer equal to the cost ceiling. The ceiling remains the fair-use bound for non-credit spend.

**The cost ceiling is now the user-visible PAYG connector-credit allowance.**
This reverses the previous rule that it was "an internal profitability control
never returned to a normal user". A weighted token IS a micro-USD
(`WEIGHTED_TOKENS_PER_USD === MICRO_USD_PER_USD`), so the ceiling and
`monthlyTokenQuota` were always the same dollar figure under two names; ADR-078
promoted one of them rather than adding a third. What stays internal is the
**rate card** — per-model provider prices, margins, and any figure from which
they could be derived. See [rule 37](../../rules/37-payg-credit-integrity.md).

### What "Unlimited" actually means

Unlimited chats and unlimited messages (`chatsPerDay` and `messagesPerDay` are
`null`) — but **not** unlimited money, and **not** an unlimited raw monthly token
allowance. That column previously read `null` while
`monthlyProviderCostCeilingMicroUsd` already stopped spend at $50, so `null`
never meant unlimited in practice; ADR-078 set it to the figure that was really
binding. Premium cloud spend stops at the $50/month fair-use boundary, after
which routing falls back to eligible cheap or local models and the user is told
plainly that the boundary was reached.
Continuing to accrue unbounded provider charges is never an option.

---

## 3. Product limits

| Plan      | Chats/day | Messages/day | Workspaces | Context packs | Memory items |
| --------- | --------: | -----------: | ---------: | ------------: | -----------: |
| Free      |         2 |           12 |          0 |             1 |            5 |
| Starter   |        10 |          100 |          1 |             5 |           50 |
| Plus      |        25 |          250 |          2 |            15 |          200 |
| Pro       |        75 |          750 |          5 |            50 |        1,000 |
| Team      |       250 |        2,500 |         15 |           200 |        5,000 |
| Scale     |     1,000 |       10,000 |         50 |         1,000 |       25,000 |
| Unlimited | unlimited |    unlimited |        200 |         5,000 |      100,000 |

Every limit is enforced on the backend. Hiding a control in the UI is a
usability affordance, never an access control.

---

## 4. Feature allowances

`PlanFeatureRule` replaces the boolean-only `Plan.allow*` columns, which could
not express "one lifetime use" or "ten per month". The booleans remain as
compatibility projections during the migration window; the rules are
authoritative.

| Plan                   | Compare      | Judge        | Research     | Critic       |
| ---------------------- | ------------ | ------------ | ------------ | ------------ |
| Free                   | 1 / lifetime | 1 / lifetime | 1 / lifetime | 1 / lifetime |
| Starter                | 10 / month   | 2 / month    | 2 / month    | 1 / month    |
| Plus                   | 30 / month   | 10 / month   | 10 / month   | 5 / month    |
| Pro                    | 150 / month  | 75 / month   | 50 / month   | 50 / month   |
| Team, Scale, Unlimited | enabled      | enabled      | enabled      | enabled      |

Workspaces are disabled on Free; memory and context packs are enabled on every
plan within the item limits above.

`PLUGIN_CALLS` (plugin tool calls, window `DAY`) is the metered feature behind the plugins module: Free 20, Starter 100, Plus 300,
Pro 1000, Team and Scale 5000, Unlimited no cap. The editable value is `Plan.maxPluginCallsPerDay` (`null` unlimited, `0`
disabled); its rule row is derived from it and written in the same transaction as the plan. See `apps/claw-auth-service/CLAUDE.md`.

`FILE_TRANSFORM` (a file made without AI: convert, edit, trim, merge, zip; window `DAY`; no tokens) is Free 20, Starter 60, Plus 150,
Pro 500, Team, Scale and Unlimited 2000. `FILE_GENERATION` (AI-written files) keeps its numbers. Both are rule rows with no plan
column; the plan API reads and writes them as `maxFileTransformsPerDay` and `maxFileGenerationsPerDay` (`null` no cap, `0` off,
absent = the plan has no rule). A plan with no rule uses `auth.fileTransformsPerDayDefault` (20) or
`auth.fileGenerationsPerDayDefault` (15), read live; sending `'DEFAULT'` in a plan update removes the rule. A failed run costs nothing, and
`auth.fileFailuresPerHour` (30) caps the failed runs of both features per user and hour. A failed file try that was our fault also gets its model tokens back
(ADR-319, 2026-12-23; `auth.fileTryRefundsPerHour` caps the refunds at 10 per user and hour).

`WEB_SEARCH` and `WEB_FETCH` are reserved by research-service and enforced (2026-11-30). All seven seeded plans
(free, starter, plus, pro, team, scale, unlimited) allow both without a cap. A plan with no rule for them is uncapped
too, and a new plan is created with the two uncapped rules. A `LIMITED` figure counts units: one per search provider
call (one search with four providers is four) and one per live page read, the crawler's robots.txt, feed and sitemap
reads included. Only delivered calls are counted. `WEB_EXTRACT` is enforced the same way (2026-11-30): one unit per
page extracted, given back when extraction returned no text; a refusal skips extraction and warns, the run completes.

### Thread allowance (ADR-242)

Two numbers on the plan, edited in the plan admin, and the **only** plan limits on Thread generation:
`maxThreadGenerationsPerMonth` (per UTC month) and `maxThreadGenerationsLifetime` (for the life of the account).
`null` is no cap, `0` is none, and both apply. A Thread is not counted against, or blocked by, the Research, Judge
or Critic allowances above; those stay chat's and the labs'.

| Plan                   | Per month | Lifetime |
| ---------------------- | --------- | -------- |
| Free                   | no cap    | 1        |
| Starter                | 1         | no cap   |
| Plus                   | 5         | no cap   |
| Pro                    | 50        | no cap   |
| Team, Scale, Unlimited | no cap    | no cap   |

An existing database is backfilled from its own Research, Judge and Critic rules, which is what bounded a Thread
before, and Threads already generated are counted. A new plan starts with no cap. A run that is released, or that
failed on our side, is given back.

### Deep research allowance (2026-12-17, not launched)

Two plan columns: jobs per UTC month (`null` no cap, `0` none) and job size (`STANDARD` or `LARGE`). Seeded: Free 5,
Starter 10, Plus 15, Pro 20 (Standard); Team 25 and Scale 30 (Large); Unlimited no cap (Large). A custom plan starts at
0 and Standard. Shown on plan cards only once Deep research is public (`deep_research.public`).

### Whole features per plan (ADR-242)

Live and Videos, Highlight Studio and Thread generation each have a plan state: `ENABLED`, `LOCKED` (off, upgrade
offered) or `HIDDEN`. Every existing and new plan starts `ENABLED`. The role must allow as well; administrators are
always allowed; platform switches still apply. Content already made stays readable and manageable.

### Daily chats and messages

`maxChatsPerDay` and `maxMessagesPerDay` count what the user did today (UTC), kept by chat-service in
`chat_daily_usage`. Deleting a thread or a message, rewinding or editing a prompt gives nothing back, in the web app
and the coding agent alike. The one return is a coding-agent start that could not be published: our failure.

### Reserve → consume → release

A trial is **held** before execution and only **spent** once the user actually
received a result. If execution fails first, the hold is **released**. Without
that cycle a provider outage would silently burn a Free user's only lifetime
Compare run.

The counter is a durable `FeatureUsageRecord` row keyed by
`(userId, feature, requestId)`:

- durable, so clearing the browser or switching device does not grant a second
  trial;
- keyed by request id, so a retry reuses its reservation rather than consuming a
  second run;
- `LIFETIME` allowances use a period-free key, so they never reset.

---

## 5. Model access

`Plan.modelAccessMode` replaces the unsafe legacy rule where an **empty**
`PlanModelAccess` array meant "unrestricted" — which silently exposed ULTRA-cost
models to every newly created plan.

| Mode                  | Meaning                                                                                                      |
| --------------------- | ------------------------------------------------------------------------------------------------------------ |
| `ALLOW_ALL`           | every model                                                                                                  |
| `DENY_ALL`            | no model                                                                                                     |
| `ALLOW_LIST`          | only the explicitly listed provider/model rows                                                               |
| `ALLOW_COST_CLASSES`  | only models whose registry class is permitted; explicit rows can narrow roles but never expand the class set |
| `LEGACY_UNRESTRICTED` | migration-window compatibility only                                                                          |

A model's class comes from its first price (registry lines `routing.access*`,
[ADR-344](../13-adr/adr-344-model-access-follows-the-price.md)) unless an administrator picks one.

Seeded classes:

| Plan                        | Cost classes                                    |
| --------------------------- | ----------------------------------------------- |
| Free, Starter               | `FREE`, `CHEAP`, `STANDARD`                     |
| Plus                        | `FREE`, `CHEAP`, `STANDARD`, `PREMIUM`          |
| Pro, Team, Scale, Unlimited | `FREE`, `CHEAP`, `STANDARD`, `PREMIUM`, `ULTRA` |

The versioned plan-catalog seeder moves existing built-in plans still using
`ALLOW_ALL` with an empty class list to these defaults. Explicit model-access
modes and non-empty administrator-edited class lists remain unchanged. An
unknown or incomplete policy **fails closed** for non-admin users. ADMIN bypass stays
explicit and audited.

In `ALLOW_COST_CLASSES` the admin model-access page saves only per-model overrides: a model with no
row is allowed whenever its class is. A row that switches a model off refuses it everywhere, automatic picks and bought
credit included ([ADR-350](../13-adr/adr-350-a-plan-shows-the-models-its-credit-can-afford.md), 2027-01-01).

One save carries at most 5,000 rows; see
[saving a plan's model list](../04-backend/service-guide-auth.md#saving-a-plans-model-list).

---

## 6. Atomic enforcement

Every reservation checks **all** of these in a single Redis Lua script:

daily / weekly / monthly weighted tokens · monthly provider-cost ceiling ·
concurrency · daily chats · daily messages

The two daily-count keys of this script receive no increments today. The daily chat and message limits are enforced
by chat-service in its own database (section 4, "Daily chats and messages").

Separate check-then-increment commands are **not** equivalent: two concurrent
requests can both read "one slot left" and both pass. Lua runs to completion
without interleaving, so the check and the increment are one atomic step.

Implementation notes that matter:

- **Check before mutate.** Every window is checked before any is incremented, so
  a rejection cannot leave a partial increment on an earlier window.
- **Counters advance even when unlimited.** Usage reporting and the
  reconciliation job need the real number, not a gap.
- **Release clamps at zero.** A double release must never drive a counter
  negative, which would hand out free quota.
- **`EXISTS` guards every write-back.** Writing to a missing key would recreate
  it without a TTL and leak the counter past its period; and when a period has
  rolled over between reserve and finalize, charging the _new_ period for the
  old period's usage would be wrong.
- **Unparseable reply fails closed.** A Redis fault rejects the request rather
  than waving it through.

### Period keys

All UTC, so a timezone change cannot reset a counter and two replicas in
different regions always agree:

| Window         | Key                                  |
| -------------- | ------------------------------------ |
| Day            | `YYYY-MM-DD`                         |
| Week           | ISO-8601 `YYYY-Www`                  |
| Month          | `YYYY-MM`                            |
| Billing period | the subscription's current period id |

The week key uses the **ISO week-year**, which can differ from the calendar year
at a boundary — `2027-01-01` belongs to `2026-W53`. Keying on the calendar year
would collide two distinct weeks once a year.

### Durable ledger

`WeightedUsageRecord` stores one row per execution (reservation id, request id,
provider, model, workflow, raw/cached/reasoning/output tokens, weighted tokens,
estimated and actual cost). It is deliberately a different grain from the
per-day `TokenUsageLedger` rollup, and it is the source the reconciliation job
rebuilds or verifies the Redis counters against.

---

## 7. Migration and seeding

Migrations and versioned seeds run at container start, but a completed seeder is
**never** executed twice. Two independent guards, because either alone is
insufficient:

1. A Postgres **advisory lock** serialises concurrent starters — without it two
   replicas booting together both read "not yet seeded" and both insert.
2. A **`SeedExecution`** row records name + version + checksum. The lock only
   orders the racers; this is what makes the second run a no-op.

A changed seed requires a **new version**. Editing a completed seeder and hoping
it re-runs is the exact failure mode this design prevents; the checksum turns
that mistake into a loud warning instead of silent drift.

### Existing plans are never clobbered

`free`, `pro` and `team` predate billing and may have been tuned by an
administrator. The seeder compares each row against the old system-seed
fingerprint:

- still matching → safely upgraded to the new baseline;
- edited → **left exactly as the administrator set it**, with only the new
  billing columns backfilled, and the preservation reported in the logs.

Pre-billing manual assignments become `MIGRATION` grants. They are **not**
converted into paid subscriptions — fabricating a payment that never happened
would corrupt every revenue report downstream.

### Verified behaviour

Proven against a real PostgreSQL 16 instance rather than asserted:

| Property                                  | Result                                       |
| ----------------------------------------- | -------------------------------------------- |
| First run applies the catalog             | 7 plans, 13 price versions, 49 feature rules |
| Second run                                | skipped (`already-completed`)                |
| Two concurrent runs                       | both skipped, no duplicate rows              |
| Second ACTIVE price for one plan+interval | rejected by the database unique index        |
| Administrator-edited `pro`                | quota and description preserved verbatim     |
| Untouched `free`                          | upgraded to the new baseline                 |
| `migrate deploy` twice                    | second run reports no pending migrations     |

---

## 8. Entitlement safety

A client can never assign itself a paid plan. `UserPlanAssignment.grantType`
records provenance and keeps an admin grant permanently distinguishable from a
paid subscription:

`PAID_SUBSCRIPTION` · `ADMIN_GRANT` · `PROMOTIONAL` · `MIGRATION` ·
`FREE_DEFAULT`

Paid entitlement arrives only through a verified billing event consumed via
`EntitlementInboxEvent`, whose unique `eventId` rejects redelivery and whose
`effectiveAt` lets a stale event be skipped rather than overwrite newer state.
An admin grant requires a reason and an issuing administrator, and must never
fabricate a payment transaction.

Media-generation models (image, video, speech, music) that the cost seed prices are exposed by policy and gated by the cost class of their seed row like any other model; see the connector service guide, "Exposure policy for media-generation models".

## Affordability rule (2026-12-30, off by default)

On top of cost classes, a plan can be limited to the models its monthly model credit buys enough tokens of
([ADR-350](../13-adr/adr-350-a-plan-shows-the-models-its-credit-can-afford.md)). The highest priced plan is exempt.
Unspent credit the user bought is added to the plan credit. On a cost-class plan it also opens single models outside
the class list, as long as that credit buys enough tokens of them and no administrator forced them off.
