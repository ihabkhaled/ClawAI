# Service Dependency Map

**Regenerate when:** a service adds or removes a package, event, or internal
HTTP edge; refresh the generated views with `npm run knowledge:context` and
`python <skill>/scripts/extract_platform.py --write`.

Last verified: 2026-10-05.

How services reach each other. There are three channels — **shared packages**
(compile-time), **RabbitMQ events** (async), and **HTTP internal endpoints**
(sync). Ground truth: `.ai/manifests/workspace-dependency-graph.json` (package
edges), `event-graph.json` (event edges), `api-endpoints.json` (`/internal/*`
endpoints). **No service touches another service's database** — these three
channels are the only legal cross-service paths.

## 1. Shared-package edges (compile-time)

Every service imports `@claw/shared-constants`, `@claw/shared-types`,
`@claw/shared-utilities`. Additions:

- **`@claw/shared-rabbitmq`** — all services except `health`.
- **`@claw/shared-convert`** — file and convert-worker only (settings, limits and wire format of a job).
- **`@claw/shared-output-verify`** — file and file-generation (the last check of a finished file).
- **`@claw/shared-entitlements`** — audit, chat, connector, file, file-generation, llamacpp,
  memory, ollama, payment, plugin, research, routing, server-logs, workspace.
- **security-watchdog** uses `@claw/shared-constants`, `shared-types` and `shared-utilities` only, its own MongoDB, and verifies the
  admin JWT locally with `JWT_SECRET`. Callers: nginx (the four dashboard endpoints) and health-service (`/api/v1/health`).
- **`@claw/shared-auth`** — agent, payment, research, workspace, and both Threads
  services. Both Threads services also use shared constants, types, and utilities.
- **`health`** — depends on `@claw/shared-utilities` **only**.

Package-to-package: `shared-auth` → `shared-types` + `shared-utilities`;
`shared-entitlements` → `shared-types`; `shared-rabbitmq`, `shared-utilities` →
`shared-constants` + `shared-types`; `shared-types` and `shared-constants` are
leaves.

## 2. Event edges (async, via `claw.events`)

Selected producer → consumer flows (full graph in
[event-flow-map.md](event-flow-map.md)):

```
chat    --message.created-->     routing
routing --message.routed-->      chat
chat    --message.completed-->   routing, memory, audit
connector --connector.synced-->  routing, audit
connector --connector.health_checked--> routing, audit
ollama  --connector.synced/updated--> routing, audit
llamacpp --llamacpp.model.loaded/unloaded/crashed--> routing, audit
auth    --user.login/logout-->   audit
memory  --memory.extracted-->    audit
workspace --workspace.sync.*/ai_action.*--> audit
agent   --agent.capability.*-->  audit
payment --billing.*-->           auth, audit
ALL(17) --log.server-->          server-logs
```

**`audit-service` is the universal sink.** **`routing-service` is the main
runtime consumer** (message + connector + model lifecycle). **`chat-service`
consumes `message.routed`** to continue execution.

## 3. HTTP internal edges (sync, `/internal/*`)

Services expose `/internal/*` endpoints (service-token protected) for
synchronous data other services need at request time:

