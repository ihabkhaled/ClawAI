# Service Guide: claw-memory-service

## Overview

| Property     | Value                                           |
| ------------ | ----------------------------------------------- |
| Port         | 4005                                            |
| Database     | PostgreSQL (`claw_memory`) + pgvector           |
| ORM          | Prisma 5.20 (postgresqlExtensions)              |
| Env prefix   | `MEMORY_`                                       |
| Nginx routes | `/api/v1/memories/*`, `/api/v1/context-packs/*` |

The memory service provides long-term memory for conversations. It extracts facts, preferences, and instructions from completed messages using Ollama, stores them as user-scoped records, and assembles context packs for retrieval during message processing.

## Database Schema

### MemoryRecord

| Column          | Type       | Notes                                  |
| --------------- | ---------- | -------------------------------------- |
| id              | String     | CUID primary key                       |
| userId          | String     | Owner (indexed)                        |
| type            | MemoryType | FACT, PREFERENCE, INSTRUCTION, SUMMARY |
| content         | String     | The extracted memory text              |
| sourceThreadId  | String?    | Thread the memory came from            |
| sourceMessageId | String?    | Message the memory came from           |
| isEnabled       | Boolean    | User can disable specific memories     |
| createdAt       | DateTime   | Auto-set                               |
| updatedAt       | DateTime   | Auto-updated                           |

### ContextPack

| Column      | Type    | Notes                         |
| ----------- | ------- | ----------------------------- |
| id          | String  | CUID primary key              |
| userId      | String  | Owner                         |
| name        | String  | Pack name (e.g., "Project X") |
| description | String? | What this pack contains       |
| scope       | String? | Scope identifier              |

### ContextPackItem

| Column        | Type    | Notes                                |
| ------------- | ------- | ------------------------------------ |
| id            | String  | CUID primary key                     |
| contextPackId | String  | FK to ContextPack (cascading delete) |
| type          | String  | Item type (text, file reference)     |
| content       | String? | Inline text content                  |
| fileId        | String? | Reference to file-service file       |
| sortOrder     | Int     | Display/assembly order               |

## Memory Extraction Pipeline

When the memory service receives a `message.completed` event:

0. Skips the turn entirely when the payload's `useMemory` is `false` (the chat
   has **Use memory** off — SEC-006; absent means on), then when the user has
   paused all memory (`memory_preferences.pausedAll`).
1. Extracts the message content and metadata
2. Sends the content to the configured extraction model (default: `gemma3:4b`, configurable via `MEMORY_EXTRACTION_MODEL`)
3. The extraction prompt asks Ollama to identify:
   - **FACT** -- factual information the user shared about themselves or their work
   - **PREFERENCE** -- stated preferences (e.g., "I prefer TypeScript over JavaScript")
   - **INSTRUCTION** -- standing instructions (e.g., "Always use metric units")
   - **SUMMARY** -- key takeaways from the conversation
4. Performs deduplication check against existing memories for the user
5. Stores new unique memories as MemoryRecord entries
6. Publishes `memory.extracted` event

## API Endpoints

### Memories (`/api/v1/memories`)

| Method | Path | Description                                          |
| ------ | ---- | ---------------------------------------------------- |
| GET    | /    | List user's memories (paginated, filterable by type) |
| POST   | /    | Create memory manually                               |
| PATCH  | /:id | Update memory content or toggle enabled              |
| DELETE | /:id | Delete a memory record                               |

### Context Packs (`/api/v1/context-packs`)

| Method | Path               | Description               |
| ------ | ------------------ | ------------------------- |
| GET    | /                  | List user's context packs |
| POST   | /                  | Create context pack       |
| GET    | /:id               | Get pack with items       |
| PATCH  | /:id               | Update pack metadata      |
| DELETE | /:id               | Delete pack and all items |
| POST   | /:id/items         | Add item to pack          |
| PATCH  | /:id/items/:itemId | Update item               |
| DELETE | /:id/items/:itemId | Remove item from pack     |

### Internal API (service-to-service)

| Method | Path                          | Description                           |
| ------ | ----------------------------- | ------------------------------------- |
| GET    | /internal/memories/:userId    | Fetch user memories (limit 20)        |
| GET    | /internal/packs/:packId/items | Fetch pack items for context assembly |

## pgvector Integration

