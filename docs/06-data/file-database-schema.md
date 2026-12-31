# File Database Schema (claw_files)

> Migrations named here with a 14-digit date are Prisma 7 history, in `apps/claw-file-service/deprecated-prisma7-migrations/`: reference
> only, never run, edit or add to it. The schema is `prisma/contract.prisma` ([ADR-360](../13-adr/adr-360-every-service-runs-on-prisma-8.md)).

PostgreSQL database for the file service (port 5446). Stores file metadata and text chunks.

---

## Connection

```
Database: claw_files
Port: 5446 (host) / 5432 (container)
URL: postgresql://claw:claw_secret@pg-files:5432/claw_files?schema=public
Prisma contract: apps/claw-file-service/prisma/contract.prisma
```

---

## Tables

### files

Stores uploaded file metadata and optionally the full content.

| Column           | Type                | Nullable | Default     | Constraints | Description                                                                                                                                                                                                      |
| ---------------- | ------------------- | -------- | ----------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| id               | String (CUID)       | NO       | `cuid()`    | PK          | File identifier                                                                                                                                                                                                  |
| user_id          | String              | NO       | -           | -           | Owning user ID                                                                                                                                                                                                   |
| filename         | String              | NO       | -           | -           | Original filename                                                                                                                                                                                                |
| mime_type        | String              | NO       | -           | -           | MIME type (e.g., text/plain)                                                                                                                                                                                     |
| size_bytes       | Int                 | NO       | -           | -           | File size in bytes                                                                                                                                                                                               |
| storage_path     | String              | NO       | -           | -           | Path on disk (FILE_STORAGE_PATH)                                                                                                                                                                                 |
| content          | String              | YES      | -           | -           | Full text content (for text files)                                                                                                                                                                               |
| ingestion_status | FileIngestionStatus | NO       | `COMPLETED` | -           | Processing status                                                                                                                                                                                                |
| provenance       | Json                | YES      | -           | -           | Where the bytes came from (`origin`, platform, hash of the address); null = an ordinary upload. Added 2026-12-22 (`20261222120000_add_file_provenance`); everything made from the file carries the strictest one |
| created_at       | DateTime            | NO       | `now()`     | -           | Upload timestamp                                                                                                                                                                                                 |
| updated_at       | DateTime            | NO       | auto        | -           | Last update timestamp                                                                                                                                                                                            |

**Indexes**:

- `user_id` — files by user
- `ingestion_status` — find pending/failed files

**Relations**:

- `chunks` — one-to-many with FileChunk (cascade delete)

### file_chunks

Stores chunked text content for large files. Used for context assembly.

| Column      | Type          | Nullable | Default  | Constraints    | Description                     |
| ----------- | ------------- | -------- | -------- | -------------- | ------------------------------- |
| id          | String (CUID) | NO       | `cuid()` | PK             | Chunk identifier                |
| file_id     | String        | NO       | -        | FK -> files.id | Parent file                     |
| chunk_index | Int           | NO       | -        | -              | Chunk sequence number (0-based) |
| content     | String        | NO       | -        | -              | Chunk text content              |
| created_at  | DateTime      | NO       | `now()`  | -              | Creation timestamp              |

**Indexes**:

- `file_id` — chunks for a file
- `chunk_index` — ordered retrieval

---

### transcription_platform_costs

One speech-to-text call the provider billed, or may have billed, that no user was charged for (2026-12-01,
migrations `20261201120000_add_transcription_platform_costs` and
`20261201220000_flag_estimated_transcription_costs`). Append only. It holds no user, file or text.

| Column           | Type          | Nullable | Description                                                                       |
| ---------------- | ------------- | -------- | --------------------------------------------------------------------------------- |
| id               | String (CUID) | NO       | Row id                                                                            |
| surface          | String        | NO       | `TRANSCRIPTION`, `TRANSCRIPTION_READ`, or the payer of a reply never received     |
| provider         | String        | NO       | Provider asked                                                                    |
| model            | String        | NO       | Model asked                                                                       |
| reason           | String        | NO       | `TranscriptionUnusableReason` (unusable answers, unanswered calls, `UNDELIVERED`) |
| duration_seconds | Int           | NO       | Audio seconds the call was given                                                  |
| input_tokens     | Int           | YES      | Reported input tokens; null for a per-second model or an estimate                 |
| output_tokens    | Int           | YES      | Reported output tokens, thinking included; null for an estimate                   |
| cost_micro_usd   | BigInt        | YES      | Priced from routing-service's rate card; null when unreadable                     |
| estimated        | Boolean       | NO       | True for a call that never answered: the cost is the most it could have been      |
| created_at       | DateTime      | NO       | When the call was booked                                                          |

**Index:** `created_at`.

## Enums

### FileIngestionStatus

```
PENDING    — File uploaded, not yet processed
PROCESSING — Chunking/parsing in progress
COMPLETED  — Processing done, chunks available
FAILED     — Processing failed
```

---

## Supported File Types

The file service supports chunking for:

- **JSON** — parsed and chunked by structure
- **CSV** — chunked by rows
- **Markdown** — chunked by headers/sections
- **Plain text** — chunked by line count

---

## File Storage

Physical files are stored on disk at `FILE_STORAGE_PATH` (default: `/data/files`).
The `storage_path` column stores the relative path within that directory.
The `content` column stores the full text content for text-based files (for quick access without disk I/O).

---

## Cascade Delete

```
File (delete)
  -> FileChunk (cascade)
```

Deleting a file removes all its chunks. The physical file on disk is also deleted by the service.

---

## Internal API

The file service exposes internal endpoints for other services:

- `GET /internal/files/:id/chunks` — used by chat-service for context assembly
- `GET /internal/files/:id/content` — used by chat-service for file content
- `GET /internal/files/download/:id` — used by image/file-gen services
- `POST /internal/files/store-image` — used by image-service to store generated images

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
