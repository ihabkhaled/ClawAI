# ADR-242: One feature-access rule for Live, Highlights and Thread generation, and a Thread allowance of its own

- Status: Accepted (2026-11-30). Contract, auth-service, threads-service, thread-generation-service and
  live-service (Live and Highlight Studio) are built and proved on the local stack; not deployed. The web app is
  still in progress.
- Reason: owner order 2026-11-30. Each whole feature must be switchable per plan and per role, without an
  environment variable. Public Thread reading, comments, likes and shares are never switched off. A later owner
  decision the same day: only the plan's Thread numbers limit Thread generation.
- QA: [feature-access-auth](../qa-evidence/2026-11-30-feature-access-auth.md),
  [threads-generation-access](../qa-evidence/2026-11-30-threads-generation-access.md),
  [live-highlight-access](../qa-evidence/2026-11-30-live-highlight-access.md).
- Amends [ADR-159](adr-159-clawai-threads-two-service-architecture.md) (what a Thread reserves) and
  [ADR-174](adr-174-threads-refuses-what-cannot-succeed-before-it-queues.md) (how a budget refusal is explained),
  and closes the open points of
  [ADR-240](adr-240-a-role-change-is-one-locked-write-that-ends-the-sessions.md).

## Context

- `LIVE_USE` was checked by no backend. `HIGHLIGHTS_USE` blocked reading a user's own content. Thread generation
  had a permission check only. No plan could switch any of the three off.
- A Thread reserved one `RESEARCH_MODE`, one `JUDGE_MODE` and one `CRITIC_REVIEW` run. Those rules are shared
  with chat and have no admin editor, so an administrator could not set how many Threads a plan includes, and a
  plan made in the admin editor (no such rule) could not generate a Thread at all.

## Decision

1. **One rule, one pure function** (`@claw/shared-types`, `resolveFeatureAccess`):
   `allowed = platformOpen AND (isAdmin OR (role has the permission AND plan state == ENABLED))`.
   It gates **new work only**. Reading, downloading, unpublishing and deleting what a user already made, and
   every public Thread route, are never passed through it.
2. **The plan state has three values:** `ENABLED`, `LOCKED` (off, shown with an upgrade offer), `HIDDEN` (off,
   not shown). The administrator picks per plan. A role denial is always `HIDDEN`. A missing value is `HIDDEN`.
3. **Stable refusals:** `FEATURE_NOT_PERMITTED` (role), `FEATURE_NOT_IN_PLAN` with `featureState`,
   `FEATURE_PLATFORM_CLOSED`, and `FEATURE_ACCESS_UNAVAILABLE` (503: access could not be checked; never a 403 and
   never the default plan).
4. **Entitlements carry the plan's state only** (`featureAccess`), plus the two Thread numbers in `plan.limits`.
   Each service adds the role and its own platform switch through `resolveEntitlementFeatureAccess`. An
   administrator is sent all `ENABLED`; a user with no plan all `HIDDEN`.
5. **Rollout backfills `ENABLED`** on every plan, and new plans default to `ENABLED`. Custom roles that people
   hold are given `LIVE_USE`, because it becomes enforced. System roles are not touched.
