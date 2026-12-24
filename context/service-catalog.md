# Service Catalog

One entry per backend service. Derived from `.ai/manifests/services.json`
(path, port, DB, models, deps), `event-graph.json` (produced/consumed events),
`api-endpoints.json` (routes), and `nginx-routes.json` (gateway prefix). When any
of these drift, regenerate the manifests and update this file.

Last verified: 2026-10-04 (media tools bullets added 2026-12-24).

Every service depends on `@claw/shared-constants`, `@claw/shared-types`,
`@claw/shared-utilities` (health depends on shared-utilities only); most also on
`@claw/shared-rabbitmq` and `@claw/shared-entitlements`. Only agent, payment,
research, and workspace add `@claw/shared-auth`. auth, payment, routing and chat also use `@claw/shared-settings` (their own settings registry, rule 76); threads, thread-generation, file, research, file-generation, live and workspace host theirs through `@claw/shared-settings-nest`, the shared Nest module (ADR-300, ADR-301). In live-service it holds only the platform media settings. All 17 non-health services publish
`log.server`.

---

## claw-auth-service — :4001 · PostgreSQL

- **Path:** `apps/claw-auth-service` · **Gateway:** `/api/v1/auth`, `/api/v1/users`, `/api/v1/admin`
- **Owns:** User, Session, Role, RolePermission, Plan, PlanModelAccess, UserPlanAssignment, TokenUsageLedger, SystemSetting
- **Responsibility:** JWT + refresh-token rotation (argon2), RBAC roles/permissions, plans & entitlements, quota reserve/finalize/release (`/internal/quota/*`), user CRUD.
- **Produces:** `user.created`, `user.deactivated`, `user.login`, `user.logout`, `user.role_changed`.
- **Pitfalls:** identity/permission changes are the authentication-security pack — read `rules/08-security-rules.md`. Quota endpoints are internal-only.
- **Media tools (2026-12-24):** the money side of media. `POST /internal/credit/media-quote` (price shown to the user), the 20% media margin (`auth.mediaMarginBps`, only for pictures, filmed video and music), `weighted_usage_records.media_margin_bps` and `.charged_micro_usd`, and `credit_late_settles` for a settle that comes after the sweeper released the hold (admin list `GET /api/v1/admin/credit/late-settles`). There is no `video-allowance` and no `VIDEO_STUDIO` surface in the code, although ADR-329 names them.

## claw-chat-service — :4002 · PostgreSQL

- **Path:** `apps/claw-chat-service` · **Gateway:** `/api/v1/chat-threads`, `/api/v1/chat-messages`
- **Owns:** ChatThread, ChatMessage, ChatMessageContextReceipt, MessageAttachment, FileDeliveryRecord
- **Responsibility:** threads/messages, context assembly (pulls memories, context packs, file chunks over HTTP), execution + fallback, SSE streaming (`stream/:threadId`), multi-model modes (parallel, best-of-n, consensus, cost-ensemble, decompose, escalation-chain, pipeline, role-pack, verify, repair), file requests on every surface (`modules/file-turn`, ADR-318).
- **Produces:** `message.created`, `message.completed`, `message.routed` (consumed), `message.feedback_set`, `context.receipt_written`, `chat_thread.memory_toggled`, `chat_thread.context_toggled`.
- **Consumes:** `message.routed` (from routing).
- **Pitfalls:** SSE routes need `@SkipLogging()`, `@SkipThrottle()`, and nginx `proxy_buffering off`. When all providers fail you MUST store an error ASSISTANT message or the frontend polls forever (see `CLAUDE.md` "Fallback & Error Handling").
- **Media tools (2026-12-24):** `VideoProjectDispatchManager` turns a VIDEO turn (`turnIntent.media`) into a video project through image-service, writing the storyboard with the admin planner models (falls back to the single clip when projects are off); vendor web search and code tools (`modules/vendor-tools`, policy `decideVendorTool`, applied by `VendorToolsManager.apply`, CHAT and COMPARE only, settings `chat.vendor*`). No `make_video` tool exists.

