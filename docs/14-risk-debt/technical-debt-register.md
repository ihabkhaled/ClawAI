# Technical Debt Register

## Overview

This register tracks all known technical debt items in ClawAI, organized by category with severity, estimated effort, and priority. Each item includes actionable remediation steps.

Last updated: 2026-09-10

---

## Severity Scale

| Level    | Meaning                                                       |
| -------- | ------------------------------------------------------------- |
| Critical | Blocks production readiness or poses active security risk     |
| High     | Significant quality or maintenance concern; address before GA |
| Medium   | Noticeable issue; plan for next quarter                       |
| Low      | Minor improvement; address opportunistically                  |

## Effort Scale

| Level     | Meaning   |
| --------- | --------- |
| Low       | < 1 day   |
| Medium    | 1-3 days  |
| High      | 3-5 days  |
| Very High | 1-2 weeks |

---

## 1. Code Quality

### TD-001: ChatExecutionManager Cyclomatic Complexity

- **Severity**: High
- **Effort**: Medium
- **Location**: `apps/claw-chat-service/src/modules/chat-messages/managers/chat-execution.manager.ts`
- **Detail**: Cyclomatic complexity of 17 (lint manager limit is 15, now Oxlint, ADR-310). The execution method handles provider selection, fallback logic, streaming, error handling, and metric recording in a single flow.
- **Impact**: Difficult to test individual paths; high regression risk.
- **Remediation**: Extract provider-specific execution into strategy classes. Separate fallback chain logic into a dedicated `FallbackExecutor` utility. Break metric recording into a post-execution hook.

### TD-002: handleMessageRouted Method Length

- **Severity**: Medium
- **Effort**: Low
- **Location**: `apps/claw-chat-service/src/modules/chat-messages/` (RabbitMQ consumer)
- **Detail**: 51 lines (lint service limit is 30 lines per method, now Oxlint, ADR-310).
- **Impact**: Too many responsibilities in one method.
- **Remediation**: Split into `assembleContext()`, `executeCompletion()`, `storeResponse()`, and `publishCompletion()` private methods.

### TD-003: detectImageFollowUp Complexity

- **Severity**: High
- **Effort**: Medium
- **Location**: `apps/claw-chat-service/src/modules/chat-messages/`
- **Detail**: 55 lines with cyclomatic complexity of 28. Multiple nested conditionals.
- **Impact**: Extremely fragile; nearly untestable.
- **Remediation**: Extract pattern definitions to constants. Convert to rule-based pattern matcher. Each rule independently testable.

### TD-004: Pre-existing ESLint Warnings (now Oxlint, ADR-310)

- **Severity**: Low
- **Effort**: Low
- **Location**: Various services
- **Detail**: Multiple `prefer-nullish-coalescing` and `no-shadow` warnings.
- **Impact**: Minor; code works correctly.
- **Remediation**: Fix during regular refactoring, one service at a time.

---

## 2. Test Coverage

### TD-005: Manager Classes Under-Tested

- **Severity**: High
- **Effort**: High
- **Location**: All services with manager classes (chat, routing, memory, ollama)
- **Detail**: Manager classes contain the most complex logic but have the lowest coverage. `ChatExecutionManager` and `ContextAssemblyManager` particularly under-tested.
- **Impact**: High-risk code paths not validated; refactoring is dangerous.
- **Remediation**: Integration tests for each manager. Mock external calls. Target >80% branch coverage.

### TD-006: Frontend Component Tests

- **Severity**: Medium
- **Effort**: Medium
- **Location**: `apps/claw-frontend/src/components/`
- **Detail**: Chat components lack interaction tests. Most tests cover render-only.
- **Impact**: UI regressions not caught until E2E or manual testing.
- **Remediation**: Add Vitest + Testing Library tests for sending messages, model selection, file attachment.

### TD-007: E2E Test Coverage

- **Severity**: Medium
- **Effort**: High
- **Location**: Playwright tests
- **Detail**: Only happy path for login and basic chat. No error scenarios, fallback chains, or admin workflows.
- **Impact**: Integration-level bugs may reach production.
- **Remediation**: Add scenarios for provider failure + fallback, connector CRUD, routing policies, file upload.

---

## 3. Security

### TD-008: JWT Stored in localStorage (RESOLVED 2026-12-11)

- **Resolved by**: [ADR-279](../13-adr/adr-279-the-web-refresh-token-lives-in-an-httponly-cookie.md). The text below is the original finding.

