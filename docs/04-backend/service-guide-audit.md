# Service Guide: claw-audit-service

## Overview

| Property     | Value                                 |
| ------------ | ------------------------------------- |
| Port         | 4007                                  |
| Database     | MongoDB (`claw_audit`)                |
| ODM          | Mongoose 8.x via @nestjs/mongoose     |
| Env prefix   | `AUDIT_`                              |
| Nginx routes | `/api/v1/audits/*`, `/api/v1/usage/*` |

The audit service records all significant actions across the platform and maintains a usage ledger for resource consumption tracking. It is a pure consumer of RabbitMQ events -- it never initiates actions, only records them.

## Data Models (MongoDB)

### AuditLog

| Field      | Type    | Notes                                       |
| ---------- | ------- | ------------------------------------------- |
| userId     | String  | Who performed the action                    |
| action     | String  | AuditAction enum value                      |
| entityType | String  | What was acted upon (user, connector, etc.) |
| entityId   | String  | ID of the affected entity                   |
| severity   | String  | AuditSeverity (INFO, WARNING, CRITICAL)     |
| details    | Object  | Action-specific metadata                    |
| ipAddress  | String? | Client IP if available                      |
| userAgent  | String? | Client user agent                           |
| createdAt  | Date    | Auto-set, indexed for TTL                   |

### UsageLedger

| Field        | Type   | Notes                              |
| ------------ | ------ | ---------------------------------- |
| userId       | String | Who consumed the resource          |
| resourceType | String | What was consumed (tokens, images) |
| action       | String | What triggered the consumption     |
| quantity     | Number | Amount consumed                    |
| unit         | String | Unit of measurement                |
| metadata     | Object | Provider, model, cost estimate     |
| createdAt    | Date   | Auto-set, indexed                  |

## Audit Actions (10 Event Types)

| Action                   | Source Service | Severity | Description                 |
| ------------------------ | -------------- | -------- | --------------------------- |
| USER_LOGIN               | auth           | INFO     | Successful login            |
| USER_LOGOUT              | auth           | INFO     | Logout                      |
| USER_CREATED             | auth           | INFO     | New user registration       |
| USER_ROLE_ASSIGNED       | auth           | HIGH     | Actor, target, before/after |
| ROLE_PERMISSIONS_CHANGED | auth           | HIGH     | Actor, role, before/after   |
| CONNECTOR_CREATED        | connector      | INFO     | New provider added          |
| CONNECTOR_UPDATED        | connector      | INFO     | Provider config changed     |
| CONNECTOR_DELETED        | connector      | WARNING  | Provider removed            |
| MESSAGE_COMPLETED        | chat           | INFO     | AI response generated       |
| IMAGE_GENERATED          | image          | INFO     | Image generation completed  |
| ROUTING_DECISION         | routing        | INFO     | Routing decision recorded   |

## API Endpoints

### Audits (`/api/v1/audits`)

| Method | Path   | Auth  | Description                             |
| ------ | ------ | ----- | --------------------------------------- |
| GET    | /      | ADMIN | List audit logs (paginated, filterable) |
| GET    | /stats | ADMIN | Aggregated audit statistics             |

### Usage (`/api/v1/usage`)

| Method | Path     | Auth   | Description                      |
| ------ | -------- | ------ | -------------------------------- |
| GET    | /        | Bearer | User's usage history             |
| GET    | /summary | Bearer | Usage summary (totals by period) |
| GET    | /admin   | ADMIN  | All users' usage (admin view)    |

## Event Subscriptions

The audit service subscribes to events from multiple services:

| Event                         | Processing                                                                   |
| ----------------------------- | ---------------------------------------------------------------------------- |
| user.login                    | Create audit log (INFO)                                                      |
| user.logout                   | Create audit log (INFO)                                                      |
| user.created                  | Create audit log (INFO)                                                      |
| rbac.role_assigned            | Create audit log `USER_ROLE_ASSIGNED` (HIGH)                                 |
| rbac.role_permissions_changed | Create audit log `ROLE_PERMISSIONS_CHANGED` (HIGH)                           |
| connector.created             | Create audit log (INFO)                                                      |
| connector.updated             | Create audit log (INFO)                                                      |
| connector.deleted             | Create audit log (WARNING)                                                   |
| message.completed             | Create audit log + usage ledger entry                                        |
| routing.decision_made         | Create audit log (INFO)                                                      |
| image.generated               | Create audit log + usage ledger entry                                        |
| image.failed                  | Create audit log (WARNING)                                                   |
| file.generated                | Create audit log (INFO)                                                      |
| file_generation.failed        | Create audit log (WARNING)                                                   |
| file.video_process_requested  | Audit row `file`, LOW — `mimeType` only (no filename)                        |
| file.video_process_completed  | Audit row `file`, LOW — duration, audio status, segment count, processing ms |
| file.video_process_failed     | Audit row `file`, ERROR — `reasonCode` only (free-text `reason` dropped)     |
| audit.event                   | Audit row, `entityType` = `resource`, listed detail keys only                |