## claw-connector-service — :4003 · PostgreSQL

- **Path:** `apps/claw-connector-service` · **Gateway:** `/api/v1/connectors`, `/api/v1/models`
- **Owns:** Connector, ConnectorModel, ConnectorHealthEvent, ModelSyncRun
- **Responsibility:** 7 cloud/local providers, AES-256-GCM-encrypted config, health checks, model sync, `/internal/connectors/config` for other services.
- **Produces:** `connector.created/updated/deleted`, `connector.synced`, `connector.health_checked`.
- **Consumers of its events:** audit + routing (synced, health_checked).
- **Pitfalls:** never expose `encryptedConfig`/API keys in responses. Vendor SDKs go in adapters only.
- **Media tools (2026-12-24):** `ModelKind` gained IMAGE, VIDEO, TRANSCRIPTION, DECISION; `GET /connectors/models-by-kind` lists media models; the chat picker shows only CHAT, speaking or music AUDIO, and IMAGE or VIDEO models the shared media tables know.

## claw-routing-service — :4004 · PostgreSQL

- **Path:** `apps/claw-routing-service` · **Gateway:** `/api/v1/routing`
- **Owns:** RoutingDecision, RoutingPolicy, RouterModelRegistry/Profile/Topic/Learned scores, ReplayRun/Case, RouterCircuitBreaker, RoutingFeedback/Outcome records, TaxonomyRole, and more (14 models).
- **Responsibility:** 5-stage AUTO pipeline (privacy → image → file → category → Ollama/heuristic), 7 routing modes, policies, replay lab, circuit breakers, learning loop, reading file requests (`turnIntent.file`, ADR-318).
- **Produces:** `routing.models.synced`, plus routing profile/circuit-breaker lifecycle events.
- **Consumes:** `message.created`, `message.completed`, `connector.synced/health_checked`, `model.pulled/deleted`, `llamacpp.model.loaded/unloaded/crashed`, routing profile events. Publishes `message.routed` back to chat.
- **Pitfalls:** model-routing pack; largest endpoint surface after workspace (57). Router prompt is built dynamically from installed models (5-min TTL cache).
- **Media tools (2026-12-24):** a VIDEO turn carries `turnIntent.media` (seconds, shape, height, style, look, voice, music); price rows for sized video (`<model>@<height>p`), transcription, decision and vendor tools (seed version 22); `model_cost_versions.code_run_per_unit_micro_usd`. A model with no price row is refused, never free.

## claw-memory-service — :4005 · PostgreSQL (pgvector)

- **Path:** `apps/claw-memory-service` · **Gateway:** `/api/v1/memories`, `/api/v1/context-packs`, `/api/v1/context`, `/api/v1/memory`
- **Owns:** MemoryRecord, MemorySuggestion, MemoryUsage, MemoryAuditLog, MemoryPreference, ContextPack(+Item/Version/Usage/Attachment/Template), WorkspaceObjectEmbedding
- **Responsibility:** memory CRUD + suggestion queue, extraction, sensitivity classification, retrieval bundle (`/internal/memories/retrieve`), context packs V2.
- **Produces:** `memory.extracted/suggested/approved/rejected/used/forgotten/redacted`, `context_pack.version_created/version_reverted`.
- **Consumes:** `message.completed` (extraction).
- **Pitfalls:** MEMORY_V2/CONTEXT_V2/RETRIEVAL_V2 flags gate behavior; retrieval token guard.

## claw-file-service — :4006 · PostgreSQL

