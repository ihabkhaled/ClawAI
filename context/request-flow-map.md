# Request Flow Map

End-to-end paths a request takes. Gateway routes are ground truth in
`.ai/manifests/nginx-routes.json`; endpoints in `.ai/manifests/api-endpoints.json`.

## Standard authenticated REST request

```
Browser (https://claw.local)
  → Next.js app: repository calls fetch('/api/v1/<x>', { Authorization: Bearer <jwt> })
  → nginx: TLS terminate, longest-prefix match → service:port
  → Service:
       AuthGuard/RolesGuard (@claw/shared-auth) verify JWT + permissions
       Controller (3-line) → Service (business logic, ownership check)
         → Repository (owned DB)         and/or
         → Manager → Adapter (vendor)    and/or
         → publish RabbitMQ event        and/or
         → HTTP call to another /internal/* endpoint
  → response bubbles back up (GlobalExceptionFilter maps errors)
```

Never a JWT in a URL query param (leaks in logs/history/Referer). Auth is always
a Bearer header.

## Threads generation and publication

The `/threads` portal submits an owner-selected chat ID, topic, publication
type, selected maximum spend, model roles, and `threads-public-v1` intent to
`POST /api/v1/thread-publications/generations`. Threads verifies ownership and
hands an immutable snapshot request to the isolated generation service. The UI
polls `GET /api/v1/thread-publications/:id/generation-state`; generation
results stay private and the owner must separately approve publication. Public
intent is displayed before enqueue, and private chat IDs/snapshots are never
included in the public publication contract.

## nginx routing (longest-prefix)

nginx routes by longest prefix, so specific routes must precede generic ones.
Selected mappings from the manifest:

| Prefix                                                                           | Service:port     |
| -------------------------------------------------------------------------------- | ---------------- |
| `/api/v1/auth`, `/api/v1/users`, `/api/v1/admin`                                 | auth:4001        |
| `/api/v1/chat-threads`, `/api/v1/chat-messages`, `/api/v1/deep-research`         | chat:4002        |
| `/api/v1/connectors`, `/api/v1/models`                                           | connector:4003   |
| `/api/v1/routing`                                                                | routing:4004     |
| `/api/v1/memories`, `/api/v1/context-packs`, `/api/v1/context`, `/api/v1/memory` | memory:4005      |
| `/api/v1/files`                                                                  | file:4006        |
| `/api/v1/audits`, `/api/v1/usage`                                                | audit:4007       |
| `/api/v1/ollama`                                                                 | ollama:4008      |
| `/api/v1/health`                                                                 | health:4009      |
| `/api/v1/client-logs`                                                            | client-logs:4010 |
| `/api/v1/server-logs`                                                            | server-logs:4011 |
| `/api/v1/images`                                                                 | image:4012       |
| `/api/v1/file-generations`                                                       | file-gen:4013    |
| `/api/v1/workspace`                                                              | workspace:4014   |
| `/api/v1/agent`                                                                  | agent:4015       |
| `/api/v1/research`                                                               | research:4016    |
| `/api/v1/llamacpp`                                                               | llamacpp:4017    |
| `/api/v1/live`                                                                   | live:4022        |
| `/api/v1/payments`, `/api/v1/billing`, `/api/v1/admin/billing`                   | payment:4018     |
| `/`                                                                              | frontend:3000    |

The chat-service exposes many sub-route location blocks (`/parallel`,
`/consensus`, `/best-of-n`, `/stream`, …) that all target chat:4002.
Payment webhook routes are public but signature-verified. Payment internal
routes are intentionally absent from nginx in both local and distributed
configurations.

## Chat message flow (end-to-end, async)

```
1. POST /api/v1/chat-messages {content, provider?, model?, fileIds?}
2. chat creates USER message → publishes message.created
3. routing consumes → 5-stage pipeline (privacy→image→file→category→Ollama/heuristic)
4. routing publishes message.routed {selectedProvider, selectedModel, fallback}
5. chat consumes → ContextAssemblyManager.assemble():
     - HTTP → memory /internal/memories/retrieve (memories)
     - HTTP → memory (context-pack items)
     - HTTP → file /internal/files/:id/content (chunks)
     - build prompt, apply token budget
6. ChatExecutionManager.execute() → provider (Ollama/cloud) with fallback chain
7. store ASSISTANT message, update thread
8. SSE emitCompletion() to connected clients
9. publish message.completed (content included)
10. memory consumes → extracts FACT/PREFERENCE/INSTRUCTION/SUMMARY (Ollama)
11. audit consumes → usage ledger + audit log
```

## A file request in chat (ADR-318)

```
1. chat publishes message.created with fileManifest (names and types under handles)
2. routing answers message.routed with turnIntent.file
3. FileTurnManager: find the sources, ask one question if needed, pick a lane per format
4. TRANSFORM  → file  /internal/files/transform → scan → convert-worker → scan, verify, store
   RENDER     → file-generation /generate (text that exists, no model)
   WRITE      → writer model → file-generation /generate
   platform link → live /internal/platform-media/deliver
5. the reply is written from the results; the file cards read metadata.fileTransform or the generation
6. delete: card → POST /api/v1/chat-messages/:id/file-delete {confirm}
   send:   card → POST /api/v1/workspace/deliveries → POST .../:id/confirm (browser to workspace, never through chat;
           sent once per chat message: `file_delivery_receipts`)
```

Picture: [file-studio-architecture](../docs/03-architecture/file-studio-architecture.md).

## SSE streaming path

`@Sse('stream/:threadId')` on chat-service. Requirements:

- Controller: `@SkipLogging()` + `@SkipThrottle()`.
- `app.module.ts`: exclude `/stream/` from pino-http autoLogging.
- nginx: `proxy_http_version 1.1`, `proxy_set_header Connection ""`,
  `proxy_read_timeout 86400`, **`proxy_buffering off`**, `proxy_cache off`.
- Frontend: `fetch()` + `ReadableStream` (never `EventSource` — it can't set
  Authorization).
- On total provider failure, store an error ASSISTANT message (`metadata.error:
true`) so polling terminates.

## Internal (service-to-service) request

Same as standard, but the caller is another service using a **service token**
against an `/internal/*` endpoint, over HTTPS verified against the local CA
(`NODE_EXTRA_CA_CERTS`). Base URLs come from `*_SERVICE_URL` env vars. See
[service-dependency-map.md](service-dependency-map.md).

Review when: an nginx route, a service boundary or an internal call changes.