6. **The Thread allowance is two plan columns, and they are the only plan numbers that limit a Thread:**
   `max_thread_generations_per_month` (per UTC month) and `max_thread_generations_lifetime` (for the life of the
   account). `null` = no cap, `0` = none, both apply, both are edited in the admin plan API. The research, judge
   and critic rules are neither counted nor checked for a Thread, and are unchanged for chat and the labs.
   - **Why two numbers:** Free allowed one Thread for life. A monthly number cannot say that.
   - **Counting** (`ThreadAllowanceService`, `reserveWithinCaps`): one `THREAD_GENERATION` usage row per job,
     both caps checked and the row written in one transaction under an advisory lock per user and feature. The
     month counts every run of the UTC month. The lifetime counts only runs reserved while the plan had a
     lifetime cap (the row's window is `LIFETIME`), so Threads made on a paid month never use up the lifetime
     number of the plan a user returns to, as before. An administrator's runs are recorded and never counted.
   - A `RELEASED` or `PLATFORM_FAILED` close, a failed budget write and the stale-budget sweeper give the run
     back. Past the daily platform-refund cap (5, ADR-162 addendum) a platform failure closes as `FINALIZED`
     and counts, unchanged.
   - There is no `THREAD_GENERATION` feature rule. The usage view builds that row from the two columns and shows
     the cap that leaves the least.
   - A plan made in the admin editor starts with no cap, so it generates as soon as its state is `ENABLED`.
7. **Rollout of the allowance** (migration `20261130220100`, computed from each database's live rows):
   - monthly = the smallest of: a `DISABLED` rule 0; `LIMITED` `MONTH` or `BILLING_PERIOD` as it is; `WEEK` x 6;
     `DAY` x 31. Lifetime = the smallest `LIMITED` `LIFETIME`. No such rule = no cap.
   - Threads already generated are copied into the new counter (delivered or still running; a released or
     platform-failed job counts nothing), so nobody gets a second "lifetime" Thread. A job running during the
     rollout gets its old holds back.

   | Plan (catalog rules)   | Per month | Lifetime | What bounded it before         |
   | ---------------------- | --------- | -------- | ------------------------------ |
   | Free                   | no cap    | 1        | research, judge, critic 1 life |
   | Starter                | 1         | no cap   | critic 1 a month               |
   | Plus                   | 5         | no cap   | critic 5 a month               |
   | Pro                    | 50        | no cap   | research and critic 50 a month |
   | Team, Scale, Unlimited | no cap    | no cap   | no limited rule                |

8. **Admin protection covers custom roles.** Deactivate, reactivate, activate, status change, ban, unban,
   password set, temporary password and session management of an account whose role is administrator-class
   (ADMIN enum, any `ADMIN_*`, or `PLUGINS_ADMIN`) need the super administrator. A status other than `ACTIVE`
   set through `PATCH /users/:id` revokes every session.
9. **Refusal fields reach the wire.** auth's exception filter forwarded only `message` and `code`, so
   `THREAD_ALLOWANCE_UNAVAILABLE` never carried `feature`, `used`, `limit` or `window` and generation always showed
   its generic refusal. The filter now copies `feature`, `reason`, `featureState`, `used`, `limit`, `window` for
   the allowance and feature codes only, field by field.
10. **threads-service stops explaining budget refusals from plan flags.** Every refusal now names its own cause,
    so `explainBudgetDenial` and the research, judge and critic flag list are gone. A 403 that names no cause
    keeps the code `THREAD_GENERATION_NOT_IN_PLAN` with a sentence that names no mode.

## Alternatives rejected

- **A boolean per plan:** cannot express "hidden" against "locked with an upgrade offer".
- **Keeping the older rules beside the new number:** the number could then only lower a plan; the owner rejected it.
- **A monthly number alone:** it would turn Free's one Thread for life into one a month.
- **A derived `THREAD_GENERATION` feature rule:** one rule row cannot hold two caps, and an older auth-service
  cannot read the new enum value in the rule table its public catalog lists.
- **A new environment variable or a settings table:** the numbers belong to the plan row the administrator edits.

## Consequences

- **Two deliberate widenings.** A plan with none of the three older rules (made in the admin editor) could not
  generate before and now can, with no cap until an administrator sets one. And a user who spent a research, judge
  or critic run in chat no longer loses a Thread to it. List the plans in the first group before deploying:
  `select slug from plans p where lifecycle_status = 'ACTIVE' and not exists (select 1 from plan_feature_rules r
where r.plan_id = p.id and r.feature in ('RESEARCH_MODE','JUDGE_MODE','CRITIC_REVIEW'));`
- A Thread no longer reduces a user's chat research, judge or critic allowance. History is not refunded.
- `DAY` and `WEEK` rules (none seeded) become a monthly figure, which allows a faster burst than before.
- A non-administrator with no plan is refused new Thread work (`FEATURE_NOT_IN_PLAN`); before, it was counted
  and allowed. Check before deploying:
  `select count(*) from users where role <> 'ADMIN' and active_plan_id is null;`
- The Free plan's money meter and the job's spend cap still bound the cost of a Free Thread (ADR-162).
- Deploy auth-service before any consumer: an older payload has no `featureAccess`, which reads as `HIDDEN`.
  Roll consumers back first. The columns are additive and an older image ignores them. The migration also writes
  `THREAD_GENERATION` usage rows; expect an older auth-service's admin usage statistics to fail on that enum
  value until those rows are deleted. Not tested with an older image.
- Plan changes are logged as `plan_feature_access_changed` (actor, plan, before, after) in the server logs, like
  other plan edits. They are not rows in audit-service.

## Not covered

- The web app (hiding and locked states, translated refusals, the admin fields): in progress.