- **Path:** `apps/claw-file-service` · **Gateway:** `/api/v1/files`
- **Owns:** File, FileChunk
- **Responsibility:** upload + 4-check security (ClamAV, magic bytes, filename, ZIP bomb), chunking (JSON/CSV/MD/text), OCR (optional), retention sweep, `/internal/files/*` for the other services, conversion through the convert worker (its only caller, ADR-317), search and delete from chat.
- **Produces:** `file.uploaded/chunked/deleted/downloaded/failed`, `file.upload_started/completed`, `file.ocr_started/completed/failed`, `file.extraction_failed`, `file.retention_expired`, `file.archive_expanded`.
- **Pitfalls:** ClamAV fail-safe rejects on scanner down; ZIP guardrails run before extraction. Every route that takes a user's bytes scans first, and other services call `POST /api/v1/internal/files/scan` instead of carrying a scanner ([rule 73](../rules/73-every-byte-a-user-hands-us-is-scanned-before-use.md), [every entry point](upload-entry-points.md)).
- **Billed media read:** `POST /api/v1/files/transcribe-text` (stateless; audio, or the audio track of a video; `PaygSurface.TRANSCRIPTION_READ`; ADR-216). Needs ffmpeg for video; unit-tested only so far.
- **Media tools (2026-12-24):** video composing for a project at `POST /api/v1/internal/files/compose` (kinds `motion`, `assemble`), `/compose/stop`, `GET /compose/capabilities`, one render at a time, **OFF** until `file.compose.enabled`; the speech-to-text provider chain (`file.stt.*`, Gemini then Groq then OpenAI by default); `store-generated-video-stream` keeps a finished scene. It is the only caller of the convert worker for these jobs.

## claw-audit-service — :4007 · MongoDB

- **Path:** `apps/claw-audit-service` · **Gateway:** `/api/v1/audits`, `/api/v1/usage`
- **Owns:** AuditLog, UsageLedger (Mongoose)
- **Responsibility:** the near-universal event consumer — records audit events + usage/cost/latency ledger.
- **Consumes:** almost every lifecycle event (agent capability, ai_action, connector, file, llamacpp, memory, message.completed, routing, user, workspace sync/action). See [event-flow-map.md](event-flow-map.md).
- **Pitfalls:** consumer-heavy; handlers must not swallow errors.

## claw-ollama-service — :4008 · PostgreSQL

- **Path:** `apps/claw-ollama-service` · **Gateway:** `/api/v1/ollama`
- **Owns:** LocalModel, LocalModelRoleAssignment, ModelCatalogEntry, ModelDiscovery(Run/Candidate/Source), PullJob, RuntimeConfig
- **Responsibility:** local model management, roles (ROUTER/CODING/…), catalog (142 models), pull jobs (SSE progress), generation, discovery.
- **Produces:** `connector.synced`, `connector.updated` (syncs local models as a connector). Gated by `local-ai` compose profile.
- **Pitfalls:** only runs when `--local-ai` is enabled; ROUTER-role models are excluded from user model selectors.

## claw-health-service — :4009 · no DB

- **Path:** `apps/claw-health-service` · **Gateway:** `/api/v1/health`
- **Owns:** nothing durable (open scanner incidents in Redis). Depends on the shared packages, Redis and outbound SMTP.
- **Responsibility:** aggregates `/health` from all services. New services must be added to its check list. Mails the
  operator when a virus scanner stays down (ADR-268).

## claw-client-logs-service — :4010 (env-only) · MongoDB

- **Path:** `apps/claw-client-logs-service` · **Gateway:** `/api/v1/client-logs`
- **Owns:** ClientLog (Mongoose, TTL 30d)
- **Responsibility:** batched frontend log ingestion + stats.
- **Pitfalls:** **no `*_SERVICE_PORT` constant** — port is `CLIENT_LOGS_PORT` env-only. Flagged in the inventory audit. See [port-and-service-map.md](port-and-service-map.md).

## claw-server-logs-service — :4011 (env-only) · MongoDB

- **Path:** `apps/claw-server-logs-service` · **Gateway:** `/api/v1/server-logs`
- **Owns:** ServerLog (Mongoose, TTL 30d)
- **Responsibility:** consumes `log.server` from all 17 non-health services; Elasticsearch-ready backend log viewer.
- **Pitfalls:** **no port constant** — port is `SERVER_LOGS_PORT` env-only.

