# Runbook: A Video, Voice or Picture Job Is Stuck, or a Vendor Is Down

Governing: [ADR-329](../13-adr/adr-329-a-video-is-a-storyboard-small-paid-steps-and-one-local-render.md) · [rule 78](../../rules/78-a-generated-video-is-a-checked-storyboard.md) · [spec](../02-business-product/video-voice-and-vendor-tools-spec.md) · [settings table](../06-data/media-tools-settings.md)

> **Honest status (2026-12-24).** Everything here was written from the code. Nothing has been tried with a real vendor yet, so no sign
> below has been seen in production. The video project path is OFF until three switches are turned on. A single video clip is a
> different job: use [runbook-video-generation-failure.md](runbook-video-generation-failure.md).

## Symptoms

- A video card shows progress for many minutes, or says it failed, or Start does nothing.
- A voice, music or picture job never finishes.
- Many jobs fail at once with the same error (a vendor is down, out of credit or has closed a model).
- A user says money was held or taken for a file they did not get.

## Facts

- A multi-scene project is a row in `video_projects` with one row per paid step in `video_shots` (database `claw_images`). Steps: storyboard, shots, voice, music, assemble, check, deliver.
- A worker in image-service runs it. It holds a lease on the project (`media.video.leaseSeconds`), and a tick every `media.video.workerTickSeconds` picks up any QUEUED or RUNNING project whose lease ran out. A project that keeps crashing is ended and refunded after `media.video.maxResumes`.
- Each scene is composed by file-service and the convert worker, one render at a time (`file.compose.maxConcurrent`, default 1). A busy engine makes the next scene wait (`file.compose.maxWaiting`, `maxWaitMs`).
- Voice and music are rows in `audio_generations`. A picture is a row in `image_generations`. A single clip is a row in `video_generations`.
- **Nothing is charged at Start.** Each paid step places its own hold (a row in `weighted_usage_records`, database `claw_auth`, state RESERVED) when it begins and settles or releases it when it ends. For a scene the hold's `request_id` looks like `video-shot:<shot id>:<rung>:<remakes>`.
- A hold nobody settles is released by the credit sweeper after 15 minutes. If the settle arrives after the sweep, the amount is booked in `credit_late_settles`.
- The user sees a fixed sentence per error code. The vendor's real answer is only in the service log.

## Walk

1. Find the job. Replace the user id or project id.

```bash
docker exec claw-pg-images psql -U claw -d claw_images -c \
  "select id, status, step, kind, error_code, resume_count, lease_expires_at, updated_at
   from video_projects order by created_at desc limit 10"
docker exec claw-pg-images psql -U claw -d claw_images -c \
  "select position, kind, status, provider, model, rung, remakes, error_code, hold_reservation_id, vendor_called_at
   from video_shots where project_id = '<project id>' order by position"
docker logs --since 30m claw-image-service
```

2. Read the status words. Project: DRAFT (waiting for Start, nothing held), QUEUED, RUNNING, COMPLETED, FAILED, STOPPED. Scene: PENDING (nothing bought), HELD (hold taken, vendor not called), RUNNING (vendor called), STORED (bytes saved, hold still open), SETTLED (booked, final), FAILED (no bytes, hold released), SKIPPED (replaced by a drawn scene, or stopped before it was bought).
3. Voice, music, picture:

```bash
docker exec claw-pg-images psql -U claw -d claw_images -c \
  "select id, kind, provider, model, answered_model, status, error_code, payg_reservation_id, updated_at
   from audio_generations order by created_at desc limit 10"
```

4. Is the engine alive? `docker logs --since 30m claw-file-service` and [runbook-convert-worker.md](runbook-convert-worker.md). `GET /api/v1/internal/files/compose/capabilities` (service token) says whether compose is on.

