# Claw Workspace Service — Development Rules

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../rules/65-akinator-runs-on-every-change.md)).**

> **Migrations, VERY STRICT:** `deprecated-prisma7-migrations/` is REFERENCE ONLY: never used, run, edited, added to,
> copied or named by a script (old migration names below are that history). Change `prisma/contract.prisma`, then
> `npm run migrate:dev -- --name x` (`prisma/migrations/app`). [Rule 52](../../rules/52-every-schema-ships-a-migration.md), [ADR-360](../../docs/13-adr/adr-360-every-service-runs-on-prisma-8.md).

## Service Overview

Workspace connector microservice for the ClawAI platform. Manages connections to Slack, Jira, GitHub, Figma, ClickUp, Google Drive, Gmail, Microsoft SharePoint/OneDrive, and other workspace tools. Handles OAuth2 PKCE flows, token lifecycle, delta sync, and health monitoring. Runs on port 4014 with its own PostgreSQL database (claw_workspace).

## Tech Stack

- **Runtime**: NestJS 10 with TypeScript (strict mode)
- **Database**: PostgreSQL with Prisma ORM (claw_workspace database)
- **Cache**: Redis (ioredis) — OAuth state, refresh locks
- **Messaging**: RabbitMQ (amqplib)
- **Validation**: Zod
- **Auth**: JWT via @claw/shared-auth
- **Logging**: nestjs-pino structured logging
- **Encryption**: AES-256-GCM for all OAuth tokens and API keys

## Architecture

```
Controller → Service → Repository (data access)
                     → Manager (OAuth token lifecycle, sync, health)
                     → Adapter (provider-specific API calls)
```

**Outbound HTTP has one door (TD-040).** Never call `fetch` here. Use
`guardedFetch(declaredBase, url, init)` from `common/utilities/guarded-fetch.utility.ts`
— `declaredBase` is the constant / admin-configured base / `*_SERVICE_URL` the URL
was built from, never user or payload input. It enforces the shared
`assertSafeRequestUrl`, host === declared host, and `redirect: 'error'`. Graph
`/content` downloads use `guardedDownloadFetch` (one checked hop, no headers).
A bare `fetch(` fails `tools/__tests__/service-fetch-url-guarded.test.mjs`.
**Pinned (ADR-245):** a host that is not a `*_SERVICE_URL` or in `PROVIDER_CONSTANT_HOSTS` (a self-hosted GitLab) is
sent through `outboundTransport.pinned` (resolve once, check every answer, connect to a checked address; private
allowed, metadata never). The download hop is pinned and public only. Unit tests replace `outboundTransport` and
`outboundResolution` in `vitest.setup.ts`; `guarded-fetch-pinned.utility.spec.ts` runs the real client.
Details: [`docs/04-backend/service-guide-workspace-security.md`](../../docs/04-backend/service-guide-workspace-security.md) §1a.

**A refused user-typed base URL is reported (ADR-233).** `WorkspaceConnectorService.testPat` reports
`SSRF_REFUSED` (via `modules/workspace/clients/abuse-signal.client.ts`, through `guardedFetch`) only when the typed
`baseUrl` was refused and `internalHostOf` calls it internal. The controller passes the JWT user id; an admin-configured
host is accepted and never reported.

## Owned Tables

Core connector/sync: `WorkspaceConnector`, `WorkspaceSyncRun`, `SyncCadenceDefault`,
`WorkspaceHealthEvent`, `WorkspaceObject`, `WorkspaceAction`, `WorkspaceProviderDefinition`,
`WorkspaceProviderAppConfig`, `WorkspaceObjectLink`.

AI Action Approval Engine: `AiActionPolicy`, `AiActionApprovalQueue`.

Webhooks & event fabric: `WebhookDelivery`, `WorkspaceEvent`.

