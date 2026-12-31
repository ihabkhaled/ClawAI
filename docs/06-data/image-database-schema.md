# Image Database Schema (claw_images)

> Migrations named here with a 14-digit date are Prisma 7 history, in `apps/claw-image-service/deprecated-prisma7-migrations/`: reference
> only, never run, edit or add to it. The schema is `prisma/contract.prisma` ([ADR-360](../13-adr/adr-360-every-service-runs-on-prisma-8.md)).

PostgreSQL database for the image service (port 5448). Stores image generation records, assets, and events. Since 2026-12-24 it also holds video clips, audio, multi-scene video projects and the service's own admin settings (sections at the end; the first part of this file has not been re-read since).

---

## Connection

```
Database: claw_images
Port: 5448 (host) / 5432 (container)
URL: postgresql://claw:claw_secret@pg-images:5432/claw_images?schema=public
Prisma contract: apps/claw-image-service/prisma/contract.prisma
```

---

## Tables

### image_generations

Tracks image generation requests and their lifecycle.

| Column               | Type                  | Nullable | Default  | Constraints | Description                                                                                                  |
| -------------------- | --------------------- | -------- | -------- | ----------- | ------------------------------------------------------------------------------------------------------------ |
| id                   | String (CUID)         | NO       | `cuid()` | PK          | Generation identifier                                                                                        |
| user_id              | String                | NO       | -        | -           | Requesting user ID                                                                                           |
| thread_id            | String                | YES      | -        | -           | Chat thread (if triggered from chat)                                                                         |
| user_message_id      | String                | YES      | -        | -           | User message that triggered generation                                                                       |
| assistant_message_id | String                | YES      | -        | -           | Assistant message containing result                                                                          |
| prompt               | String                | NO       | -        | -           | Effective prompt sent to the provider (may be rewritten with a vision description for a reference-image job) |
| original_prompt      | String                | YES      | -        | -           | The user's own words when `prompt` was rewritten; debugging only, never sent upstream                        |
| revised_prompt       | String                | YES      | -        | -           | Provider-revised prompt (DALL-E)                                                                             |
| provider             | String                | NO       | -        | -           | Provider used (openai, gemini, comfyui, sd)                                                                  |
| model                | String                | NO       | -        | -           | Model used (dall-e-3, gemini-2.0-flash, etc.)                                                                |
| width                | Int                   | NO       | `1024`   | -           | Image width in pixels                                                                                        |
| height               | Int                   | NO       | `1024`   | -           | Image height in pixels                                                                                       |
| quality              | String                | YES      | -        | -           | Quality setting (standard, hd)                                                                               |
| style                | String                | YES      | -        | -           | Style setting (vivid, natural)                                                                               |
| status               | ImageGenerationStatus | NO       | `QUEUED` | -           | Current status                                                                                               |
| error_code           | String                | YES      | -        | -           | Error code if failed                                                                                         |
| error_message        | String                | YES      | -        | -           | Error message if failed                                                                                      |
| started_at           | DateTime              | YES      | -        | -           | Processing start time                                                                                        |
| completed_at         | DateTime              | YES      | -        | -           | Completion time                                                                                              |
| latency_ms           | Int                   | YES      | -        | -           | Total processing time                                                                                        |
| superseded_by_id     | String                | YES      | -        | -           | Row that took this job over (auto-fallback or retry-alternate); null on the head of a chain                  |
| payg_reservation_id  | String                | YES      | -        | -           | Open PAYG hold (auth-service reservation id) of the attempt on this row; lets stale-job recovery release it  |
| created_at           | DateTime              | NO       | `now()`  | -           | Request timestamp                                                                                            |
| updated_at           | DateTime              | NO       | auto     | -           | Last update timestamp                                                                                        |

**Indexes**:

- `user_id` — generations by user
- `thread_id` — generations for a thread
- `(status, created_at)` — find active/recent generations
- `(status, updated_at)` — find stale in-flight generations
- `assistant_message_id` — link to chat message
- `superseded_by_id` — follow a fallback/retry chain

