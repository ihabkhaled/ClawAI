# Event Flow Map

Review when an event contract or service producer/consumer changes. Last verified: 2026-10-04.

The RabbitMQ event model. Ground truth: `.ai/manifests/event-graph.json`
(producers/consumers, heuristically inferred — verify in code) and
`rabbitmq-events.json`. Contract source: the `EventPattern` union in
`@claw/shared-types`.

## The bus

- **One durable topic exchange: `claw.events`**, with a **DLQ + 3 retries with
  backoff**, provided by `@claw/shared-rabbitmq`.
- **166 event patterns** are registered (`.ai/BOOTSTRAP.md`). Routing keys are
  dotted (`message.routed`, `connector.synced`, `workspace.sync.run_completed`).
- Adding an event: **add the pattern to `@claw/shared-types` first**, then
  publish in the producing service (in a service/manager, never a controller),
  then add a non-swallowing consumer. **Every producer needs a documented
  consumer.**

## The two hubs

- **`audit-service` — the universal sink.** It consumes nearly every lifecycle
  event: `user.login/logout`, `connector.*`, `file.*`, `memory.extracted`,
  `routing.*`, `llamacpp.*`, `agent.capability.*`, `ai_action.*`,
  `workspace.sync.*`, `workspace_action.*`, `message.completed`.
- **`routing-service` — the runtime consumer.** It consumes signals that change
  routing: `message.created`, `message.completed`, `connector.synced`,
  `connector.health_checked`, `model.pulled`, `model.deleted`,
  `llamacpp.model.loaded/unloaded/crashed`, and routing profile / circuit-breaker
  events. It publishes `message.routed` back to `chat-service`.

## Core runtime chain

```
chat  --message.created-->      routing
routing --message.routed-->     chat
chat  --message.completed-->    routing, memory, audit
```

## Fan-in / fan-out highlights

| Producer(s)                    | Event(s)                                                                                                                                                                                                                                                                                                                  | Consumer(s)                                                                                                                                                                                                                                 |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| connector, ollama              | `connector.synced`, `connector.updated`                                                                                                                                                                                                                                                                                   | routing, audit                                                                                                                                                                                                                              |
| connector                      | `connector.health_checked`                                                                                                                                                                                                                                                                                                | routing, audit                                                                                                                                                                                                                              |
| llamacpp                       | `llamacpp.model.loaded/unloaded/crashed`                                                                                                                                                                                                                                                                                  | routing, audit                                                                                                                                                                                                                              |
| memory                         | `memory.extracted/suggested/approved/rejected/redacted/forgotten`                                                                                                                                                                                                                                                         | audit (extracted)                                                                                                                                                                                                                           |
| auth                           | `user.login/logout`                                                                                                                                                                                                                                                                                                       | audit                                                                                                                                                                                                                                       |
| payment                        | `billing.subscription.*`, `billing.payment.*`, `billing.invoice.*`, `billing.refund.*`, `billing.entitlement.*`                                                                                                                                                                                                           | auth, audit                                                                                                                                                                                                                                 |
| agent                          | `agent.capability.*` (12), `agent.session_*`, `agent.device_*`, `agent.token_*`, `agent.mobile_action`                                                                                                                                                                                                                    | audit                                                                                                                                                                                                                                       |
| workspace                      | `workspace.sync.*`, `workspace_action.*`, `ai_action.*`, `workspace_connector.*`, `workspace.webhook.*`, `workspace.auto_suggest.*`                                                                                                                                                                                       | audit                                                                                                                                                                                                                                       |
| file                           | `file.uploaded/chunked/deleted/failed`, `file.ocr_*`, `file.retention_expired`, `file.archive_expanded`; self-consumed jobs `file.transcribe_requested` and `file.video_process_requested` (+ `_completed` / `_failed`, batch 7)                                                                                          | audit                                                                                                                                                                                                                                       |
| live (ADR-221)                 | `live.run_ended` (one per shared analysis run that stops; ids, timings, totals only, payload `LiveRunEndedPayload`)                                                                                                                                                                                                       | audit (planned; consumers must tolerate redelivery)                                                                                                                                                                                         |
| live (Highlight Studio)        | `highlight.job_finished` (once per job that reaches a terminal state; payload `HighlightJobFinishedPayload`: ids, status, clip counts, timestamps), `highlight.publication_finished` (once per YouTube upload that ends; `HighlightPublicationFinishedPayload`: ids and status). Declared 2026-11-29, **no producer yet** | audit (planned; consumers must tolerate redelivery)                                                                                                                                                                                         |
| plugin                         | `plugin.installed`, `plugin.uninstalled`, `plugin.invoked`, `plugin.server.registered`, `plugin.server.needs_review`                                                                                                                                                                                                      | audit                                                                                                                                                                                                                                       |
| thread-generation              | `threads.generation_requested`                                                                                                                                                                                                                                                                                            | thread-generation                                                                                                                                                                                                                           |
| auth                           | `user.deleted`                                                                                                                                                                                                                                                                                                            | plugin (purges the user's installs, consents, credentials, invocations); live (history and runs, then the Highlight data through `HighlightUserPurgePort`, one subscriber); file (removes the account's files and published pages, ADR-266) |
| **all 20 non-health services** | **`log.server`**                                                                                                                                                                                                                                                                                                          | **server-logs**                                                                                                                                                                                                                             |

