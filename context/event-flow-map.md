# Event Flow Map

Review when an event contract or service producer/consumer changes. Last verified: 2026-10-04 (media section added 2026-12-24).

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

| Producer(s)                    | Event(s)                                                                                                                                                                                                                                                                                                                  | Consumer(s)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| connector, ollama              | `connector.synced`, `connector.updated`                                                                                                                                                                                                                                                                                   | routing, audit                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| connector                      | `connector.health_checked`                                                                                                                                                                                                                                                                                                | routing, audit                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| llamacpp                       | `llamacpp.model.loaded/unloaded/crashed`                                                                                                                                                                                                                                                                                  | routing, audit                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| memory                         | `memory.extracted/suggested/approved/rejected/redacted/forgotten`                                                                                                                                                                                                                                                         | audit (extracted)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| auth                           | `user.login/logout`                                                                                                                                                                                                                                                                                                       | audit                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| payment                        | `billing.subscription.*`, `billing.payment.*`, `billing.invoice.*`, `billing.refund.*`, `billing.entitlement.*`                                                                                                                                                                                                           | auth, audit                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| agent                          | `agent.capability.*` (12), `agent.session_*`, `agent.device_*`, `agent.token_*`, `agent.mobile_action`                                                                                                                                                                                                                    | audit                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| workspace                      | `workspace.sync.*`, `workspace_action.*`, `ai_action.*`, `workspace_connector.*`, `workspace.webhook.*`, `workspace.auto_suggest.*`                                                                                                                                                                                       | audit                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| file                           | `file.uploaded/chunked/deleted/failed`, `file.ocr_*`, `file.retention_expired`, `file.archive_expanded`; self-consumed jobs `file.transcribe_requested` and `file.video_process_requested` (+ `_completed` / `_failed`, batch 7)                                                                                          | audit                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| live (ADR-221)                 | `live.run_ended` (one per shared analysis run that stops; ids, timings, totals only, payload `LiveRunEndedPayload`)                                                                                                                                                                                                       | audit (planned; consumers must tolerate redelivery)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| live (Highlight Studio)        | `highlight.job_finished` (once per job that reaches a terminal state; payload `HighlightJobFinishedPayload`: ids, status, clip counts, timestamps), `highlight.publication_finished` (once per YouTube upload that ends; `HighlightPublicationFinishedPayload`: ids and status). Declared 2026-11-29, **no producer yet** | audit (planned; consumers must tolerate redelivery)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| plugin                         | `plugin.installed`, `plugin.uninstalled`, `plugin.invoked`, `plugin.server.registered`, `plugin.server.needs_review`                                                                                                                                                                                                      | audit                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| thread-generation              | `threads.generation_requested`                                                                                                                                                                                                                                                                                            | thread-generation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| auth                           | `user.deleted`                                                                                                                                                                                                                                                                                                            | every service that holds a user's data, ADR-293: file (files, entries, chunk sessions, published pages, ADR-266), chat (threads, messages, receipts, prompts, public shares, Redis keys), memory, research (cost rows kept anonymised), agent, workspace (revokes Google and Slack grants first), plugin, live (history and runs, then the Highlight data through `HighlightUserPurgePort`, one subscriber), threads (all Threads, public too), thread-generation, image, file-generation, payment (ledger kept anonymised, PayPal cancelled), routing, connector (nulls authorship), audit (feedback deleted, audit anonymised), client-logs, server-logs. Delivered three times (`round` 0, then +1 h and +24 h, same `eventId`): every consumer is idempotent |
| **all 20 non-health services** | **`log.server`**                                                                                                                                                                                                                                                                                                          | **server-logs**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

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

## Incident intake (incident-service, ADR-229, 2026-12-23)

Optional in production (`CLAW_INCIDENT_SERVICE`, off by default). Ids and counts only on the bus: never report text.

| What                     | Producer → Consumer                   | Notes                                                                                                                        |
| ------------------------ | ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `user.deleted`           | auth → incident                       | `IncidentAccountDeletionConsumer`: deletes the account's keys, events and groups. Auth sends it at 0, 1 h and 24 h only      |
| `incident.events.stored` | incident → incident (own queue + DLQ) | Event ids after a batch is stored; the grouping consumer claims rows, so a repeat counts once. The sweep re-queues lost ones |

