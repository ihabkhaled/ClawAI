# Claw Workspace Service — Development Rules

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
./scripts/claw.sh stop workspace-service
./scripts/claw.sh rm -f workspace-service
docker rmi claw-workspace-service
./scripts/claw.sh up -d --build workspace-service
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