`audit.event` is the general audit line of workspace-service (`file_delivery`) and research-service (`deep_research_job`,
`search_provider.*`). `AuditEventConsumer` (2026-12-22) reads it as untrusted input: `AUDIT_EVENT_DETAIL_KEYS` lists the
details that are stored, as short plain values; an unknown action is kept and an unknown severity becomes LOW. The event
has no id, so the row's Mongo `_id` is made from its content and a repeated delivery stores nothing new. A failed write is
rethrown (retry, then dead letter). Lines published before this consumer was deployed were never kept.

The three `file.video_process_*` rows come from `VideoProcessAuditConsumer`
(`src/modules/audits/consumers/video-process.consumer.ts`, added 2026-09-29).
A failed audit write is logged and swallowed, never rethrown (no DLQ).

## MongoDB Aggregations

The usage summary endpoint uses MongoDB aggregation pipelines:

- Group by `resourceType` and time period (day, week, month)
- Sum `quantity` fields for total consumption
- Calculate cost estimates from metadata
- Support date range filtering

## Why MongoDB

MongoDB was chosen for audit/usage data because:

- Flexible schema accommodates varying `details` payloads per action type
- Time-series-friendly with TTL indexes for automatic cleanup
- Aggregation pipeline provides efficient analytics queries
- No need for relational integrity -- audit logs are append-only

## Feedback tickets (two doors, ADR-141)

`src/modules/feedback`, collection `feedback_tickets`.

| Route                          | Auth                    | Writes                                                                                                                                  |
| ------------------------------ | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /feedback`               | JWT + `FEEDBACK_SUBMIT` | `source=AUTHENTICATED`, `userId`, `reporterName` (full-name snapshot from auth-service `/internal/users/:id/identity`), `reporterEmail` |
| `POST /feedback/public`        | none (`@Public`)        | `source=PUBLIC`, `userId=null`, `reporterName`, `reporterEmail`                                                                         |
| `GET /feedback/admin?source=`  | `ADMIN_FEEDBACK_MANAGE` | read, filter by source                                                                                                                  |
| `PATCH /feedback/admin/status` | `ADMIN_FEEDBACK_MANAGE` | `{ids (1-100), status, note?}`; each ticket takes the single-change rules and history; `{changed, failed[{id, code}]}`                  |

Public path: honeypot `website` -> Redis limits (5/h per IP, 3/h per email, fails open)
-> store. Always `201 {id}`; over the cap `429 FEEDBACK_RATE_LIMITED`. nginx adds
`limit_req zone=public_feedback` and a 16k body cap. Backfill: `FeedbackSourceBackfillMigration`.
Spam handling: [runbook-public-feedback-spam.md](../11-runbooks/runbook-public-feedback-spam.md).

The admin list without a status filter ("All") leaves `ARCHIVED` tickets out; `?status=ARCHIVED` shows them. Its search is
an escaped, case-insensitive substring match over ticket number, title, reporter email, reporter name and text (a full
ticket number is still matched exactly). A user's own list is unchanged (it keeps archived tickets and the text index).

Tickets the platform raises (`source=SYSTEM`) show the reporter `ClawAI system <system@claw-ai.co>`. The boot migration
`SystemReporterEmailMigration` rewrites older `system@claw.local` rows and history entries without touching `updatedAt`;
it never changes a person's ticket. audit-service has no mailer, so feedback sends no mail to anyone.

## Mobile device token audit (F097, 2026-10-01)

Subscribes to `agent.mobile_action`: one `AGENT_MOBILE_ACTION` row (`agent_command` or `agent_capability` entity) per
approve, reject or cancel taken with a mobile device token, MEDIUM on success and HIGH when refused, details
`deviceId`, `operation`, `outcome`, `reason`. `AGENT_DEVICE_PAIRED` and `AGENT_DEVICE_REVOKED` rows now carry
`tokenClass` (`device` for events from before the class existed). See ADR-144.

## Observability and usage explorer routes

Recent-window failures (`GET /audits/failures`) and metadata-only tracing (`GET /usage/tracing`), plus the audited
admin read events `admin.usage.viewed` / `admin.usage.exported`: see [admin usage explorer endpoints](admin-usage-explorer-endpoints.md).

## Linear feedback search text (2026-11-29)

`toSearchText` builds the search text of every ticket, public (anonymous, up to 20,000 characters) or signed in. Four of its
steps used patterns that re-read the rest of the text from every unclosed opener or blank-line start, so one anonymous
ticket could hold the service's only thread (CodeQL `js/polynomial-redos`). They are forward scans with the same results;
the spec compares the old steps with the new on 60,000 generated texts and times 200,000 hostile characters (budget 500 ms).

| Step               | Old pattern                 | Now                            | Old at 200,000 | New at 200,000 |
| ------------------ | --------------------------- | ------------------------------ | -------------- | -------------- |
| Blockquote markers | `/^\s*>\s+/gm`              | `stripBlockquoteMarkers`       | 18 to 25 s     | 7 ms           |
| Markdown links     | `/\[([^\]]*)\]\([^)]*\)/g`  | `unwrapMarkdownLinks(…, '[')`  | 13 to 18 s     | 37 ms          |
| Markdown images    | `/!\[([^\]]*)\]\([^)]*\)/g` | `unwrapMarkdownLinks(…, '![')` | 19 s           | 3 ms           |
| Angle-bracket tags | the generic `<…>` pattern   | `replaceAngleTags`             | 15 to 21 s     | 6 ms           |

The emphasis, fence, heading and code-span patterns are unchanged (a failed start there can only be the last opener of its
kind on a line). The tag step is checked against recorded results, not the old pattern, because a tag-like pattern is not
kept in a test.

**Bug fixed on the way.** A numeric entity past U+10FFFF in a link target (the entity `&#x110000;`) made
`String.fromCodePoint` throw, a 500 on `POST /feedback/public`. `fullyDecode` now turns it into U+FFFD (`codePointText`), as
HTML does, so the ticket is stored. Live (dev stack, 2026-11-29): public tickets of 7,000 blank lines, 15,000 `[` and
7,500 `![` answer 201 in 14 to 22 ms; the entity message answers 201; a signed-in ticket of 20,000 blank lines 201 in 28 ms.

