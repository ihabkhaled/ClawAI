# 2026-12-15 - Highlight failures are named, and a limit of ours never fails a job (ADR-305)

- **What broke:** production job `cmxn4j8s501je01p23kqjgggz` failed at JUDGE as `HIGHLIGHT_MODEL_QUORUM`. Judge replies were cut off at exactly 4096 output tokens, were booked as the user's unusable replies, filled the 1 USD daily unpaid cap and made every later pick `HIGHLIGHT_CAPACITY`.
- **Fix:** a cut-off reply is asked once more with twice the output room and is booked to no user and no model strike (`HIGHLIGHT_MODEL_REPLY_CUT_OFF` if it still fails). The daily unpaid cap is now the policy setting `unpaidDailyLimitMicroUsd` (default 1,000,000), admins never reach it, and a user over it is served by the platform-paid path (`HIGHLIGHT_UNPAID_LIMIT_REACHED` logged), so no job dies of it.
- **New:** `highlight_jobs.failure_reasons` (migration `20261215120000_highlight_failure_reasons`) lists the failed stages with code, side (`USER` / `SYSTEM`), pick and count. The owner job view and the admin job view carry `failureReasons`; the side table is `highlightFailureSideOf` in `@claw/shared-types`.
- **Not changed:** `failure_code`, the monthly job quota (a system code never counts), the continue route.
- **Frontend still to do:** translations of the two new codes, a reasons list by side on the job page, the policy field in the admin editor.
- **Proof:** `highlight-unusable-reply-money.spec.ts`, `highlight-unpaid-limit-platform-path.spec.ts`, `highlight-failure-reasons.spec.ts`, `highlight-engine-pipeline.spec.ts`, `highlight-failure-side.spec.ts`, run in a Linux container (vitest cannot run on this Windows host).

## Added: a system failure opens a feedback ticket by itself

- **What:** when a Highlight job ends FAILED with a SYSTEM-side code, the team gets one system feedback ticket (`Highlight job failed: <code>`) listing job, plan, stage, code, side, provider, model and count. USER-side failures (plan, credit, limit, the user's own video) open none.
- **How:** new event `highlight.job_failed` (`HighlightJobFailedPayload` in `@claw/shared-types`), sent by `HighlightFinishedDeliveryService` (live-service API role) in the finished-event pass, so it is retried from the marker. It is not sent from the engine's `fail()` because the worker holds no RabbitMQ client. audit-service `HighlightJobFailedConsumer` creates the ticket through `createSystemTicket`, key `highlights-generation:<jobId>`, so a redelivery finds it.
- **Safe fields only:** codes, counts and pick provider/model names; no prompt, URL, text, e-mail, key or provider text.
- **Not changed:** the finished event, the user notification, the job's outcome (a publish error never changes it).
- **Proof:** `highlight-finished-publisher.spec.ts`, `highlight-job-failed.consumer.spec.ts`, `highlight-failure-ticket.utility.spec.ts`.

## Review follow-up (2026-12-15)

- A cut-off reply row keeps `absorbed_user_id` (it counts toward the user's daily limit and admins see whose it is); still no strike. Over the limit the platform path takes the call, so the job never fails. Cut-off detection (`billed >= room`) can miss a Gemini cut-off because chat's answer has no finish reason: it fails safe (an unreadable reply is still asked again).
- Mongo cache capped in both compose stacks after the v1.299.1 build killed mongod (see the overloaded-by-builds runbook).
