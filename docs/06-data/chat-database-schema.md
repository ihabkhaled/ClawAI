# Chat Database Schema (claw_chat)

> Migrations named here with a 14-digit date are Prisma 7 history, in `apps/claw-chat-service/deprecated-prisma7-migrations/`: reference
> only, never run, edit or add to it. The schema is `prisma/contract.prisma` ([ADR-360](../13-adr/adr-360-every-service-runs-on-prisma-8.md)).

PostgreSQL database for the chat service (port 5442). Manages threads, messages, and attachments.

---

## Connection

```
Database: claw_chat
Port: 5442 (host) / 5432 (container)
URL: postgresql://claw:claw_secret@pg-chat:5432/claw_chat?schema=public
Prisma contract: apps/claw-chat-service/prisma/contract.prisma
```

---

## Tables

### chat_threads

Stores conversation threads.

| Column             | Type             | Nullable | Default  | Constraints | Description                               |
| ------------------ | ---------------- | -------- | -------- | ----------- | ----------------------------------------- |
| id                 | String (CUID)    | NO       | `cuid()` | PK          | Thread identifier                         |
| user_id            | String           | NO       | -        | -           | Owning user ID (from auth service)        |
| title              | String           | YES      | -        | -           | Thread title (auto-generated or user-set) |
| routing_mode       | RoutingMode enum | NO       | `AUTO`   | -           | How messages are routed                   |
| last_provider      | String           | YES      | -        | -           | Last used AI provider                     |
| last_model         | String           | YES      | -        | -           | Last used AI model                        |
| is_pinned          | Boolean          | NO       | `false`  | -           | Pinned to top of list                     |
| is_archived        | Boolean          | NO       | `false`  | -           | Archived (hidden from main list)          |
| preferred_provider | String           | YES      | -        | -           | User's preferred provider for this thread |
| preferred_model    | String           | YES      | -        | -           | User's preferred model for this thread    |
| context_pack_ids   | String[]         | NO       | `[]`     | -           | Attached context pack IDs                 |
| system_prompt      | String           | YES      | -        | -           | Custom system prompt                      |
| temperature        | Float            | YES      | `0.7`    | -           | LLM temperature (0-2)                     |
| max_tokens         | Int              | YES      | -        | -           | Max response tokens                       |
| created_at         | DateTime         | NO       | `now()`  | -           | Creation timestamp                        |
| updated_at         | DateTime         | NO       | auto     | -           | Last update timestamp                     |

**Indexes**:

- `user_id` — list threads by user
- `created_at` — sort threads by date

**Relations**:

- `messages` — one-to-many with ChatMessage (cascade delete)

### chat_daily_usage

What a user has used today of the plan's daily chat and message limits (migration `20261130120000_chat_daily_usage`).
A counter, not a count of stored rows, so a delete gives nothing back.

| Column     | Type                    | Nullable | Default | Description                         |
| ---------- | ----------------------- | -------- | ------- | ----------------------------------- |
| user_id    | String                  | NO       | -       | Owning user ID (PK part)            |
| day        | String                  | NO       | -       | UTC day, `YYYY-MM-DD` (PK part)     |
| kind       | ChatDailyUsageKind enum | NO       | -       | `CHAT` or `MESSAGE` (PK part)       |
| used       | Int                     | NO       | `0`     | Chats created or user messages sent |
| updated_at | DateTime                | NO       | `now()` | Last change                         |

Written only under the per-user advisory lock (`chat:<userId>` / `message:<userId>`), in the transaction that inserts
the row it counts. With no row for the day, the count is the rows stored today. The migration seeded today's rows from
the stored ones. One row per active user, day and kind; nothing prunes old days. No cascade from threads.

### chat_turn_charges

What each routed turn has been billed, so a redelivery after a restart bills nothing twice (migration
`20261211120000_turn_charges_and_background_runs`, ADR-286). No content and no user id. Pruned after 7 days.

| Column     | Type     | Nullable | Default | Description                                         |
| ---------- | -------- | -------- | ------- | --------------------------------------------------- |
| turn_key   | String   | NO       | -       | User message id plus event timestamp (PK part)      |
| slot       | String   | NO       | -       | `credit:<n>`, `usage:<n>` or `generation` (PK part) |
| run_id     | String   | NO       | -       | The delivery that claimed it                        |
| created_at | DateTime | NO       | `now()` | Indexed, for pruning                                |

### chat_background_runs

Compare and lab runs in progress (same migration). A row is deleted when its run ends. One that stops being
refreshed is reported to its thread as interrupted.

| Column       | Type     | Nullable | Default | Description                          |
| ------------ | -------- | -------- | ------- | ------------------------------------ |
| id           | String   | NO       | -       | Run id (PK)                          |
| thread_id    | String   | NO       | -       | FK to `chat_threads`, cascade delete |
| heartbeat_at | DateTime | NO       | -       | Last sign of life, indexed           |
| created_at   | DateTime | NO       | `now()` | When the run started                 |

