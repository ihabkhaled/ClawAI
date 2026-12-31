# Service Guide: claw-image-service

> Migrations named here with a 14-digit date are Prisma 7 history, in `apps/claw-image-service/deprecated-prisma7-migrations/`: reference
> only, never run, edit or add to it. The schema is `prisma/contract.prisma` ([ADR-360](../13-adr/adr-360-every-service-runs-on-prisma-8.md)).

## Ended or never granted trial

An account that chat refuses with `PLAN_TRIAL_EXPIRED` also starts no new video project (the free drawn one included) or draft start here. The check is the entitlements
read chat uses (without `enforceTrial=false`), so administrators and admin-given plans pass, bought credit changes
nothing, and the answer carries the same code. Running work finishes and saved results stay readable. Pictures, songs and single clips already asked this way.

## Overview

| Property    | Value                      |
| ----------- | -------------------------- |
| Port        | 4012                       |
| Database    | PostgreSQL (`claw_images`) |
| ORM         | Prisma 8                   |
| Env prefix  | `IMAGE_`                   |
| Nginx route | `/api/v1/images`           |

The image service orchestrates AI image generation across multiple providers (OpenAI, Gemini, xAI Grok, Stable Diffusion). It manages the full lifecycle from prompt submission through generation to asset storage, with retry and fallback capabilities.

**A cloud provider is never its own connector.** `IMAGE_OPENAI`, `IMAGE_GEMINI` and `IMAGE_GROK` are capabilities, not connector deployments — each resolves its API key from the OPENAI/GEMINI/GROK chat connector at call time via `GET /internal/connectors/config?provider=<name>` on connector-service (see `IMAGE_PROVIDER_CONNECTORS` in `src/common/constants/image.constants.ts`). There is no separate image connector to configure.

**chat-service redirects image-output models before they ever reach here.** The connector catalog has no model kind for "this is an image model" — `models/gemini-3-pro-image`, `grok-imagine-image` and `chatgpt-image-latest` are ordinary `CHAT` rows under their connector, so the composer offers them there. chat-service's `resolveImageCapabilityProvider` (`packages/shared-utilities/src/image-output-model/`, shared with routing-service since 2026-09-25) matches the model id against a per-connector pattern and rewrites `selectedProvider` to `IMAGE_*` before dispatch — otherwise the request reaches `/chat/completions`, which every provider refuses for an image model (xAI: `"grok-imagine-image is an image model and is therefore not available on this endpoint"`).

## Database Schema

### ImageGeneration

| Column             | Type                  | Notes                                                                                                                                     |
| ------------------ | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| id                 | String                | CUID primary key                                                                                                                          |
| userId             | String                | Requesting user                                                                                                                           |
| threadId           | String?               | Associated chat thread                                                                                                                    |
| userMessageId      | String?               | Triggering user message                                                                                                                   |
| assistantMessageId | String?               | Response message ID                                                                                                                       |
| prompt             | String                | User's image prompt                                                                                                                       |
| revisedPrompt      | String?               | Provider-revised prompt                                                                                                                   |
| provider           | String                | IMAGE_OPENAI, IMAGE_GEMINI, IMAGE_LOCAL                                                                                                   |
| model              | String                | gpt-image-2.6-flare, gemini-nano-banana-2.1, sdxl-turbo (older rows may hold the retired dall-e-3, gpt-image-1 or gemini-2.5-flash-image) |
| width              | Int                   | Default 1024                                                                                                                              |
| height             | Int                   | Default 1024                                                                                                                              |
| quality            | String?               | Provider-specific quality                                                                                                                 |
| style              | String?               | Provider-specific style                                                                                                                   |
| status             | ImageGenerationStatus | QUEUED through COMPLETED/FAILED                                                                                                           |
| errorCode          | String?               | Error identifier                                                                                                                          |
| errorMessage       | String?               | Human-readable error                                                                                                                      |
| latencyMs          | Int?                  | Generation time                                                                                                                           |
| supersededById     | String? (indexed)     | Row that took this job over (AUTO fallback or retry-alternate); null on a chain head                                                      |
| paygReservationId  | String?               | Open PAYG hold of the running attempt; omitted from every read except stale recovery                                                      |

`threadId` / `userMessageId` are filled from chat-service's dispatch since
2026-09-25 (batch 10a); they were always null before. `assistantMessageId`
is filled since 2026-09-29: the assistant message is stored from the generate
call's own answer, so chat links it afterwards through
`POST /internal/images/:generationId/assistant-message` (service token, body
`{ userId, assistantMessageId }`, answer `{ linked }`). Owner-checked on every
row, written only while unset, and applied to AUTO-fallback successors too.

A bare-base64 reference (no `referenceFileId`) is stored as the owner's file
via file-service `store-image` — type from magic bytes, 25 MB cap — and kept as
a REFERENCE asset, so retries and retry-alternate re-read it. A reference that
fails those checks is used for that send only.

### ImageGenerationAsset

| Column       | Type           | Notes                             |
| ------------ | -------------- | --------------------------------- |
| id           | String         | CUID primary key                  |
| generationId | String         | FK to ImageGeneration             |
| storageKey   | String         | Local storage key                 |
| url          | String         | Public URL                        |
| downloadUrl  | String         | Direct download URL               |
| mimeType     | String         | image/png, image/jpeg, etc.       |
| width        | Int?           | Actual generated width            |
| height       | Int?           | Actual generated height           |
| sizeBytes    | Int?           | File size                         |
| role         | ImageAssetRole | `OUTPUT` (default) or `REFERENCE` |

Every read that feeds a response includes OUTPUT assets only
(`IMAGE_OUTPUT_ASSETS_INCLUDE`), so the card's `assets[0]` is never the
user's own reference image. Migration
`20260925235000_add_image_supersession_and_reference_role`.

### ImageGenerationEvent

Status change log for each generation, enabling timeline reconstruction.

## Generation Status Flow

```
QUEUED -> STARTING -> GENERATING -> FINALIZING -> COMPLETED
                                               -> FAILED
                                               -> TIMED_OUT
                                               -> CANCELLED
```

CANCELLED is reachable from any of QUEUED/STARTING/GENERATING/FINALIZING (user
cancel) and is absorbing: no later write overwrites it. See
[Cancellation](#cancellation-post-imagesidcancel-2026-09-25).

TIMED_OUT is written only by the stale-job recovery (below): the process that
ran the job died.

## Stale-job recovery (2026-09-29)

A generation runs fire-and-forget inside the process that accepted it. Before
this, `docker restart claw-image-service` left every QUEUED/GENERATING row
spinning forever (proven live on three rows) and its PAYG hold open until
auth-service's sweeper reclaimed it (`PAYG_RESERVATION_TTL_MS`, 15 min, plus a
5 min sweep).

`ImageStaleJobRecoveryManager` (`managers/image-stale-job-recovery.manager.ts`):

- **Boot** (`onApplicationBootstrap`): times out every running row untouched for
  `IMAGE_BOOT_RECOVERY_GRACE_MS` (5 s). Safe only because image-service runs one
  replica; if it is ever scaled, the boot sweep must use the full threshold.