**Relations**:

- `assets` — one-to-many with ImageGenerationAsset (cascade delete)
- `events` — one-to-many with ImageGenerationEvent (cascade delete)

### image_generation_assets

Generated image files.

| Column        | Type          | Nullable | Default  | Constraints                | Description         |
| ------------- | ------------- | -------- | -------- | -------------------------- | ------------------- |
| id            | String (CUID) | NO       | `cuid()` | PK                         | Asset identifier    |
| generation_id | String        | NO       | -        | FK -> image_generations.id | Parent generation   |
| storage_key   | String        | NO       | -        | -                          | Storage key/path    |
| url           | String        | NO       | -        | -                          | Public URL          |
| download_url  | String        | NO       | -        | -                          | Direct download URL |
| mime_type     | String        | NO       | -        | -                          | Image MIME type     |
| width         | Int           | YES      | -        | -                          | Image width         |
| height        | Int           | YES      | -        | -                          | Image height        |
| size_bytes    | Int           | YES      | -        | -                          | File size           |
| created_at    | DateTime      | NO       | `now()`  | -                          | Creation timestamp  |

**Indexes**:

- `generation_id` — assets for a generation

### image_generation_events

Status change events for SSE streaming.

| Column        | Type                  | Nullable | Default  | Constraints                | Description          |
| ------------- | --------------------- | -------- | -------- | -------------------------- | -------------------- |
| id            | String (CUID)         | NO       | `cuid()` | PK                         | Event identifier     |
| generation_id | String                | NO       | -        | FK -> image_generations.id | Parent generation    |
| status        | ImageGenerationStatus | NO       | -        | -                          | Status at this event |
| payload_json  | Json                  | YES      | -        | -                          | Event payload data   |
| created_at    | DateTime              | NO       | `now()`  | -                          | Event timestamp      |

**Indexes**:

- `(generation_id, created_at)` — ordered events for a generation

---

## Enums

### ImageGenerationStatus

```
QUEUED      — Request received, waiting to process
STARTING    — Processing has begun
GENERATING  — Image is being generated
FINALIZING  — Post-processing, storing assets
COMPLETED   — Generation succeeded, assets available
FAILED      — Generation encountered an error
TIMED_OUT   — Generation exceeded time limit
CANCELLED   — Generation was cancelled by user
```

---

## Status Flow

```
QUEUED -> STARTING -> GENERATING -> FINALIZING -> COMPLETED
                                               -> FAILED
                                               -> TIMED_OUT
       -> CANCELLED (at any point)
```

Each transition creates an `ImageGenerationEvent` record and emits an SSE event.

---

## Cascade Delete

```
ImageGeneration (delete)
  -> ImageGenerationAsset (cascade)
  -> ImageGenerationEvent (cascade)
```

---

## Media tables added 2026-12-24 (video, audio, projects, settings)