Auto-suggest / digest / inbox: `AutoSuggestRun`, `SuggestionDeduplication`,
`SuggestionTriggerRule`, `ImplPromptHandoff`, `DigestSnapshot`, `UserDigestPreference`.

Learned preferences: `UserAutomationPreference`.

Email drafting: `UserEmailSignature`, `UserEmailTemplate`.

Peer connector-sharing: `WorkspaceConnectorGrant`.

Chains / automations: `WorkspaceChain`, `WorkspaceChainTemplate`, `WorkspaceChainRun`,
`WorkspaceChainRunStep`.

Admin settings (rule 76): `TunableSetting`, `TunableSettingHistory` (scope `delivery`, route
`workspace/admin/tunable-settings`, files under `modules/tunable-settings/settings/`).

## File delivery (2026-12-22, not deployed)

`modules/delivery` sends a user's file to their own email or Google Drive, only after the user confirms. Rules:
[its CLAUDE.md](src/modules/delivery/CLAUDE.md). Email needs `CONTACT_EMAIL_ENABLED`, `CONTACT_EMAIL_PROVIDER=smtp`,
`CONTACT_EMAIL_FROM` and `CONTACT_SMTP_*` in this container; without them it answers `EMAIL_UNAVAILABLE`.
Settings health is on `GET /api/v1/metrics` (`claw_workspace_*`).

Boot traps are not unit-test visible: `DeliveryRepository` injects `REDIS_CLIENT`, so `RedisModule` must export it. A
module spec imports the real infrastructure module and overrides only the client.

## Key Environment Variables