| Caller                      | Callee            | Endpoint (purpose)                                                                                              |
| --------------------------- | ----------------- | --------------------------------------------------------------------------------------------------------------- |
| chat                        | memory            | `/internal/memories/retrieve` (retrieval bundle)                                                                |
| chat                        | memory            | context-pack items for assembly                                                                                 |
| chat                        | file              | `/internal/files/:id/content`, `/chunks` (attachments)                                                          |
| chat                        | connector         | `/internal/connectors/config`, `/models-snapshot`                                                               |
| chat                        | auth              | `/internal/quota/reserve`/`finalize`/`release`                                                                  |
| chat                        | file              | `/internal/files/transform` (+ `/capabilities`), `/internal/files/deliver`, `/internal/file-manage/*` (ADR-318) |
| chat                        | file-generation   | `/internal/file-generations/generate`                                                                           |
| chat                        | routing           | `/internal/routing/turn-intent` (file request of a lab or Compare send)                                         |
| chat                        | live              | `/internal/platform-media/deliver` (ADR-320)                                                                    |
| file                        | convert-worker    | `POST /api/v1/jobs`, `GET /api/v1/health`: plain HTTP, no token, private network, **only caller** (ADR-317)     |
| file, chat, file-generation | auth              | `/internal/quota/features/reserve`, `/settle` (daily file counts, ADR-319)                                      |
| file-generation             | file              | `/internal/files/store-image`, `download-internal`, metadata (owner checked by the caller)                      |
| file-generation             | chat              | `/internal/chat/generate` (document translation)                                                                |
| live                        | file              | `/internal/files/store-generated-audio`, `/store-generated-video` (no transcription starts)                     |
| workspace                   | file              | metadata, bytes and `/internal/files/scan` for a delivery (ADR-321)                                             |
| image                       | file              | `/internal/files/store-image`                                                                                   |
| routing                     | connector         | `/internal/connectors/models-snapshot`                                                                          |
| routing                     | llamacpp          | `/internal/llamacpp/loaded-snapshot`                                                                            |
| routing                     | ollama            | installed models (dynamic router prompt)                                                                        |
| workspace                   | chat              | `/internal/chat/generate`, `/internal/chat/threads/seeded`                                                      |
| thread-generation           | chat              | `/internal/thread-snapshots/:threadId` (owner-checked source snapshot)                                          |
| thread-generation           | research          | `/internal/research/runs` (versioned evidence bundle)                                                           |
| thread-generation           | routing           | `/internal/router-models/context-window/:provider/:model`                                                       |
| thread-generation           | auth              | `/internal/threads/budgets/reserve`, `/close` (existing entitlement cap)                                        |
| thread-generation           | chat              | `/internal/chat/generate` (budget-bound provider calls)                                                         |
| threads                     | thread-generation | `/internal/threads/generations`, owner-state and cancel                                                         |
| threads                     | auth              | `/internal/users/public-profiles`, `/internal/users/by-username/:username` (names, mentions)                    |
| incident                    | auth              | the shared guards' session and access checks (`@claw/shared-auth`, `@claw/shared-entitlements`)                 |
| workspace                   | file-gen / image  | `/internal/file-generations/generate`, `/internal/images/generate`                                              |
| agent                       | chat              | `/internal/agent/terminal/seed-command`                                                                         |
| payment                     | auth              | `/internal/plans/*`, `/internal/billing-metrics/provider-costs`                                                 |
| auth                        | payment           | `/internal/payments/users/:userId/entitlement`                                                                  |
| plugin                      | auth              | `/internal/users/:id/entitlements` (via `@claw/shared-entitlements`)                                            |
| health                      | all               | `/health` aggregation                                                                                           |

Internal endpoints are discovered in `.ai/manifests/api-endpoints.json` (routes
starting `/internal/`). Inter-service base URLs come from `*_SERVICE_URL` env
vars (see [environment-ownership-map.md](environment-ownership-map.md)); TLS
between hops is verified against the local CA.

## Design rule when adding a cross-service call

1. Is it a **fact the caller needs synchronously**? → internal HTTP endpoint on
   the owner, service-token guarded.
2. Is it a **notification / fan-out**? → publish an event; let consumers react.
3. Is it a **type/value/function** both sides share? → a shared package.
4. Never reach into another DB. Never duplicate a shared utility per service
   (extend-don't-parallelize).

Thread generation calls service-token guarded Auth endpoints for the aggregate
job cap and provider-call sub-holds. Auth owns this ledger; provider rates and
wallet reservations stay in the existing credit system.

# Account deletion event flow

`claw-auth-service` publishes `user.deleted` from its transactional outbox.
`claw-threads-service` and `claw-thread-generation-service` consume independently
and write hashed tombstones in their own databases. `claw-plugin-service` consumes it
too and deletes the user's installs, consents, credentials and invocation audit
(idempotent, no tombstone needed). `claw-file-service` records a hashed tombstone in
`claw_files` and removes the user's files, chunks, bytes and published pages (ADR-266). Before
removing, it confirms over HTTP with `claw-auth-service` (`internal/users/:id/identity`, service
token) that the user row is gone.
No cross-service database access is allowed.
See ADR-160, ADR-172 and rule 61.
