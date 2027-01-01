# Service Guide: claw-workspace-service

> Migrations named here with a 14-digit date are Prisma 7 history, in `apps/claw-workspace-service/deprecated-prisma7-migrations/`: reference
> only, never run, edit or add to it. The schema is `prisma/contract.prisma` ([ADR-360](../13-adr/adr-360-every-service-runs-on-prisma-8.md)).

## Overview

| Property             | Value                          |
| -------------------- | ------------------------------ |
| Port                 | 4014                           |
| Database             | PostgreSQL `claw_workspace`    |
| ORM                  | Prisma 8                       |
| Env prefix           | `WORKSPACE_`                   |
| Public route space   | `/api/v1/workspace/*`          |
| Internal route space | `/api/v1/internal/workspace/*` |

The workspace service is Claw's integration layer for external tools and knowledge systems. It manages workspace connectors, OAuth flows, connector health and sync runs, searchable synced objects, and approval-style workspace actions. Chat uses it during context assembly to pull relevant external citations.

---

## Supported Providers

- GitHub
- GitLab
- Bitbucket
- Slack
- Jira
- Confluence
- Figma
- ClickUp
- Google Drive
- Gmail
- Microsoft SharePoint
- Microsoft OneDrive

---

## Core Responsibilities

1. create and manage workspace connectors per user
2. initialize and complete OAuth flows
3. test connector health
4. trigger full or delta syncs
5. store searchable workspace objects
6. expose user-facing search and internal chat search
7. manage action drafts that require user approval
8. run mechanical, multi-step chain automations against connectors, including NL-drafted chains a human reviews before saving
9. ingest, verify, dedup, and durably store provider webhooks, with best-effort event publishing and manual replay
10. detect and resolve object-link relationships between synced objects (knowledge graph)
11. classify AI-action approval decisions into per-user learned preferences that feed back into generation
12. let a connector owner grant another user scoped access without transferring ownership
13. send one of the user's own files to their own email or Drive, after they confirm

---

## Key Data Models

### `WorkspaceConnector`

Stores one provider connection for one user, including status, scopes, encrypted tokens, permission level, last sync time, and provider metadata.

### `WorkspaceSyncRun`

Tracks sync activity per connector, including object type, delta/full mode, totals, and failure details.

### `WorkspaceHealthEvent`

Persists connector health checks with latency and error details.

### `WorkspaceObject`

Stores synced external objects such as repositories, issues, pull requests, documents, files, comments, channels, emails, and project artifacts.

### `WorkspaceAction`

Represents an action draft such as creating an issue, comment, ticket, or Slack message. Actions move through approval and execution states.

### `WorkspaceObjectLink`

Stores graph-style relationships between synced workspace objects. Extraction and resolution are
wired into every sync path as of Phase 10 — the table existed earlier but nothing populated it.

### `WorkspaceChain`, `WorkspaceChainTemplate`, `WorkspaceChainRun`, `WorkspaceChainRunStep`

A chain is a saved, multi-step DSL definition run against one or more connectors. Templates are a
mechanical starter-chain library (Phase 07); `draft-from-nl` (Phase 09) turns a natural-language
prompt into a chain definition a human reviews and saves — it never auto-runs. Each run's steps
persist their resolved payload, adapter output, status (`PENDING`/`RUNNING`/`SUCCEEDED`/`FAILED`/
`SKIPPED`), and — on failure — an `errorClass` (`TRANSIENT`/`AUTH`/`RATE_LIMIT`/`VALIDATION`/
`PERMISSION`/`CONFLICT`/`PERMANENT`) so a human deciding whether to resume can tell a
worth-retrying failure from one that won't fix itself on retry.

### `WebhookDelivery`, `WorkspaceEvent`

Every inbound provider webhook is signature-verified, deduped by external delivery id, and
persisted regardless of whether the resulting `WorkspaceEvent` publish to RabbitMQ succeeds — the
webhook HTTP response never depends on RabbitMQ being reachable. A delivery can be manually
replayed later. See the Webhooks API section below.

### `UserAutomationPreference`

Rolled-up per-user preference signal, classified from every AI-action approval-queue decision
(`APPROVED`/`REJECTED`/`AUTO_APPROVED`/`EDITED`). Feeds back into AI-action generation as of
Phase 11.

### `WorkspaceConnectorGrant`

An explicit, scoped grant of another user's access to a connector the caller doesn't own — access
level maps onto `VIEW`/`PROPOSE_AI_ACTION`/`EDIT_CONFIG`/`MANAGE_GRANTS`. Revocation is a hard
delete with no durable audit trail today (a documented, not-yet-closed gap).