## claw-image-service — :4012 · PostgreSQL

- **Path:** `apps/claw-image-service` · **Gateway:** `/api/v1/images`
- **Owns:** ImageGeneration, ImageGenerationAsset, ImageGenerationEvent, VideoGeneration (+ assets), AudioGeneration, AudioGenerationAsset, VideoProject, VideoShot, TunableSetting, TunableSettingHistory; audio (speech, music) generation at `/internal/audio/*` and `/audio/*` (ADR-215), the media endpoints chat-service's media tools call (ADR-213)
- **Responsibility:** image generation (OpenAI gpt-image-1/Gemini/xAI/SD/ComfyUI adapters), owner-only retry/retry-alternate + owner-guarded SSE `/images/:id/events`, service-token-guarded `/internal/images/*`, SSE progress (SD WebUI + ComfyUI adapters).
- **Pitfalls:** `image.generated`/`image.failed` patterns declared; ComfyUI/SD gated by `local-ai`.
- **Media tools (2026-12-24; live, multi-scene videos included):** multi-scene video projects (image-service module `video-project`; the storyboard writer `video-director` is in chat-service; `/api/v1/video-projects` and `/internal/video-projects`, worker with a lease, on in production, switch `media.video.projectsEnabled`); the voice chain `AUDIO_AUTO` (four admin slots) and music with a backup; sized video prices; its own settings registry at `/api/v1/admin/media/tunable-settings` (group `media.*`, [settings table](../docs/06-data/media-tools-settings.md)). It holds each paid step's money through auth-service; it never owns money. Runbook: [runbook-media-job-stuck-or-vendor-down](../docs/11-runbooks/runbook-media-job-stuck-or-vendor-down.md).

## claw-file-generation-service — :4013 · PostgreSQL

- **Path:** `apps/claw-file-generation-service` · **Gateway:** `/api/v1/file-generations`
- **Owns:** FileGeneration (also the job queue), FileGenerationAsset, FileGenerationEvent, TunableSetting(+History)
- **Responsibility:** makes new files from text: documents, slides, workbooks, charts, calendars and other niche formats, project ZIPs, translated documents; answer export, retry, `/internal/file-generations/generate`.
- **Pitfalls:** a format and kind that do not fit are refused, never swapped for TXT; it uses the daily slot only after the file is stored. Design: [file-generation-architecture](../docs/03-architecture/file-generation-architecture.md).

## claw-workspace-service — :4014 · PostgreSQL

- **Path:** `apps/claw-workspace-service` · **Gateway:** `/api/v1/workspace`
- **Owns:** 25 models — WorkspaceConnector(+Grant), WorkspaceObject(+Link/Embedding), WorkspaceSyncRun, WorkspaceChain(+Run/Step), AiActionPolicy/ApprovalQueue, WebhookDelivery, AutoSuggestRun, SuggestionTriggerRule/Deduplication, DigestSnapshot, and more.
- **Responsibility:** 12 workspace connectors (GitHub, GitLab, Jira, Slack, Drive, OneDrive, SharePoint, Confluence, Figma, Gmail, Bitbucket, ClickUp), OAuth2/PKCE, webhooks, scheduled sync, AI actions with approval queue, auto-suggest, sending a file to its owner's email or Drive after a confirmation (ADR-321).
- **Produces:** the largest event set — `workspace.sync.*`, `workspace_action.*`, `workspace_connector.*`, `workspace_object.synced`, `ai_action.*`, `workspace.auto_suggest.*`, `workspace.webhook.*`, `memory.preference.upserted`.
- **Pitfalls:** largest service (103 endpoints, the most test files); security-sensitive (OAuth secrets, webhook signatures).

## claw-agent-service — :4015 · PostgreSQL