- **Severity**: High
- **Effort**: High
- **Location**: `apps/claw-frontend/src/stores/auth.store.ts`
- **Detail**: JWT tokens in localStorage are vulnerable to XSS.
- **Impact**: If any XSS vulnerability exists, all sessions are compromised.
- **Remediation**: Migrate to HTTP-only cookies. Requires: auth-service Set-Cookie headers, Nginx cookie forwarding, frontend cookie-based auth, CORS `credentials: include`.

### TD-009: No CSRF Protection

- **2026-12-11**: the cookie routes (`/auth/web-session/*`) are CSRF guarded (ADR-279); all other routes use Bearer headers.

- **Severity**: Medium (conditional)
- **Effort**: Medium
- **Location**: All services
- **Detail**: No CSRF tokens. Currently mitigated by JWT in Authorization headers. Becomes critical if TD-008 is implemented.
- **Impact**: Low risk currently; high risk after cookie migration.
- **Remediation**: Implement CSRF tokens (double-submit cookie) simultaneously with TD-008.

### TD-010: Rate Limiting per User vs Global

- **Severity**: Medium
- **Effort**: Medium
- **Location**: All services (Throttler configuration)
- **Detail**: Rate limiting is per-IP, not per-user. A single user could consume the entire allocation.
- **Impact**: Potential for authenticated abuse.
- **Remediation**: Use JWT user ID as throttle key. Different limits per endpoint.

---

## 4. Performance

### TD-030: Chat pipeline reliability and traffic programme (2026-09-10)

- **Severity**: Critical
- **Effort**: Very High
- **Location**: `apps/claw-frontend` (query defaults, chat hooks, logger),
  `apps/claw-chat-service` (message sync, research orchestration),
  `apps/claw-research-service` (fetch/extract wiring),
  `apps/claw-client-logs-service` (single-event ingest contract)
- **Detail**: A measured audit found the idle chat page issuing ~83 API requests
  per minute (148 on a thread with a stale in-flight flag), every completed
  answer costing one full-conversation re-download, one HTTP request per client
  log line, and **no capability at all to read a URL a user pasted** — the fetch
  and extract services exist but are wired exclusively downstream of a keyword
  search. Root causes are enumerated per finding, with file and line, in the
  audit below. Do not re-derive them.
- **Impact**: Bandwidth and server cost scale with open tabs rather than with
  use; the assistant contradicts its own UI on URL requests; source counts
  overstate what was actually read.
- **Remediation**: Sequenced in the audit's own "Sequencing" section. Two
  dependencies are load-bearing: the message-list invalidation key must be fixed
  _before_ the polling is removed, and the client-logs service must accept an
  array _before_ the client can batch.
- **Evidence**: [`chat-pipeline-audit-2026-09.md`](chat-pipeline-audit-2026-09.md)
  · [`chat-pipeline-baseline-2026-09.md`](chat-pipeline-baseline-2026-09.md)

### TD-011: Context Assembly N+1 HTTP Calls

- **Severity**: High
- **Effort**: Medium
- **Location**: `apps/claw-chat-service/src/modules/chat-messages/managers/context-assembly.manager.ts`
- **Detail**: Separate HTTP calls to memory-service, file-service for each attached resource.
- **Impact**: Latency increases linearly (500ms-1s with 5 files + 3 packs).
- **Remediation**: Batch endpoints in memory-service and file-service. Accept arrays of IDs.

### TD-012: Ollama Router Timeout Impact

- **Severity**: Medium
- **Effort**: Medium
- **Location**: `apps/claw-routing-service/`
- **Detail**: 10-second fixed timeout. Under load, all AUTO messages wait max time.
- **Impact**: User-perceived latency spikes.
- **Remediation**: Adaptive timeout based on recent response times. LRU cache for similar prompts. Consider reducing to 5 seconds.

### TD-013: Large Thread History in Memory

- **Severity**: Medium
- **Effort**: Medium
- **Location**: Chat service context assembly
- **Detail**: Entire message history loaded, then truncated. Wasteful for 100+ message threads.
- **Impact**: Memory pressure under concurrency.
- **Remediation**: Cursor-based pagination. Load most recent N messages first.

---

## 5. Scalability

### TD-014: Single-Instance Services

- **Severity**: High
- **Effort**: High
- **Location**: All services (Docker Compose)
- **Detail**: Each service is a single container. No horizontal scaling or load balancing.
- **Impact**: Single failure causes feature outage. Cannot handle traffic spikes.
- **Remediation**: Health check-based restart policies. Kubernetes migration plan. PgBouncer for connection pooling.

### TD-015: Single RabbitMQ Instance