---

## API Surface

### Connectors

| Method   | Path                                      | Purpose                           |
| -------- | ----------------------------------------- | --------------------------------- |
| `POST`   | `/api/v1/workspace/connectors`            | Create connector                  |
| `GET`    | `/api/v1/workspace/connectors`            | List connectors                   |
| `GET`    | `/api/v1/workspace/connectors/:id`        | Get connector                     |
| `PATCH`  | `/api/v1/workspace/connectors/:id`        | Update connector                  |
| `DELETE` | `/api/v1/workspace/connectors/:id`        | Delete connector                  |
| `POST`   | `/api/v1/workspace/connectors/:id/health` | Run health check                  |
| `POST`   | `/api/v1/workspace/connectors/:id/sync`   | Trigger sync, optional delta mode |

### OAuth

| Method | Path                               | Purpose                 |
| ------ | ---------------------------------- | ----------------------- |
| `POST` | `/api/v1/workspace/oauth/init`     | Start OAuth/PKCE flow   |
| `GET`  | `/api/v1/workspace/oauth/callback` | Complete OAuth callback |

### Search and objects

| Method | Path                                | Purpose                                   |
| ------ | ----------------------------------- | ----------------------------------------- |
| `POST` | `/api/v1/workspace/search`          | Search synced objects for current user    |
| `GET`  | `/api/v1/workspace/objects`         | List synced objects                       |
| `GET`  | `/api/v1/workspace/objects/:id`     | Get object details                        |
| `POST` | `/api/v1/internal/workspace/search` | Internal search for chat context assembly |

### Actions

| Method | Path                                    | Purpose             |
| ------ | --------------------------------------- | ------------------- |
| `POST` | `/api/v1/workspace/actions`             | Create action draft |
| `GET`  | `/api/v1/workspace/actions`             | List actions        |
| `GET`  | `/api/v1/workspace/actions/:id`         | Get action          |
| `POST` | `/api/v1/workspace/actions/:id/approve` | Approve action      |
| `POST` | `/api/v1/workspace/actions/:id/reject`  | Reject action       |

### AI action model selection (AUTO) and billing

`POST /workspace/ai-actions/run` and `/resolve` take an optional `preferredModel`. Without one the run is AUTO:

- **Source of models.** The picker's own catalog, `GET connector-service /api/v1/internal/connectors/public-catalog` (enabled connector, ACTIVE + EXPOSED + CHAT model), read with the service token and cached for `AI_ACTION_MODEL_RESOLVER_TTL_SECONDS` (15 s when a source could not be read). Providers are rows in that list; no provider name appears in the code. (The earlier per-provider probe of `/internal/connectors/config` looked for a `models` field that route never returns, so the cloud chain was always empty and production AUTO resolved to a local model that does not exist.)
- **Plan.** Cloud candidates are filtered to what the user's plan allows as a primary (`isModelAllowedForUsage` over auth-service entitlements). chat-service `generate` reserves credit but does not re-check the plan, so this is the only plan check on an AUTO pick. An entitlements outage is a coded `503 AI_ACTION_PLAN_LOOKUP_UNAVAILABLE`.
- **Order.** Per provider the best model for the action's capability hints (structured output, long context, tools), then the cheaper cost band; best provider first, one primary plus three alternatives. Summarize, rewrite, extract and estimate prefer a local model when one is installed; every other kind is cloud first with local last. `PRIVATE` content is local only, including the safety-net models appended after a failure.
- **Nothing available.** A coded `422 AI_ACTION_NO_MODEL_AVAILABLE` (or `AI_ACTION_PRIVATE_REQUIRES_LOCAL_MODEL` for `PRIVATE`). No placeholder model is returned.
- **Billing.** Every cloud attempt is one `POST chat-service /internal/chat/generate` with the token-derived `userId`, `surface=WORKSPACE_ACTION`, a fresh `requestId` and a `workflow` tag (`workspace-ai-action`, `workspace-multi-review`, `workspace-multi-review-judge`, `workspace-chain-draft`). chat-service takes and settles the PAYG hold. chat-service checks the user's token quota before these calls and counts their tokens (2026-11-30). A local (Ollama) attempt takes no hold and is checked and counted here by `LocalGenerationMeterManager`. A used-up quota is 429 with a `QUOTA_*` code and no further model is tried.

### AI action policies (admin)

The approval engine routes every draft through a `priority`-ordered chain of
policies. System-defaults seed on boot and cannot be deleted via REST.