- **Path:** `apps/claw-agent-service` · **Gateway:** `/api/v1/agent`
- **Owns:** AgentSession, Device, PairingRequest, DeviceCodeRequest, RefreshToken, TerminalCommand, ScheduledCommand, CapabilityInvocation, AccessPolicy, Recipe(+Run/Step), ActivityMemoryEntry, AgentSuggestion, LocalRepo, FileWatchEvent, Marketplace(Listing/Install), Organization(+Member)
- **Responsibility:** desktop agent — device pairing/auth, terminal command approval, capability framework (filesystem/process/…), recipes, fleet/org, marketplace, activity memory. Imports `@claw/shared-auth`.
- **Produces:** `agent.session_connected/disconnected`, `agent.device_paired/revoked`, `agent.token_rotated/reuse_detected`, `agent.policy_violated`, `agent.command_*`, `agent.mobile_action`, `agent.capability.*` (12 patterns).
- **Pitfalls:** every capability needs a DeviceScope + default AccessPolicy + audited event; no silently allowed actions.

## claw-research-service — :4016 · PostgreSQL

- **Path:** `apps/claw-research-service` · **Gateway:** `/api/v1/research`
- **Owns:** SearchProvider, SearchRun, ResearchRun, FetchJob, PageCache
- **Responsibility:** dynamic search/fetch/scrape/clone + evidence orchestration (Tavily, SearXNG, Ollama Web). Imports `@claw/shared-auth`.
- **Platform content:** `POST /internal/platform-content/read` reads one public post, video or page of about 60 platforms through adapters (public only, scanned, Wayback/snippet fallback; ADR-275).
- **Two production containers, one image (2026-12-17):** `research-service` (`RESEARCH_ROLE=api`, port 4016) and `research-worker` (`RESEARCH_ROLE=worker`, deep research jobs, **no port**, 1 CPU, 2 GB, heartbeat health). Development runs one container with `all`. See `docs/08-runtime-devops/docker-guide.md`.

## claw-llamacpp-service — :4017 · PostgreSQL (Debian base)

- **Path:** `apps/claw-llamacpp-service` · **Gateway:** `/api/v1/llamacpp`
- **Owns:** FrontierCatalogEntry, BinaryRelease, PullJob, HardwareSnapshot, ModelLoadEvent, PreflightOverrideAudit, RuntimeConfig
- **Responsibility:** local frontier LLMs via vanilla llama.cpp — binary lifecycle, HF pull jobs (SSE), single-resident process supervisor, OpenAI-compatible inference proxy, hardware preflight.
- **Produces:** `llamacpp.binary.installed/updated`, `llamacpp.pull.*`, `llamacpp.model.loaded/unloaded/crashed` (routing consumes these), `llamacpp.weights.deleted`, `llamacpp.preflight.overridden`.
- **Pitfalls:** base image MUST be Debian (`node:<.nvmrc>-bookworm-slim`) — release binaries are glibc-linked. `LLAMACPP_DATA_PATH` must live in the named volume. Has GPU overlays in compose.

## claw-payment-service — :4018 · PostgreSQL

- **Path:** `apps/claw-payment-service` · **Gateway:** `/api/v1/payments`, `/api/v1/billing`, `/api/v1/admin/billing`
- **Owns:** BillingCustomer, CheckoutSession, FxQuote, GatewayPlanMapping, IdempotencyRecord, InboxEvent, Invoice, InvoiceDelivery, InvoiceLine, OutboxEvent, PaymentMethod, PaymentTransaction, ProrationQuote, ReconciliationDivergence, ReconciliationRun, Refund, SeedExecution, Subscription, WebhookEvent
- **Responsibility:** PayPal and Paymob checkout/payment-method setup, subscriptions, immutable invoices, refunds, lifecycle sweeps, reconciliation, and the admin billing dashboard.
- **Produces:** billing subscription, payment, invoice, refund, and entitlement lifecycle events through the transactional outbox.
- **Calls:** auth internal plan/entitlement and provider-cost contracts; auth consumes payment events to project subscription state and revoke entitlements.
- **Pitfalls:** keep money in integer minor units or microUSD, keep `/internal/*` off nginx, use owner-token locks for scheduled jobs, and treat prices, refunds, and invoice snapshots as immutable records.