### chat_messages

Stores individual messages within threads.

| Column         | Type             | Nullable | Default  | Constraints           | Description                       |
| -------------- | ---------------- | -------- | -------- | --------------------- | --------------------------------- |
| id             | String (CUID)    | NO       | `cuid()` | PK                    | Message identifier                |
| thread_id      | String           | NO       | -        | FK -> chat_threads.id | Parent thread                     |
| role           | MessageRole enum | NO       | -        | -                     | SYSTEM, USER, ASSISTANT, TOOL     |
| content        | String           | NO       | -        | -                     | Message text content              |
| provider       | String           | YES      | -        | -                     | AI provider used (for ASSISTANT)  |
| model          | String           | YES      | -        | -                     | AI model used (for ASSISTANT)     |
| routing_mode   | RoutingMode enum | YES      | -        | -                     | Routing mode used                 |
| router_model   | String           | YES      | -        | -                     | Model used for routing decision   |
| used_fallback  | Boolean          | NO       | `false`  | -                     | Whether fallback was used         |
| input_tokens   | Int              | YES      | -        | -                     | Input token count                 |
| output_tokens  | Int              | YES      | -        | -                     | Output token count                |
| estimated_cost | Decimal(12,8)    | YES      | -        | -                     | Estimated cost in USD             |
| latency_ms     | Int              | YES      | -        | -                     | Response time in milliseconds     |
| feedback       | String           | YES      | -        | -                     | User feedback (thumbs up/down)    |
| metadata       | Json             | YES      | -        | -                     | Extra metadata (error flag, etc.) |
| created_at     | DateTime         | NO       | `now()`  | -                     | Message timestamp                 |

**Indexes**:

- `thread_id` — list messages in a thread
- `created_at` — sort messages chronologically

**Relations**:

- `thread` — many-to-one with ChatThread (cascade delete)
- `attachments` — one-to-many with MessageAttachment (cascade delete)

**Important**: Error messages from failed AI calls are stored as ASSISTANT role with `metadata: { error: true }`. This allows the frontend's polling to detect the completion.

### message_attachments

Links messages to uploaded files.

| Column     | Type          | Nullable | Default  | Constraints            | Description                 |
| ---------- | ------------- | -------- | -------- | ---------------------- | --------------------------- |
| id         | String (CUID) | NO       | `cuid()` | PK                     | Attachment identifier       |
| message_id | String        | NO       | -        | FK -> chat_messages.id | Parent message              |
| file_id    | String        | NO       | -        | -                      | File ID (from file service) |
| type       | String        | NO       | -        | -                      | Attachment type             |

**Indexes**:

- `message_id` — find attachments for a message

**Cascade**: Deleting a ChatMessage deletes its attachments.

---

## Enums

### RoutingMode

```
AUTO           — Dynamic routing via Ollama + heuristics
MANUAL_MODEL   — User-selected provider + model
LOCAL_ONLY     — Category-aware local model selection
PRIVACY_FIRST  — Local only, refused without a local model
LOW_LATENCY    — OpenAI gpt-4o-mini
HIGH_REASONING — Anthropic claude-opus-4
COST_SAVER     — Local if healthy, else cheapest cloud
```

### MessageRole

```
SYSTEM    — System prompt messages
USER      — User-sent messages
ASSISTANT — AI-generated responses
TOOL      — Tool call results
```

---

## Data Flow

1. User creates a thread (POST /chat-threads)
2. User sends message (POST /chat-messages) -> creates USER message
3. Routing decides provider/model (via RabbitMQ event)
4. AI response stored as ASSISTANT message with provider, model, tokens, latency
5. Thread updated with last_provider and last_model

---

## Cascade Delete Chain

```
ChatThread (delete)
  -> ChatMessage (cascade)
    -> MessageAttachment (cascade)
  -> BackgroundRun (cascade)
```

Deleting a thread removes all its messages and their attachments. It does not lower the user's daily usage
(`chat_daily_usage`).

---

## payg_pending_finalizes (2026-12-24)

Migration `20261224200000_payg_pending_finalizes` (additive and idempotent, one new table, nothing existing touched). Settles that auth-service has not confirmed, kept here so a restart or deploy cannot lose a charge (`@claw/shared-entitlements` `PaygFinalizeStore`). The same table exists in the chat, file and image databases; it holds ids and counts only, and a replayed row cannot book twice because auth-service books a hold once.

| Column            | Type               | Notes                                                                       |
| ----------------- | ------------------ | --------------------------------------------------------------------------- |
| `reservation_id`  | VARCHAR(64), PK    | the auth hold                                                               |
| `body`, `hold`    | TEXT               | the settle and the hold, as JSON text; a damaged row is skipped, never sent |
| `attempts`        | INTEGER, default 0 |                                                                             |
| `first_failed_at` | TIMESTAMP(3)       |                                                                             |
| `created_at`      | TIMESTAMP(3)       | index                                                                       |