| Method   | Path                                        | Purpose                                                           |
| -------- | ------------------------------------------- | ----------------------------------------------------------------- |
| `GET`    | `/api/v1/workspace/ai-actions/policies`     | List policies (ordered by `priority` DESC, then `name` ASC)       |
| `GET`    | `/api/v1/workspace/ai-actions/policies/:id` | Get one policy — `404 POLICY_NOT_FOUND` when missing              |
| `POST`   | `/api/v1/workspace/ai-actions/policies`     | Create policy — `409 POLICY_NAME_TAKEN` on duplicate `name`       |
| `PATCH`  | `/api/v1/workspace/ai-actions/policies/:id` | Partial update (the `name` field is omitted)                      |
| `DELETE` | `/api/v1/workspace/ai-actions/policies/:id` | Delete — `409 POLICY_SYSTEM_DEFAULT_PROTECTED` on system defaults |

Auth: `GET` requires `ADMIN` or `OPERATOR`; mutations require `ADMIN`.

### Suggestion trigger rules (admin)

| Method   | Path                                     | Purpose                                                                                           |
| -------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `GET`    | `/api/v1/workspace/suggestion-rules`     | List rules (ordered by `priority` DESC, then `name` ASC)                                          |
| `POST`   | `/api/v1/workspace/suggestion-rules`     | Create rule — `409 RULE_NAME_TAKEN` on duplicate `name`                                           |
| `PATCH`  | `/api/v1/workspace/suggestion-rules/:id` | Partial update — `404 RULE_NOT_FOUND` when missing                                                |
| `DELETE` | `/api/v1/workspace/suggestion-rules/:id` | Delete — `404 RULE_NOT_FOUND` if missing, `409 RULE_SYSTEM_DEFAULT_PROTECTED` for system defaults |

Auth: `GET` requires `ADMIN` or `OPERATOR`; mutations require `ADMIN`.

### Webhook deliveries (admin)

