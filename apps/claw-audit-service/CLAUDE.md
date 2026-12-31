# Claw Audit Service - Development Rules

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../rules/65-akinator-runs-on-every-change.md)).**

## Service Overview

This is the Audit microservice for the Claw platform. It owns audit logs and usage ledger entries. Uses MongoDB via Mongoose (NOT Prisma).

## Ownership

- **Audit Logs**: Record and query audit trail entries
- **Usage Ledger**: Track resource usage across the platform

## Tech Details

- **Port**: 4007
- **Database**: MongoDB (`claw_audit`) via Mongoose
- **Cache**: Redis (shared)
- **Message Broker**: RabbitMQ (shared)

## Collections Owned

- `audit_logs`
- `usage_ledger`

## Baseline rules

Baseline rules for every backend service (commands, absolute rules, declarations, library wrapping, Docker rebuild, workflow phases, checklists, output format): [docs/04-backend/backend-service-baseline.md](../../docs/04-backend/backend-service-baseline.md). This file adds only what is specific to `claw-audit-service`.

## Llamacpp event consumption

`LlamacppAuditConsumer` (`src/modules/audits/consumers/llamacpp.consumer.ts`) subscribes to all 11 `LLAMACPP_*` event patterns published by `claw-llamacpp-service`:

- `binary.installed` (LOW), `binary.updated` (MEDIUM)
- `pull.started` (LOW), `pull.completed` (LOW), `pull.failed` (HIGH)
- `pull.progress` — **intentionally suppressed** (high-frequency event; final outcome is captured by `completed`/`failed`)
- `model.loaded` (LOW), `model.unloaded` (LOW), `model.crashed` (HIGH)
- `weights.deleted` (HIGH)
- `preflight.overridden` (MEDIUM, captures `userId` from payload — never `'system'`)

All rows written under `entityType = LLAMACPP_AUDIT_ENTITY_TYPE = 'llamacpp_model'`. Wired in `audits.module.ts`.

`VideoProcessAuditConsumer` (`src/modules/audits/consumers/video-process.consumer.ts`, 2026-09-29) subscribes to file-service's `file.video_process_requested` / `_completed` / `_failed` and writes `entityType = 'file'` rows (actions `file.video_process_*`, LOW / LOW / ERROR). Details hold structural facts only: never the filename, transcript, or free-text `reason` (it can echo user content) — only `reasonCode`. A failed write is logged and swallowed, like the other file handlers.

## Feedback: two doors (ADR-141, 2026-10-01)

`POST /feedback` is guarded and snapshots the author's full name (via auth-service
`/internal/users/:id/identity`, `UserIdentityClient`, best effort). `POST /feedback/public`
is `@Public`: honeypot, per-IP and per-email Redis limits (`FeedbackRateLimitRepository`,
fails open), no attachments, uniform `201 {id}`, client address from `X-Real-IP` only.
Never echo the email, never read a client-sent user id/role, never reveal account state
(rule 43). Tickets carry `source`, `reporterName`, `reporterEmail`; `userId` is null for
public ones, so any `userId`-scoped code must tolerate that. nginx zone `public_feedback`
lives in `nginx.conf` and `nginx.distributed.conf.template`.

Admin (2026-12-25): the "All" list excludes `ARCHIVED`; search is an escaped substring match (`isAdminList`).
`PATCH /feedback/admin/status` changes up to 100 tickets through `changeStatus` itself, so rules and history stay the same.
Platform-raised tickets read `system@claw-ai.co` (`SystemReporterEmailMigration` rewrites old rows, only ones the platform
created). It is a label: no account has it and nothing mails it, or any reporter.

## Feedback text is read in linear time (2026-11-29, rules/69)

Public feedback is anonymous (up to 20,000 characters) and `toSearchText` runs on every ticket, public or signed in. Its
image, link, blockquote and tag steps used patterns that re-read the rest of the text from every unclosed `[`, `![`, `<` or
blank-line start (200,000 characters: 13 to 25 s of blocked event loop). They are forward scans with the same results:
`modules/feedback/utilities/markdown-link-unwrap.utility.ts`, `blockquote-marker.utility.ts`, `angle-tag.utility.ts`. The
spec compares the old steps with the new on 60,000 generated texts (the tag step against recorded results, since a tag
pattern is not kept in a test) and times 200,000 hostile characters (budget 500 ms). The emphasis, fence, heading and
code-span patterns stay: a start that fails there can only be the last opener of its kind on its line.

A numeric entity past U+10FFFF in a link target (the entity `&#x110000;`) now decodes to U+FFFD (`codePointText`).
`String.fromCodePoint` throws a RangeError on it, which was a 500 on the anonymous route.

## Which app (ADR-238, 2026-11-30)