## claw-threads-service — :4019 · publication and community API

- **Path:** `apps/claw-threads-service` · **Gateway:** `/api/v1/thread-publications`
- **Owns:** `claw_threads` PostgreSQL; publications, immutable revisions, comments, reactions, change requests, and reports.
- **Responsibility:** owner publication lifecycle and authenticated community actions; report moderation requires `THREAD_PUBLICATIONS_MODERATE`. Account deletion cleanup and community UI remain pending; see [Threads architecture](../docs/03-architecture/clawai-threads-architecture.md).

## claw-thread-generation-service — :4020 · isolated generation pipeline

- **Path:** `apps/claw-thread-generation-service` · **Gateway:** internal only
- **Owns:** `claw_thread_generation` PostgreSQL; durable jobs, attempts, checkpoints, evidence, model outputs, and private revision drafts.
- **Responsibility:** service-token-only enqueue/cancel routes; dedicated `claw.threads.generation` worker; research, author consensus, Judge, and Critic pipeline. Publication read/approval handoff is pending.

## claw-plugin-service — :4021 · plugin and MCP catalog

- **Path:** `apps/claw-plugin-service` · **Gateway:** `/api/v1/plugins` (its `/api/v1/internal/*` routes are closed at the edge)
- **Owns:** `claw_plugin` PostgreSQL; the plugin catalog (seeded first-party manifests), `PluginSetting` admin settings, user installs with tool consents and write-only credentials, and the invocation audit table (MCP servers arrive later).
- **Responsibility:** Catalog (browse and detail), per-user installs under the plan cap, tool consent, write-only API-key credentials, admin kill switch and settings, and the `user.deleted` purge. Chat-service is the only future caller of the internal routes. Credentials use the separate `PLUGIN_ENCRYPTION_KEY`, checked at boot (ADR-172). Design: [plugins-and-mcp-design](../docs/implementation/plugins-and-mcp-design.md).

## claw-live-service — :4022 · live intelligence

- **Path:** `apps/claw-live-service` · **Gateway:** `/api/v1/live` (the SSE route `/api/v1/live/sessions/:id/stream` and the HLS proxy `/api/v1/live/streams/:id/hls/*` are unbuffered; its `/api/v1/internal/*` routes are closed at the edge) · **Also in production:** the Highlight worker's sidecars `highlight-db-relay`, `highlight-egress` and `highlight-clamav` (the upload scanner: official ClamAV image, no port, reachable only from the worker over the internal `claw-highlight-scan` network, ADR-259; not file-service's `clamav`)
- **Owns:** `claw_live` PostgreSQL (streams, processing runs, transcript segments, feed events and versions, translations, memory snapshots, viewer sessions and coverage, usage months and charges, billing state, provider costs, versioned policy, run tombstones) and the Redis keys `live:*` / `claw:live:*` (presence, SSE fan-out and replay).
- **Responsibility:** one shared processing run per source and mode (chunked ffmpeg audio, STT through file-service, summaries through a platform-paid model chain), per-viewer sessions, hybrid billing (free monthly seconds, then PAYG blocks), admin policy and the `user.deleted` purge (pending). It also hands public platform audio and video back as a file for chat (ADR-320). Needs ffmpeg in both images. Skeleton only so far (health, config, auth guards, first migration, default policy seeder). Contract: [live-intelligence-architecture](../docs/03-architecture/live-intelligence-architecture.md); decision [ADR-221](../docs/13-adr/adr-221-live-intelligence-shared-live-stream-analysis.md).

## claw-incident-service — :4024 · coding-agent diagnostic reports