All migrations are additive and safe to run before the new code (see the [runbook](../11-runbooks/runbook-media-job-stuck-or-vendor-down.md#migration-order)).
Nothing here has run against a real vendor yet.

| Table / column                                                                                                          | Migration                                                                  | What it is                                                                                                                               |
| ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `video_generations`, `video_generation_assets`                                                                          | existing (ADR-137)                                                         | One short clip. Not described in this file before; see the Prisma schema.                                                                |
| `video_generations.height_pixels`                                                                                       | `20261224193000_video_generation_height`                                   | The picture height asked for; picks the sized price row.                                                                                 |
| `audio_generations`, `audio_generation_assets`                                                                          | existing (ADR-215)                                                         | Speech and music. Prisma enums `AudioKind` SPEECH/MUSIC and `AudioGenerationStatus` QUEUED/RUNNING/COMPLETED/FAILED/TIMED_OUT/CANCELLED. |
| `audio_generations.answered_provider`, `answered_model`, `answered_voice`, `language`, `speed`, `style`, `instrumental` | `20261224170000_add_audio_answered_by_and_options`                         | Who really spoke (the voice chain keeps the asked provider so a retry walks the list again), and the options kept for a retry.           |
| `video_projects`, `video_shots`                                                                                         | `20261224120000_add_video_projects`, `20261224180000_video_project_runner` | The multi-scene video job and its scenes.                                                                                                |
| `tunable_settings`, `tunable_setting_history`                                                                           | `20261224160000_image_tunable_settings`                                    | This service's admin settings (rule 76): one row per key with a version and a default hash; history is append-only with a reason.        |
| `payg_pending_finalizes`                                                                                                | `20261224213000_payg_pending_finalizes`                                    | Settles auth-service has not confirmed (section at the end).                                                                             |

### video_projects

One row per project. Key columns: `status` (DRAFT, QUEUED, RUNNING, COMPLETED, FAILED, STOPPED), `step` (STORYBOARD, SHOTS, VOICE, MUSIC,
ASSEMBLE, CHECK, DELIVER), `kind` (FILMED, DRAWN, MIXED), `spec` (the checked storyboard, JSON), `shape`, `height`, `fps`,
`target_seconds`. Money, integer micro-USD: `quoted_micro_usd`, `charged_micro_usd`, `refunded_micro_usd`,
`platform_cost_micro_usd`, `vendor_cost_micro_usd`. Who pays: `payer` (PLAN_FREE_COUNT, CREDIT or NONE). Run control:
`lease_owner`, `lease_expires_at` (only the holder of an unexpired lease writes), `resume_count`, `assemble_attempts`,
`stop_requested_at`, `quote_expires_at`, `confirmed_at`. Result: `output_file_id`, `output_ms`, `title`, `captions`, `end_card`
(Free only), `error_code`, `error_message`, `shots_keep_until` (kept scenes are deleted after `media.video.shotKeepDays`),
`retry_of_id`. Unique `(user_id, idempotency_key)` makes a double tap on Start return the same project. Indexes:
`(user_id, created_at)`, `(status, lease_expires_at)`, `(user_id, status)`, `shots_keep_until`, `assistant_message_id`.

### video_shots

One row per paid step of a project (cascade delete with the project). Key columns: `scene_id`, `position`, `kind` (FILMED, DRAWN,
PICTURE, VOICE, MUSIC), `status` (PENDING, HELD, RUNNING, STORED, SETTLED, FAILED, SKIPPED), `provider`, `model`, `price_key`
(for example `model@720p`), `seconds`, `height`, `rung` (which vendor of the ladder, 0 is first), `attempts`, `remakes`.
Money: `hold_reservation_id` (the open credit hold of this step, null once settled or released), `hold_expires_at`,
`quoted_micro_usd`, `charged_micro_usd`, `vendor_cost_micro_usd`. Vendor call: `vendor_called_at` (written BEFORE the call),
`provider_operation_id`. Output: `output_file_id`, `output_bytes`, `output_ms`, `keep_until`, `error_code`. Unique
`(project_id, scene_id, kind)`; indexes `(project_id, position)`, `user_id`, `keep_until`, `(status, hold_expires_at)`.

Settings of this service: [media-tools-settings](media-tools-settings.md).

---

## payg_pending_finalizes (2026-12-24)

Migration `20261224213000_payg_pending_finalizes` (additive and idempotent, one new table, nothing existing touched). Settles that auth-service has not confirmed, kept here so a restart or deploy cannot lose a charge (`@claw/shared-entitlements` `PaygFinalizeStore`). The same table exists in the chat, file and image databases; it holds ids and counts only, and a replayed row cannot book twice because auth-service books a hold once.

| Column            | Type               | Notes                                                                       |
| ----------------- | ------------------ | --------------------------------------------------------------------------- |
| `reservation_id`  | VARCHAR(64), PK    | the auth hold                                                               |
| `body`, `hold`    | TEXT               | the settle and the hold, as JSON text; a damaged row is skipped, never sent |
| `attempts`        | INTEGER, default 0 |                                                                             |
| `first_failed_at` | TIMESTAMP(3)       |                                                                             |
| `created_at`      | TIMESTAMP(3)       | index                                                                       |