`message.completed` usage rows keep `metadata.client`; coding-agent calls use context `CODING_AGENT` and carry no
text. `LOGIN` / `LOGOUT` rows keep `details.client`. Never store event content in the usage ledger.

## Role and permission trail (ADR-240, 2026-11-30)

`RbacAuditConsumer` subscribes to auth-service's `rbac.role_assigned` and `rbac.role_permissions_changed` and writes
`USER_ROLE_ASSIGNED` (entity `user`) and `ROLE_PERMISSIONS_CHANGED` (entity `role`), severity HIGH, `userId` = actor.
Only the listed detail keys are copied. A failed write is **rethrown** (retry, then dead letter), unlike the usage-read
consumer: this trail must not be dropped. The event strings are duplicated in auth's `rbac-audit.constants.ts`.
`user.role_changed` has no consumer.

## Plugin and MCP trail (2026-12-11)

`PluginAuditConsumer` subscribes to plugin-service's `plugin.installed`, `plugin.uninstalled`, `plugin.invoked`,
`plugin.server.registered` and `plugin.server.needs_review` (`EventPattern.PLUGIN_*`, payloads in `@claw/shared-types`).
The row's `action` is the event name; `entityType` is `plugin_install` or `mcp_server` (a call on an own server is filed
under the server). Severity LOW, except a call whose status is not `OK` and `needs_review` (MEDIUM). Only the keys in
`constants/plugin-audit.constants.ts` are copied, as short plain values: never add arguments, results or a URL path. A
failed write is **rethrown** (retry, then dead letter).

## The general `audit.event` (2026-12-22)

`AuditEventConsumer` stores the audit lines of workspace-service (`file_delivery`) and research-service
(`deep_research_job`, `search_provider.*`): `entityType` = `resource`, `entityId` = `resourceId`. Only the detail keys in
`constants/audit-event.constants.ts` are copied: **a sender that adds a detail adds its key there**, never an address, a
file name, a topic or a key. The event has no id, so the row's `_id` comes from its content (`createAuditLogOnce`) and a
repeat writes nothing. A failed write is **rethrown** (retry, then dead letter).

## Forced password change (ADR-265)

- A caller who still has to change their password gets 403 `PASSWORD_CHANGE_REQUIRED`. The global
  exception filter keeps that code (`pickPasswordChangeRefusalCode`); do not drop it when editing the filter.

## A model is picked from the chat dropdown, never typed (rules/71)

A setting here that names a model is chosen in the UI with the chat dropdown (`ModelPicker`), never a text box or a
list built by the screen, and the route that saves it checks the model against the connector catalogue, not only its
shape. Steps: [`skills/pick-a-model-with-the-chat-dropdown.md`](../../skills/pick-a-model-with-the-chat-dropdown.md).

## Account deletion (2026-12-12)

`modules/account-deletion` subscribes to `user.deleted` (re-published at +1 h and +24 h, same `eventId`). Feedback tickets
of the user (`feedback_tickets.userId`) are **deleted**. Audit and usage rows are **kept** (security trail, cost totals)
with the person removed: one placeholder `deleted-user-<sha256(eventId)[0..32]>` per deleted user (stable across rounds,
not derivable from the account id) replaces the id. `audit_logs`: where the user is the actor, `userId` is replaced,
`ipAddress` removed and the identifying detail keys listed in `constants/account-deletion.constants.ts` (email, ip,
user agent, names, filenames, free text, thread/message ids ...) removed; where the user is only the target (`entityId`,
`details.targetUserId`, approver/reviewer ids) the id is replaced and the same identifying detail keys are removed too (a target
row's e-mail or name can be the target's). Action, severity and time are never touched.
`usage_ledger`: `userId` replaced, `metadata.messageId` / `threadId` removed, amounts and context kept. Other users'
feedback tickets that carry the user as staff (`history[].actorId`, `lastActorId`) get the placeholder and an empty email.
Not covered: public (signed-out) feedback tickets, which are matched only by e-mail (the event carries none), and
attachments (file-service owns the bytes). Batches of 500; a failure throws; a second run is a no-op.

## System feedback tickets from events (2026-12-15)

`modules/feedback/consumers` opens one idempotent system ticket (`FeedbackManager.createSystemTicket`, keyed on `externalKey`) for each failure event:

- `threads.generation_failed` -> `ThreadGenerationFailedConsumer`, key `threads-generation:<jobId>`.
- `highlight.job_failed` -> `HighlightJobFailedConsumer`, key `highlights-generation:<jobId>`, title `Highlight job failed: <code>`, body from `utilities/highlight-failure-ticket.utility.ts` (job, owner id, plan, code, side, stage, then one row per reason: stage, code, side, provider, model, count). Live-service sends it only for SYSTEM-side codes (`highlightFailureSideOf`); a user-side failure never reaches here. The body is built from the event's safe fields only: never add a prompt, URL, text or key to the payload or the render.