| Sign                                                                        | Meaning                                                                                                                                    | Do                                                                        |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| Create refused `VIDEO_PROJECTS_OFF` or chat made a single clip              | `media.video.projectsEnabled` is off                                                                                                       | Expected while OFF; see "Switches"                                        |
| Create refused `NOT_AVAILABLE`                                              | `file.compose.enabled` is off, or the engine is down                                                                                       | Turn it on, or fix the worker                                             |
| Drawn or Free video refused                                                 | `media.video.motionEnabled` is off                                                                                                         | Turn it on                                                                |
| Project RUNNING, `lease_expires_at` in the past, no log lines               | image-service was restarted or died                                                                                                        | It resumes by itself within a tick; if not, image-service is down         |
| `resume_count` above `media.video.maxResumes`                               | The project kept crashing                                                                                                                  | It is ended and refunded; read the log for the cause                      |
| Scene RUNNING with `provider_operation_id` starting `omni:` after a restart | The Omni job id lives only in memory                                                                                                       | The platform remakes the scene once (state unknown)                       |
| Scene FAILED, `error_code` about the vendor                                 | Vendor refused, no credit, closed the model or timed out                                                                                   | The ladder goes to the next vendor, or draws the scene; see "Vendor down" |
| Many scenes SKIPPED                                                         | A dearer vendor was never used on purpose, or the daily clip cap for the rate-limited vendor was reached (`media.video.vendorClipsPerDay`) | Raise the cap only if the vendor allows it                                |
| `VIDEO_NO_CREDIT`, `VIDEO_QUOTE_EXPIRED`, `VIDEO_NOT_ON_PLAN`               | A user or plan matter, not a fault                                                                                                         | Tell the user; the price stays valid for `media.video.quoteValidMinutes`  |
| `PICTURES_DISABLED`                                                         | `media.enabled` or `media.image.enabled` is off                                                                                            | Turn it on; nothing was held                                              |
| Voice: the answer names a later slot                                        | The first voices failed or are unpriced; the chain worked                                                                                  | Check slots 1 to 4 in the settings                                        |

## Where the money is

```bash
docker exec claw-pg-auth psql -U claw -d claw_auth -c \
  "select request_id, state, actual_cost_micro_usd, charged_micro_usd, media_margin_bps, created_at
   from weighted_usage_records where user_id = '<user id>' order by created_at desc limit 20"
docker exec claw-pg-auth psql -U claw -d claw_auth -c \
  "select reservation_id, state, shortfall_micro_usd, attempts, last_error_code from credit_late_settles order by created_at desc limit 20"
```

- RESERVED older than 15 minutes should be gone: the sweeper releases it. If it is not, see [runbook-payg-credit.md](runbook-payg-credit.md).
- `credit_late_settles` PENDING rows are booked by a retry; BOOKED is done; SHORT means the wallet could not cover the shortfall (a person decides). The same list is at `GET /api/v1/admin/credit/late-settles` (permission `ADMIN_CREDIT_MANAGE`).
- `actual_cost_micro_usd` is always the vendor's cost; `charged_micro_usd` and `media_margin_bps` are set only for pictures, filmed video and music (margin 20% by default, `auth.mediaMarginBps`).
- When we fail to give a file, `internal/credit/job-refund` (reason NO_FILE) gives the tokens back. Stopping a project keeps and pays the scenes already finished.

## What is retried by itself

1. A project whose lease ran out is picked up again by the worker tick, up to `media.video.maxResumes` times.
2. A bad scene is remade by the platform up to `media.video.remakesPerShot` times, at the platform's cost.
3. A filmed scene that fails on one vendor goes to the next vendor of the ladder, then is drawn. The ladder order is a code constant, not an admin list.
4. The final assemble is tried `media.video.assembleAttempts` times.
5. A settle that failed is retried with a growing wait (`*.paygFinalizeRetryBaseDelayMs` 2,000, `MaxDelayMs` 300,000, `MaxPending` 5,000). A settle that auth-service has not confirmed is kept in the service's own table `payg_pending_finalizes` (chat, file and image databases), so a restart or deploy does not lose it and a replay cannot book it twice. Rows left there for a long time mean auth-service has refused or cannot be reached: read the service log, then [runbook-payg-credit.md](runbook-payg-credit.md). Not run against a real restart yet.
6. A draft nobody started is closed after `media.video.draftReleaseMinutes`; it never held money. Finished scenes are deleted after `media.video.shotKeepDays`.
7. Voice walks its four slots; music tries its backup model; reading speech walks `file.stt.providerOrder`.

## Switches (admin settings, no deploy)

Edit through the admin media settings (`/api/v1/admin/media/tunable-settings`; read `ADMIN_SYSTEM_VIEW`, write `ADMIN_SETTINGS_MANAGE`) or the chat and file settings. Order to turn video on: `file.compose.enabled`, then `media.video.projectsEnabled`; `media.video.motionEnabled` (drawn video) is seeded on and does nothing until those two are on. To stop the harm fast, turn off the narrowest switch:

