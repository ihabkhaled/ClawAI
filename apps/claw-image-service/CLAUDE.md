# Claw Image Service - Development Rules

## Service Overview

Image generation microservice for the Claw platform. Orchestrates image generation across cloud providers (OpenAI `gpt-image-1`, Gemini, xAI Grok) and local Stable Diffusion. Runs on port 4012 with its own PostgreSQL database (claw_images).

## Ownership and auth invariants (2026-09-25 — read before adding a route)

1. **Every user-facing `:id` route checks ownership in the service and answers a
   stranger with the SAME 404 as a missing id** (`IMAGE_NOT_FOUND`,
   `HttpStatus.NOT_FOUND` — no existence leak). Use `getByIdForUser`,
   `retryGenerationForUser`, `retryWithAlternateModelForUser`. The trusting
   `getById` / `retryGeneration` / `retryWithAlternateModel` are for the
   service-token lane only. `POST /images/:id/retry(-alternate)` once called the
   trusting ones, so any user could re-run and bill anyone's job.
2. **`GET /images/:id/events` (SSE) is authenticated and guarded by
   `ImageGenerationOwnerGuard`** (`modules/image-generation/guards/`). Owner
   checks for SSE go in a guard, never the handler: by the time an `@Sse`
   handler runs, Nest has sent 200. Never mark it `@Public()` again. The
   frontend opens it with `connectSse` (Bearer header), not `new EventSource`.
3. **`/internal/images/*` is `@UseGuards(ServiceTokenGuard)`**
   (`src/app/guards/service-token.guard.ts`, constant-time compare against
   `INTER_SERVICE_AUTH_TOKEN`). `@Public()` on those routes only skips the
   user-JWT guard. Callers (chat-service `callImageService`) must send
   `Authorization: buildInterServiceAuthHeader()`.
4. **OpenAI image model is `gpt-image-1`, not `dall-e-3`** (retired). Keep
   `IMAGE_MODEL_OPENAI` here, routing-service's `IMAGE_MODEL_OPENAI`, and the
   frontend `IMAGE_MODEL_OPTIONS` / `IMAGE_CAPABILITIES` in step.