- **Severity**: Medium
- **Effort**: High
- **Location**: `docker/docker-compose.dev.databases.yml`, `docker/docker-compose.prod.databases.yml`
- **Detail**: No clustering, no mirrored queues.
- **Impact**: RabbitMQ crash stops all async communication.
- **Remediation**: 3-node cluster with quorum queues. Publisher confirms (already done).

### TD-016: No Database Connection Pooling

- **Severity**: Medium
- **Effort**: Medium
- **Location**: All PostgreSQL services
- **Detail**: node-postgres pool inside each Prisma 8 client (10 connections). Can exhaust under load.
- **Impact**: Connection errors under concurrent load.
- **Remediation**: PgBouncer per PostgreSQL instance.

---

## 6. Infrastructure

### TD-017: No Automated Backup Strategy

- **Severity**: Critical
- **Effort**: Medium
- **Location**: All databases (9 PG + 3 MongoDB)
- **Detail**: No automated backup or point-in-time recovery.
- **Impact**: Data loss on disk failure or corruption.
- **Remediation**: pg_dump cron jobs (daily, 30-day retention). mongodump for MongoDB. Off-host storage (S3). Test restore quarterly.

### TD-018: No Log Rotation for Container Logs

- **Severity**: Low
- **Effort**: Low
- **Location**: Docker Compose configuration
- **Detail**: Container logs grow unbounded.
- **Impact**: Disk space exhaustion over time.
- **Remediation**: Add `logging: { driver: json-file, options: { max-size: 50m, max-file: 5 } }` to compose files.

### TD-019: Hardcoded Default Model List

- **Severity**: Low
- **Effort**: Low
- **Location**: `apps/claw-ollama-service/`
- **Detail**: 5 default models hardcoded. Now configurable via `AUTO_PULL_MODELS` env var.
- **Impact**: Low; resolved via environment variable.
- **Remediation**: Already partially addressed. Consider admin UI configuration.

### TD-020: No Graceful Shutdown Handling

- **Severity**: Medium
- **Effort**: Medium
- **Location**: All services
- **Detail**: No NestJS `onApplicationShutdown` hooks. RabbitMQ consumers not drained.
- **Impact**: In-flight messages lost during deployments.
- **Remediation**: Implement shutdown hooks. Drain consumers. Set Docker stop grace period to 30s.

---

## 7. Error Handling

### TD-032: 16 of the services report a bad request body as a 500 — FIXED (2026-09-19)

- **Added**: 2026-09-19 · **Severity**: Low · **Effort**: Low
- Body-parser's 400/413/415 errors are plain `http-errors`, not `HttpException`,
  so every `GlobalExceptionFilter` except file-generation's returned 500.
- **Fixed**: all 17 filters use the shared `isClientHttpError`. What remains
  is the JSON body limit check. The full entry is in
  [`technical-debt.md`](technical-debt.md) TD-032.

### TD-033 (FIXED 2026-09-20): A revoked session's access token works until it expires

- **Added**: 2026-09-19 · **Severity**: Medium · Full entry: [`technical-debt.md`](technical-debt.md) TD-033.

### TD-034 (FIXED 2026-09-20): The PWA service worker can serve the previous bundle after a deploy

- **Added**: 2026-09-19 · **Severity**: Medium · Full entry: [`technical-debt.md`](technical-debt.md) TD-034.

### TD-037 (FIXED 2026-09-20): The shared HTTP client had no host allowlist by default

- **Added**: 2026-09-20 · **Severity**: Medium · Full entry: [`technical-debt.md`](technical-debt.md) TD-037.

### TD-039 (FIXED 2026-09-22): jsdom held at 30.0.1 — 30.1.0 broke Radix overlays in tests

- **Added**: 2026-09-22 · **Severity**: Low · Full entry: [`technical-debt.md`](technical-debt.md) TD-039.

### TD-041: Three copies of the private-host check

- **Added**: 2026-09-23 · **Severity**: Low · Full entry: [`technical-debt.md`](technical-debt.md) TD-041.
  Carried out of TD-040: research, workspace and image each check "public host,
  never private" for response-supplied URLs; one belongs in `@claw/shared-utilities`.

### TD-040 (FIXED 2026-09-23): The rest of the platform's direct `fetch` calls are still unguarded

- **Added**: 2026-09-22 · **Severity**: Medium · Full entry: [`technical-debt.md`](technical-debt.md) TD-040.
- **Closed**: audit, auth, payment and the 7 research search adapters in the
  first batch; all 27 workspace-service files in the second, through one door
  (`common/utilities/guarded-fetch.utility.ts`: declared host only, no
  redirects, one checked no-header hop for Graph downloads). `KNOWN_UNGUARDED`
  is deleted; the only exemption left is the research crawler. Two reachable
  holes closed on the way: `test-pat` blind SSRF and GitLab write
  `payload.baseUrl` token exfiltration.

