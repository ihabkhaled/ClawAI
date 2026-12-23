# DoS-resilience controls (2026-12-05)

The controls that bound request and AI-generation load. This page describes what is in place and where it lives. It
holds no attack steps, hostnames or credentials: raw pentest reports are never committed (rule 74), they stay in the
git-ignored `.clawai-lab/`.

## §1 — Edge rate limiting

- **`infra/nginx/nginx.conf` and `infra/nginx/nginx.distributed.conf.template`** gained three
  dedicated `limit_req_zone` declarations, sized relative to `auth_login`/`auth_signup` and this
  route's real usage pattern, each keyed UNCONDITIONALLY on `$binary_remote_addr` (never exempted
  for a source address nginx classifies as private, unlike `claw_general`):
  - `chat_send:10m rate=90r/m` — chat message send (`POST /api/v1/chat-messages`).
  - `chat_thread_search:10m rate=180r/m` — in-thread search
    (`GET /api/v1/chat-messages/thread/:id/search`).
  - `research_deep_jobs:10m rate=10r/m` — the AI-backed deep-research job queue
    (`POST /api/v1/research/deep/jobs`). Keyed through a `map` on the method, so only the POST counts:
    the page polls the same URL with GET every 4 s and was getting 429.
  - `incident_ingest:10m rate=60r/m` (2026-12-23) — coding-agent reports (`/api/v1/incidents`), with a 256 KB body cap and
    `limit_conn incident_conn 10`. Test: `tools/__tests__/incident-nginx-routing.test.mjs`.
- **`infra/nginx/locations.conf` and the distributed template** each gained three new `location`
  blocks (`location = /api/v1/chat-messages`, `location ~ ^/api/v1/chat-messages/thread/[^/]+/search$`,
  `location = /api/v1/research/deep/jobs`) applying the matching zone, and repeating
  `claw_general`/`claw_crawler` per the existing convention. An exact/regex location always wins
  over the existing plain-prefix `/api/v1/chat-messages` and `/api/v1/research` locations, which are
  otherwise unchanged (every other chat-messages subroute, and every other research route, still
  falls through to them). Tests: `tools/__tests__/nginx-dos-rate-limits.test.mjs`; the full existing
  nginx suite (`nginx-edge-policy`, `nginx-real-ip-restated`, `threads/plugins/live-nginx-routing`,
  `payment-internal-routing`, `upload-entry-points-scanned`, …) still passes unchanged.
- **The app-level `ThrottlerGuard` backstop is now Redis-backed**, not fixed-and-reduced:
  `packages/shared-auth/src/throttle/redis-throttler-storage.ts`
  (`createRedisThrottlerStorage`) implements `ThrottlerStorage` over a sliding-window Redis sorted
  set (one Lua script per `increment()` call, mirroring the semantics of `@nestjs/throttler`'s
  default in-memory store), so the documented `THROTTLE_LIMIT` (2,500/min) is now the REAL budget
  across chat-service's 4 production replicas, not up to 4× it. Wired in
  `apps/claw-chat-service/src/app/app.module.ts` (`ThrottlerModule.forRootAsync`, injecting
  `RedisService`). Fails OPEN on a Redis error (a resilience guard, not a money/auth gate), the same
  stance already used by the provider circuit breaker and PAYG admission. Unit test:
  `packages/shared-auth/src/throttle/__tests__/redis-throttler-storage.spec.ts` (5 tests, passing).

## §2 — Slow request body (open)

Not addressed yet. `client_body_timeout` still bounds only the
gap between reads, not the total wall time of an in-progress request body. The existing mitigations
(`limit_conn` 100/IP, `worker_connections` 4096) are unchanged. A follow-up should add an absolute
per-request wall-clock cap.

## §3 — Per-user AI-generation concurrency cap

- **`apps/claw-chat-service/src/modules/chat-messages/services/generation-concurrency.service.ts`**
  (`GenerationConcurrencyService`) — a Redis sorted-set slot per in-flight generation call, keyed
  per user (`acquire`/`release`, Lua scripts in
  `constants/generation-concurrency.constants.ts`), capped at the admin setting `chat.generationConcurrencyMaxPerUser`
  (default 10, bounds 1 to 50, read on every acquire; it replaced the `MAX_CONCURRENT_GENERATIONS_PER_USER` environment variable, which is now ignored, ADR-298; slot lifetime: `chat.generationConcurrencySlotTtlMs`). Fails OPEN on a Redis error, like the throttler storage above.
- **`apps/claw-chat-service/src/modules/chat-messages/managers/chat-execution.manager.ts`**
  (`ChatExecutionManager`) — `callProvider()` and `streamCandidate()`, the one chokepoint every
  chat/Compare/Consensus/Escalation/lab/Runtime-V2 call already passes through (rule 59), now wrap
  their body in `withGenerationConcurrency(laneInput.userId, ...)`. An `AsyncLocalStorage` flag
  marks an already-slotted async chain, so a nested re-entry into this same chokepoint (a plugin
  tool-loop round, a media tool-loop round, the vision helper's own call) reuses the outer slot
  instead of taking a second one; a genuinely sibling call (each Compare lane's own `callProvider`,
  running via `Promise.all`) still takes its own slot. A new request made once the user is already
  at the cap is refused with a 429, `GENERATION_CONCURRENCY_LIMIT_EXCEEDED`
  (`apps/claw-chat-service/src/common/errors/generation-concurrency-exceeded.exception.ts`),
  translated via `chat.errors.concurrencyLimitExceeded` in all 13 frontend locales — never queued
  unboundedly.
- Covers every orchestration surface (rule 59, `context/chat-surface-parity-map.md`): the cap lives
  at the shared `callProvider`/`streamCandidate` chokepoint, not in any one mode manager, so Compare,
  Consensus, Escalation, the 7 labs, Runtime V2/the coding agent and the judge/critic are all bounded
  uniformly — each legitimately-parallel Compare/Consensus lane takes its own slot, so a single
  multi-model comparison is never refused for its own fan-out.
- Tests: `apps/claw-chat-service/src/modules/chat-messages/services/__tests__/generation-concurrency.service.spec.ts`
  (7 tests) and
  `apps/claw-chat-service/src/modules/chat-messages/__tests__/chat-execution-generation-concurrency.manager.spec.ts`
  (4 tests), both passing; the full existing `chat-execution.manager` / chokepoint spec suite
  (`chat-execution.manager.spec.ts`, `chat-execution-stop-abort.manager.spec.ts`,
  `chat-execution-sampling.manager.spec.ts`, `chat-execution-routing-refusal.manager.spec.ts`,
  `chat-execution-quota-ceiling.manager.spec.ts`, `payg-credit-chokepoint.spec.ts`,
  `provider-recovery-chokepoint.spec.ts` — 134 tests) still passes unchanged.
