# File Generation Database Schema (claw_file_generations)

> Migrations named here with a 14-digit date are Prisma 7 history, in `apps/claw-file-generation-service/deprecated-prisma7-migrations/`: reference
> only, never run, edit or add to it. The schema is `prisma/contract.prisma` ([ADR-360](../13-adr/adr-360-every-service-runs-on-prisma-8.md)).

PostgreSQL database for the file generation service (port 5449). Stores file generation records, assets, and events.

---

## Connection

```
Database: claw_file_generations
Port: 5449 (host) / 5432 (container)
URL: postgresql://claw:claw_secret@pg-file-generations:5432/claw_file_generations?schema=public
Prisma contract: apps/claw-file-generation-service/prisma/contract.prisma
```

---

## Tables

### file_generations

Tracks file generation requests and their lifecycle.

| Column               | Type                    | Nullable | Default    | Constraints | Description                                                                                                                         |
| -------------------- | ----------------------- | -------- | ---------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| id                   | String (CUID)           | NO       | `cuid()`   | PK          | Generation identifier                                                                                                               |
| user_id              | String                  | NO       | -          | -           | Requesting user ID                                                                                                                  |
| thread_id            | String                  | YES      | -          | -           | Chat thread (if triggered from chat)                                                                                                |
| user_message_id      | String                  | YES      | -          | -           | User message that triggered generation                                                                                              |
| assistant_message_id | String                  | YES      | -          | -           | Assistant message containing result                                                                                                 |
| prompt               | String                  | NO       | -          | -           | Generation prompt/instructions                                                                                                      |
| content              | String (TEXT)           | YES      | -          | -           | Generated text content                                                                                                              |
| format               | FileFormat enum         | NO       | -          | -           | Output file format                                                                                                                  |
| kind                 | FileGenerationKind enum | NO       | `DOCUMENT` | -           | Which renderer makes the file                                                                                                       |
| render_options       | Json                    | YES      | -          | -           | What the renderer needs beside the text (source file, language, project parts), so a retry does the same work. Never sent to a user |
| filename             | String                  | YES      | -          | -           | Output filename                                                                                                                     |
| title                | String                  | YES      | -          | -           | Title of the file (ADR-109)                                                                                                         |
| description          | String                  | YES      | -          | -           | First paragraph, at most 240 characters                                                                                             |
| provider             | String                  | NO       | -          | -           | LLM provider used                                                                                                                   |
| model                | String                  | NO       | -          | -           | LLM model used                                                                                                                      |
| status               | FileGenerationStatus    | NO       | `QUEUED`   | -           | Current status                                                                                                                      |
| error_code           | String                  | YES      | -          | -           | Error code if failed                                                                                                                |
| error_message        | String                  | YES      | -          | -           | Error message if failed                                                                                                             |
| error_params         | Json                    | YES      | -          | -           | Numbers and codes shown in the translated error                                                                                     |
| loss_notes           | String[]                | NO       | `{}`       | -           | What the conversion could not keep                                                                                                  |
| result_info          | Json                    | YES      | -          | -           | Facts shown beside the file: skipped rows, a project report                                                                         |
| started_at           | DateTime                | YES      | -          | -           | Start of this attempt; a late finish of an older attempt is refused                                                                 |
| completed_at         | DateTime                | YES      | -          | -           | Completion time                                                                                                                     |
| latency_ms           | Int                     | YES      | -          | -           | Total processing time                                                                                                               |
| created_at           | DateTime                | NO       | `now()`    | -           | Request timestamp                                                                                                                   |
| updated_at           | DateTime                | NO       | auto       | -           | Last update timestamp                                                                                                               |

**Indexes**:

- `user_id` — generations by user
- `thread_id` — generations for a thread
- `(status, created_at)` — find active/recent generations
- `assistant_message_id` — link to chat message

**Relations**:

- `assets` — one-to-many with FileGenerationAsset (cascade delete)
- `events` — one-to-many with FileGenerationEvent (cascade delete)

### file_generation_assets

Generated output files.