- **Every `IMAGE_STALE_SWEEP_INTERVAL_MS` (60 s)**: rows untouched for
  `IMAGE_STALE_JOB_THRESHOLD_MS` = slowest provider deadline
  (`IMAGE_LONGEST_PROVIDER_DEADLINE_MS`, ComfyUI 5 min) + 5 min margin.
  At most `IMAGE_STALE_SWEEP_BATCH_SIZE` (100) rows per tick, single-flight,
  never throws, timer `unref`'d and cleared on module destroy. No env var.
- **One conditional write per row** (`timeOutIfStale`: status still in
  `IMAGE_ACTIVE_STATUSES` AND `updatedAt` still before the cutoff). A live
  completion, failure or cancel that lands first wins; the sweep then does
  nothing for that row. No Redis lock: side effects follow only the winning
  write, so two sweepers cannot double-release or double-publish.
- Winner → `TIMED_OUT`, `errorCode = IMAGE_GENERATION_INTERRUPTED`, the hold
  RELEASED (`releaseAbandoned`, wire reason `TIMEOUT`, never finalized), an
  `image_generation_events` row, the SSE event and `image.failed`. No AUTO
  successor is spawned (the chain state died with the process).
- The hold id reaches the row through `ExecuteImageInput.onHoldReserved` →
  `recordPaygReservation`, right after `reserve`. `PrismaService` leaves
  `paygReservationId` out of the columns it returns (`visible-columns.utility.ts`)
  because rows are sent to the browser as-is; only a query that names it reads it.

Log: `imageStaleRecovery generationId=… fromStatus=… outcome=TIMED_OUT holdReleased=…`
and `imageSettlement reservationId=… outcome=RELEASED reason=PROCESS_DIED`.

Known limits: a row that died in FINALIZING after the image was stored leaves
that file in file-service (not deleted); a process that died between writing
COMPLETED and `settle` leaves the hold to auth-service's sweeper (the user got
the image free, never double-charged).

## Provider Adapters

### OpenAI GPT Image (`gpt-image-2.6-flare`)

- `dall-e-3` is retired for new OpenAI keys ("The model 'dall-e-3' does not exist"). image-service's `IMAGE_MODEL_OPENAI`, routing-service's `IMAGE_MODEL_OPENAI`, and the frontend's `IMAGE_MODEL_OPTIONS` / `IMAGE_CAPABILITIES` must all name the same current model (`gpt-image-2.6-flare`; `gpt-image-1` closed 2026-10-23, so it is no longer a default anywhere).
- 2026-12-24: the 2.6 models (`-flare` fast, `-sunburst` detail and edit) take the size as one of 1024x1024, 1536x1024 or 1024x1536 (the manager snaps to the nearest shape) and quality `high`, or `low` when asked (`<model>@low` price row). Flat per-image rows: $0.05268 high, $0.02472 low (OpenAI model page, read 2026-12-24); the 20% margin is auth-service's and is not added here. Edit input pictures are not billed separately (known under-charge).

- Endpoint: POST `https://api.openai.com/v1/images/generations`
- Supports: text-to-image, revised prompts, quality/style parameters
- Sizes: 1024x1024, 1792x1024, 1024x1792
- Returns: base64 or URL — and **no token usage**
- PAYG: metered **per image** (rule 37 item 17). Reserve sends `imageUnits: 1`
  (`n: 1` is hard-coded); finalize sends the images actually returned
  (`countReturnedImages`). The hold stays OPEN until the image is stored AND its
  asset row written, then finalizes; a failed store or asset row releases it
  (`CANCELLED`, logged `reason=STORE_FAILED`) and the row fails as
  `IMAGE_STORAGE_FAILED` — the user is never charged for an unsaved image. The price is `ModelCostVersion.imagePerUnitMicroUsd`
  (seed v4: gpt-image-1 $0.167 = `high` 1024x1024; dall-e-3 $0.040 standard;
  dall-e-2 $0.020). Since seed v9 dall-e-3 is metered by QUALITY:
  `hd` (or an unrecognised value) → `dall-e-3@hd` ($0.080), `standard` or no
  quality → `dall-e-3` (the adapter omits an absent quality and OpenAI's
  dall-e-3 default is `standard`). Since seed v7 gpt-image-1 is metered on a SIZED row,
  `gpt-image-1@<w>x<h>` (1024x1024 $0.167, 1024x1536 / 1536x1024 $0.25; an
  unknown size uses the dearest row) chosen by `meteredImageModelKey`, with a
  zero output token rate. Before 2026-09-25 these rows carried a fake token rate
  and every OpenAI image settled at $0.

### Gemini Image Generation