### TD-042: Grafana is served from the app's own origin

- **Added**: 2026-09-23 · **Severity**: Low · Full entry: [`technical-debt.md`](technical-debt.md) TD-042.

### TD-038 (FIXED 2026-09-22): Eight services carry an unguarded copy of the HTTP client

- **Added**: 2026-09-20 · **Severity**: Medium · Full entry: [`technical-debt.md`](technical-debt.md) TD-038.

### TD-036: No per-route metrics, and no backup of the metrics store

- **Added**: 2026-09-20 · **Severity**: Low · Full entry: [`technical-debt.md`](technical-debt.md) TD-036.

### TD-035 (FIXED 2026-09-20): Internal quota endpoints trust the network, not a token

- **Added**: 2026-09-19 · **Severity**: Medium · Full entry: [`technical-debt.md`](technical-debt.md) TD-035.

## Priority Matrix

| Priority          | Items                                                                                                                     | Action                                     |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| **Immediate**     | TD-030, TD-017                                                                                                            | Chat pipeline programme; automated backups |
| **Next Sprint**   | TD-008, TD-014, TD-001, TD-003, TD-005, TD-011                                                                            | Schedule for next iteration                |
| **Planned**       | TD-002, TD-010, TD-012, TD-013, TD-015, TD-016, TD-020, TD-006, TD-007, TD-032 (body limits only), TD-033, TD-035, TD-042 | Add to backlog                             |
| **Conditional**   | TD-009                                                                                                                    | Implement with TD-008                      |
| **Opportunistic** | TD-004, TD-018, TD-019, TD-041                                                                                            | Fix when touching related code             |

### TD-043: Seven open CodeQL alerts (2026-10-03)

- **Added**: 2026-10-03 · **Severity**: High (two critical) · None introduced by the 2026-10-03 batch; all dated 2026-09-15 to 09-29.
  Open: #66 command-line injection and #65 disabled certificate validation in `scripts/qa-lab/video-restart-live.mjs`; #63 incomplete sanitization in `scripts/qa-lab/multimodal-matrix.mjs`; #64 and #61 polynomial ReDoS in `generation-request.utility.ts` (save-intent patterns) and `connector-presets.utility.ts`; #58 request forgery in `fetch-client.utility.ts`; #62 URL-scheme check in a markdown test. Fix: QA-lab scripts take arguments as arrays and keep TLS on; bound the input length or rewrite the two regexes; route `fetch-client` through the private-host guard (TD-040/TD-041). Check: `gh api repos/ihabkhaled/ClawAI/code-scanning/alerts?state=open`.

### TD-044: Consensus synthesis posts to the local Ollama route (2026-10-03)

- **Added**: 2026-10-03 - **Severity**: Low - Allowed exception in `orchestration-parity.spec.ts`.
  `consensus-execution.manager.ts` `runOllamaSynthesis` builds an `OllamaGenerateRequest` and posts it
  to `/api/v1/ollama/generate`, metering itself with `recordUsage`. Moving it onto `ModeExecutionGatewayManager`
  would let a connector model synthesise, which changes who pays, so it needs an owner billing decision first.

### TD-045: Labs have no preview-context or memory dialog (2026-10-03)

- **Added**: 2026-10-03 - **Severity**: Low - A lab run creates its thread, so before the first run there is
  nothing to preview. Labs have the pack picker; those two dialogs are chat and in-thread Compare only.
  Fix when a lab gets a "draft thread" (create the thread when the page opens).

### TD-046: Gaps left by the 2026-11-02 batch (credit fallback, picker marks, media read)

- **Added**: 2026-11-02 - **Severity**: Low to Medium - Honest gaps, none hidden:
  - ~~`coveredByAllowance` ignored the ADR-162 price limit~~ and ~~the Compare picker had no cost mark~~: both closed 2026-11-03 (ADR-162 addendum, ADR-198 amendment).
  - `POST /files/transcribe-text` (ADR-216) is unit-tested only: not run against a live stack, real ffmpeg or a real provider.
  - No per-endpoint ffmpeg concurrency limit on the read endpoint.
  - Audio duration is not capped beyond the 12 MB byte cap; the hold is bounded at 7,200 s.
  - The routing rate-card 403 was live-checked on 2026-11-02. The credit-fallback STOP path was live-checked on 2026-11-03 (ADR-161); only the manual-pick path with named substitutes is still unproved live.