| Method | Path                                               | Purpose                                                                                                                                                                           |
| ------ | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`  | `/api/v1/workspace/webhooks/deliveries`            | List deliveries. Query (strict Zod): `provider`, `signatureValid` (`'true' \| 'false'`), `connectorId`, `limit` (1-100, default 30), `cursor`. Unknown query params return `400`. |
| `POST` | `/api/v1/workspace/webhooks/deliveries/:id/replay` | Replay — `404 WEBHOOK_DELIVERY_NOT_FOUND` when missing                                                                                                                            |

Auth: `GET` requires `ADMIN` or `OPERATOR`; replay requires `ADMIN`.

### Chains / automations

| Method   | Path                                                 | Purpose                                                                                             |
| -------- | ---------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `GET`    | `/api/v1/workspace/chains`                           | List the caller's chains                                                                            |
| `GET`    | `/api/v1/workspace/chains/:id`                       | Get one chain                                                                                       |
| `POST`   | `/api/v1/workspace/chains/draft-from-nl`             | Draft a chain definition from a natural-language prompt (Phase 09) — returns a draft, does not save |
| `POST`   | `/api/v1/workspace/chains`                           | Save a chain (from a draft or authored directly)                                                    |
| `PATCH`  | `/api/v1/workspace/chains/:id`                       | Update a chain                                                                                      |
| `DELETE` | `/api/v1/workspace/chains/:id`                       | Delete a chain                                                                                      |
| `POST`   | `/api/v1/workspace/chains/:id/run`                   | Start a run                                                                                         |
| `POST`   | `/api/v1/workspace/chains/:id/runs/:runId/resume`    | Resume a run stuck at a failed step                                                                 |
| `GET`    | `/api/v1/workspace/chains/:id/runs`                  | List runs for a chain                                                                               |
| `GET`    | `/api/v1/workspace/chain-templates`                  | List the mechanical starter-chain template library (Phase 07)                                       |
| `POST`   | `/api/v1/workspace/chain-templates/:key/instantiate` | Instantiate a template into a saved chain                                                           |

**Long runs (2026-12-03).** A chain has up to 20 sequential steps and can take minutes. `run` and `resume` wait at
most 20 s (`CHAIN_RUN_RESPONSE_WAIT_MS`, under the browser's 30 s and nginx's timeouts), then answer with the run view
at status `RUNNING`; execution continues in the service and every step is recorded. Read the outcome with
`GET .../runs` (the Automations page follows it, at most 720 polls). A running chain heartbeats `updated_at` every 60 s;
the orphan sweep fails a run only after 15 min of silence (a crash or redeploy), never for being old. `resume` claims
the run atomically (`FAILED` to `RUNNING`), so two resumes cannot replay the same writes.

**A restart (2026-12-11).** A run is not durable: a redeploy stops it and nothing resumes it by itself. The sweep
then closes the run as interrupted, and in the same transaction closes the step it was in as `FAILED` with
`CHAIN_STEP_INTERRUPTED_MESSAGE`. That step may already have reached the provider, so `resume` refuses it
(`400 RUN_NOT_RESUMABLE`, `status: INTERRUPTED`); the same applies to a step whose write was sent but could not be
recorded. A run cut off between two steps resumes normally and runs only the steps that never started.

Frontend: `apps/claw-frontend/src/app/(portal)/workspace/automations/` is the only UI surface for
this API (Phase 08). The error body does not carry `status`, so after a `RUN_NOT_RESUMABLE` the UI reads the run
again: still `FAILED` means interrupted and it says to check the app and start a new run.

### Connector grants (peer sharing)

| Method   | Path                                                              | Purpose                                              |
| -------- | ----------------------------------------------------------------- | ---------------------------------------------------- |
| `GET`    | `/api/v1/workspace/connectors/:connectorId/grants`                | List grants on a connector the caller owns           |
| `POST`   | `/api/v1/workspace/connectors/:connectorId/grants`                | Create a grant                                       |
| `DELETE` | `/api/v1/workspace/connectors/:connectorId/grants/:granteeUserId` | Revoke a grant (hard delete)                         |
| `GET`    | `/api/v1/workspace/connectors/shared-with-me`                     | A grantee's own inbox of connectors shared with them |

---

## Important Request Shapes

### Create connector

```json
{
  "name": "Engineering GitHub",
  "provider": "GITHUB",
  "permissionLevel": "READ",
  "scopes": ["repo", "read:user"],
  "metadata": {
    "organization": "acme"
  }
}
```

### Search

```json
{
  "query": "routing replay regression",
  "limit": 8,
  "types": ["ISSUE", "DOCUMENT"],
  "providers": ["GITHUB", "JIRA"]
}
```

### Create action draft

```json
{
  "connectorId": "ck_workspace_connector",
  "actionType": "CREATE_ISSUE",
  "payload": {
    "title": "Investigate routing mismatch",
    "body": "Linked from chat escalation"
  },
  "expiresInHours": 24
}
```

---

## How Chat Uses Workspace Search

`chat-service` calls `/api/v1/internal/workspace/search` during context assembly. The response is turned into citations and injected alongside memories, context packs, files, and thread history.

That keeps workspace grounding inside service boundaries:

- no direct cross-database reads
- no workspace provider calls from chat
- workspace search can fail gracefully without breaking chat delivery

The search query is at most 500 characters (`SEARCH_MAX_QUERY_LENGTH`), at least 2. Since 2026-12-24 chat trims the
user's turn and cuts it to 500 before sending; before, a longer turn got 400 and no workspace context. The search is a
substring match, so whatever holds the whole turn also holds its start.

---

## Status and Workflow Concepts

### Connector status

- `CONNECTED`
- `DEGRADED`
- `DISCONNECTED`
- `PENDING_AUTH`
- `UNKNOWN`

### Action status

- `PENDING_APPROVAL`
- `APPROVED`
- `REJECTED`
- `EXECUTING`
- `EXECUTED`
- `FAILED`
- `EXPIRED`

### Chain run status

- `PENDING`
- `RUNNING`
- `COMPLETED`
- `FAILED`

### Chain run step status

- `PENDING`
- `RUNNING`
- `SUCCEEDED`
- `FAILED`
- `SKIPPED`

---

## Key Environment Variables

| Variable                                                                                  | Purpose                                                                                                 |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `WORKSPACE_DATABASE_URL`                                                                  | PostgreSQL connection string                                                                            |
| `WORKSPACE_PORT`                                                                          | HTTP port                                                                                               |
| `WORKSPACE_SERVICE_URL`                                                                   | Internal service URL                                                                                    |
| `PG_WORKSPACE_USER` / `PG_WORKSPACE_PASSWORD` / `PG_WORKSPACE_DB` / `PG_WORKSPACE_PORT`   | Database container config                                                                               |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET`                                               | GitHub OAuth                                                                                            |
| `SLACK_CLIENT_ID` / `SLACK_CLIENT_SECRET`                                                 | Slack OAuth                                                                                             |
| `JIRA_CLIENT_ID` / `JIRA_CLIENT_SECRET`                                                   | Jira OAuth                                                                                              |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`                                               | Google OAuth                                                                                            |
| `ENCRYPTION_KEY`                                                                          | Token encryption                                                                                        |
| `CONTACT_EMAIL_ENABLED`, `CONTACT_EMAIL_PROVIDER`, `CONTACT_EMAIL_FROM`, `CONTACT_SMTP_*` | Email delivery of a file. Shared with every service that sends mail; without them email delivery is off |
| `WORKSPACE_SCHEDULER_ENABLED`                                                             | Master kill-switch for the background sync scheduler (default `true`)                                   |
| `WORKSPACE_SCHEDULER_TICK_CRON`                                                           | Cron expression for the scheduler tick (default `*/30 * * * * *`)                                       |
| `WORKSPACE_SYNC_STALE_DETECTOR_CRON`                                                      | Cron expression for the stale detector (default `*/60 * * * * *`)                                       |
| `WORKSPACE_SYNC_STALE_MULTIPLIER`                                                         | Flip to DEGRADED when `lastSyncAt < now - N × cadence` (default `3`)                                    |
| `WORKSPACE_SYNC_DEFAULT_INTERVAL_SECONDS`                                                 | Fallback cadence when no SyncCadenceDefault row exists (default `600`)                                  |
| `WORKSPACE_SYNC_MAX_CONCURRENT_GLOBAL`                                                    | Global concurrency cap for sync runs (default `20`)                                                     |
| `WORKSPACE_SYNC_MAX_CONCURRENT_PER_PROVIDER`                                              | Per-provider cap (default `5`)                                                                          |
| `WORKSPACE_SYNC_MAX_CONCURRENT_PER_CONNECTOR`                                             | Per-connector cap (default `1`)                                                                         |
| `WORKSPACE_SYNC_RETRY_MAX_ATTEMPTS`                                                       | Retry attempts before DLQ (default `3`)                                                                 |
| `WORKSPACE_SYNC_RETRY_BASE_MS`                                                            | Exponential backoff base (default `1000`)                                                               |
| `WORKSPACE_SYNC_RETRY_JITTER_MS`                                                          | Jitter cap added on top of backoff (default `500`)                                                      |
| `WORKSPACE_SYNC_DLQ_ROUTING_PREFIX`                                                       | DLQ routing-key prefix (default `workspace.sync.dlq`)                                                   |

---

## Scheduled sync architecture (Stream 01 v1)

The workspace service runs an in-process scheduler built on `@nestjs/schedule`. It eliminates the pre-v1 requirement that operators click "Sync now" on every connector. Flow:

```
@Cron('*/30 * * * * *') WorkspaceSyncSchedulerManager
    → acquires Postgres advisory lock (single-replica election)
    → loads connectors via findScheduleCandidates
    → computes eligibility per connector (cadence + lastSyncAt)
    → publishes `workspace.sync.tick.<provider>` to claw.events