The database is configured with the pgvector extension for future semantic search capabilities. The Prisma schema uses `previewFeatures = ["postgresqlExtensions"]` and `extensions = [pgvector(map: "vector")]`.

## Events

| Event             | Direction | Notes                             |
| ----------------- | --------- | --------------------------------- |
| message.completed | Subscribe | Triggers memory extraction        |
| memory.extracted  | Publish   | Audit trail of extraction results |

## Context Assembly (Consumer Side)

When the chat service assembles context, it calls the memory service's internal API to:

1. Fetch the user's enabled memories (up to 20, most recent first)
2. Fetch items for each attached context pack
3. These are injected into the prompt between the system prompt and conversation history

## Large content, masking and chat delivery (2026-09-29, ADR-127)

- **Limits:** memory content and pack item content accept up to 250,000 characters (`MEMORY_CONTENT_MAX_CHARS`, `CONTEXT_PACK_ITEM_CONTENT_MAX_CHARS`). The JSON body limit is 4 MB (`MEMORY_SERVICE_BODY_LIMIT` in `main.ts`); Express's 100 KB default used to cap every write near 100K characters.
- **Masking:** `maskSecrets()` masks secret-shaped spans in place over the whole text and never shortens it. A REDACTED memory is stored masked and retrieved masked (never `null`).
- **Private keys (2026-12-03):** the whole block is masked, BEGIN through END; a cut block with no END is masked through its key material. `findPrivateKeySpans` is a linear scanner, not one regex.
- **Client values only raise (2026-12-03):** on `POST /memories`, `PATCH /memories/:id` and `POST /memory-suggestions/:id/approve` the server classifies the stored text; `sensitivity` from the client can raise that verdict (and the stored label), never lower it, and neither it nor `source` skips masking. A lower value is ignored, not refused.
- **Updates:** `PATCH /memories/:id` accepts `type`; changed content is re-classified and re-embedded.
- **Chat delivery:** `POST /api/v1/internal/context-packs/for-chat` (service token) with `{ userId, threadId?, packIds[] }` returns `{ packs: [{ id, name, autoApplied, items: [{ id, itemType, content }] }] }` — attached packs plus enabled, un-paused USER-scope packs and THREAD-scope packs for that thread. Chat-service ranks chunks of large items against the question (rules/57).

### Save from chat (2026-09-29; AI-decided since 2026-09-30, ADR-134)

- `POST /api/v1/internal/context-packs/options-for-chat` `{ userId }` → `[{ id, name, itemCount, updatedAt }]` — the user's packs for the chat's "which pack?" card (newest first, 50 max).
- `POST /api/v1/internal/context-packs/:id/items/from-chat` `{ userId, content, sourceMessageId }` → `{ packId, itemId, name }` — adds one MARKDOWN item to an EXISTING pack; owner-checked by `addItem` (403 otherwise). Idempotent on the exact text: the same text already in that pack returns the existing item (a regenerated save turn).

- `POST /api/v1/internal/memories/save-from-chat` `{ userId, type, content, sourceThreadId, sourceMessageId }` → `{ memory, created }`. Idempotent: an existing memory with the same `(userId, sourceMessageId)` is returned. Same masking, plan gate and item limit as a manual create.
- `POST /api/v1/internal/context-packs/save-from-chat` `{ userId, name, content, sourceMessageId }` → `{ created, packId, name }`. Creates a USER-scope pack (on for every chat) with one MARKDOWN item, tagged `chat:<messageId>` as the idempotency key.

### Portable import and export (`/api/v1/memories-portable`, `/api/v1/context-packs`)

| Method | Path                      | Description                                                                 |
| ------ | ------------------------- | --------------------------------------------------------------------------- |
| GET    | /memories-portable/export | The user's memories as NDJSON (10,000 rows at most)                         |
| POST   | /memories-portable/import | `{ ndjson }`: at most 1,000 non-blank lines, 4,000,000 characters           |
| GET    | /context-packs/:id/export | One pack as JSON (owner only, 403 otherwise)                                |
| POST   | /context-packs/import     | A pack JSON: name, tags, at most 200 items; always a new pack of the caller |