- **Path:** `apps/claw-incident-service` · **Gateway:** `/api/v1/incidents` (own edge limits: 256 KB body, `incident_ingest` rate zone, `incident_conn` connection cap)
- **Owns:** `claw_incident` PostgreSQL (installation keys, sanitized events, grouped incidents, counters, kill switches, audit) and its Redis budgets and nonces, which fail closed.
- **Responsibility:** accept signed, opt-in reports from the coding agent, store and group them, let a user see and delete their own. A report is attacker-controlled text: it is stored, never acted on, and no route calls a model, a shell, git or a deploy (ADR-229).
- **Production:** optional. The container exists only while `CLAW_INCIDENT_SERVICE=true`; the intake then still waits for its database kill switches. Guide: [service-guide-incident](../docs/04-backend/service-guide-incident.md).

## claw-convert-worker — :4023 · file conversion

- **Path:** `apps/claw-convert-worker` · **Gateway:** none. One internal network, `claw-convert-link`, shared only with file-service, its only caller.
- **Owns:** nothing. No database, no secret, no volume; job files live in a 512 MB `/tmp` and are wiped after each job.
- **Responsibility:** converts and edits existing files (documents, images, audio, video, PDF, archives, data, OCR, compare, mail merge) with one forked process per job. file-service scans before and after, verifies and stores.
- **Architecture:** plain Node, not NestJS. Settings and limits arrive with each job (`packages/shared-convert`). Hard limits: 2 GB, 2 CPUs, 256 processes, read-only root.
- **Guide:** [service-guide-convert-worker](../docs/04-backend/service-guide-convert-worker.md).

## claw-security-watchdog — :4100 (default) · MongoDB (own)

- **Path:** `apps/claw-security-watchdog` · **Gateway:** one nginx path only, `/api/v1/admin/watchdog/*` (admin dashboard API, admin JWT checked by the service); never bound to a public port (see [nginx-reference.md](../docs/08-runtime-devops/nginx-reference.md), "Never-exposed services")
- **Owns:** `watchdog_events`, `watchdog_findings`, `watchdog_actions` (plain `mongodb` driver, no Mongoose), each with its own 90-day retention + offsite-archive-before-delete job (`src/retention/`)
- **Responsibility:** always-on AI-assisted monitoring of the production host — server logs, network, nginx, containers, MCP, Postgres/Redis/Mongo (metadata only by default), TLS certs and known vulnerabilities; 3-5 AI models verify a suspicious event (safe reproduction in an isolated sandbox) before alerting; admin dashboard + email alerting; auto-action on clear-cut cases.
- **Architecture:** not NestJS — no DI container. `src/main.ts` globs `src/watchers/<domain>/index.ts` directories at boot and calls each one's `start()`; every watcher is an independent, parallel piece of work. Shared skeleton: `src/shared/event-bus.ts`, `src/shared/mongo-client.ts`, `src/shared/feature-flags.ts`, `src/shared/logger.ts`. One combined `node:http` server (`src/http/server.ts`, `WATCHDOG_ALERTING_HTTP_PORT`, default 4100) mounts the self-protection heartbeat (`GET /health/heartbeat`, intentionally unauthenticated — self-throttled/self-fail2ban instead, for a free external uptime checker to poll), the alerting admin routes and the admin-settings admin routes; all three require the ADMIN role (admin-settings also checks the finer-grained `ADMIN_SECURITY_WATCHDOG_MANAGE` permission via entitlements).
- **Pitfalls:** `WATCHDOG_AUTO_ACTION_ENABLED` hard-defaults to `false` — every watcher must check it before any real remediation step. All eight watcher domains (log, network, nginx, containers, MCP, the three database watchers, cert/vuln), the AI-analysis pipeline, alerting, auto-action, sandboxed reproduction and self-protection are built and unit-tested; the Docker Compose / nginx / TLS / health-service production wiring is separate follow-up work (see the Dockerfile's own comment and [ADR-274](../docs/13-adr/adr-274-security-watchdog-service-exists.md)). Open question for that follow-up: the heartbeat endpoint's self-protection design calls for a free _external_ uptime checker, which needs some reachability, while it is currently mounted on the same socket as the ADMIN-only alerting/admin-settings routes that must never be internet-reachable — the infra wiring must resolve this (e.g. a heartbeat-only path at the nginx layer) rather than simply publishing the whole port.