WorkspaceSyncConsumer (subscribe `workspace.sync.tick.*`)
    → dedups against in-flight WorkspaceSyncRun
    → invokes WorkspaceSyncManager.syncConnector
WorkspaceSyncManager
    → opens sync run with cursor_before / isDryRun / triggeredBy
    → adapter.syncObjects(token, cursor) with exponential retry + jitter
    → on success: upsert objects, update deltaToken/lastSyncAt, publish run_completed
    → on terminal failure: publish run_failed + DLQ + dlq_sent
```

Per-provider cadence defaults live in table `workspace_sync_cadence_defaults`. Operators can override per connector via `WorkspaceConnector.syncIntervalSeconds`. A separate `@Cron('*/60 * * * * *')` job (`StaleDetectorManager`) flips connectors whose `lastSyncAt` is older than `cadence × WORKSPACE_SYNC_STALE_MULTIPLIER` to `DEGRADED` and emits `workspace.sync.stale_detected`.

### New endpoints

| Endpoint                                   | Method | Purpose                                                                               |
| ------------------------------------------ | ------ | ------------------------------------------------------------------------------------- |
| `/api/v1/workspace/sync/dashboard`         | GET    | Admin-only aggregate view: per-connector freshness, success rate, scheduler heartbeat |
| `/api/v1/workspace/connectors/:id/cadence` | PATCH  | Override `syncIntervalSeconds` for one connector                                      |
| `/api/v1/workspace/connectors/:id/pause`   | POST   | Flip connector to `PAUSED`; scheduler skips on next tick                              |
| `/api/v1/workspace/connectors/:id/resume`  | POST   | Flip `PAUSED` → `CONNECTED`                                                           |
| `/api/v1/workspace/connectors/:id/sync`    | POST   | Manual sync; supports `?delta`, `?priority`, `?dryRun`                                |
| `/internal/workspace/sync/health`          | GET    | Internal probe for claw-health-service (service-role JWT)                             |

### New events

`workspace.sync.run_started`, `workspace.sync.run_completed`, `workspace.sync.run_failed`, `workspace.sync.stale_detected`, `workspace.sync.manual_triggered`, `workspace.sync.paused`, `workspace.sync.resumed`, `workspace.sync.rate_limited`, `workspace.sync.dlq_sent`. All consumed by `claw-audit-service` via `WorkspaceSyncAuditConsumer`.

### Delta cursor support matrix (v1)

- Gmail — true delta via `historyId`; falls back to full poll on 404/410.
- Jira — true delta via `updated >= "<ISO>"` JQL; falls back to `updated >= -30d` window.
- GitHub — hybrid delta via `since=` on repos + issues; PRs client-filter by `updated_at`.
- Other 9 adapters — full poll on cadence (delta upgrade queued for v1.5).

---

## USER VIEW + CONNECT Permission Scope (2026-05-30)

Two narrow permissions were added so the new `USER` role can self-serve
workspace connections without admins giving away write access to the
provider-app-config catalog:

| Permission                  | Granted to USER | Unlocks                                                                                  |
| --------------------------- | --------------- | ---------------------------------------------------------------------------------------- |
| `WORKSPACE_VIEW`            | Yes             | Read access to the workspace shell and provider listing endpoints.                       |
| `WORKSPACE_APP_CONFIG_VIEW` | Yes             | Browse admin-created provider-app-configs (sanitised — `hasSecret: boolean`, no secret). |
| `WORKSPACE_CONNECT_OWN`     | Yes             | Create / update / delete the user's own `WorkspaceConnector` row.                        |
| `WORKSPACE_READ_OWN`        | Yes             | List + read the user's own connectors, objects, and action drafts.                       |
| `WORKSPACE_SYNC_OWN`        | Yes             | Trigger sync, pause/resume, override cadence on the user's own connectors.               |
| `WORKSPACE_ACTION_OWN`      | Yes             | Approve / reject action drafts the user owns.                                            |

### Partial-relax model

The split is deliberate: USER reads (provider catalog, provider-app-configs)
and connects (own connectors), but admin owns infrastructure mutations. The
matrix below summarises:

| Endpoint group                                                        | USER | ADMIN     | Backing permission                     |
| --------------------------------------------------------------------- | ---- | --------- | -------------------------------------- |
| `GET /workspace/providers[/:provider]`                                | Read | Read      | (any authenticated role)               |
| `GET /workspace/provider-app-configs[/:id]`                           | Read | Read      | `WORKSPACE_APP_CONFIG_VIEW`            |
| `POST / PUT / DELETE /workspace/provider-app-configs`                 | --   | Full CRUD | `ADMIN_WORKSPACE_AUTOMATION_MANAGE`    |
| `GET / POST / PATCH / DELETE /workspace/connectors[*]`                | Own  | All       | `WORKSPACE_CONNECT_OWN` / `*_READ_OWN` |
| `POST /workspace/connectors/:id/health\|sync\|pause\|resume\|cadence` | Own  | All       | `WORKSPACE_SYNC_OWN`                   |
| `POST /workspace/oauth/init` + `GET /oauth/callback`                  | Own  | All       | `WORKSPACE_CONNECT_OWN`                |
| `POST /workspace/search` + `GET /workspace/objects[*]`                | Own  | All       | `WORKSPACE_READ_OWN`                   |
| `GET / POST /workspace/actions[*]/approve\|reject`                    | Own  | All       | `WORKSPACE_ACTION_OWN`                 |
| `GET /workspace/ai-actions/policies[*]`                               | --   | All       | `ADMIN_WORKSPACE_AUTOMATION_MANAGE`    |
| `POST / PATCH / DELETE /workspace/ai-actions/policies[*]`             | --   | All       | `ADMIN_WORKSPACE_AUTOMATION_MANAGE`    |
| `GET / POST / PATCH / DELETE /workspace/suggestion-rules[*]`          | --   | All       | `ADMIN_WORKSPACE_AUTOMATION_MANAGE`    |
| `GET /workspace/webhooks/deliveries`                                  | --   | All       | `ADMIN_WORKSPACES_VIEW`                |
| `POST /workspace/webhooks/deliveries/:id/replay`                      | --   | All       | `ADMIN_WORKSPACE_AUTOMATION_MANAGE`    |
| `GET /workspace/sync/dashboard`                                       | --   | All       | `ADMIN_WORKSPACES_VIEW`                |

All endpoints carry both `@Roles(...)` AND
`@RequirePermissions(Permission.XXX)`. Roles gate the legacy enum-based
classes (so ADMIN, OPERATOR, VIEWER, USER each see what they should), and
`@RequirePermissions` is the modern entitlements check (admin can withhold any
single permission per-role via `PUT /api/v1/admin/roles/:id/permissions`). The
sanitised `ProviderAppConfigPublic` shape is the second line of defence — even
if `WORKSPACE_APP_CONFIG_VIEW` is mis-granted, no encrypted secret can leak.

See also: [Authorization & RBAC — Workspace partial-relax permission pattern](../03-architecture/authorization-rbac.md#workspace-partial-relax-permission-pattern).

## AUTO model candidates (2026-10-14)

AUTO ranks the best model per provider from connector-service's public catalog. A model whose id marks it as image, speech, embedding or moderation (`CONNECTOR_PRESET_NON_CHAT_MODEL_PATTERN` in `@claw/shared-utilities`) is never a candidate, because the catalog lists them too and, with every usage tier unset, catalog order would pick `chatgpt-image-latest`. Test: `cloud-model-ranking.utility.spec.ts`.

---

## Uploads are scanned before they leave (2026-12-03, ADR-264)

`UPLOAD_ONEDRIVE`, `UPLOAD_SHAREPOINT` and `UPLOAD_DRIVE` carry the file inside the action payload. The bytes are scanned through
file-service's `POST /api/v1/internal/files/scan` when the draft is created or edited and again, on the exact buffer, right before
the adapter relays them to Microsoft or Google. Infected, blocked or unjudged (scanner down) is refused and nothing is sent. The
codes are the upload ones: `FILE_SECURITY_CHECK_FAILED` (422) and `ANTIVIRUS_UNAVAILABLE` (503). Detail:
[service-guide-workspace-security.md](service-guide-workspace-security.md) section 5 and the service's `CLAUDE.md`.

## Sending a file to yourself (ADR-321, 2026-12-22)

| Method   | Path                                               | Purpose                                                                                                             |
| -------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `POST`   | `/api/v1/workspace/deliveries`                     | `{ fileId, channel: EMAIL or DRIVE, connectorId?, language?, requestId? }`: says what would go where, sends nothing |
| `POST`   | `/api/v1/workspace/deliveries/:id/confirm`         | `{ confirm: true }`: sends it, once per `requestId` (the chat message), however often it is asked                   |
| `GET`    | `/api/v1/workspace/deliveries/requests/:requestId` | `{ state, destination, url }`: what became of it, for the card after a reload                                       |
| `DELETE` | `/api/v1/workspace/deliveries/:id`                 | Drops the request                                                                                                   |

- Any signed-in user, for their own file. There is no recipient field: email goes to the account's address, Drive to the user's own
  writable connection (one shared by a colleague does not count).
- Confirm checks the owner, the switches, the limits and the size again, scans the exact bytes and then sends. A scanner that is down
  refuses. nginx gives this one route 1,200 seconds, because a cut there would make the user send twice.
- `DELIVERY_UNCERTAIN` (504) means the mail server or Drive did not answer: the file may have arrived. Never retry it by code.
- Platform media keeps its origin in the mail text and on the Drive file; an admin switch stops it.
- Each confirmed attempt publishes `audit.event` without the address or the name. audit-service stores it as a `file_delivery` row.
- One row per request in `file_delivery_receipts` (`FileDeliveryReceipt`, migration `20261222190000_file_delivery_receipts`): the user, the
  chat message, the state (`SENDING`, `SENT`, `UNCERTAIN`) and the channel; unique per user and message. A second confirm finds the row and sends
  nothing, and a reload reads it. It holds no address, file name or content.

| Setting (`delivery.`)                                      | Default                 | Bounds                |
| ---------------------------------------------------------- | ----------------------- | --------------------- |
| `email_enabled`, `drive_enabled`, `platform_media_enabled` | on                      |                       |
| `email_max_bytes` / `drive_max_bytes`                      | 10,000,000 / 15,000,000 | 1 to 15,000,000       |
| `max_per_hour` / `max_per_day`                             | 10 / 30                 | 1 to 500 / 1 to 5,000 |
| `confirm_ttl_seconds`                                      | 600                     | 30 to 3,600           |
| `timeout_seconds`                                          | 60                      | 5 to 300              |

Settings route: `/api/v1/workspace/admin/tunable-settings`, tables `TunableSetting` and `TunableSettingHistory` (migration
`20261222180000_workspace_tunable_settings`). Tested with fake mail and Drive servers only; not deployed.

## Related Docs

- [Services Index](services-index.md)
- [Inter-Service Communication](inter-service-communication.md)
- [API Reference](../12-reference/api-reference.md)

## Linear text scans (2026-11-29)

**Slow regex work.** The service reads hostile text: mail HTML a stranger wrote, GitLab payload URLs and draft bodies (up
to the 10 MB body limit), Slack and Jira text in stored objects (up to 65,536 characters each). A pattern retried from
every start position of a run costs the square of it, and the service has one thread. Each is now a forward scan or a
built-in with the same results; every one has a spec that compares the old pattern with the new code on generated texts and
times 200,000 hostile characters (budget 500 ms).

| Where                                                                      | Old pattern                   | Now                                                               | Old at 200,000          | New at 200,000 |
| -------------------------------------------------------------------------- | ----------------------------- | ----------------------------------------------------------------- | ----------------------- | -------------- |
| Policy pattern check (`policy-regex.utility.ts`)                           | the nested-quantifier pattern | `hasSuspiciousNestedQuantifier`                                   | 41 to 55 s              | 14 ms          |
| GitLab `baseUrl` (`gitlab-write-actions.helper.ts`, `gitlab.adapter.ts`)   | `/\/+$/`                      | `trimTrailingCharacters`                                          | 13 to 16 s              | under 1 ms     |
| Gmail signature on a draft body (`gmail-compose.helper.ts`)                | `/\s+$/`                      | `trimEnd()` (same characters, proven for all 65,536 UTF-16 codes) | 15 to 17 s              | under 1 ms     |
| Mail HTML body (`gmail-message-parts.utility.ts`)                          | the generic `<…>` pattern     | `stripHtmlTags`                                                   | 15 to 19 s              | under 1 ms     |
| Slack channel references in object content (`workspace-object.manager.ts`) | `/<#[A-Z0-9]+\|[^>]+>/g`      | `findSlackChannelReferences`                                      | 0.37 s at 65,536; 5.7 s | under 1 ms     |