Both imports validate with Zod at the controller and answer 400 (standard validation error) for a malformed body. The memory
import parses each row with the create-memory rules, imports only type, content, tags, category and pinned, counts bad rows as
`skipped` with a reason, and stops at the first plan refusal (`PLAN_MEMORY_ITEM_LIMIT_EXCEEDED`, `PLAN_FEATURE_DISABLED`): the
row keeps its own code and the rest are `skipped` as `not_attempted_plan_limit` at no database cost. It reads a UTF-8 BOM and
CRLF, LF or lone-CR line endings, skips the export's `[REDACTED]` placeholder rows (`redacted`), skips a row whose content the
user already has, as sent or as the classifier would store it masked (`duplicate`, so a retry never stores twice), and stops after a 30 s time budget with `stoppedReason:
'time_budget'` (the rest are `skipped` as `time_budget`; resend the file to continue). Response: `{ inserted, skipped,
errors[{index, reason}], failed, stoppedReason }`. The pack import refuses the whole request when any item is invalid or there are more than 200 items, before a
pack exists. Caps and reasons: `apps/claw-memory-service/CLAUDE.md`, "Import validation and caps".

## Secret masking and model replies are linear (2026-11-29)

A memory can be 250,000 characters, and `maskSecrets` runs on every create and update. The JWT pattern
(`eyJ...` three dot-separated runs) was a regex that rescanned a long `eyJ-eyJ-...` run from every `eyJ` and took
about 20 s; it is now the scanner `findJwtSpans` with the same matches (compared on 6,000 generated inputs).
`SensitivityPattern.pattern` accepts a regex or a span finder. The card pattern lost its nested quantifier with
the same matches. The extraction reply's JSON array and the classifier reply's JSON object are cut out by index
lookups (`outerJsonArrayText`, `firstJsonObjectText`); a 200,000-character reply with no closing bracket used to
take 7 to 13 s.

## Account deletion (2026-12-12)

When auth hard-deletes a user it publishes `user.deleted` (and again at +1h and +24h with the same `eventId`, `round` 1 and 2,
to catch stragglers and failed consumers). The memory service has one durable queue and one subscriber for it
(`AccountDeletionConsumer`); the work is `AccountDeletionService.handle`, which validates the event with zod, then
`AccountDeletionRepository.deleteAllForUser(userId)`.

| Deleted (hard)                                                                   | Notes                                         |
| -------------------------------------------------------------------------------- | --------------------------------------------- |
| `memory_records`                                                                 | with their embedding vectors                  |
| `memory_suggestions`, `memory_usages`, `memory_audit_logs`, `memory_preferences` | the audit trail goes with the account         |
| `context_packs` (author or owner)                                                | items, versions, usages and attachments first |
| `context_pack_usages`, `context_pack_attachments`                                | rows the user caused on any pack              |
| `workspace_object_embeddings`                                                    | vector rows and snippets                      |

Kept: `context_pack_templates` (seeded system templates only, no user column). Portable exports and imports are streamed, never stored. No Redis key is keyed by user and no file is held here.

Retry behaviour: batches of 500 ids (packs 100) with an `id IN (...) AND userId` delete, so a delete never reaches another
user. Any error, and reaching the 2,000-turn cap, throws; RabbitMQ retries 3 times (5, 10, 15 s) then dead-letters, and the
+1h and +24h rounds repeat the work. A run with nothing left reads and deletes nothing and succeeds. The log line carries the
event id, round and counts, never the account id.

## Where a memory's text came from (2026-12-25)

`textOrigin` on `memory_records` and `memory_suggestions`: `OUTSIDE`, `OWN` or empty (not known). It is set by the server
only and is returned with a retrieved memory. An edit does not change it.

| How the memory was made                                             | `textOrigin`                                                   |
| ------------------------------------------------------------------- | -------------------------------------------------------------- |
| Added by the user, not tied to a chat                               | `OWN`                                                          |
| Saved from a chat, or extracted after a turn                        | from the sender's `outsideText` yes or no; empty when not sent |
| Approved or auto-approved suggestion                                | the suggestion's                                               |
| Imported, automation preference, any other write, every earlier row | empty                                                          |

- Deploy: the column is nullable and the field optional, so old and new chat and memory services work together.
- Not yet: chat-service does not send `outsideText` or read `textOrigin`, so nothing changes for a user today.
- Earlier rows stay empty; they leave only when the user deletes them or the account.
- Context pack items and remembered images store no origin yet.
  No memory is extracted for an account whose trial is over: extraction runs on our model and takes no credit hold.