- Endpoint: POST `https://generativelanguage.googleapis.com/v1beta/models/<model>:generateContent`
- Uses the `generateContent` API with `generationConfig.responseModalities: ['TEXT', 'IMAGE']`
- The API key rides in the `x-goog-api-key` header, never in `?key=` — the shared HTTP client logs request URLs, so a query-string key used to write the Gemini key to the image-service log in plain text
- Catalog model ids carry the `models/` prefix (`models/gemini-3-pro-image`); the adapter strips it before building the path (`normalizeGeminiModelId`)
- The requested model is tried first, then `IMAGE_CAPABLE_MODELS` as fallback — needed because the `imagen-*` family in the catalog answers `404 NOT_FOUND` on this endpoint (**Imagen has been shut down in the Gemini API**; Google's own migration guide says to use `generateContent` on a `gemini-*-image` model instead) and because a retired/renamed model 400s. A safety block (`finishReason`/`promptFeedback.blockReason` in `GEMINI_SAFETY_FINISH_REASONS`) is NOT retried across candidates — every Gemini model would refuse the same prompt
- Supports: text-to-image with reference images, up to 14 (`maxReferences`); with any picture attached the prompt uses the edit wording (`intent: 'edit'`). Default model `gemini-nano-banana-2.1` (1K $0.0336, 2K $0.0504, 4K $0.113). `gemini-2.5-flash-image` shuts down 2027-03-15 and is not a default.
- Returns: inline base64 image data, `usageMetadata` for PAYG settlement

### xAI Grok Imagine

- Endpoint: POST `https://api.x.ai/v1/images/generations` (no admin base URL configured — falls back to `XAI_DEFAULT_BASE_URL`)
- Body: `{ model, prompt, n: 1, response_format: 'b64_json' }` — since 2026-12-24 the adapter also sends the 1K resolution and `quality: 'low'` when asked (xAI takes `quality` only on `grok-imagine-image-2.0`); the longest side is capped at 1024 because no 2K Grok row is priced; `style` is never sent
- **Edit** (2026-12-24): `POST https://api.x.ai/v1/images/edits` with `{ model: 'grok-imagine-image', prompt, image: { type: 'image_url', url: <data URI> } }`, one picture, no mask; metered on the `grok-imagine-image-2.0` row ($0.04)
- Response: `{ data: [{ b64_json, mime_type: "image/jpeg" }], usage: { cost_in_usd_ticks } }` — verified live against `grok-imagine-image`, `grok-imagine-image-2.0`, `grok-imagine-image-quality` on 2026-09-23
- `usage.cost_in_usd_ticks` is a price, not a token count (1 tick = $1e-10; 200,000,000 = $0.02). It is carried as `providerCostTicks` and logged on the settlement line (`imageSettlement … heldMicroUsd=<our charge> providerCostTicks=<xAI>`) for reconciliation only — never billed from
- Metered per image (routing seed v8, 2026-09-25): reserve `imageUnits: 1` against `GROK:grok-imagine-image` ($0.02) or `GROK:grok-imagine-image-2.0` ($0.04, reconciled 2026-12-24 with the docs.grok.com models and pricing pages; the old $0.08 figure is gone); finalize on images returned. `grok-imagine-image-quality` meters on its own $0.05 row; a Grok image id with no row is refused (`IMAGE_MODEL_UNAVAILABLE`) before any hold, never charged on a cheaper row. Before v8 there was no row: routing's provider fallback priced Grok images at `grok-4`'s token rate and the zero-token finalize settled them at $0. No row at all → auth refuses `PAYG_MODEL_UNPRICED` (402 on the row), never a $0 image. Deploy routing before image-service

### Stable Diffusion (Local)

- Endpoint: POST `http://comfyui:8188/api/prompt` or SD WebUI API
- Configured via `STABLE_DIFFUSION_URL` and `COMFYUI_BASE_URL`
- Supports: txt2img, img2img
- Free, no internet required, lower quality than cloud providers

## API Endpoints

All paths are under `/api/v1`. Verified against the controllers 2026-09-25.

| Method | Path                                             | Auth                                                | Ownership                                                 | Description                                         |
| ------ | ------------------------------------------------ | --------------------------------------------------- | --------------------------------------------------------- | --------------------------------------------------- |
| GET    | `/images`                                        | Bearer                                              | scoped to caller                                          | List the caller's generations                       |
| GET    | `/images/:id`                                    | Bearer                                              | `getWithLatestForUser` → 404 if not owner                 | Row + `supersededById` + `latest` (chain head)      |
| POST   | `/images/:id/retry`                              | Bearer                                              | `retryGenerationForUser` → 404 if not owner               | Re-queue the same row (a CANCELLED row → successor) |
| POST   | `/images/:id/cancel`                             | Bearer                                              | `cancelGenerationForUser` → 404 if not owner              | Cancel; 200 `{generationId, status}`, idempotent    |
| POST   | `/images/:id/retry-alternate`                    | Bearer                                              | `retryWithAlternateModelForUser` → 404                    | Clone onto another provider/model                   |
| GET    | `/images/:id/events` (SSE)                       | Bearer header (`connectSse`)                        | `ImageGenerationOwnerGuard` → 404 before the stream opens | Live status events                                  |
| POST   | `/internal/images/generate`                      | `Authorization: Service <INTER_SERVICE_AUTH_TOKEN>` | caller is trusted (chat-service)                          | Enqueue a generation                                |
| GET    | `/internal/images/:generationId`                 | Service token                                       | —                                                         | Read any generation                                 |
| GET    | `/internal/images/:generationId/stored-file`     | Service token                                       | `userId` in the query → 404                               | `{ fileId }` of the stored picture, or null         |
| POST   | `/internal/images/:generationId/retry`           | Service token                                       | —                                                         | Retry                                               |
| POST   | `/internal/images/:generationId/retry-alternate` | Service token                                       | —                                                         | Alternate-model retry                               |
| GET    | `/internal/images/:generationId/events` (SSE)    | Service token                                       | —                                                         | Live status events                                  |
| POST   | `/internal/content-check`                        | Service token                                       | `userId` in the body (log only)                           | Content check only; nothing made or charged         |

### Ownership and auth invariants (2026-09-25)

- **Every user-facing `:id` route answers a stranger with the SAME 404 as a missing id** (`IMAGE_NOT_FOUND`, `HttpStatus.NOT_FOUND`). Before this, `retry` and `retry-alternate` called the trusting `retryGeneration` / `retryWithAlternateModel` directly, so any signed-in user could re-run — and bill — anyone's job; and `IMAGE_NOT_FOUND` was a 400, not a 404.
- **The user SSE stream is authenticated and owner-checked by a guard, not in the handler.** Once an `@Sse` handler runs, Nest has already sent 200 and can only emit an error frame. `ImageGenerationOwnerGuard` refuses first. The frontend opens it with `connectSse` (fetch + Bearer header), never a native `EventSource`, which cannot send headers. Mirrors file-generation-service's `FileGenerationOwnerGuard`.
- **`/internal/images/*` is `@UseGuards(ServiceTokenGuard)`.** The per-route `@Public()` only skips the user-JWT guard. chat-service's `callImageService` sends `buildInterServiceAuthHeader()`; a caller without it gets `401 Service token required`.
- The trusting methods (`retryGeneration`, `retryWithAlternateModel`, `getById`) exist for the service-token lane only. A new user-facing route must use a `…ForUser` method.

## Supersession chain (batch 10a, 2026-09-25)

An AUTO fallback attempt and a user's retry-alternate each continue a job on a
**new row**. Before 10a the original row stayed FAILED with nothing pointing
onward, so a fallback that succeeded was invisible (live and after refresh)
and a retry-alternate's result vanished on refresh.

- **One writer:** `ImageGenerationRepository.createSuccessor(predecessorId, data)`
  creates the successor, sets `predecessor.supersededById`, and copies the
  REFERENCE asset — in one transaction.
- **AUTO fallback:** `processJob` takes an `ImageSuccessorSpawner`; on failure the
  row is stored FAILED, `spawnFallback` creates and links the next attempt
  (credit latch, chain-terminal codes, `IMAGE_AUTO_FALLBACK_MAX_ATTEMPTS` = 2),
  and only THEN is the FAILED SSE event published — carrying
  `supersededById`. A live listener switches before it closes.
- **Retry-alternate:** `cloneAsAlternate` → `createSuccessor`, then
  `publishSuperseded` emits `{generationId: old, supersededById: new}` on the
  old row's stream.
- **Only a chain head can be retried.** `retry` / `retry-alternate` on a row
  with `supersededById` answer `409 IMAGE_GENERATION_SUPERSEDED` and run
  nothing — a second branch would be billed and pointed at by nothing.
- **Read:** `GET /images/:id` → `getWithLatestForUser` returns the row plus
  `latest` (id, status, provider, model, errorCode, errorMessage,
  supersededById, assets). The walk follows at most
  `IMAGE_SUPERSESSION_MAX_HOPS` (8) links and is owner-checked on every hop; a
  link to a missing or foreign row ends the walk at the last owned row and is
  reported as `null` (no foreign id leaks). A walk cut by the hop bound keeps
  its link so a reader can continue from `latest`.
- **Frontend:** `useImageGenerationListener` follows `supersededById` from SSE
  and `latest` from GET, at most `IMAGE_GENERATION_MAX_FOLLOW_HOPS` (8) times;
  FAILED is terminal only when not superseded. Retries target the row the card
  shows.
- **PAYG unchanged:** the link never calls a provider — one hold per attempt,
  per row, each with a fresh `requestId`.

## Reference Image Support

A reference image comes from chat-service as base64 **plus**
`referenceFileId` (the file-service upload it came from):

1. The first attempt uses the in-memory bytes; AUTO fallback attempts reuse
   them too.
2. `enqueueGeneration` stores the reference as an `ImageGenerationAsset` with
   `role = REFERENCE` and `storageKey = fileId` — the id only, never the bytes.
   `createSuccessor` copies it to every successor.
3. A later retry / retry-alternate has no bytes in memory, so `processJob` reads
   the REFERENCE asset and `ImageExecutionManager.loadStoredReference`
   fetches `GET /api/v1/internal/files/:id/content?userId=` with the
   service token (file-service owner-checks). Missing, refused, empty or over
   `IMAGE_REFERENCE_MAX_BASE64_LENGTH` → `IMAGE_REFERENCE_UNAVAILABLE`
   (chain-terminal). It never silently generates without the reference.
4. A caller that sends bare base64 with no `referenceFileId` gets it used on
   that send only; nothing is stored.
5. Used by Gemini (native, up to 14 pictures), OpenAI (edits endpoint, one picture, optional mask), xAI Grok (edits endpoint, one picture) and Stable Diffusion (img2img); ComfyUI ignores it and is refused.
6. More than one picture (2026-12-24): the generate body takes `additionalReferences` (`{base64, mimeType?, fileId?}`, at most 5). They are stored as extra `REFERENCE` assets and read back in order on a retry. The count is checked before any hold against the smaller of the provider's limit and the admin setting `media.image.referenceMax` (default 4); over it answers `IMAGE_TOO_MANY_REFERENCES` (chain-terminal), and the AUTO fallback skips providers whose limit is lower than the count.
7. Size and quality: the manager clamps the longest side to `media.image.maxSide` (default 2048), then fits it to the provider (OpenAI snaps to three shapes, Grok is capped at 1024). chat-service's `generate_image` tool passes `size` and `quality` (`standard` or `low`) to every provider.

## Cancellation (`POST /images/:id/cancel`, 2026-09-25)

Pack §72: never fake a provider cancel, persist the true local state, release
the PAYG hold.

**Contract.** Owner only (`cancelGenerationForUser` → the same `IMAGE_NOT_FOUND`
404 for a stranger or a missing id). Always **200** (`@HttpCode(OK)`), body
`{ generationId: string, status: ImageGenerationStatus }` = the row's status
AFTER the call. Idempotent: already CANCELLED → 200 `CANCELLED`;
COMPLETED / FAILED / TIMED_OUT → 200 with that status unchanged (no 409).

| Status at cancel                           | What happens                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| QUEUED / STARTING                          | `cancelIfActive` (one conditional `updateMany`, `status IN IMAGE_ACTIVE_STATUSES`) → CANCELLED. No provider call, no hold exists. The job's next guarded transition (STARTING/GENERATING) matches nothing, so `execute` is never called. `providerCancel=not_started`.                                                                                                                                                                                               |
| GENERATING / FINALIZING                    | Same conditional write. Upstream stop only when it cannot hit another user's job: ComfyUI gets a TARGETED `POST /interrupt { prompt_id }` when this process holds this generation's prompt id → `providerCancel=requested`. Otherwise (ComfyUI id unknown, any SD WebUI run, any cloud provider) no upstream call → `providerCancel=unsupported`; the run finishes upstream and its result is discarded. No local fetch is aborted (adapters take no `AbortSignal`). |
| COMPLETED / FAILED / TIMED_OUT / CANCELLED | NOOP, status returned unchanged.                                                                                                                                                                                                                                                                                                                                                                                                                                     |

**Why the execution path cannot clobber CANCELLED.** `ImageGenerationRepository.updateStatus`
is a conditional `updateMany … where status <> CANCELLED` and returns `null`
when nothing matched. Every write in the job — STARTING, GENERATING,
FINALIZING, COMPLETED, FAILED — goes through it, and a `null` makes the job
stop (`discardCancelled`): no asset, no settle, no FAILED, no AUTO successor,
no `image.generated` / `image.failed`. The DB row is the shared store, so a
cancel taken on any replica is seen (no Redis needed).

**Discarding a result that already came back** (rule 37 item 17):

1. `ExecuteImageInput.isCancelled` (reads the row's status) is checked before
   the provider call and again the moment it returns — a cancelled result is
   dropped **before** file-service stores it, and the hold is released
   (`releaseCancelled`, wire reason `CANCELLED`, log `reason=USER_CANCELLED`).
2. If the cancel lands during the store: the FINALIZING write fails → hold
   released, no asset row.
3. If it lands after the asset row: the guarded COMPLETED write fails → the
   asset row is deleted, hold released.
4. COMPLETED is written **before** `settle`, so a cancel either wins (released)
   or loses (row COMPLETED, hold finalized, cancel answers `COMPLETED`). There
   is no charged CANCELLED row.
5. A provider error after the cancel (an interrupted local run ends this way)
   releases the hold as `PROVIDER_ERROR` in `callMeteredCloudProvider` and the
   guarded FAILED write leaves the row CANCELLED.

**Retry from CANCELLED** runs as a **successor row** (same provider/model,
`createSuccessor`), never by re-queuing the cancelled row — its abandoned call
may still be running, and CANCELLED is what keeps that result out. The
cancelled row is then superseded, so a second retry of it is 409
`IMAGE_GENERATION_SUPERSEDED`. Retry-alternate already creates a successor.

**Events.** CANCELLED is published on the per-generation SSE stream (by the
cancelling request, and again by the execution path when it discards) and
recorded as an `image_generation_events` row
(`payloadJson: { fromStatus, providerCancel }`). **No `image.failed` is
published for a user cancel**: a cancel is not a failure, and no service
consumes `image.failed` or `image.generated` today (verified by grep
2026-09-25), so a terminal bus event would have no reader. Add an
`image.cancelled` pattern when a consumer needs one.

**Log lines.** `imageCancel generationId=… fromStatus=… outcome=CANCELLED|NOOP|DISCARDED holdReleased=true|false providerCancel=not_started|unsupported|requested|n/a`
— one per route call (`holdReleased=false` there: the route never holds money)
and one when the job discards (`holdReleased` = whether a paid hold was
given back). No prompt, no balance.

**Orphan cleanup (2026-09-26).** When the image was stored in file-service and
the cancel then wins (FINALIZING refused, or COMPLETED refused after the asset
row), `ImageExecutionManager.discardStoredImage` deletes the file through
file-service's owner-checked `DELETE /api/v1/internal/files/:id?userId=`
(service token; 404 counts as deleted), bounded by
`IMAGE_ORPHAN_DELETE_TIMEOUT_MS` (10 s), then the hold is released. Best-effort:
a failure logs `imageOrphanCleanup generationId=… fileId=… outcome=FAILED` and is
swallowed; success logs `outcome=DELETED`.

**Known gaps.** (a) A failed orphan delete (file-service down) still leaves the
file — logged, not retried. (b) Upstream compute is not always stopped: SD WebUI is never
interrupted (its `/sdapi/v1/interrupt` has no job target and image-service can
not prove this generation is the one running — SD calls are not serialized
and there is no job id to check), and ComfyUI is interrupted only by
`prompt_id` from the replica running the job (the id lives in that process's
`comfyPromptIds` map, set by `onPromptAccepted` and cleared when the call
settles). Both fall back to discard-only. (c) SSE is
an in-process `Subject`: a listener attached to a different replica than the
one that cancelled sees CANCELLED only via `GET /images/:id` (or when the job's
own replica discards). (d) The frontend cancel button is not wired to this
route yet (frontend is owned elsewhere).

## Retry with Model Picker

When generation fails with one provider, the service can:

1. Try an alternate model from the same provider
2. Fall back to a different provider entirely
3. As a last resort, try local Stable Diffusion

## Runtime progress (batch 10a)

Local runtimes report progress through the existing per-generation SSE stream
(`ImageGenerationEventsService`) — no second progress system.

- **ComfyUI:** `callComfyUIProvider` forwards every adapter envelope
  (`onEvent`, previously `() => {}`) to `ExecuteImageInput.onProgress`.
- **SD WebUI:** `observeSdProgress` starts `StableDiffusionWebuiProgressAdapter`
  only when someone listens, polls at `CLAW_IMAGE_PROGRESS_POLL_INTERVAL_MS`
  (Zod floor 300 ms) with `preview: false`, stops in `finally` when txt2img
  settles (`SD_TIMEOUT_MS`), gives up after
  `SD_PROGRESS_MAX_CONSECUTIVE_ERRORS`, and drops any envelope that lands after
  the call settled.
- The service publishes `{status: 'GENERATING', runtimeProgress}` built by
  `toImageProgressSnapshot`: stage, `currentStep` / `totalSteps` /
  `elapsedMs` when reported, and `progressPercent` **only** at `EXACT` /
  `RUNTIME_REPORTED` confidence. No preview frame, no runtime URL. Not
  persisted to `image_generation_events`.
- The chat card shows the translated stage (`chat.imageStage.*`, 13 locales)
  plus "Step x of y" in an `aria-live="polite"` region.
- Cloud providers (OpenAI, Gemini, xAI) report no progress; their cards show
  status only.

## Plan gate (ADR-122, 2026-09-25)

Image generation and image edit (a reference image) are a paid plan feature.
`ImagePlanGateManager` (`managers/image-plan-gate.manager.ts`) reads the
user's entitlements through the shared `ENTITLEMENTS_ADAPTER` and runs first in
every entry:

| Entry                                         | Checked on         |
| --------------------------------------------- | ------------------ |
| `POST /internal/images/generate` (chat)       | `dto.userId`       |
| `POST /images/:id/retry` + internal twin      | the job's `userId` |
| `POST /images/:id/retry-alternate` + internal | the job's `userId` |

A plan without `allowImageGeneration` → `403 PLAN_FEATURE_DISABLED` with no
row, no event, no PAYG hold and no provider call. auth-service unreachable →
`503 ENTITLEMENTS_UNAVAILABLE` (fails closed); `PLAN_TRIAL_EXPIRED` passes
through with its own status. ADMIN bypasses via `hasPlanFeature`. The
auto-fallback chain is a continuation of an entry that already passed the feature check; each model in it is checked.

**The model is checked too (2026-12-31).** Before, `retry-alternate` ran any `provider`/`model` in its body and `retry`
checked the feature only.
`ImagePlanGateManager` applies the check chat uses (`@claw/shared-entitlements`): hidden models, allow-lists and cost
classes, with the class read from routing-service (`ModelCostClassClient`, `ROUTING_SERVICE_URL`). A plan row that refuses the
model under any of its names (`GEMINI`, `IMAGE_GEMINI`) wins over a name without a row.

| Choice                                | Method              | Bought credit | Not allowed                                            |
| ------------------------------------- | ------------------- | ------------- | ------------------------------------------------------ |
| A model named in `retry-alternate`    | `assertCanUseModel` | honoured      | `403 MODEL_NOT_ALLOWED_FOR_PLAN`, no row, no hold      |
| `retry-alternate` with no model named | `firstAllowedModel` | not honoured  | the next allowed model of the chain, else the same 403 |
| An AUTO fallback                      | `firstAllowedModel` | not honoured  | the next allowed model, else the chain ends            |

An unknown class is refused on a cost-class plan, and an unreadable plan refuses. Administrators pass. A picture made on
the operator's own hardware (`IMAGE_LOCAL*`) has no price row and counts as FREE.
`POST /images/:id/retry` runs the job's own model again, checked with `assertCanUseModel`: a model the plan lost since is
refused with the same 403 and nothing is queued.
chat-service checks the same gate first and turns a refusal into a translated
in-chat notice; this check is the authority.

**Filmed video needs a paid plan (2026-12-25).** A single clip and its retry go through `assertCanFilm`: the media
feature, on a plan that is not Free
(an account with no plan at all does not film either). Bought credit does not change it, and neither does the charging switch. The plan's
media gate cannot say "drawn video only" (Free has it on for pictures), so the rule is the plan itself,
`isFilmedVideoBlocked`, which the video project reads too. Refused before a row, a hold or a vendor call with
`403 PLAN_FEATURE_DISABLED`; an administrator passes.

## Content safety gate (rule 78 item 10, 2026-12-24)

One shared gate (`modules/content-safety`) refuses sexual content of real people and anything sexual, abusive or exploitative involving
minors, before any credit hold or vendor call, on every picture and video path: picture create/edit and every attempt (retry, alternate,
fallback), single clip, image-to-video and its retry, and the multi-scene project (the port `CONTENT_SAFETY_PORT`, called once for the
storyboard and again when a scene prompt changes). The judge is the media-judge Gemini decision client with two yes/no questions over the
words and every reference picture, so it works in all 13 app languages. A verdict is cached for an hour by a hash of the input (a retry pays
nothing). No answer: a video is refused with 503 `CONTENT_CHECK_UNAVAILABLE` and no charge; a picture continues on the vendor filters with a
warning and a metric. The judge's cost is platform-paid and metered (`claw_image_content_safety_*`); logs carry the category and ids only.
Registry settings (group "Media: switches"): the check has no off switch; `media.safety.timeoutSeconds`,
`media.safety.model`, `media.safety.refuseAtPercent`. Codes: 422 `CONTENT_NOT_ALLOWED`, 503 `CONTENT_CHECK_UNAVAILABLE`.

## Failure taxonomy (`ImageFailureCode`)

Every generation failure is classified into one of these codes before it is
stored on the row and streamed over SSE — never the provider's raw message,
which can carry a prompt, a URL or a key fragment. `describeImageFailure`
(`src/modules/image-generation/utilities/image-failure.utility.ts`) does the
classification; `toImageProviderException`
(`src/modules/image-generation/adapter.utilities/provider-error.utility.ts`)
turns a thrown provider error into one, from the HTTP status and the message
text (Gemini answers a bad key with `400`, not `401`, so status alone
under-classifies auth failures).

| Code                             | Meaning                                                                                                                                           | Retryable via AUTO fallback?                                                                                                                                                        |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PROVIDER_FAILURE`               | Unclassified — the pre-existing generic code                                                                                                      | Yes                                                                                                                                                                                 |
| `IMAGE_PROVIDER_AUTH_FAILED`     | 401/403, or "API key not valid"                                                                                                                   | Yes (different provider may have a valid key)                                                                                                                                       |
| `IMAGE_PROVIDER_QUOTA_EXCEEDED`  | 402/429                                                                                                                                           | Yes                                                                                                                                                                                 |
| `IMAGE_PROVIDER_REJECTED`        | Other 4xx the provider gave a reason for                                                                                                          | Yes                                                                                                                                                                                 |
| `IMAGE_MODEL_UNAVAILABLE`        | 404, or "does not exist" / "not found" in the message (e.g. a retired OpenAI DALL-E id, or a Gemini `imagen-*` id that 404s on `generateContent`) | Yes                                                                                                                                                                                 |
| `IMAGE_CONTENT_REJECTED`         | Safety/content-policy refusal                                                                                                                     | Yes, but expect the same refusal from any provider                                                                                                                                  |
| `IMAGE_NO_IMAGE_RETURNED`        | 200 with no image in the payload                                                                                                                  | Yes                                                                                                                                                                                 |
| `IMAGE_PROVIDER_UNAVAILABLE`     | 5xx or a transport error (`ECONNREFUSED`, `ETIMEDOUT`, …)                                                                                         | Yes                                                                                                                                                                                 |
| `IMAGE_CONNECTOR_NOT_CONFIGURED` | No connector row for the chat provider this capability borrows from                                                                               | Yes (a different capability may have its connector configured)                                                                                                                      |
| `IMAGE_STORAGE_FAILED`           | The provider produced the image but `POST /internal/files/store-image` on file-service failed                                                     | **No** — `isChainTerminalFailureCode` stops `spawnFallback`; storage is shared by every provider, so paying another provider for an image just to lose it the same way wastes money |
| `IMAGE_REFERENCE_UNAVAILABLE`    | A retry's stored reference could not be read back from file-service (deleted, not the owner's, service down, empty, too large)                    | **No** — every provider would be sent the same missing reference                                                                                                                    |
| `IMAGE_EDIT_UNAVAILABLE`         | A reference-image job reached a provider that cannot use a reference (ComfyUI)                                                                    | Yes — a reference job's chain only walks edit-capable providers                                                                                                                     |
| `IMAGE_TOO_MANY_REFERENCES`      | More reference pictures than the provider takes or than the admin setting `media.image.referenceMax` allows (checked before any hold)             | **No** (chain-terminal); the AUTO fallback only skips providers with a lower limit                                                                                                  |
| `IMAGE_GENERATION_DISABLED`      | 503: the admin switch `media.enabled` or `media.image.enabled` is off (checked first on every path, before any hold)                              | **No** (chain-terminal)                                                                                                                                                             |
| `CONTENT_NOT_ALLOWED`            | 422: the content check refused the request (rule 78 item 10); stored on the row when an attempt is refused                                        | **No** (chain-terminal)                                                                                                                                                             |
| `IMAGE_MASK_NOT_SUPPORTED`       | 422: a mask for a provider without mask support                                                                                                   | **No** (chain-terminal)                                                                                                                                                             |
| `IMAGE_MASK_INVALID`             | 422: mask not a PNG (magic bytes), no alpha, over 4 MB, or not the upright source's size                                                          | **No** (chain-terminal)                                                                                                                                                             |
| `IMAGE_GENERATION_INTERRUPTED`   | Stale-job recovery: the process running the job died; row is `TIMED_OUT`, hold released                                                           | No successor is spawned; the user retries                                                                                                                                           |

## Events

| Event           | Direction | Consumers                                   |
| --------------- | --------- | ------------------------------------------- |
| image.generated | Publish   | none today (no subscriber found 2026-09-25) |
| image.failed    | Publish   | none today (no subscriber found 2026-09-25) |

A user cancel publishes neither (see Cancellation).
The stale-job recovery publishes `image.failed` (code `IMAGE_GENERATION_INTERRUPTED`).

`image.failed` is `ImageFailedPayload` (`@claw/shared-types`): ids, provider,
model, prompt, error code/message, `timestamp`, and — only when an AUTO
fallback successor exists — `supersededById` (optional, additive).

## Media metrics (2026-09-26)

`GET /api/v1/metrics` (internal): generation attempts and duration by image
provider and outcome (completed / failed / cancelled / superseded). List:
`docs/08-runtime-devops/metrics-and-dashboards.md`.

## Image edits, masks and the original prompt (pack §10/§79/§81, 2026-09-26)

Canonical home: the "Image edits, masks and the original prompt (pack §10/§79/§81, 2026-09-26)" section of [`apps/claw-image-service/CLAUDE.md`](../../apps/claw-image-service/CLAUDE.md).

## Video generation (ADR-137)

The image service also generates video. See [ADR-137](../13-adr/adr-137-video-generation.md)
for the design and `apps/claw-image-service/CLAUDE.md` for the invariants. Tables:
`video_generations`, `video_generation_assets` (migration `20260930140000_add_video_generations`).

### Filmed video through Omni 1.2, Grok and OpenRouter (2026-12-24)

One clip per call: length, shape and height are the vendor's own limits narrowed by the `media.video.*` settings, a request outside them is
answered in words (never cut), clips travel as streams (vendor to a private file, file to file-service, scanned there) and
`VideoShotService` is the call the multi-shot project runner makes (start or resume, poll, store, settle). OpenRouter video is off until
`media.openrouterVideo.enabled`. Details: `apps/claw-image-service/CLAUDE.md` and `.clawai-lab/research/provider-tools/VIDEO-SEAM.md`.

## Veo behaviour (2026-10)

`VEO_MODEL_FALLBACK_CHAIN` (`common/constants/video.constants.ts`): a model-specific refusal
(`VIDEO_PROVIDER_REJECTED`, `VIDEO_MODEL_UNAVAILABLE`) tries the next Veo model once each;
`VIDEO_PROVIDER_CREDITS_DEPLETED` never does. The stored message ends with "Provider said: ..."
(redacted, 200 chars). Image-to-video sends `image: { bytesBase64Encoded, mimeType }`. Live
2026-10-03: fast, lite and standard 3.1 all completed text- and image-to-video. See
[runbook-video-generation-failure.md](../11-runbooks/runbook-video-generation-failure.md).

## Audio generation: speech and music (2026-10-31, rebuilt 2026-12-24)

`src/modules/audio-generation/` is the audio twin of video. Tables `audio_generations` and
`audio_generation_assets` (migrations `20261031100000_add_audio_generations` and
`20261224170000_add_audio_answered_by_and_options`). Unlike video, the providers answer in ONE
synchronous call, so the "async job, poll" is our own: the caller enqueues, the row runs in the
background, the caller polls.

| Provider           | Kind   | Endpoint                                                                                                               | Metered as                 |
| ------------------ | ------ | ---------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| `AUDIO_AUTO`       | SPEECH | Walks the admin-ordered voice list below; music runs as `AUDIO_GEMINI`                                                 | per attempt                |
| `AUDIO_XAI`        | SPEECH | `POST {base}/tts` (connector `GROK`; voices `eve`, `ara`, `rex`; language, speed)                                      | `ttsCharacters` sent       |
| `AUDIO_OPENROUTER` | SPEECH | `POST /audio/speech` (connector `OPENROUTER`; `vendor/model` ids such as `elevenlabs/eleven-v4-turbo`)                 | `ttsCharacters` sent       |
| `AUDIO_GEMINI`     | SPEECH | `models/{id}:generateContent`, AUDIO modality (`gemini-3.8-flash-tts`, `gemini-3.8-flash-lite-tts`); 3.8 returns a WAV | `usageMetadata` tokens     |
| `AUDIO_GEMINI`     | MUSIC  | `POST {base}/interactions` (`lyria-4` first, `lyria-3.5` backup)                                                       | one song = `imageUnits: 1` |
| `AUDIO_OPENAI`     | SPEECH | `POST {base}/audio/speech` (`tts-1`, `tts-1-hd`, `gpt-4o-mini-tts`). Closes 2027-01-06; never a default                | `ttsCharacters` sent       |

**Voice list.** `AUDIO_AUTO` tries the four registry settings `media.speech.voice1Model` to
`voice4Model` in order (seeded: `grok-tts` for Arabic ar-EG, `elevenlabs/eleven-v4-turbo`,
`gemini-3.8-flash-tts`, `gemini-3.8-flash-lite-tts`). Every try has its own PAYG hold; a failed one is
released before the next, so only the voice that answers is charged. The walk stops on a cancel, a
credit refusal, refused text, a storage failure or an oversize clip. The picked voice is kept for the
vendor that knows it. The row records `answered_provider`, `answered_model`, `answered_voice`.

**OpenRouter voices.** OpenRouter refuses a speech call with no voice, so every model offered there has
a voice list and a default (ElevenLabs `sarah`, Qwen `longanhuan_v3.1`, Grok `eve`): the user's pick is
sent when the model has it, else the default. The vendor's own error text is logged short and redacted.

**Read aloud.** `GET /internal/audio/speech-chain` (service token) serves this same list as `[{provider (connector), modelAlias, timeoutMs, maxTokens}]`; chat-service "Read aloud" uses it as its default voice list and does the vendor calls itself (settle-after-store, parallel segments).

**Music.** `media.music.firstModel` (`lyria-4`), then `media.music.backupModel` (`lyria-3.5`) only
on an outage, quota, timeout, missing model or missing price; a refused brief or a model the user
named never moves. The backup has its own hold and settlement.

**Options.** `language`, `speed`, `style` (words for tone) and `instrumental` (music) go from the
request to the adapter and are stored on the row, so a retry repeats them. Through OpenRouter,
`style` goes as `instructions` only to Qwen 3.1 plus/flash (the others do not list it), and `speed` is
kept inside each model's published range; `elevenlabs/eleven-v4*` lists none and is sent none.

**Settings** (registry group `media`, rule 76): `media.speech.chunkLetters`, `maxLetters`,
`styleMaxLetters`, `timeoutSeconds`; `media.music.maxLetters`, `styleMaxLetters`, `timeoutSeconds`;
the voice and music model slots; `media.enabled`, `media.speech.enabled`, `media.music.enabled`.
A failed read serves the seeded default.

Internal contract (service token): `POST /internal/audio/generate`
`{userId, workspaceId?, threadId?, messageId?, kind, provider, model?, prompt, voice?, format?, language?, speed?, style?, instrumental?}`
returns `{id, status}`; `GET /internal/audio/:id` returns
`{id, status, assetUrl?, mimeType?, durationSec?, errorCode?, errorMessage?, provider, model, voice?, kind}`
(provider, model and voice are those that answered, once known).
Status is `QUEUED | RUNNING | COMPLETED | FAILED | TIMED_OUT | CANCELLED`. Public JWT routes:
`GET /audio/:id` (with `latest`), `POST /audio/:id/retry`, `POST /audio/:id/cancel`.
No `audio.generated` event: video publishes none either.

Money: `PaygSurface.TTS`. Hold before the call, settle only after the asset row is written, release
on every other exit (a failed row write releases too). The plan gate is `ImagePlanGateManager`.
Prices are in the routing cost seed (v22 adds `grok-tts`, which is OUR key, xAI publishes no model
id, `lyria-4`, the OpenRouter speech models); `audio-payg.constants.ts` is a reference table. A
model with no seeded row is refused with `PAYG_MODEL_UNPRICED` (fails closed). image-service sends
units only: the 20% margin is added in auth, never here. Music carries it, speech does not (owner
decision 2026-12-24). Google shuts the 2.5 and 3.1 preview TTS models down on 2026-12-18; their rows
stay for old receipts. File-service stores only `audio/mpeg` and `audio/wav`.

Not verified: `api.x.ai` serving `/tts` (docs show `api.grok.com`), the OpenRouter id
`elevenlabs/eleven-v4-turbo`, xAI voices beyond eve, ara and rex, the Gemini 3.8 maximum input.

### Internal cancel and assistant-message link (2026-11-01)

chat-service Stop and card linking use service-token routes (owner named by `userId`, a stranger gets
the missing-id 404, idempotent, safe on finished rows):

- `POST /internal/images/:id/cancel`, `POST /internal/videos/:id/cancel`,
  `POST /internal/audio/:id/cancel`, body `{userId}`, answer `{id, status, cancelled}`.
  `cancelled` is true only when THIS call moved an active row to CANCELLED. The PAYG hold is released
  by the execution path when the in-flight provider call returns and finds the row CANCELLED.
- `POST /internal/{videos,audio}/:id/assistant-message`, body `{userId, assistantMessageId}` (images
  already had it), answer `{linked}`. Audio stores it in `audio_generations.assistant_message_id`.

### The stored file of a generated picture, video or sound (2026-12-22)

`GET /internal/{images,videos}/:generationId/stored-file?userId=` and `GET /internal/audio/:id/stored-file?userId=`
answer `{ fileId }`, so chat-service can work on "make that video an mp3". The owner is checked (a stranger gets the
missing-id 404), a row replaced by a fallback or a retry is followed to the one that delivered, and `fileId` is null
until that row is COMPLETED. Methods: `getStoredFileForUser` in the three generation services.

## Base URLs are trimmed in one pass (2026-11-29)

`src/common/utilities/trailing-slash.utility.ts` (`trimTrailingSlashes`) takes the slashes off the end of a configured base URL
by walking back from the end. The pattern it replaced (`/\/+$/`) retried a slash run from every start and cost the square of the
run (200,000 slashes: 12 to 14 s, measured 2026-11-29). Same result, linear. Use it for every new base-URL trim; each service
keeps its own copy (services do not share code outside the `@claw/shared-*` packages).

## Provider image links: which hosts may be downloaded (2026-11-30)

`providerImageDownloadHosts` (also used for Grok video downloads) now uses the shared table
(`packages/shared-utilities/src/network-address/`). Before this it refused three names and some dotted IPv4 ranges, so
IPv6 literals, `100.64.0.0/10` and internal names such as `claw-auth-service` passed. It reads text only, so it is the
early refusal.

**The download itself is pinned ([ADR-245](../13-adr/adr-245-pinned-outbound-requests.md), 2026-12-01).** dall-e image
links, Grok clips and Veo clips all go through `downloadProviderMedia`
(`image-generation/utilities/provider-media-download.utility.ts`): the name is resolved once, every address is checked,
the connection is made to a checked one, no redirect is followed, and a body over 256 MB is stopped. dall-e and Grok
links are public only. A Veo link may be private only when it is on the host of the connector's own base URL (an
administrator's private proxy); a link to any other host of the deployment is refused by address. A failed download
keeps the `response.status` shape the failure classifiers read, and a timeout reads as `ECONNABORTED`.

**Calls to a connector's own base are pinned too (2026-12-11, ADR-245 amendment).** `httpGet` and `httpPost` in
`common/utilities/http-client.utility.ts` (image generate and edit, video start and poll, speech, music) check the URL
text and then spread `pinnedAxiosConfig`: a host no `*_URL` variable names is resolved once and the socket goes to a
checked address. Private is allowed (an administrator's own proxy), cloud metadata never, no redirect, no environment
proxy. axios error shapes are unchanged. Never use these two for a link taken from a provider's answer. Tests replace
`connectorResolution` (`common/constants/outbound.constants.ts`);
`common/utilities/__tests__/http-client-pinned.utility.spec.ts` runs real sockets.

## Account deletion (2026-12-12)

The one `user.deleted` subscriber hard-deletes the user's image, video and audio generation rows and video projects with their shots (assets and events cascade).
The bytes live in file-service and go with its own purge. Nothing is kept here. Rules, caps and retry behaviour:
[`apps/claw-image-service/CLAUDE.md`](../../apps/claw-image-service/CLAUDE.md), section "Account deletion" ([ADR-293](../13-adr/adr-293-deleting-an-account-wipes-every-service-and-keeps-only-the-money-trail.md)).

### Check-only route (2026-12-25)

`POST /api/v1/internal/content-check` (service token, never routed by nginx): `{ userId, surface: 'picture' | 'video_project',
texts, pictures? }` answers `{ allowed: true }`, `422 CONTENT_NOT_ALLOWED` or `503 CONTENT_CHECK_UNAVAILABLE`. chat-service
asks it before a paid step (the vision read of a picture edit, the storyboard of a video), so a refused request costs the user
nothing. Same `ContentSafetyService`, rules, codes, cache and start-time budget as the media routes; a silent judge stops a
video and lets a picture continue, as those routes do. The judge's cost is the platform's. The media route still checks the
final prompt or storyboard; an unchanged text and pictures are a cache hit there (same process), a rewritten one is judged again.

## Video projects (2026-12-24)

**Who may buy a filmed video (2026-12-25).** An administrator always. A paid plan when the price is not more than what its wallet
can spend now (`GET /internal/credit/wallet/:userId`, plan credit plus bought credit), with `payg.credit.enabled` on or off; the
entitlements' `hasPaygCredit` is false for everyone while metering is off and refused every paid plan. Short of credit is
`NO_CREDIT` with `priceMicroUsd`, at create and again at Start. Free never films, also with bought credit. A wallet that cannot
be read is `MONEY_UNAVAILABLE`. A drawn video whose generated pictures cost more than the wallet holds is made without them, at create
and at Retry; it is refused only when the rest is still too dear.

`modules/video-project` and `modules/video-quote`: a storyboard becomes one finished video (shots, voice, music, captions, join, check).
Behind `media.video.projectsEnabled` (OFF). Routes, state machine, money (nothing charged at Start; each step holds and settles its own
money; the +20% margin only in auth-service), the ladder, Stop, restart, plan check and the shared content gate are written in
[`apps/claw-image-service/CLAUDE.md`](../../apps/claw-image-service/CLAUDE.md#video-projects-2026-12-24) and the route contract in
`.clawai-lab/research/provider-tools/VIDEO-API.md`. Not built: reference pictures in a project. The quality check judges a first-try clip only when
`media.check.enabled` is on, otherwise it only proves the file exists. The free monthly video is silent. The account-deletion purge also removes
`VideoProject` rows and their kept clips.

**An asked voice the video does not have is said so (2026-12-25).** The plan stores `spec.voiceNotice`, the view returns it as
`notice`, the card shows `videoProject.notices.<notice>` (13 languages) and leaves the voice step out. `voiceNotInFreeVideo`: a voice was
asked on the Free video. `voiceNotMade`: a voice was asked and there is nothing to speak (no line in the storyboard, from any
chat-service release, or no voice maker). No voice row, hold or charge. A speech call that fails still shows the voice step as `failed`.
`GET internal/video-projects/director-limits` takes an optional `userId` and answers `voiceIncluded`.

`GET internal/video-projects/by-key?userId=&idempotencyKey=` (service token) answers `{ projectId? }`: chat asks it when a
create call got no answer. A create naming `startBy` that lands after it waits for Start at any price.

**Start limits.** `VideoProjectRepository.confirmStart` counts the videos at once per user and the free videos of the
month again under one database lock per user, so Starts that arrive together cannot pass them.

**Preflight (2026-12-25).** `POST internal/video-projects/preflight` (service token) takes `userId`, `look`, `shape`, `height?`,
`seconds`, `longestSeconds`, `voice`, `music` and saves nothing. `refusal`: the create refusals that need no story, priced on the
clips alone (a drawn video: nothing). Otherwise `ownWriter`: whether clips of `longestSeconds` plus voice and music are covered,
which is when chat lets the user's own (paid) model write the storyboard. Pictures are left out of both: unaffordable ones are dropped.

**Waiting for Start (2026-12-25).** Create takes `confirmFirst: true`: the project stays a draft whatever its price, free videos
included, until the user presses Start. Chat sends it for Compare lanes, where one message can plan several videos.

**Release order.** convert-worker, file-service, image-service and the frontend (all with `shared-convert`) first, then chat-service: an
old image-service refuses a storyboard that carries `icon`, a new one accepts the old storyboard.

## Unconfirmed settles are kept in the database (2026-12-24)

- **Settles survive a restart (2026-12-24).** The service passes a database `PaygFinalizeStore` (`src/infrastructure/payg/payg-finalize.store.ts`, table `payg_pending_finalizes`, migration `..._payg_pending_finalizes`) to `EntitlementsModule.forRootAsync`: a settle auth-service has not confirmed is saved, reloaded at boot (`PaygMeter.onApplicationBootstrap`) and sent again, then deleted. Several replicas may replay one row; auth books a hold once. The `<service>.paygFinalizeRetry*` settings set the waits.
- **A settle never waits for a restart (2026-12-24).** `PaygMeter.onApplicationBootstrap` also starts a periodic sweep of `payg_pending_finalizes`: every `<service>.paygFinalizeReplayIntervalMs` (default 60 s) it sends up to `<service>.paygFinalizeReplayBatchSize` (default 50) settles, oldest first, that no process of this service is retrying (the ones past `paygFinalizeRetryMaxPending`, or left by another replica). A sweep never overlaps itself and stops at shutdown. A booked or refused settle leaves the table; a refused one is not sent again. Replicas that sweep the same row both send it and auth books it once.
- **A Stop never makes a vendor shot free (2026-12-24).** A cancel after the vendor made the output finalizes the hold on the measured units (`settleCancelledAfterVendor` for pictures; speech and music settle the same way; the audio that a cancel beat to the database is settled, not released). A Stop before the vendor call, a vendor failure with no output and a file we failed to store are released.

## Ended trial on bought credit (2026-12-25)

Picture, filmed clip and audio generation ask for entitlements with `creditPays`, so bought credit that is left carries
an ended trial. The bare trial check (video projects) stays strict.
A local image server (`IMAGE_LOCAL`, `IMAGE_LOCAL_COMFYUI`) takes no credit hold, so `ImageExecutionManager` asks
the bare trial check before calling one: an ended trial is refused there with `PLAN_TRIAL_EXPIRED`, bought credit or
not, as chat refuses a local model. If auth-service does not answer, the local call does not start.