A stopped service misses `user.deleted`: a long stop loses an erasure, so intake is closed with the kill switches, not by stopping
the container ([runbook](../docs/11-runbooks/runbook-incident-service.md)).

## Deep research jobs (research-service, ADR-307)

| What                                       | Producer → Consumer | Notes                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------------------------ | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `audit.event` resource `deep_research_job` | research → audit    | Up to four lines per job: start (CREATE), then charge or refund, and finish (UPDATE; status, stop reason, pages read and sources, once per job, not repeated by a late report). Ids, codes, counters and a price only. There is no separate finished event (removed 2026-12-17: it had no consumer). Stored by audit-service's `AuditEventConsumer` since 2026-12-22 (listed detail keys only, one row per event). |

The hold and the charge are HTTP calls to auth-service (`admit`, `settle`), not events: a bus message can be lost, and
money must not be.

## Deep research hand-over (ADR-307, 2026-12-17)

| What                              | Producer → Consumer | Notes                                                                                                                                                                                                                                                                                                                                                                                   |
| --------------------------------- | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `research.deep_job.sources_ready` | research → chat     | Ids and counters only, published after the job is saved as `WRITING`; the worker sweep re-sends it until the broker confirms, so a consumer sees repeats (idempotent). On by default (`research.deepHandover.enabled`). Chat reads `GET /api/v1/internal/research/deep/jobs/:id/evidence` and answers `POST .../report` with `outcome` `WRITTEN` or `FAILED`; the first `WRITTEN` wins. |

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

### research.deep_job.sources_ready (ADR-307)

Published by research-service when a Deep research job has its sources. chat-service `DeepResearchReportConsumer` writes the report with the job model (through the token chokepoint) and calls back `POST /internal/research/deep/jobs/:id/report`. One replica gets each event (per-service queue); a Redis done marker and lock make a replay or a second replica a no-op.

### research.deep_job.priced_sources_ready (2026-12-30, nothing sends it yet)

The same moment for a job whose `pricePolicyVersion` is above 1, with that number in the payload (`DeepResearchPricedSourcesReadyPayload`).
It has its own name so that a chat-service image from before the rule, which has no queue for the name, can never write the report.
chat-service subscribes from this release on, so the queue exists before the first one is sent. The report writer handles it like the event
above, but the job pays: each model call needs a grant from research-service (`.../report-calls`). Without one it calls no model, writes an
error line and acks. research-service sends again until a report comes back and ends the job without one, all returned, if none does.

## File requests and deliveries (ADR-318, ADR-321, 2026-12-22)

No new event. Two payloads carry more:

- `message.created.fileManifest` (chat → routing): names and types of the chat's files, links and last answer, under handles
  such as `ATT1`, and the question chat asked last. Never an id, a password, the query part of a link or any content.
- `message.routed.turnIntent.file` (routing → chat): the file request, only when a manifest came. An older service on either side
  ignores the field, and the older steps run.

workspace-service publishes `audit.event` for each confirmed delivery (channel, size, origin, outcome; no address, no name).
audit-service stores it, as above. File jobs themselves are HTTP calls and one database table, not events.

## A request handed to an attached app (2026-12-25)

No new pattern. `message.created.attachedAppTurn` (chat → routing, optional boolean): the message names an app attached
to it as the one to do the work, so routing starts no image or file maker. Absent reads as false. Either service may be
old during a rollout: an old routing-service ignores the field (the maker can still be picked, as before, only for the minutes of a
rollout; accepted), an old
chat-service never sends it. Agent runs take no attachment and do not send it.

## Video, voice and vendor tools (2026-12-24)

No new RabbitMQ pattern. Built, never run end to end. One payload carries more:

- `message.routed.turnIntent.media` (routing → chat): `VideoMediaIntentPayload` (seconds, shape, height, style, look, voice,
  voiceLanguage, music, source), only on a VIDEO turn. An older service on either side ignores the field and the single-clip path runs.
  Contract: `packages/shared-types/src/events/event-payloads.type.ts`.

Everything else is HTTP and database rows, not events: chat → image-service `video-projects` (limits, create, get), image-service →
file-service `compose`, every paid step → auth-service credit (hold, settle, release, `media-quote`, `job-refund`). A hold nobody
settles is released by the credit sweeper (a job in auth-service, no event), and a late settle is a row in `credit_late_settles`.
The progress of a video card is a poll of `GET /api/v1/video-projects/:id`, not an SSE stream.