- `WORKSPACE_DATABASE_URL`
- `WORKSPACE_PORT` (default: 4014)
- `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`
- `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`
- `JIRA_CLIENT_ID`, `JIRA_CLIENT_SECRET`
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`
- `ENCRYPTION_KEY` (shared 64-char hex)
- `REDIS_URL`, `RABBITMQ_URL`, `JWT_SECRET`

## Commands

```bash
npm run dev          # Start with hot reload
npm run build        # Production build
npm run typecheck    # TypeScript type check
npm run test         # Run unit tests
npm run migrate:dev  # Create and run migration
```

## Docker Rebuild Procedure

```bash
docker stop claw-workspace-service
docker rm claw-workspace-service
docker rmi claw-workspace-service
./scripts/claw.sh service:rebuild workspace-service
```

## AI Action Approval Engine (Stream 10)

The approval queue + risk-policy engine lives under `src/modules/ai-actions/`. Architecture: [`docs/03-architecture/ai-action-approval-flow.md`](../../docs/03-architecture/ai-action-approval-flow.md).

### Key components

| Layer      | File                                                  | Responsibility                                                          |
| ---------- | ----------------------------------------------------- | ----------------------------------------------------------------------- |
| Manager    | `managers/ai-action-risk-scorer.manager.ts`           | PII regex + heuristic score (0–100) → risk label                        |
| Manager    | `managers/ai-action-policy-matcher.manager.ts`        | DENY > AUTO_APPROVE > ALLOW resolution                                  |
| Manager    | `managers/ai-action-approval.manager.ts`              | `enqueueSuggestion()` orchestrator — single entry point for all callers |
| Manager    | `managers/ai-action-default-policy-seeder.manager.ts` | Boots 13 system policies (idempotent)                                   |
| Manager    | `managers/ai-action-queue-expiry-sweeper.manager.ts`  | Cron `0 */15 * * * *` + advisory lock; expires PENDING after 24h        |
| Service    | `services/ai-action-policy.service.ts`                | Admin CRUD on `AiActionPolicy`                                          |
| Service    | `services/ai-action-approval-queue.service.ts`        | approve/reject/edit/bulk                                                |
| Repository | `repositories/ai-action-policy.repository.ts`         | data access; `findActive()` returns priority DESC                       |
| Repository | `repositories/ai-action-approval-queue.repository.ts` | data access; `findExpired()` powers the sweeper                         |

### Hard rules — never violate

1. **IMPL_PROMPT never auto-approves.** `deny-impl-prompt-auto-approve` system policy enforces this at priority 999. Stream 41 depends on it.
2. **DENY beats AUTO_APPROVE regardless of priority.** The matcher short-circuits on the first DENY hit.
3. **Admin policy regexes pass through `compilePolicyPattern`** for ReDoS defence — never use `new RegExp(userInput)` directly.
4. **System-default policies cannot be deleted via REST** (HTTP 409). Only DB direct manipulation can change them, and then they re-seed on next boot.
5. **Bulk approve excludes CRITICAL rows.** `CRITICAL_RISK_REQUIRES_INDIVIDUAL_REVIEW` is the standard reason code.
6. **Reason is required for HIGH/CRITICAL rejection** (≥10 chars) — Zod-validated at controller layer + guarded again in service.

### Calling the engine from a new caller (future streams 12, 13)

```typescript
const result = await aiActionApprovalManager.enqueueSuggestion({
  userId: user.id,
  connectorId: connector.id,
  actionKind: 'SUMMARIZE',
  provider: WorkspaceProvider.JIRA,
  draftPayload: { body: 'AI-drafted summary…' },
  generatedBy: { provider: 'OPENAI', model: 'gpt-4o' },
  sourceObjectId: ticketId,
});
// result.status ∈ { PENDING_APPROVAL, AUTO_APPROVED, DENIED }
```

### QA harness

`qa/test-stream-10-approval-engine.sh` runs 18 live API + DB checks. Master harness `qa/test-workspace-automation-full.sh` chains it.

## Chains / Automations (Phases 07–09)

Mechanical, multi-step automation runs against connectors, driven by a step DSL. `src/modules/chains/`.

| Layer      | File                                            | Responsibility                                                                                                                   |
| ---------- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Manager    | `managers/chain-executor.manager.ts`            | Runs a chain step-by-step, resolving placeholders, dispatching to the connector adapter, persisting `WorkspaceChainRunStep` rows |
| Manager    | `managers/chain-nl-draft.manager.ts`            | Natural-language → chain-definition draft (Phase 09); human reviews and saves, never auto-runs                                   |
| Manager    | `managers/chain-orphan-run-recovery.manager.ts` | Sweeps stuck `RUNNING` runs past a cutoff for crash recovery                                                                     |
| Controller | `controllers/chain.controller.ts`               | `workspace/chains` — CRUD, `POST :id/run`, `POST :id/runs/:runId/resume`, `GET :id/runs`                                         |
| Controller | `controllers/chain-template.controller.ts`      | `workspace/chain-templates` — `GET` list, `POST :key/instantiate`                                                                |

**Hard rules:**

1. A failed step's `error` is always classified into `WorkspaceChainStepErrorClass`
   (`TRANSIENT`, `AUTH`, `RATE_LIMIT`, `VALIDATION`, `PERMISSION`, `CONFLICT`, `PERMANENT`) so a
   human deciding whether to resume can tell a worth-retrying failure from one that won't fix
   itself on retry.
2. NL-drafted chains are never auto-triggered or auto-run — a human always reviews and explicitly
   saves before a draft becomes a real, runnable chain.
3. Frontend: `apps/claw-frontend/src/app/(portal)/workspace/automations/` — the Automations page
   (Phase 08) is the only UI surface for chains; there is no separate "workflow" concept to keep in
   sync with it.
4. A run is never tied to its request (2026-12-03): `run`/`resume` wait `CHAIN_RUN_RESPONSE_WAIT_MS`
   (20 s) and then answer `RUNNING`. Do not make them await the whole chain again, and do not raise
   timeouts instead. The orphan sweep judges the heartbeat (`updatedAt`), never `startedAt`. A resume
   claims the run with `claimFailedRunForResume` before any write.
5. A step that may already have been sent is never sent again (2026-12-11): `resume` refuses when its next step is
   still `RUNNING` or carries `CHAIN_STEP_INTERRUPTED_MESSAGE` (set by the orphan sweep). After `executeWriteAction`
   returns, nothing may turn a failed bookkeeping write into a `FAILED` step.

## Webhooks & Event Fabric (Phases 03, 14)

Provider webhook ingestion → durable, deduped, signature-verified delivery record → best-effort
RabbitMQ event publish. `src/modules/webhooks/`.

| Layer      | File                                               | Responsibility                                                                                                                     |
| ---------- | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Manager    | `managers/webhook-receiver.manager.ts`             | `receive()`: preflight (size/rate-limit) → verify → dedup → persist → publish. `replay()`: manual re-publish for a stored delivery |
| Utility    | `utilities/webhook-signature-verifiers.utility.ts` | Per-provider HMAC/token verifiers (GitHub, GitLab, Bitbucket, Slack, Jira, Figma)                                                  |
| Controller | `controllers/webhook-receiver.controller.ts`       | `POST workspace/webhooks/:provider/:connectorId`, `GET deliveries`, `POST deliveries/:id/replay`                                   |

**Hard rules:**

1. **The webhook HTTP response never depends on RabbitMQ being reachable.** `publish()` always
   catches and warn-logs — the delivery row is the durable source of truth; the event is
   best-effort. Chaos-tested in `managers/__tests__/webhook-receiver.manager.spec.ts` (Phase 15).
2. **Slack requires the `X-Slack-Request-Timestamp` skew check** (`SLACK_MAX_TIMESTAMP_SKEW_MS`,
   5 minutes) before the HMAC comparison — without it a captured, validly-signed payload can be
   replayed indefinitely, since the signature itself never expires (Phase 14).
3. Bitbucket and Jira verifiers are **honest no-op stubs** (`signatureValid: true`
   unconditionally) — neither provider's webhook model in this app has a real HMAC secret to
   verify against. Do not "fix" this without first getting a verified external API contract.
4. `replay()` marks a delivery `processedAt` even if the republish it triggers fails — there is no
   durable "replay failed" signal today (documented gap, Phase 15).

## Knowledge Graph — Object Links (Phase 10)

`WorkspaceObjectLink` rows record detected relationships between synced objects (e.g. a GitHub PR
referencing a Jira ticket). Extraction and resolution live in `src/modules/workspace/` alongside
sync (`workspace-object-link-resolution.constants.ts` + the object manager's
`detectAndCreateLinks`/`resolveLinksForObjects`) and are wired into every sync path as of Phase 10
— previously the table existed but nothing populated it.

## Learned Preferences (Phase 11)

Every AI-action approval-queue decision (`APPROVED`, `REJECTED`, `AUTO_APPROVED`, `EDITED`) is
classified and rolled up into `UserAutomationPreference`. `src/modules/learning/`.

| Layer    | File                                        | Responsibility                                                     |
| -------- | ------------------------------------------- | ------------------------------------------------------------------ |
| Manager  | `managers/preference-classifier.manager.ts` | Heuristic-v1 classification of a decision into a preference signal |
| Service  | `services/preference-upsert.service.ts`     | Upserts the rolled-up preference row                               |
| Consumer | `consumers/*`                               | RabbitMQ consumer wiring decisions into the classifier             |

Preferences feed back into AI-action generation as of Phase 11 (previously the read endpoint
existed but nothing consumed it). An LLM-backed classifier beyond today's heuristic-v1, and a
memory-service write-path fix, are out of scope for workspace-service — they belong to
memory-service's own team.

## Peer Connector-Sharing (Phase 12)

A connector owner can grant another user scoped access without transferring ownership.
`src/modules/connector-access/`.

| Layer      | File                                              | Responsibility                                                                                                                                                                            |
| ---------- | ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Service    | `services/connector-access.service.ts`            | `actionAllowed()` — maps effective access (`ConnectorAccessSource`: `OWNER`/`GRANT`/`NONE`) onto a requested `ConnectorAction` (`VIEW`/`PROPOSE_AI_ACTION`/`EDIT_CONFIG`/`MANAGE_GRANTS`) |
| Controller | `controllers/connector-grant.controller.ts`       | `workspace/connectors/:connectorId/grants` — list/create/revoke                                                                                                                           |
| Controller | `controllers/connector-grant-inbox.controller.ts` | `workspace/connectors/shared-with-me` — a grantee's own inbox view                                                                                                                        |

**Note:** true org-level RBAC (roles, org-scoped installations) needs `auth-service` schema/claims
work that doesn't exist yet — out of scope for workspace-service alone. `ConnectorAccessService.revoke()`
hard-deletes the grant row with no durable audit trail (documented gap, Phase 14).

## PAYG credit metering (C4 — U8/U9/U10/U12)

**This service does NOT meter. It attributes.** Every paid provider call it makes
goes out through `modules/ai-actions/utilities/cloud-generation-client.utility.ts`
→ chat-service `POST /internal/chat/generate`, and the PAYG reservation is taken
_inside chat-service_, around the provider request it owns. Adding a
`PaygMeter.reserve` here would put two holds on one provider call and settle both
— the user pays twice for one answer. That is decision D5, "one reservation, not
two"; do not "fix" the apparent gap by wrapping a meter around `callCloudGenerate`.

**The call is authenticated.** chat-service guards `POST /internal/chat/generate`
with `ServiceTokenGuard`, so `callCloudGenerate` sends
`Authorization: Service <INTER_SERVICE_AUTH_TOKEN>` (via `buildAuthHeader()`,
token from `AppConfig`). Without it every cloud action, review, chain draft is a 401. `cloud-generation-client.utility.spec.ts` asserts the header. **Multi-model
review fails as a whole** (`422 AI_ACTION_UPSTREAM_FAILED`) when every reviewer
failed; it is never a 200 with all reviewers `success:false`. Judge failure alone
stays a 200 with `judge.success:false`.

What this service is responsible for is telling chat-service **whose** credit is
being spent and **which** surface spent it. `CloudGenerateInput` therefore carries
required `userId` and `surface`, and neither is ever defaulted: a defaulted
`userId` charges the wrong wallet, and a defaulted surface makes the spend
anonymous on the billing page.

| Call site                                                                                   | Surface            | Where the user id comes from                                                                           |
| ------------------------------------------------------------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------ |
| `ai-actions/managers/ai-action-execution.manager.ts` `executeGeneration`                    | `WORKSPACE_ACTION` | `RunAiActionInput.userId` — now **required**, from `@CurrentUser()` in `ai-action.controller.ts`       |
| `ai-actions/managers/multi-model-review-orchestrator.manager.ts` `runReviewer` / `runJudge` | `WORKSPACE_ACTION` | `MultiModelReviewInput.userId`, set by the controller from the token — **never from the request body** |
| `chains/managers/chain-nl-draft.manager.ts` `generate`                                      | `WORKSPACE_ACTION` | the `userId` `draft()` already receives                                                                |

**N calls, N reservations.** The AI-action fallback chain, the up-to-five reviewer
fan-out plus judge, and the NL-draft retry loop each issue one HTTP request per
paid attempt, so chat-service reserves and settles each separately. Batching them
into one request would bill N provider calls as one.

**Upstream failures are plain, never raw (2026-10-14).** `callCloudGenerate` throws
`CloudGenerationError` (message is only `Cloud generation failed (HTTP n)`; the body
goes to the log). Reviewer `errorMessage`, the judge message and the 422
`AI_ACTION_UPSTREAM_FAILED` text come from `describeUpstreamFailure`
(`ai-actions/utilities/upstream-failure.utility.ts`): a short sentence plus a stable
`UPSTREAM_*` code (also in the 422 `details.upstreamCode`). Never put a chat-service
or provider body in a user-facing string.

**NL draft has an overall deadline.** `NL_DRAFT_OVERALL_DEADLINE_MS` (45 s, under
nginx's 60 s) bounds `chain-nl-draft.manager` `draft()`: each call timeout is capped
to the time left, and once it passes no further model or attempt starts; the request
fails with 504 `CHAIN_NL_DRAFT_TIMED_OUT`. Attempts stay sequential on purpose: each
is a separately reserved paid call, and parallel attempts would multiply spend.

**The local branches cost no credit but count toward the token quota (2026-11-30).** `callOllamaGenerate` in
`ai-action-execution.manager` and `chain-nl-draft.manager` runs on the operator's own hardware, so it takes no hold.
It goes through `LocalGenerationMeterManager`: the user's token quota is checked first and the tokens are recorded
after. A quota refusal is rethrown as 429 with its `QUOTA_*` code
(`workspace.ai_action.token_quota_exceeded`) and no further model is tried. A new local model call here goes through
that meter. Cloud calls are checked and counted by chat-service (`WORKSPACE_ACTION`).

**U12 (`ticket-planning/managers/impl-handoff.manager.ts`) has nothing to meter.**
It calls chat-service `POST /internal/chat/threads/seeded` and agent-service
`POST /internal/agent/terminal/seed-command`. `seedThread` writes a thread row and
a USER message row and performs **no inference**; the spend happens later, when
the user sends in that thread, and is metered by chat-service under `CHAT`. Both
routes require the service token (security audit 2026-11-27), so both calls send
`Authorization: buildAuthHeader()`; `ticket-planning/__tests__/impl-handoff.manager.spec.ts`
asserts it.

**This service's own `internal/*` routes take the service token too.**
`internal/workspace/search` (chat-service's workspace context; the body carries a
`userId`) and `internal/workspace/sync/health` carry a class-level
`ServiceTokenGuard` from `app/guards/service-token.guard.ts`. The sync-health
route is not a container probe: Docker, health-service and Prometheus use
`/api/v1/health` and `/api/v1/metrics`.

**`workspace/services/workspace-entitlement.service.ts` is not the gate.** It only
exposes `resolve()`. Quota and credit enforcement live in auth-service, reached
through chat-service's reservation. Do not add credit logic there.

## Hidden platform identity (ADR-136)

One-shot AI actions (`buildAiActionPrompt`, the reviewer calls and the judge) append a short
hidden identity block to the SYSTEM prompt only. It is a workspace-local copy of the chat-service
text (`ai-actions/constants/platform-identity.constants.ts`, no shared package holds it): change
both together. Never store it, never put it in the user prompt, never echo it.

## Cost-class plans (ADR-198, 2026-10-31)

AUTO model choice (`ModelCatalogResolverManager.filterToPlan`) passes each model class to `isModelAllowedForUsage`; without it a cost-class plan (Free, Starter, ...) is refused every model. `ModelCostClassResolverManager` reads the classes from routing-service `POST /internal/router-models/costs/classes` (service token, `ROUTING_SERVICE_URL`, 300 pairs per call, key `JSON.stringify([provider, model])`, both `models/x` and `x` asked, 60 s cache, failures never cached). No answer means no model (fail closed). Only a cost-class plan calls routing.

## Webhook delivery list has no raw bodies (2026-11-29, rules/07 item 9)

`WebhookDeliveryRepository.list` omits `rawPayload` (the admin row shows `bodyBytes`); replay reads by id.

## Provider and mail text is read in linear time (2026-11-29, rules/69)

Mail HTML, GitLab payload URLs, Slack and Jira text and draft bodies are user or hostile text (a payload is up to the 10 MB
body limit). A pattern that is retried from every position of a run costs the square of it: 200,000 characters held the
service's only thread for 4 to 19 s. Now: `common/utilities/nested-quantifier.utility.ts` (the check in
`compilePolicyPattern`), `common/utilities/trailing-characters.utility.ts` (the GitLab `baseUrl` trims in
`gitlab.adapter.ts` and `gitlab-write-actions.helper.ts`), `common/utilities/html-tag-strip.utility.ts`
(`extractBodyText`, mail HTML), `trimEnd()` for a draft body's trailing whitespace (`gmail-compose.helper.ts`), and
`modules/workspace/utilities/slack-channel-reference.utility.ts` (Slack references in stored object content). Each has a
spec that compares the old pattern with the new code and times 200,000 hostile characters (budget 500 ms).
`stripImages` (`/<img\b[^>]*>/`) runs only on DOMPurify output, where an unclosed `<img` cannot survive (probed), so it
stays. A tag-like old pattern is never kept in a test (CodeQL `js/bad-tag-filter`): assert recorded outputs instead.

## Every byte path is scanned (2026-12-03, rule 73, ADR-264)

Owner order: every byte anyone can hand us is scanned by ClamAV plus the multi-check pipeline, 100 percent. This service
carries no scanner ([rule 73](../../rules/73-every-byte-a-user-hands-us-is-scanned-before-use.md) item 3): it asks
file-service, `POST /api/v1/internal/files/scan` (service token, nothing stored, at most 15 MB decoded, name at most 255,
type at most 127), through `common/utilities/file-scan-client.utility.ts` (`scanBytesInternal`, same `guardedFetch` door as
`uploadInternal`). `FILE_SERVICE_URL` is the existing value; nothing new in `.env`.

**The one gate for bytes that leave under ClawAI's OAuth app** is `common/utilities/outbound-upload-scan.utility.ts`:

| Entry point                                                                    | Bytes                                         | Scan site                                                                                                                                                        |
| ------------------------------------------------------------------------------ | --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `UPLOAD_ONEDRIVE`, `UPLOAD_SHAREPOINT` (`contentBase64` in the action payload) | decoded, 4 MiB cap                            | `onedrive.adapter.ts` / `sharepoint.adapter.ts` `uploadFile`: `scanOutboundBytes` on the exact buffer, right before the Graph `PUT`                              |
| `UPLOAD_DRIVE` (`content`, UTF-8 text)                                         | the text as bytes                             | `google-drive.adapter.ts`, right before the multipart `POST`                                                                                                     |
| the same three at draft time                                                   | same                                          | `WorkspaceActionService.createDraft` and `editDraft` call `assertUploadDraftClean` (422 / 503 `BusinessException`), so a refused file is never stored as a draft |
| approval, bulk approval and chain steps                                        | same                                          | they all end in the adapter's `executeWriteAction`, so the adapter scan covers them (`ActionExecutionManager`, `ChainExecutorManager`)                           |
| Gmail `SEND_EMAIL` / `REPLY_EMAIL` / `CREATE_DRAFT`                            | text/plain body, no attachment is ever built  | no file bytes exist: not scanned (text only)                                                                                                                     |
| Gmail inbound attachments (`gmail-attachment.helper.ts`)                       | bytes from Gmail                              | stored through `uploadInternal` -> file-service's full upload pipeline; a refused one is skipped and its text is never extracted                                 |
| signed provider webhooks                                                       | JSON text, capped by `WEBHOOK_BODY_MAX_BYTES` | signature-checked, not files                                                                                                                                     |

Rules for anyone touching it:

- **Scan the buffer you send.** An adapter that relays user bytes calls `scanOutboundBytes` with the very buffer it is about to
  send and returns `{ success: false, errorMessage }` from `uploadRefusalMessage(verdict)` unless the verdict is CLEAN. A new
  upload action type goes in `BYTE_UPLOAD_ACTION_TYPES` and `extractUploadBytes`, and in
  `tools/__tests__/upload-entry-points-scanned.test.mjs`, in the same change.
- **Fail closed.** Only `200 { clean: true }` is CLEAN; a 422 (any body), a 413 or `clean: false` is `FILE_SECURITY_CHECK_FAILED`; a timeout, a
  refused connection, a 401/404/5xx or an unreadable body is `ANTIVIRUS_UNAVAILABLE (503)`. A file over 15 MB or with a type
  over 127 characters is refused without a call; an empty file has nothing to scan. The text of the refusal names no host,
  signature or file; `(503)` keeps the chain classifier reading an outage as TRANSIENT.
- **Judge what is relayed.** The name scanned is the last NON-EMPTY segment of the relayed path; a name ending in a separator or a
  dot segment, or an empty or blank one, is refused (`evil.exe/` is stored as `evil.exe`). The declared type must be a
  well-formed `type/subtype` with optional parameters and no control character (a line break would inject a part into the Drive
  multipart body). Both are refused even for an empty file, without a call.
- **Draft cache and budget.** `assertUploadDraftClean` remembers CLEAN verdicts for 5 minutes (200 entries, key = SHA-256 over
  bytes, name and type; never a refusal or outage); the adapters never use it. `POST /workspace/actions` and
  `PATCH /workspace/actions/:id` carry `ACTION_DRAFT_THROTTLE` (30 a minute per user).
- **Never log a file name on a scan failure.** `gmail-attachment.helper.ts` logs a fixed line with the file-service status only.
- **Never log or send the error text** of a failed scan, a file name or the bytes. The scan name is the last path segment of
  the user's file name (at most 255), because the extension blocklist is meant to judge it.
- Specs: `common/utilities/__tests__/file-scan-client.utility.spec.ts`, `outbound-upload-scan.utility.spec.ts`, the three
  adapters' "virus scan before the relay" blocks, `actions/managers/__tests__/action-execution-upload-scan.spec.ts` (real
  adapters, nothing reaches Microsoft or Google when the scan refuses), the chain and draft specs.

## A model is picked from the chat dropdown, never typed (rules/71)

A setting here that names a model is chosen in the UI with the chat dropdown (`ModelPicker`), never a text box or a
list built by the screen, and the route that saves it checks the model against the connector catalogue, not only its
shape. Steps: [`skills/pick-a-model-with-the-chat-dropdown.md`](../../skills/pick-a-model-with-the-chat-dropdown.md).

## Account deletion (2026-12-12)

`modules/account-deletion` is the one subscriber to `user.deleted` (the event arrives again at +1 h and +24 h with the same
`eventId`; every step is idempotent). Per owned connector, in batches of 25: the stored OAuth tokens are decrypted and
revoked at the provider through the adapter's optional `revokeToken` (Google Drive, Gmail, Google Calendar: the Google
revocation endpoint; Slack: `auth.revoke`; best effort, never blocking, never logged; Microsoft and the other providers
have no usable revocation endpoint, so their tokens are only deleted here). Then the rows without a foreign key to the
connector (webhook deliveries, workspace events, grants, grant audit log) and the cascade children (objects, actions, sync
runs, health events) are removed in batches of 500, the connector last (so a failed run still finds it on retry). Then
every row keyed by the user: chains and runs, approval queue, actions, objects, suggestion dedup, handoffs, digest
snapshots and preferences, automation preferences, email signatures and templates, grants held by the user. Shared
configuration is kept but stops naming the person: `AiActionPolicy.createdBy`, `SuggestionTriggerRule.createdBy` and
`WorkspaceAction.reviewedBy` become null; `WorkspaceProviderAppConfig.createdBy`, grants and grant-audit `grantedBy` /
`revokedBy` become one random `deleted-user-<uuid>` placeholder. A failure throws (broker retries 3 times, then the dead
letter queue). Not removed: other users' queue entries / chain steps that reference a deleted connector id (their own
data), Redis `oauth:state:*` (expires on its own, minutes) and the in-memory rate-limit buckets.