| Problem                                             | Switch                                                                                               |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| All new video projects                              | `media.video.projectsEnabled` (chat falls back to a single clip; running projects go on)             |
| New projects asking for filmed scenes (vendor down) | `media.video.filmedEnabled` (read when a project is made; running projects go on)                    |
| The render engine                                   | `file.compose.enabled`                                                                               |
| One vendor model for voice                          | change the slot (`media.speech.voice1Model` to `voice4Model`)                                        |
| Music                                               | `media.music.enabled`, or change `media.music.firstModel` / `backupModel`                            |
| Pictures                                            | `media.image.enabled`                                                                                |
| Vendor web search or code                           | `chat.vendorToolsEnabled`, `chat.vendorWebSearchEnabled`, `chat.vendorCodeExecutionEnabled`          |
| Spend too high                                      | lower `media.video.maxCostCents`, `platformDailyCents`; or `auth.mediaMarginBps` only with the owner |

The settings `media.marginPercent` and `media.vendorTools.*` were removed on 2026-12-24; the margin is `auth.mediaMarginBps` and the tool switches are `chat.vendor*`.

## Vendor down or closed

1. Read the vendor's own answer in `docker logs claw-image-service` (voice, music, video) or `claw-chat-service` (vendor tools). It is not stored.
2. Out of credit at the vendor looks like a payment or auth failure from the vendor: top up the vendor, not the user.
3. A closed model: change the slot or model setting to a live one chosen from the model dropdown, and check [vendor-shutdowns.md](vendor-shutdowns.md). OpenAI speech closes on 2027-01-06. Chat "Read aloud" uses the same voice chain unless an admin saved their own `TTS_VOICE` list (an empty role = the chain; a list of OpenAI models only gets the chain behind it; OpenAI rows are skipped from 2027-01-06).
4. A model with no price row is refused, never free: add the price row (routing seed) before using a new model.
5. Do not test with a real paid call to "see if it works" without an owner-set spend cap.

## Restart or rebuild

- **Setting change:** no restart. Each service re-reads its registry; see [runbook-registry-settings.md](runbook-registry-settings.md) for how fast.
- **Service code change** (image, chat, file, auth, connector, routing): rebuild that service's image, then recreate. A restart alone runs the old image.
- **A shared package change:** rebuild every image that bakes it ([runbook-stale-shared-package-dist.md](runbook-stale-shared-package-dist.md)).
- **nginx route change** (`/api/v1/admin/media/tunable-settings`, `/api/v1/video-projects`): recreate nginx; a reload keeps the stale file ([runbook-nginx-stale-config.md](runbook-nginx-stale-config.md)). `/api/v1/internal/*` stays closed to the public.
- **Convert worker:** its limits arrive with each job; changing them is a file-service settings change, not a worker restart. Worker image changes: [runbook-convert-worker.md](runbook-convert-worker.md).
- A restart of image-service is safe for projects: each step is saved and the lease lets another tick resume it.

## Migration order

All media migrations are idempotent. All but two only add tables or columns, which old code ignores; the two exceptions are the data migrations named in steps 2 and 5, which change rows. Roll out in this order and check each is applied (`prisma7 migrate deploy` runs on container start):

1. auth: `20261224120000_credit_late_settles`, `20261224130000_media_margin_columns`.
2. routing: `20261224120000_model_cost_code_run_rate`, then the seed (version 22 price rows; without them a model is refused). `20261224180000_tts_voice_default_to_speech_chain` is a **data** migration: it deletes the two seeded `TTS_VOICE` rows when they are untouched, so the role is empty and Read aloud uses the speech list. Ship it together with the chat-service build that reads the speech list, and know that it cannot be undone by turning a switch off (re-add the two rows by hand to go back).
3. connector: `20261224120000_model_kinds_for_media` (new enum values cannot be removed).
4. image: `20261224120000_add_video_projects`, `20261224160000_image_tunable_settings`, `20261224170000_add_audio_answered_by_and_options`, `20261224180000_video_project_runner`, `20261224193000_video_generation_height`, `20261224213000_payg_pending_finalizes`.
5. chat: `20261224200000_payg_pending_finalizes`. file: `20261224200000_payg_pending_finalizes`, and `20261224210000_stt_models_follow_current_defaults` (moves two untouched speech-to-text model settings to current models; an admin's own value stays). image (listed in step 4): `20261224213000_payg_pending_finalizes`. Frontend: no migration.
6. Last, turn the switches on, one at a time, in the order above.

Rollback: turn the switches off first. Do not drop tables; the new columns are harmless to older images. The `ModelKind` values stay. The two data migrations are not undone by a rollback.

## See also

[runbook-video-generation-failure.md](runbook-video-generation-failure.md) · [runbook-payg-credit.md](runbook-payg-credit.md) · [runbook-convert-worker.md](runbook-convert-worker.md) · [runbook-registry-settings.md](runbook-registry-settings.md) · [vendor-shutdowns.md](vendor-shutdowns.md) · [runbook-voice-note-transcription-failed.md](runbook-voice-note-transcription-failed.md)