5. **An OpenAI image is metered per IMAGE, not per token** (rule 37 item 17).
   `reserveImageHold` sends `imageUnits: IMAGE_PAYG_IMAGES_PER_REQUEST` (1 — the
   adapter hard-codes `n: 1`); settlement sends the images actually
   returned (`countReturnedImages`, via `imageSettlement`). OpenAI's `/images/generations` reports no
   usage, so a zero-token finalize settled every OpenAI image at $0 until
   2026-09-25. Gemini still settles on its `usageMetadata` tokens (its rows have
   no per-image rate). One hold per paid call; a provider throw releases it.
   **The hold settles only after the image is persisted (2026-09-25).**
   `execute` returns the hold OPEN as `result.settlement` (units measured from
   the provider response). `ImageGenerationService` writes the asset row, then
   calls `ImageExecutionManager.settle`. A failed `storeImage` (inside
   `execute`) or a failed asset row (`persistAsset`) calls
   `releaseUnpersisted` instead (wire reason `CANCELLED`; auth's release DTO
   has no STORE_FAILED) and the row fails as `IMAGE_STORAGE_FAILED`, which is
   chain-terminal, so AUTO spawns no paid fallback. The user never pays for an
   image that was not saved; the platform absorbs the provider cost. Log:
   `imageSettlement reservationId=<id> outcome=FINALIZED|RELEASED reason=STORE_FAILED`.
   Local providers carry no settlement; both calls are no-ops.
   gpt-image-1 is metered on a SIZED price row (see "Size-aware gpt-image
   pricing" below). dall-e-3 is metered by QUALITY since routing seed v9
   (see "dall-e-3 quality pricing" below) — HD is no longer charged the
   standard price.

6. **Image generation and edit are a paid plan feature** (ADR-122).
   `ImagePlanGateManager.assertCanGenerate(userId)` runs FIRST in
   `enqueueGeneration`, `retryGeneration` and `retryWithAlternateModel` (the
   `…ForUser` variants call these) — before a row, a PAYG hold or a provider
   call. Plan without `allowImageGeneration` → `403 PLAN_FEATURE_DISABLED`
   (chat-service's code/message). Fails CLOSED: auth-service unreachable →
   `503 ENTITLEMENTS_UNAVAILABLE`; `PLAN_TRIAL_EXPIRED` passes through. ADMIN
   bypasses. A new generation entry point must call it too.

7. **A job that moves to a new row links to it** (batch 10a). AUTO fallback and
   retry-alternate create the successor ONLY through
   `ImageGenerationRepository.createSuccessor` (one transaction: new row +
   `predecessor.supersededById` + REFERENCE asset copy). The AUTO chain spawns
   the successor BEFORE publishing FAILED, so that event carries
   `supersededById`. Only a chain head may be retried (409,
   `IMAGE_GENERATION_SUPERSEDED`). `GET /images/:id` returns `latest`, walking at
   most `IMAGE_SUPERSESSION_MAX_HOPS` links, owner-checked every hop; a foreign
   or missing link ends the walk and reads as `null`. Supersession never takes
   a PAYG hold — one hold per attempt, as before.

8. **A reference image is stored as a file-service id, never bytes** (batch
   10a). chat-service sends `referenceFileId` with the base64; it becomes an
   `ImageGenerationAsset` with `role = REFERENCE`. Retries read it back through
   `ImageExecutionManager.loadStoredReference` (owner-checked by file-service);
   an unreadable reference fails `IMAGE_REFERENCE_UNAVAILABLE` rather than
   silently generating without it. Response reads include OUTPUT assets only
   (`IMAGE_OUTPUT_ASSETS_INCLUDE`). **Bare base64 with no `referenceFileId`**
   (2026-09-29) is first stored as the OWNER's file through file-service
   `POST /internal/files/store-image` (`ImageExecutionManager.storeReferenceImage`),
   typed by magic bytes (`sniffReferenceImageMime`: PNG/JPEG/GIF/WEBP; the
   declared mime is ignored) and capped at 25 MB decoded; then referenced like
   an upload. Not an image, too large, or refused by file-service → used for
   this send only, not kept (logged), never a failed send.

9. **`assistantMessageId` is linked after dispatch** (2026-09-29). chat stores
   the assistant message from the generate answer, then calls
   `POST /internal/images/:generationId/assistant-message` `{ userId,
assistantMessageId }`. `linkAssistantMessage` walks the chain (≤
   `IMAGE_SUPERSESSION_MAX_HOPS`), owner-checked per row, and
   `setAssistantMessageIfUnset` writes only an unset column (first link wins).
   Foreign/missing → `{ linked: 0 }`, never an error naming the row.

Details: [`docs/04-backend/service-guide-image.md`](../../docs/04-backend/service-guide-image.md#ownership-and-auth-invariants-2026-09-25) · [`rules/16`](../../rules/16-authentication-and-authorization.md) items 6–7.

## Stale-job recovery (2026-09-29)

A job runs fire-and-forget in the process that accepted it, so a restart used to
leave rows GENERATING forever with the PAYG hold open.
`ImageStaleJobRecoveryManager` sweeps at boot (grace 5 s — safe ONLY because
image-service is one replica) and every 60 s (threshold = slowest provider
deadline + 5 min), batch 100, single-flight, timer cleared on destroy. Each row
goes through ONE conditional write (`timeOutIfStale`: still active AND still
untouched) → `TIMED_OUT` / `IMAGE_GENERATION_INTERRUPTED`; only the winner
releases the hold (`releaseAbandoned`, reason TIMEOUT, never finalize) and emits
the event row + SSE + `image.failed`. The hold id is stored on the row by
`onHoldReserved` → `recordPaygReservation`; `paygReservationId` is omitted from
every read by `PRISMA_GLOBAL_OMIT` (rows go to the browser as-is). A new
execution path that reserves a hold must keep passing `onHoldReserved`.
Constants: `constants/image-stale-recovery.constants.ts`. Details:
[`service-guide-image.md`](../../docs/04-backend/service-guide-image.md#stale-job-recovery-2026-09-29).

## Cancellation (`POST /images/:id/cancel`, 2026-09-25)

Owner only (`cancelGenerationForUser`, same 404 as a missing id), always 200
`{ generationId, status }` = status after the call; idempotent (terminal rows
are a NOOP returning their status, never 409).

1. **CANCELLED is absorbing.** `repository.updateStatus` is a conditional
   `updateMany … status <> CANCELLED` returning `null` on no match. Every job
   write (STARTING, GENERATING, FINALIZING, COMPLETED, FAILED) goes through it;
   `null` → `discardCancelled` (no asset, no settle, no FAILED, no AUTO
   successor, no bus event). The cancel itself is `cancelIfActive`
   (`status IN IMAGE_ACTIVE_STATUSES`). DB row = shared store → replica-safe.
2. **Money:** `ExecuteImageInput.isCancelled` is checked before the provider
   call and right after it — a cancelled result is dropped BEFORE file-service
   stores it and the hold goes back via `releaseCancelled` (reason `CANCELLED`,
   log `reason=USER_CANCELLED`). COMPLETED is written BEFORE `settle`, so a
   late cancel either wins (released, asset row deleted) or loses (COMPLETED,
   finalized, cancel returns COMPLETED). Never finalize a cancelled attempt.
3. **Upstream: never stop another user's job.** `requestProviderCancel`
   sends ONLY a targeted ComfyUI `POST /interrupt { prompt_id }`, and only
   when this process holds this generation's prompt id (in-process
   `comfyPromptIds`, set on `onPromptAccepted`, cleared when the call
   settles) → `providerCancel=requested`. Unknown id (other replica, not yet
   accepted, already settled) → no call. SD WebUI `/sdapi/v1/interrupt` has no
   job target and nothing proves ours is the running job (SD calls are not
   serialized, no job id) → **never called**. Cloud has no cancel. Every
   no-call case logs `providerCancel=unsupported` and discards only.
4. **Retry of a CANCELLED row creates a successor** (same provider/model);
   the cancelled row is never re-queued, because its abandoned call may still
   return.
5. **No `image.failed` on cancel** — no service consumes image.failed /
   image.generated today; CANCELLED goes to SSE + `image_generation_events`.
6. Log: `imageCancel generationId=… fromStatus=… outcome=CANCELLED|NOOP|DISCARDED holdReleased=… providerCancel=…`.

Orphan cleanup: when the image was already stored and the cancel then wins
(FINALIZING or COMPLETED write refused), `discardStoredImage` deletes it via
file-service `DELETE /api/v1/internal/files/:id?userId=` (service token, owner
checked, 404 = deleted), bounded by `IMAGE_ORPHAN_DELETE_TIMEOUT_MS`,
best-effort (logs `imageOrphanCleanup … outcome=DELETED|FAILED`, never throws),
then the hold is released.

**One replica in production (verified 2026-09-26).** `docker/docker-compose.prod.services.yml`
gives `image-service` a fixed `container_name: claw-image-service` and no
`deploy.replicas`, so Docker cannot scale it (only chat-service scales, via
`CHAT_SERVICE_REPLICAS`). The cancel SSE event and the in-process ComfyUI
prompt-id map are therefore always on the replica that wrote them; the
"other replica" cases above only matter if image-service is ever scaled — then
drop `container_name`, move `comfyPromptIds` to Redis and fan the SSE event out
over Redis pub/sub first.

Gaps: a FAILED orphan delete is logged, not retried; SD
WebUI and cross-replica ComfyUI runs keep computing upstream (discard only);
frontend button not wired. Details:
[`service-guide-image.md`](../../docs/04-backend/service-guide-image.md#cancellation-post-imagesidcancel-2026-09-25).

## Tech Stack

- **Runtime**: NestJS 10 with TypeScript (strict mode enabled)
- **Database**: PostgreSQL with Prisma ORM (claw_images database, port 5448)
- **Cache**: Redis (ioredis)
- **Messaging**: RabbitMQ (amqplib)
- **Validation**: Zod (NOT class-validator, NOT class-transformer)
- **Auth**: JWT (jsonwebtoken) for token verification
- **Logging**: nestjs-pino / pino structured logging

## Baseline rules

Baseline rules for every backend service (commands, absolute rules, declarations, library wrapping, Docker rebuild, workflow phases, checklists, output format): [docs/04-backend/backend-service-baseline.md](../../docs/04-backend/backend-service-baseline.md). This file adds only what is specific to `claw-image-service`.

## Architecture

```
Controller -> Service -> Repository
                      -> ImageExecutionManager -> Adapters (OpenAI, Gemini, SD)
```

## Owned Tables

- ImageGeneration

## Commands

```bash
npm run dev          # Start with hot reload
npm run build        # Production build
npm run typecheck    # TypeScript type check
npm run validate     # typecheck + lint:strict + format:check
npm run test         # Run unit tests
npm run migrate:dev  # Create and run migration
npm run prisma:generate  # Regenerate Prisma client
```

## Runtime-progress adapters (PR3 + PR4 — shipped 2026-05-31)

> **Wiring status (batch 10a, 2026-09-25).** Until 10a neither adapter reached
> a user: ComfyUI's `onEvent` was `() => {}` and the SD WebUI adapter had no
> caller. Now `ExecuteImageInput.onProgress` carries both into the existing
> per-generation SSE stream: ComfyUI forwards every envelope, and
> `ImageExecutionManager.observeSdProgress` polls SD WebUI (bounded: stops when
> txt2img settles, `CLAW_IMAGE_PROGRESS_POLL_INTERVAL_MS`, error cap, late
> envelopes dropped). `ImageGenerationService.publishProgress` sends
> `runtimeProgress` = `toImageProgressSnapshot(event)` — stage + reported
> steps/elapsed, percent only at `EXACT` / `RUNTIME_REPORTED`. The chat card
> shows it via `ImageLoadingState` (`chat.imageStage.*`, `aria-live="polite"`).
> `ImageGenerationProgressPanel` / `ComfyUINodeTimeline` below are still NOT
> rendered by the chat image card. Cancel IS wired to a route since
> 2026-09-25 (`POST /images/:id/cancel`, see "Cancellation" above); the
> frontend panels' Cancel buttons are not.

This service hosts the two image-runtime adapters that emit
`ClawRuntimeProgressEvent` envelopes for in-flight image generation jobs.
Both adapters publish over the existing in-process SSE channel; durable
RabbitMQ publishing of the declared `runtime.progress.*` patterns is on
the future-work backlog and is NOT live in this service yet.

### Stable Diffusion WebUI adapter (PR3)

Location:
`src/modules/runtime-progress/adapters/stable-diffusion-webui-progress.adapter.ts`.

- **Wire format**: synchronous `POST /sdapi/v1/txt2img` for the actual job;
  background polling of `GET /sdapi/v1/progress` (optionally with
  `skip_current_image=true` when previews are disabled).
- **Cancel endpoint**: `POST /sdapi/v1/interrupt` exists on
  `adapter.cancel()` but is **never called** by the user-cancel route: it has
  no job target, so on a shared runtime it could stop another user's job
  (see "Cancellation").
- **Emitted events**: `STEP_PROGRESS` (per poll, with `currentStep` /
  `totalSteps` / `progressPercent` / `eta` derived from the
  `/sdapi/v1/progress` response), `ARTIFACT_SAVED` on completion, and the
  standard `LIFECYCLE` / `METRICS` siblings.
- **Env vars** (defined in `src/app/config/app.config.ts`):
  - `CLAW_IMAGE_PROGRESS_POLL_INTERVAL_MS` — default `1000`, minimum `300`
    (Zod-enforced floor; lower values would thrash the runtime).
  - `CLAW_IMAGE_PROGRESS_PREVIEW_ENABLED` — default `false`. When `true`,
    the adapter drops `skip_current_image=true` and the `current_image`
    base64 frame flows through. Caller is responsible for the 64 KB cap
    per `docs/03-architecture/runtime-progress.md` §10.1.
- **Constants**: `SD_PROGRESS_POLL_DEFAULT_INTERVAL_MS`,
  `SD_PROGRESS_POLL_MIN_INTERVAL_MS`, `SD_PROGRESS_HTTP_TIMEOUT_MS`,
  `SD_INTERRUPT_HTTP_TIMEOUT_MS`, `SD_PROGRESS_MAX_CONSECUTIVE_ERRORS` in
  `src/modules/runtime-progress/constants/sd-webui-progress.constants.ts`.

### ComfyUI adapter (PR4)

Location: `src/modules/runtime-progress/adapters/comfyui-progress.adapter.ts`.

- **Wire format**: `POST /prompt` (workflow submission), then consume
  `/ws?clientId=…` WebSocket frames (`status`, `executing`, `progress`,
  `executed`, `execution_cached`, `execution_error`); finalize with
  `GET /history/:promptId` to resolve the output artifact node.
- **Cancel endpoint**: `adapter.cancel(baseUrl, promptId)` = TARGETED
  `POST /interrupt { prompt_id }` (the only form; used by the user-cancel
  route). Older note, superseded: `DELETE /queue` (documented mechanism — wiring is
  in place; live confirmation deferred to a follow-up probe).
- **Emitted events**: `EXECUTING_NODE` / `NODE_PROGRESS` / `NODE_COMPLETED`
  (with `nodeId` + `nodeName` resolved via
  `workflows/comfyui-workflow-node.mapper.ts`), `ARTIFACT_SAVED`,
  standard `LIFECYCLE` / `METRICS` siblings, and `ERROR` with
  classified `errorType` on workflow validation failures.
- **Workflow templates**: `workflows/sd15-minimal.workflow.ts` is the
  baseline SD-1.5 graph. New templates land in the same directory and are
  loaded by id; the node mapper is shared.
- **Env var** (defined in `src/app/config/app.config.ts`):
  - `COMFYUI_BASE_URL` — default `http://comfyui:8188`. The WebSocket URL
    is derived from this base (`ws://` / `wss://` schema swap).
- **Constants**: `COMFYUI_HTTP_TIMEOUT_MS`, `COMFYUI_WS_PING_INTERVAL_MS`,
  the WS event-type tag set, and node-mapper defaults in
  `src/modules/runtime-progress/constants/comfyui.constants.ts`.

### Cancel-endpoint pattern (both adapters)

Both adapters expose an `adapter.cancel(session)` method. The chat-service
caller invokes it when the user hits Cancel on
`ImageGenerationProgressPanel` (SD WebUI) or `ComfyUINodeTimeline` (ComfyUI),
or when the parent `AbortController` aborts. The cancel call fires the
runtime-specific HTTP request above; the adapter then emits a `CANCELLED`
lifecycle event and closes the session.

### Frontend surfaces wired to these adapters

- `apps/claw-frontend/src/components/chat/runtime-progress/ImageGenerationProgressPanel.tsx`
  (SD WebUI step bar + ETA + Cancel button)
- `apps/claw-frontend/src/components/chat/runtime-progress/ComfyUiNodeTimeline.tsx`
  (per-node card with mapper-resolved names + elapsed time)

Full architecture: [`docs/03-architecture/runtime-progress.md`](../../docs/03-architecture/runtime-progress.md).

## Inter-service auth for file-service internal endpoints

`claw-file-service`'s `/api/v1/internal/files/*` routes (`store-image`, `:id/content`, `:id/chunks`, `download/:id`, `upload-internal`, `download-internal`, `metadata-internal`) are guarded by `ServiceTokenGuard`. Every call from this service to those routes — currently `storeImage()` in `image-execution.manager.ts` — MUST send `Authorization: Service <token>` where `<token>` is the value of `INTER_SERVICE_AUTH_TOKEN` (the single shared secret in root `.env` — do NOT introduce a per-service variant).

Use the wrapper:

```ts
import { buildInterServiceAuthHeader, httpPost } from '@common/utilities';

await httpPost(`${config.FILE_SERVICE_URL}/api/v1/internal/files/store-image`, body, {
  timeout: 30_000,
  headers: { Authorization: buildInterServiceAuthHeader() },
});
```

The wrapper lives at `src/common/utilities/inter-service-auth.utility.ts` and reads `AppConfig.get().INTER_SERVICE_AUTH_TOKEN`. Mirrors the pattern in `apps/claw-workspace-service/src/common/utilities/file-service-client.utility.ts#buildAuthHeader`. Forgetting the header will manifest as `401 Service token required` from file-service; image generation will succeed at the provider but fail to persist, leaving the user with an error and no asset.

## PAYG credit metering (C4 — U3/U4)

Every OpenAI, Gemini and xAI Grok image generation is metered. Local Stable Diffusion and
ComfyUI are not — they run on hardware the operator already owns.

| Where                                  | What                                                                                                                                                                   |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app.module.ts`                        | `EntitlementsModule.forRoot({ authServiceUrl: AppConfig.get().AUTH_SERVICE_URL })` — `@Global()`, provides `PaygMeter` by CLASS token                                  |
| `managers/image-execution.manager.ts`  | `callMeteredCloudProvider` — the single chokepoint. `reserve` → provider → OPEN hold (`release` on throw); `settle` / `releaseUnpersisted` after the store             |
| `constants/image-payg.constants.ts`    | the reservation ceiling, the prompt-token figure, and the credit failure codes                                                                                         |
| `utilities/image-failure.utility.ts`   | tells a wallet refusal apart from a provider error so the stored row can say which                                                                                     |
| `services/image-generation.service.ts` | mints a per-attempt `requestId`, stores the credit reason, latches the fallback chain to local-only after a refusal; settles only after the asset row (`persistAsset`) |

**Five things that will bite you here.**

1. **`hold.maxOutputTokens` is never sent to an image API.** Neither
   `POST /images/generations` nor `:generateContent` takes a max-output-token
   argument, so the affordability clamp (D6) can only size the hold on this
   surface — it cannot physically bound the response the way it does for text.
2. **`requestId` is per ATTEMPT, not per generation row.** `reserve` is
   idempotent on `(userId, requestId)`; reusing the row id would make
   `POST /images/:id/retry` settle a second real provider call against the first
   attempt's hold. `processJob` mints `${generationId}:${randomUUID()}`.
3. **Meter with the CONNECTOR provider name, not the internal tag.**
   `mapToConnectorProvider` turns `IMAGE_GEMINI` into `GEMINI`. Sending
   `IMAGE_GEMINI` would classify as an unknown provider in auth-service.
4. **A credit refusal has to land in the row.** The job is fire-and-forget
   (`void this.processJobWithFallback(…)`), so there is no HTTP response left to
   carry a 402. `handleProcessJobFailure` stores the `BillingErrorCode` and a
   credit-specific message, and publishes both over SSE.
5. **The auto-fallback chain latches to local after a refusal (E3 + D4).** Each
   attempt is a separate paid call, so the chain must never bill N attempts
   against a wallet that could afford one. On a credit failure `paidBlocked`
   latches and `findNextFallback` returns only `IMAGE_LOCAL_PROVIDERS` entries —
   PAYG is blocked, local keeps working.

**Pricing gap closed (2026-09-25).** `calculateCostMicroUsd` now sums
`imageUnits x imagePerUnitMicroUsd` and auth accepts a per-unit-only row, so
OpenAI and Grok images bill per image and Gemini off its `usageMetadata`.

## Cloud providers and the connector-borrowing pattern (2026-09-23)

`IMAGE_OPENAI`, `IMAGE_GEMINI`, `IMAGE_GROK` are capabilities that borrow the
OPENAI/GEMINI/GROK chat connector's credentials at call time
(`IMAGE_PROVIDER_CONNECTORS` in `src/common/constants/image.constants.ts` →
`ImageExecutionManager.fetchConnectorConfig`). There is no separate image
connector row. Adding a fourth cloud provider means: an adapter under
`adapters/`, an entry in `IMAGE_PROVIDER_CONNECTORS`, a branch in
`dispatchCloudProvider`, and — separately, in chat-service — a pattern in
`IMAGE_OUTPUT_MODEL_PATTERNS_BY_CONNECTOR` so the connector's image-output
models get redirected here instead of hitting `/chat/completions`.

Every provider error is classified into an `ImageFailureCode` before it is
stored or streamed — see the failure-taxonomy table in
`docs/04-backend/service-guide-image.md`. Never throw a bare `Error` or
re-throw a provider's raw message from an adapter: use
`toImageProviderException(error, providerLabel)` for a caught provider error,
or `imageFailure(code, detail?)` for a failure this service decides on its own
(no image in the payload, storage failed). The stored/streamed sentence always
comes from `imageFailureMessage(code)`, never from the provider.

**Gemini specifics learned fixing "picking any image model always fails"
(2026-09-23):**

- The API key MUST be a header (`x-goog-api-key`), never `?key=` in the URL —
  the shared HTTP client logs request URLs.
- A catalog model id carries `models/` (`models/gemini-3-pro-image`); strip it
  with `normalizeGeminiModelId` before building the `:generateContent` path.
- `imagen-*` catalog entries 404 on `:generateContent` — Imagen is shut down in
  the Gemini API (Google's own docs: "Use Nano Banana for image generation").
  The candidate-fallback loop silently upgrades these to a working
  `gemini-*-image` model; it is not a bug if a user picks an Imagen model and
  gets a Nano Banana image.
- A safety block (`finishReason: 'IMAGE_SAFETY'`/`'SAFETY'`/… or
  `promptFeedback.blockReason`) must NOT fall through to the next candidate —
  every Gemini model refuses the same prompt, so retrying wastes 2 more calls
  and 2 more provider round trips before finally reporting the same refusal.

## gpt-image quality is pinned to the priced tier (2026-09-25)

`gpt-image*` is billed per image at the HIGH-quality 1024x1024 list price
(routing seed v4). `resolveOpenAiImageQuality` therefore always sends
`quality: 'high'` for that family — left to OpenAI's `auto`, or to a caller's
`low`, the call and the charge would disagree. dall-e keeps the caller's
quality (its seeded price is standard).

## Size-aware gpt-image pricing (2026-09-25)

**Decision:** one immutable `ModelCostVersion` row per priced size, keyed
`gpt-image-1@<width>x<height>` (routing model-cost seed **v7**:
`@1024x1024` $0.167, `@1024x1536` and `@1536x1024` $0.25, HIGH quality). No
price lives in this service (rule 37 item 13): `meteredImageModelKey`
(`utilities/image-price-key.utility.ts`) only picks WHICH row, and
`reserveImageHold` sends that key as the reservation's `model`. auth-service
prices the finalize from the same reservation, so reserve and finalize use the
same row. The OpenAI call itself still names `gpt-image-1`.

- A size not in `OPENAI_GPT_IMAGE_PRICED_SIZES` is metered on
  `OPENAI_GPT_IMAGE_WORST_CASE_SIZE` (1536x1024, the dearest row) — never an
  under-charge.
- Only models in `OPENAI_SIZE_PRICED_IMAGE_MODELS` (`gpt-image-1`) are sized;
  dall-e and Gemini keep their own rows.
- Rejected: a per-size multiplier constant in this service (a price in code)
  and a size column on `ModelCostVersion` (schema + migration + auth DTO change
  for one model).
- Deploy order: routing (seed v7 fills the three rows) BEFORE image-service, or
  every gpt-image-1 hold is `PAYG_MODEL_UNPRICED`.
- Tests: `image-price-key.utility.spec.ts`,
  `image-execution.manager.payg.spec.ts` (each size → its key; finalize settles
  the reserve's own hold).

## dall-e-3 quality pricing (2026-09-26)

**Decision:** dall-e-3 is metered on the row for the quality it is sent at
(routing model-cost seed **v9**): `hd` → `dall-e-3@hd` ($0.080), `standard` →
`dall-e-3` ($0.040, seed v4). An unrecognised quality → `dall-e-3@hd` (never
under-charge). Absent/empty quality → the base (standard) row, because
`generateWithOpenAI` omits `quality` when it is falsy and OpenAI's dall-e-3
default is `standard`. Values are the `DallE3Quality` enum; the model id is
`OPENAI_QUALITY_PRICED_IMAGE_MODEL`. gpt-image-1 is unaffected (quality pinned
`high`, priced by size).

- Deploy order: routing (seed v9) BEFORE image-service.
- Tests: `image-price-key.utility.spec.ts`,
  `image-execution.manager.payg.spec.ts` (hd / standard / unknown / absent).

## Grok per-image pricing (2026-09-25)

**Decision (owner):** xAI Grok Imagine is billed per image from routing
model-cost seed **v8**: `GROK:grok-imagine-image` $0.02 (1K and 2K),
`GROK:grok-imagine-image-2.0` $0.08 — its top tier (medium/2K), because
`generateWithXai` sends no quality or resolution. Source:
docs.x.ai/developers/models and docs.x.ai/developers/models/grok-imagine-image,
as of 2026-08-07.

- **Why it settled $0 before:** no row existed, routing's provider fallback
  priced the model at `grok-4`'s TOKEN rate, and xAI reports no tokens, so the
  `imageUnits: 1` finalize met a null per-image rate = $0.
- `meteredImageModelKey(provider, model, w, h)`: for `IMAGE_GROK`, a model in
  `GROK_PER_IMAGE_PRICED_MODELS` meters on its own row; any other Grok image
  model on `GROK_IMAGE_WORST_CASE_MODEL` (`grok-imagine-image-2.0`) — never the
  token fallback. The provider call still names the picked model.
- No row at all → auth refuses `PAYG_MODEL_UNPRICED` → 402 stored on the row.
- `usage.cost_in_usd_ticks` (1 tick = $1e-10) rides as `providerCostTicks` into
  the settlement log: `imageSettlement … heldMicroUsd=<ours> providerCostTicks=<xAI>`.
  Reconciliation only; never billed from.
- Deploy order: routing (seed v8) BEFORE image-service.
- Tests: `image-price-key.utility.spec.ts`,
  `image-execution.manager.grok-payg.spec.ts` (reserve imageUnits 1 on the
  grok row → 20,000 µUSD consumption; unknown model → 2.0 row; unpriced → 402),
  `provider-adapters.http.spec.ts` (ticks passthrough).

## Family fallback metering (2026-10-31)

A newer id of a known family must never be refused as unpriced nor settle below
its real price. `meteredImageModelKey` / `meteredVideoModelKey` pick the row; the
prices stay in routing's seed rows (rule 37 item 13).

- Gemini image id without a row (`gemini-3.1-flash-image`, `-flash-lite-image`,
  `gemini-3-pro-image`) → `gemini-3-pro-image-preview` ($120/M output, dearest).
- gpt-image family id other than `gpt-image-1` (`gpt-image-1.5`, `-2`, `-mini`,
  `chatgpt-image-latest`) → `gpt-image-1@1536x1024` ($0.25/image, dearest).
- `gemini-omni-*` → `gemini-omni-1.1-flash` (about $0.10/s, seed v16); Veo id without a row →
  `veo-3.1-generate-preview` ($0.40/s); `grok-imagine-video*`
  without a row → `grok-imagine-video-1.5` ($0.08/s). Anything else is refused.
- Not runnable here: `imagen-*` (Imagen is shut down; the adapter 404s).
- Tests: `image-price-key.utility.spec.ts`, `video-utilities.spec.ts`.

## `image.failed` carries `supersededById` (2026-09-25)

The RabbitMQ `image.failed` event is typed `ImageFailedPayload`
(`@claw/shared-types`) and now carries `supersededById` when an AUTO fallback
successor already exists (it is created before the failure is published), plus
`timestamp`. Optional and additive; no service consumes the event today.

## Media metrics (pack §67, 2026-09-26)

`ImageMediaMetricsService` (global `MetricsModule`, `GET /api/v1/metrics`, public,
internal only). `ImageGenerationService.processJob` records one sample per ATTEMPT:
`claw_image_generations_total{provider,outcome}` and
`claw_image_generation_duration_seconds{provider,outcome}`, outcome
`ImageGenerationMetricOutcome` — COMPLETED, FAILED, CANCELLED (before the provider,
or the result discarded after a cancel), SUPERSEDED (an AUTO attempt that failed and
spawned a successor). Provider label = the image provider list; anything else is
`other`. The service's metrics param is `@Optional()` so hand-built specs keep their shape.

## Image edits, masks and the original prompt (pack §10/§79/§81, 2026-09-26)

**Intent.** An attached image + "remove the background" / "make it blue" /
"add a hat" is an EDIT; "what is this?" stays vision Q&A; "draw a cat" with no
image is GENERATE. The decision is `classifyImageIntent(message,
hasAttachedImage)` in `@claw/shared-utilities` (image-intent/, deterministic, no
LLM), used by routing (AUTO, explicit modes, manual pick) and chat-service's
safety net. An EDIT runs through the ordinary generation path with the
attachment as the REFERENCE asset.

**Capability table, not provider ifs.** `IMAGE_EDIT_CAPABILITIES`
(`@claw/shared-utilities`, image-output-model/):

| Provider              | Uses reference             | Mask | Edit model                          |
| --------------------- | -------------------------- | ---- | ----------------------------------- |
| `IMAGE_GEMINI`        | yes (inline, live)         | no   | picked / gemini-2.5-flash-image     |
| `IMAGE_OPENAI`        | yes (`POST /images/edits`) | yes  | gpt-image* (dall-e-3 → gpt-image-1) |
| `IMAGE_LOCAL` (SD)    | yes (img2img)              | no   | sdxl-turbo                          |
| `IMAGE_GROK`, ComfyUI | no                         | no   | —                                   |

- `ImageExecutionManager.callProvider` runs `assertImageEditSupported` FIRST
  (before any hold): a reference on a non-editing provider →
  `IMAGE_EDIT_UNAVAILABLE` ("No image-editing model is available…"); a mask on a
  provider without masks → 422 `IMAGE_MASK_NOT_SUPPORTED`.
- The AUTO fallback chain of a reference job walks only edit-capable providers
  (masked: mask-capable only). ComfyUI/Grok would silently draw an unrelated
  picture.
- **OpenAI edits** (`adapters/openai-image-edit.adapter.ts`, form built in
  `adapter.utilities/openai-image-edit-form.utility.ts`): multipart `image[]` +
  prompt, `n=1`, size, `quality` pinned `high` (same as generations), optional
  `mask` PNG. Native `FormData`/`Blob` through the shared SSRF-guarded
  `httpPost`; no new package. **Metered exactly like a generation**: one image
  on the sized `gpt-image-1@<w>x<h>` row (`imageExecutionModel` moves a dall-e-3
  edit to gpt-image-1 before the reserve). OpenAI also bills edit INPUT image
  tokens; the routing seed has no input-image rate, so that cost is not passed
  on (documented gap). **Live verification deferred**: the dev OpenAI key has
  no credit (owner). Unit and contract tests only.
- **Masks** (drawn in the chat composer): `maskFileId` on
  `POST /internal/images/generate`. Checked BEFORE the row exists
  (`prepareMask`): needs `referenceFileId`; provider must support masks (422
  `IMAGE_MASK_NOT_SUPPORTED`); mask and source are both read through
  file-service's owner-checked content route (a stranger's file →
  `IMAGE_REFERENCE_UNAVAILABLE`); `assertValidImageMask` checks PNG by magic
  bytes, an alpha colour type, at most `IMAGE_MASK_MAX_BYTES` (4 MB) and the
  SAME pixel size as the source (PNG/JPEG headers), else 422
  `IMAGE_MASK_INVALID`. Stored as an `ImageGenerationAsset` with role `MASK`;
  `createSuccessor` copies REFERENCE and MASK together.
- **EXIF orientation (2026-12-11).** A phone photo is stored sideways with a tag;
  the browser draws the mask on the turned picture. `toUprightImage`
  (`utilities/image-orientation.utility.ts`, the only `sharp` importer here) bakes
  the tag into the pixels, same format, at two places: the size check in
  `prepareMask`, and the bytes sent to OpenAI whenever there is a mask (so retries
  too). Never compare a mask with the stored header size, and never send a mask
  with the unturned bytes. An unmasked edit is sent as stored. Over 64 MP and
  rotated → `IMAGE_MASK_INVALID`. Tests use real EXIF JPEGs
  (`utilities/__tests__/fixtures/rotated-photo.fixture.ts`).
- **Original prompt (pack §79).** `image_generations.original_prompt`
  (migration `20260929100000_add_image_edit_mask_and_original_prompt`, which
  also adds the `MASK` enum value) keeps the user's words when chat-service
  rewrote the prompt; `prompt` is the EFFECTIVE prompt sent upstream. Null
  means not rewritten. Chat builds the rewrite with `buildReferenceImagePrompt`:
  the user's instruction first and verbatim, the vision description after it
  as context; a failed rewrite sends the original prompt alone.
- Tests: `image-mask.utility.spec.ts`, `image-edit.utility.spec.ts`,
  `openai-image-edit.adapter.spec.ts`, `image-execution.manager.edit.spec.ts`,
  `image-generation-edit.service.spec.ts`, repository spec (MASK copy).
- Gap: the three new failure codes render the stored English sentence; the
  frontend has no per-code image translation table yet (same as every other
  `ImageFailureCode`).

## Video generation (ADR-137, 2026-09-30)

`src/modules/video-generation/` is the video twin of image generation: Veo through Gemini's
`predictLongRunning`, Grok Imagine Video through xAI's `/videos/generations`. It is a long
async job, not a request: start, poll (8 s, 12 min ceiling), download (max 40 MB), store via
file-service `store-generated-video`.

- Routes: `GET /videos/:id`, `POST /videos/:id/retry`, `POST /videos/:id/cancel` (nginx
  `/api/v1/videos`); internal `POST /internal/videos/generate`, `GET`, `POST assistant-message`.
- Money: `PaygSurface.VIDEO`, `videoSeconds` × `videoPerUnitMicroUsd`. The price key is the
  BARE model id (`videoPriceKey`), never `models/...`. Hold before the call; settle only after
  the asset row exists; release on every other exit (`VideoExecutionManager`,
  `VideoStaleJobRecoveryManager`).
- Provider clients live in `adapters/`, are assembled in
  `constants/video-provider-clients.constants.ts` (lint forbids exported objects in adapters).
- Failure sentences are fixed (`video-failure.constants.ts`); provider text is never shown.
- The plan gate is `ImagePlanGateManager`, reused (exported by `ImageGenerationModule`).
- Sora/OpenAI is not supported: the API was shut down 2026-09-24.
- **Image-to-video (2026-10-01):** `sourceFileId` on the generate DTO and on
  `VideoGeneration.source_file_id` (migration `20261001100000_add_video_source_file_id`).
  `VideoSourceImageManager.load` reads the bytes from file-service's EXISTING owner-checked
  `GET /internal/files/:id/content?userId=` (404 for a non-owner), allows only JPEG/PNG/WebP
  (declared type AND magic bytes), caps at 10 MB, and every miss is one code,
  `VIDEO_SOURCE_IMAGE_INVALID` (fixed sentence, never falls back to another provider). It runs
  BEFORE the PAYG hold. Retry and AUTO fallback copy `sourceFileId`, so they reuse the image.
  Veo gets `instances[0].image.{bytesBase64Encoded,mimeType}` (`inlineData` is refused by predictLongRunning: "isn't supported by this model"), xAI gets `image: {url: <data URI>}`. Price is
  unchanged (per second). The view shows `sourceFileId`.
- `ImagePlanGateManager` passes a user with PAYG credit (`hasPaygCredit`) even when the plan locks image/video; the PAYG reservation is the spend gate (ADR-139).

**Veo model fallback and stored reasons.** A refusal coded `VIDEO_PROVIDER_REJECTED` or
`VIDEO_MODEL_UNAVAILABLE` on a Gemini row walks `VEO_MODEL_FALLBACK_CHAIN` (fast, lite,
standard; each model once, manual picks included) via `createSuccessor`. Credit exhaustion
(`VIDEO_PROVIDER_CREDITS_DEPLETED`) never does. Those two codes also store
`Provider said: <reason>` (key shapes redacted, 200 chars) beside the fixed sentence.
Live-verified 2026-10-03: `veo-3.1-{fast,lite,}generate-preview` were the only Veo models the
key listed. **Google shut all three Veo 3.1 models down on 2026-10-22** (production answered
`VIDEO_MODEL_UNAVAILABLE`); the replacement is `gemini-omni-1.1-flash` through the Interactions
API (`adapters/gemini-omni.adapter.ts`). That call is synchronous and returns the clip as base64,
so `start` does the whole call and `utilities/omni-clip-store.utility.ts` holds the bytes for the
poll and download (operation ids start `omni:`; a restart in between ends the job NO_VIDEO_RETURNED
and releases the hold). Omni has no duration field, so the wanted length rides in the prompt and
the price is metered per requested second (about $0.10/s at 720p); confirm the real clip length
against the Google bill. A refused Veo pick walks the sibling chain to Omni, except a Veo Lite pick ($0.05/s): Omni costs more, so it fails instead of silently charging more (`VEO_MODELS_CHEAPER_THAN_OMNI`).

## Audio generation: speech and music (2026-10-31)

`src/modules/audio-generation/` mirrors the video module (see the service guide section of the
same name). Providers are synchronous: the adapter in `adapters/` makes one call and returns
bytes; there is no provider poll. Invariants:

- Money: `PaygSurface.TTS`. OpenAI settles on `ttsCharacters` (its reply has no usage), Gemini TTS
  on `usageMetadata` tokens (falls back to the hold estimate, never less), Lyria on `imageUnits: 1`.
  Gemini TTS always sends `hold.maxOutputTokens`; a clamped hold is refused (402), never a cut-off
  clip. Hold, call, store, then `settle`; every other exit releases.
- The price key is the bare model id (`audioPriceKey`). Unseeded models fail closed at the hold.
  `constants/audio-payg.constants.ts` is a reference table, not a price source.
- Clients are assembled in `constants/audio-provider-clients.constants.ts` (lint forbids
  exported objects in adapters). Output containers are mp3 or wav only (file-service allow-list).
- Failure sentences are fixed (`audio-failure.constants.ts`); provider text is never stored.
- The voice is resolved through `resolveTtsVoice` (shared-constants): a model-written style word such as
  "calm" is not a provider voice and becomes the provider's default (OpenAI answered 400 to it, found on prod 2026-11-01).
- Plan gate: `ImagePlanGateManager`, reused. Stale recovery runs at boot and every 60 s.
- Not supported: xAI (no verifiable endpoint), music on OpenAI.

## Internal cancel and assistant-message link (2026-11-01)

`POST /internal/{images,videos,audio}/:id/cancel` with `{userId}` returns `{id, status, cancelled}`
(owner check, idempotent, a hold is released by the execution path, never by the route).
`POST /internal/{videos,audio}/:id/assistant-message` takes `{userId, assistantMessageId}` exactly as
chat-service's `linkMedia` sends it. The image wrapper is `cancelGenerationForService`.
`GET /internal/{images,videos,audio}/:id/stored-file?userId=` answers `{ fileId }` of the row that delivered (fallbacks and
retries followed, null until COMPLETED, 404 for a stranger): chat-service uses it to convert something it generated.

## Nano Banana 2.1 (2026-11-01)

Gemini Nano Banana 2.1 (`gemini-nano-banana-2.1`) is a priced image model: input $1.50/M, image output $30/M (1K image $0.0336, 2K $0.0504, 4K $0.113), routing seed v17, source ai.google.dev/gemini-api/docs/pricing read 2026-11-01. It is in `GEMINI_IMAGE_PRICED_MODELS` and `IMAGE_CAPABLE_MODELS`; the dead 3.1 Flash and 3 Pro previews left the fallback list. It goes through `:generateContent` like 2.5 Flash Image; the Interactions API is not used for images.

## Stop during a blocking start (2026-11-01)

Omni's `start` blocks for the whole clip, so a Stop can land before `onOperation` runs. `setOperation` now only moves an ACTIVE row; before 2026-11-01 it revived a CANCELLED row and the clip finished and was billed anyway (production, 11:13 UTC).

## Gemini 3.8 TTS (2026-11-29)

- The Gemini speech default is `gemini-3.8-flash-lite-tts`. `generateContent` is unchanged (live-checked,
  all 30 voices), but 3.8 answers a finished WAV (plus a C2PA chunk): `toWavClip` keeps it byte for byte
  and times it from its `data` chunk. Raw PCM (older models) still gets a header. Never wrap a WAV twice.
- QA: `scripts/qa/live-gemini-38-speech.mjs` (local only).

## Base URLs are trimmed in one pass (2026-11-29)

`src/common/utilities/trailing-slash.utility.ts` (`trimTrailingSlashes`) takes the slashes off the end of a configured base URL
by walking back from the end. The pattern it replaced (`/\/+$/`) retried a slash run from every start and cost the square of the
run (200,000 slashes: 12 to 14 s, measured 2026-11-29). Same result, linear. Use it for every new base-URL trim; each service
keeps its own copy (services do not share code outside the `@claw/shared-*` packages).

## Provider media links are downloaded pinned (ADR-245, 2026-12-01)

A link in a provider answer (dall-e image, Grok clip, Veo clip) is downloaded only through `downloadProviderMedia`
(`image-generation/utilities/provider-media-download.utility.ts`): pinned to a checked address, no redirect, 256 MB
cap. `allowPrivate` is false, except a Veo link on the host of the connector's own base. Never download such a link
with `httpGet`: it allows private addresses. Specs mock that module; its own spec runs real sockets with a fake resolver.

Since 2026-12-11 `httpGet` and `httpPost` pin every request (`pinnedAxiosConfig` from `@claw/shared-utilities`: private
allowed because an administrator may type a LAN base, cloud metadata never, no redirect, no environment proxy).

## Forced password change (ADR-265)

- A caller who still has to change their password gets 403 `PASSWORD_CHANGE_REQUIRED`. The global
  exception filter keeps that code (`pickPasswordChangeRefusalCode`); do not drop it when editing the filter.

## A model is picked from the chat dropdown, never typed (rules/71)

A setting here that names a model is chosen in the UI with the chat dropdown (`ModelPicker`), never a text box or a
list built by the screen, and the route that saves it checks the model against the connector catalogue, not only its
shape. Steps: [`skills/pick-a-model-with-the-chat-dropdown.md`](../../skills/pick-a-model-with-the-chat-dropdown.md).

## Account deletion (2026-12-12)

`modules/account-deletion` subscribes to `user.deleted` (the one and only subscriber; extend it, never add a second).
It hard-deletes every `ImageGeneration`, `VideoGeneration` and `AudioGeneration` row of that user id, in batches of 500
with a cap of 400 batches per table (a capped run throws so the retry resumes). Asset and event rows go with them
(`ON DELETE CASCADE`). The stored bytes are **not** in this service: every generated image, clip and sound is a
file-service file owned by the same user id, and file-service's own account purge removes them (ADR-266). Redis holds
nothing per user here (health ping only). Nothing is kept: no ledger row lives in this service (money is settled in
auth-service). The same event id is re-published at +1h and +24h (`round` 1 and 2) to catch a job that finished after
the first pass; the handler is idempotent and finds nothing the second time. Any failure throws, so the broker retries
3 times (5/10/15 s) and then dead-letters. Log lines carry the event id, round and counts, never the user id.