## Which app (2026-11-30, ADR-238)

- `message.completed` rows in `usage_ledger` keep `metadata.client` (`WEB`, `VSCODE`, `CLI`) when the event names
  one. Coding-agent calls arrive with context `CODING_AGENT` and no text, so Tracing's context view shows how much
  came from the agent. Rows from before, and publishers that name no app, have no `client`.
- `LOGIN` and `LOGOUT` audit rows keep `details.client`; a CLI sign-in records its password login, its VS Code
  exchange and the logout of the short password session, all `CLI`.

## Account deletion (2026-12-12)

Rule: the trail stays, the person goes. On `user.deleted` (and its +1 h and +24 h re-deliveries, same `eventId`):

| Collection                                                                                                                                                                           | Action                                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `feedback_tickets` where `userId` = user                                                                                                                                             | deleted                                                                                                                                                                       |
| `feedback_tickets` of others, `history[].actorId` / `lastActorId` = user (staff)                                                                                                     | id replaced by the placeholder, `actorEmail` emptied                                                                                                                          |
| `audit_logs` where `userId` = user (actor)                                                                                                                                           | `userId` replaced, `ipAddress` removed, identifying and free-text detail keys removed (deny-list in `account-deletion.constants.ts`), any other occurrence of the id replaced |
| `audit_logs` naming the user as target (`entityId`, `details.targetUserId`, `approverUserId`, `reviewerUserId`, `cancelledByUserId`, `revokedByUserId`, `deletedBy`, `downloadedBy`) | the id replaced, nothing else changed                                                                                                                                         |
| `usage_ledger` where `userId` = user                                                                                                                                                 | `userId` replaced, `metadata.messageId` and `threadId` removed; quantity, resource, action, context, time kept for cost totals                                                |

Kept and why: audit rows are the security and admin trail (who did what, when, how severe); usage rows feed cost and usage
totals. Neither identifies a person after this. The placeholder is `deleted-user-` plus 32 hex characters of
`sha256(eventId)`: the event id is random and stored nowhere here, so the account id cannot be recovered from it, and the
three deliveries of one event give every row the same stand-in.

Not covered: signed-out feedback tickets are matched by e-mail only and the deletion event carries no e-mail (they stay
until an admin removes them); feedback attachments are bytes in file-service. Note: `audit_logs` has no index on `userId`,
so each batch is a collection scan; add `{ userId: 1 }` if deletions become frequent.

Retry behaviour: batches of 500, a failure throws, the broker retries (5/10/15 s) then dead-letters; every change removes
the document from its own filter, so a second run finds nothing and succeeds; hitting the 2000-batch cap throws.