## `log.server` (the logging pipeline)

Every service's Pino logger publishes `log.server`; `server-logs-service`
persists to MongoDB (TTL 30 days). This is automatic plumbing — no per-service
wiring. Producers of `log.server` per the graph: agent, audit, auth, chat,
client-logs, connector, file, file-generation, image, llamacpp, memory, ollama,
payment, plugin, research, routing, server-logs, thread-generation, threads, workspace (20 total).

## Declared-but-not-yet-wired

Some patterns exist in the contract with producers but no durable consumer yet
(e.g. several `context_pack.*`, `memory.*`, the 12 `runtime.progress.*`
patterns). The `runtime.progress.*` family flows over **in-process SSE today**;
durable RabbitMQ publishing of those is on the backlog (`CLAUDE.md` runtime
-progress notes). The `event-graph.json` `consumers: []` entries flag exactly
these.

## Rules

- Handlers must **never swallow errors silently** — log and let retry/DLQ do its
  job.
- Publish from services/managers, not controllers.
- The pattern lives in `@claw/shared-types` before any producer/consumer code.
- Validation lane for event changes:
  `cd packages/shared-types && npm run typecheck` then `npm run affected:test`
  (the rabbitmq-event pack in [task-router.md](task-router.md)).

## Highlight Studio (live-service, 2026-11-29)

The patterns and payloads are in `@claw/shared-types` (`highlight-events.types.ts`); the producers (the jobs and YouTube
packages) are not built yet. Ids, status and counts only: never a URL, title, transcript or token.

| What                                                                                                   | Producer → Consumer               | Notes                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------------------------------------------------------ | --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `highlight.job_finished`                                                                               | live → audit                      | Once per job at a terminal state, retried from a pending marker (`finishedEventPendingAt` on the job), so a consumer sees repeats.                                                                                                                                                                                                             |
| `highlight.publication_finished`                                                                       | live → audit                      | Once per YouTube upload that ends (PUBLISHED, FAILED, OUTCOME_UNKNOWN, CANCELLED).                                                                                                                                                                                                                                                             |
| `user.notification_requested` kinds `HIGHLIGHTS_READY`, `HIGHLIGHTS_FAILED`, `YOUTUBE_REAUTH_REQUIRED` | live → auth (in-app, email, push) | `params` is `{ readyCount }`, plus `availableUntil` (ISO) on `HIGHLIGHTS_READY` (ADR-249); never a title or link. `HIGHLIGHTS_FAILED` only for a job that ended FAILED (never cancel or delete). Dedupe keys `hl:<jobId>:finished` and `hl-yt-reauth:<accountId>:<tokenVersion>`.                                                              |
| `user.deleted`                                                                                         | auth → live                       | One subscriber (`AccountDeletionConsumer`): Live deletes its data, then calls the optional `HighlightUserPurgePort`. A failing purge fails the event and the broker retries (3 retries, then the DLQ). Never add a second subscriber for this pattern in live-service: both would share one queue and each would see about half of the events. |

## PAYG connector credit (ADR-078)

| Pattern                          | Producer → Consumer | Why it exists                                                                                                                  |
| -------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `billing.credit.topup_succeeded` | payment → auth      | Money in. Enqueued in the SAME transaction as the charge; auth grants via the existing inbox, keyed on the envelope `eventId`. |
| `billing.credit.topup_reversed`  | payment → auth      | Refund or chargeback. Auth clamps to the UNSPENT purchased balance; the wallet never goes negative.                            |
| `credit.balance.low`             | auth → audit        | 80% / 95% thresholds, each also carrying an absolute floor.                                                                    |
| `credit.balance.exhausted`       | auth → audit        |                                                                                                                                |
| `credit.grant.renewed`           | auth → audit        | Period roll: grant reset, unused grant swept.                                                                                  |
| `routing.model_cost.published`   | routing → auth      | Busts auth's 300 s rate cache so an admin repricing applies on the next request, not at the end of the TTL.                    |

**Boot order is load-bearing.** `RabbitMQService.publish` does not set
`mandatory`, and queues are asserted by the CONSUMER at boot. If payment drains
a credit event before auth has ever subscribed, the broker discards it, the
outbox row is marked PUBLISHED, and **no DLQ receives anything** — the money is
taken and no credit is granted. **auth-service must be healthy before
payment-service starts.** See `docs/11-runbooks/runbook-payg-credit.md`.
