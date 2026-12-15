# ADR-305: A Highlight failure is named for the user and the admin, and a limit of ours never fails a job

- Status: Accepted (2026-12-15)
- Amends: [ADR-250](adr-250-unusable-model-replies-are-the-platforms-cost.md) (the daily unpaid cap, what counts as unusable), [ADR-255](adr-255-a-failed-judge-is-replaced-not-failed.md) (a cut-off reply may be replaced)
- Owner order (2026-12-15): Highlights must almost never fail. When the cause is ours, bypass and fix it without blocking the job; when it is the user's (plan, credit, daily limit, their video), say so plainly. Every failure names its exact reason, for the user (translated by code) and for admins (technical detail).

## Context

Production job `cmxn4j8s501je01p23kqjgggz` (admin owner) failed at JUDGE with `HIGHLIGHT_MODEL_QUORUM`:

1. Judge replies from two picks had `output tokens == 4096` exactly (`HIGHLIGHT_JUDGE_CALL_MAX_OUTPUT_TOKENS`): the JSON verdict was cut off by OUR limit.
2. Each was booked as an unusable reply (`absorbed:` rows, about 0.36 USD each), so the user passed the 1 USD daily unpaid cap and `refusalFor` refused EVERY later pick with `HIGHLIGHT_CAPACITY`.
3. All judge units failed and the job ended with the generic quorum code. Nobody could tell which pick failed, why, or whose side it was.

## Decision

1. **A cut-off reply is ours.** A reply that cannot be read and whose billed output (completion plus hidden thinking) reached the output room the call asked for is `cut off`. The picked call asks once more (the existing repair attempt) with `HIGHLIGHT_CUT_OFF_RETRY_FACTOR` (2) times the room, never above `HIGHLIGHT_MODEL_MAX_OUTPUT_TOKENS` (32,768, chat's own ceiling). The retry's chat hold and live's reservation are both sized at the larger room, so they stay consistent. A cut-off dial is booked with `systemFault`: the platform pays and the row stays in its daily books, and it keeps `absorbed_user_id` (security review 2026-12-15: the cost stays the user's in the daily books and admins can see whose it is; over the cap the platform path takes the next call, so nothing fails) with `unusable_reply = false` (no strike against the model). A second cut-off fails the call with `HIGHLIGHT_MODEL_REPLY_CUT_OFF`, still a pick fault so ADR-255 may replace the model. The same on the platform-paid path.
2. **The daily unpaid cap never fails a job.** It is the Highlight policy's optional `unpaidDailyLimitMicroUsd` (default 1,000,000; bounds 0 to 1e12; an audited, versioned admin setting, absent = default). `HighlightAbsorbedCostManager.dailyLimitReached` replaces the cap check inside `refusalFor` (which now keeps only the per-job strikes). An admin plan never reaches it. For any other user, once reached, the call goes through the platform-paid path (`HighlightPlatformPickManager`: chat with `platformPaid: true`, user charged nothing, the platform's daily budget in the billed bucket) and `HIGHLIGHT_UNPAID_LIMIT_REACHED` is logged. The platform's daily budget is the only brake left on that path; when it is spent the call is a transient `HIGHLIGHT_CAPACITY` (retried), as before.
3. **Named failures.** `highlight_jobs.failure_reasons` (nullable JSONB, additive migration `20261215120000_highlight_failure_reasons`, written by the engine in the same fenced write as `failure_code`) holds at most 24 entries `{stage, code, side, provider, model, count}`, built from the failed units of the stages that failed. Codes and the pick's own names only: never provider text, a prompt or a key. `failure_code` is unchanged for old clients. The owner job view carries `failureReasons: {stage, code, side, count}[]` (no provider or model); the admin job view carries the same with `provider` and `model`.
4. **One side table.** `HIGHLIGHT_USER_SIDE_ERROR_CODES` and `highlightFailureSideOf(code)` in `@claw/shared-types` decide `USER` (plan, credit, daily or monthly limit, the user's own video or link) or `SYSTEM` (everything else, also a code nobody classified).
5. **A system-side failure never costs the user a job.** The monthly quota counts only `HIGHLIGHT_USER_CAUSED_FAILURE_CODES` and `continue` refuses only `HIGHLIGHT_NOT_CONTINUABLE_FAILURE_CODES`; the new codes are in neither, and a spec pins it. The refund trigger and the continue route are unchanged.

## Consequences

- A retry with more output room can cost the platform a second dial per cut-off batch; the user is charged only for the usable reply. The retry's reservation is checked against the job's approved maximum like any other, so a job already at its maximum pauses as before.
- A user over the unpaid limit now costs the platform the whole price of their picks for the rest of the day (bounded by `platformDailyBudgetMicroUsd`). Set `unpaidDailyLimitMicroUsd` lower to bring more of the day's work into this path, or raise it to keep the old behaviour longer.
- A `UNPAID_LIMIT_REACHED` reason is recorded as a log line only (the job does not fail, so no job column is written).
- Frontend: translate the two new codes, show `failureReasons` by side, and add the policy field to the admin editor (the bounds come from the server).