| Column        | Type          | Nullable | Default  | Constraints               | Description                                            |
| ------------- | ------------- | -------- | -------- | ------------------------- | ------------------------------------------------------ |
| id            | String (CUID) | NO       | `cuid()` | PK                        | Asset identifier                                       |
| generation_id | String        | NO       | -        | FK -> file_generations.id | Parent generation                                      |
| storage_key   | String        | NO       | -        | -                         | Storage key/path                                       |
| url           | String        | NO       | -        | -                         | Public URL                                             |
| download_url  | String        | NO       | -        | -                         | Direct download URL                                    |
| mime_type     | String        | NO       | -        | -                         | File MIME type                                         |
| size_bytes    | Int           | YES      | -        | -                         | File size                                              |
| expires_at    | DateTime      | YES      | -        | -                         | The bytes are deleted after this (ADR-104)             |
| expired_at    | DateTime      | YES      | -        | -                         | When the sweep deleted them; the row and the text stay |
| created_at    | DateTime      | NO       | `now()`  | -                         | Creation timestamp                                     |

**Indexes**:

- `generation_id` — assets for a generation
- `(expires_at, expired_at)` — the expiry sweep

### file_generation_events

Status change events for SSE streaming. The hold on the daily slot is kept here too, until it settles.

| Column        | Type                 | Nullable | Default  | Constraints               | Description          |
| ------------- | -------------------- | -------- | -------- | ------------------------- | -------------------- |
| id            | String (CUID)        | NO       | `cuid()` | PK                        | Event identifier     |
| generation_id | String               | NO       | -        | FK -> file_generations.id | Parent generation    |
| status        | FileGenerationStatus | NO       | -        | -                         | Status at this event |
| payload_json  | Json                 | YES      | -        | -                         | Event payload data   |
| created_at    | DateTime             | NO       | `now()`  | -                         | Event timestamp      |

**Indexes**:

- `(generation_id, created_at)` — ordered events for a generation

### tunable_settings and tunable_setting_history

The admin settings of every renderer (`filegen`, `filerender`, `niche`, `visuals`, `project`, `doctranslate`,
`output.verify`): one row per key, and one history row per change or reset with the actor, both values and the reason.

---

## Enums

### FileGenerationStatus

```
QUEUED              — Request received
STARTING            — Processing begun
GENERATING_CONTENT  — Older rows only; the text is written before the job starts
CONVERTING          — Converting to target format
FINALIZING          — Storing assets
COMPLETED           — Generation succeeded
FAILED              — Generation encountered an error
TIMED_OUT           — Generation exceeded time limit
CANCELLED           — Generation was cancelled
```

### FileFormat

```
TXT MD PDF DOCX CSV JSON HTML XLSX PPTX ZIP
ICS VCF SRT VTT IPYNB TEX EPUB STL ODT RTF PNG SVG   (2026-12-22)
```

---

### FileGenerationKind

```
DOCUMENT NICHE VISUAL PROJECT TRANSLATION
```

---

## Status Flow

```
QUEUED -> STARTING -> CONVERTING -> FINALIZING -> COMPLETED
                                               -> FAILED
                                               -> TIMED_OUT
STARTING, CONVERTING, FINALIZING -> QUEUED (the instance stopped, or a crashed job was swept)
FAILED, TIMED_OUT, CANCELLED -> QUEUED (the user retries)
```

---

## Migrations

`20261222110000_file_studio_formats_and_kinds` adds the new formats, the kinds and the `kind` column. It lands one release before
`20261222120000_file_studio_kinds_and_settings` (columns and settings tables) and the code that writes such rows, so the release before
the feature reads all of them. Both only add and can run twice. Going back one release needs nothing.

An image from before `20261222110000` cannot read a row that holds one of the new formats. After a rollback that far (Prisma 7 releases, only on a database Prisma 8 has not signed), run
`scripts/rollback/20261222120000_file_studio_kinds_and_settings.sql`
([commands](../11-runbooks/runbook-convert-worker.md#rollback)): it keeps the real format, name and content in
`rolled_back_file_generations`, shows the file as TXT meanwhile, and the migration, run again by the next release, restores it.

---

## Cascade Delete

```
FileGeneration (delete)
  -> FileGenerationAsset (cascade)
  -> FileGenerationEvent (cascade)
```