`stripImages` (`/<img\b[^>]*>/gi`) stays: it runs on DOMPurify output, which never holds an unclosed `<img` (probed on 64,000
characters of `<img` in an attribute). The tag-like old patterns are not kept in tests (CodeQL `js/bad-tag-filter`); their
specs assert recorded outputs. Live (dev stack, 2026-11-29): policy `(a+)+` and a run of `(` are still refused
(`POLICY_REGEX_UNSAFE`, 400), a safe one is stored.

## Account deletion (2026-12-12)

`user.deleted` (auth-service, re-published at +1 h and +24 h) wipes the account's workspace data. The consumer, service,
repository and token revoker live in `apps/claw-workspace-service/src/modules/account-deletion`.

| Step | What                                                 | Notes                                                                                                                                                                                                                                                               |
| ---- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | Revoke each owned connector's tokens at the provider | `WorkspaceAdapter.revokeToken` (optional): Google Drive, Gmail, Google Calendar, Slack. Best effort. Microsoft (SharePoint, OneDrive, Outlook) and the other providers expose no token revocation endpoint, so only the local copy is deleted.                      |
| 2    | Delete rows hanging off the connectors               | webhook deliveries, workspace events, grants, grant audit log, then objects, actions, sync runs, health events in batches of 500                                                                                                                                    |
| 3    | Delete the connectors                                | last, so a retry after a failure still finds them                                                                                                                                                                                                                   |
| 4    | Delete rows keyed by the user                        | chains and runs and steps, approval queue, actions, objects (and links), suggestion dedup, impl prompt handoffs, digest snapshots and preferences, automation preferences, email signatures and templates, grants held by the user, grant audit rows about the user |
| 5    | Detach shared config                                 | nullable `createdBy` / `reviewedBy` set to null; required `createdBy`, `grantedBy`, `revokedBy` set to one random placeholder                                                                                                                                       |

Retry behaviour: a failure anywhere throws; the broker retries after 5, 10 and 15 s, then dead-letters. Each step removes
rows from its own filter, so a second run (and the +1 h / +24 h rounds) finds nothing and succeeds. A drain that hits its
iteration cap throws instead of reporting done. Kept on purpose: other users' queue entries and chain steps that point
at a deleted connector id (their own data; the connector row they used is gone), and Redis `oauth:state:*` keys (random
state, minutes of TTL).

## Models bought credit opens (2026-12-30)

AI actions on AUTO never pick a model listed in `creditUnlockedModels` (ADR-350).
