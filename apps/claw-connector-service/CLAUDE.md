# Claw Connector Service - Development Rules

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../rules/65-akinator-runs-on-every-change.md)).**

> **Migrations, VERY STRICT:** `deprecated-prisma7-migrations/` is REFERENCE ONLY: never used, run, edited, added to,
> copied or named by a script (old migration names below are that history). Change `prisma/contract.prisma`, then
> `npm run migrate:dev -- --name x` (`prisma/migrations/app`). [Rule 52](../../rules/52-every-schema-ships-a-migration.md), [ADR-360](../../docs/13-adr/adr-360-every-service-runs-on-prisma-8.md).

## Service Overview

Connector microservice for the Claw platform. Manages AI provider connectors, models, health events, and sync runs. Runs on port 4003 with its own PostgreSQL database (claw_connectors).

## Tech Stack

- **Runtime**: NestJS 10 with TypeScript (strict mode enabled)
- **Database**: PostgreSQL with Prisma ORM (claw_connectors database, port 5443)
- **Cache**: Redis (ioredis)
- **Messaging**: RabbitMQ (amqplib)
- **Validation**: Zod (NOT class-validator, NOT class-transformer)
- **Auth**: JWT (jsonwebtoken) for token verification
- **Logging**: nestjs-pino / pino structured logging
- **Encryption**: AES-256-GCM for connector secrets (ENCRYPTION_KEY required)

## Baseline rules

Baseline rules for every backend service (commands, absolute rules, declarations, library wrapping, Docker rebuild, workflow phases, checklists, output format): [docs/04-backend/backend-service-baseline.md](../../docs/04-backend/backend-service-baseline.md). This file adds only what is specific to `claw-connector-service`.

Service-specific absolute rules:

- **NEVER expose connector secrets in API responses or logs** — redact sensitive fields.
- **Every connector row returned by a write path (create/update/delete) goes through `maskSecrets`** — `encryptedConfig` and `encryptedGatewayHeaders` are never returned, even as ciphertext.

## Architecture

```
Controller -> Service -> Repository
```

## Owned Tables

- Connector
- ConnectorModel
- ConnectorHealthEvent
- ConnectorModelEvent (`connector_model_events`: what syncs changed on a model)
- ModelSyncRun

## Commands

```bash
npm run dev          # Start with hot reload
npm run build        # Production build
npm run typecheck    # TypeScript type check
npm run validate     # typecheck + lint:strict + format:check
npm run test         # Run unit tests
npm run migrate:dev  # Plan a migration (npm run migrate applies it)
npm run prisma:generate  # Regenerate Prisma client
```

## LLAMACPP provider

`LLAMACPP` is registered as a `ConnectorProvider` enum value (shared-types + `contract.prisma`). `LlamacppAdapter` (`src/modules/connectors/managers/adapters/llamacpp.adapter.ts`) calls `claw-llamacpp-service` directly:

- `healthCheck` → `GET ${baseUrl}/health` — HEALTHY when `binary.installed=true`, DEGRADED when binary missing, DOWN on non-200/network error.
- `syncModels` → `GET ${baseUrl}/catalog?downloadStatus=READY&limit=100` — maps each row to `NormalizedModel` with per-model `supportsTools`/`supportsVision` derived from `entry.capabilities`.
- Default `baseUrl` is `http://llamacpp-service:4017/api/v1` — users can override per connector. Adapter doesn't require an API key.

## Preset media models (speech, transcription, image, video, decision)

A preset's non-chat media models are stored with their own `kind`, always UNEXPOSED for aggregators, so no chat dropdown shows them.

- The listed output type wins: `speech` is AUDIO, `transcription` is TRANSCRIPTION, `decisions` is DECISION; `embeddings` and `rerank` are dropped.
- A listed price is stored as a token price only for a decision model or a model that also answers in text. Speech is per character, transcription per second, images per image and video per second, so those rows carry no price.
- A size field of `0` (OpenRouter video and transcription) means unknown and must not drop the model.
- OpenRouter lists only text models unless its address ends in `?output_modalities=all` (the preset in `@claw/shared-utilities`).

## Gemini `supportsAudio` is a name-pattern heuristic, not a synced fact

`GeminiAdapter#syncModels` (`managers/adapters/gemini.adapter.ts`) reads two
Gemini endpoints — the OpenAI-compatible `/models` list (`id`/`object`/
`created`/`owned_by` only) and, for context windows, the native
`/v1beta/models` list. **Neither reports per-model audio-input support.**
There is no live signal to sync `supportsAudio` from, so it is never really
"synced" — writing `true` unconditionally (the bug this fixes) is a blanket
default dressed up as one, and it bit `models/antigravity-preview-05-2026`,
which Gemini itself refuses for audio with 400 "Audio input modality is not
enabled for …".

`isGeminiAudioCapableModel`
(`constants/gemini-audio-heuristics.constants.ts`) is the fix: a fail-closed
name-pattern check. Only the canonical numbered
`gemini-<major>[.<minor>]-{flash,pro}[-lite][-<digits>]` family reads as
audio-capable; `preview`/`exp`/`experimental`/`thinking`/`live` markers, and
any non-`gemini` product line, read `false` regardless of how the rest of the
name looks. Widening this is a manual, confirmed edit — never restore a
blanket `true`, and never sync `supportsAudio` from a Gemini list endpoint
without first confirming that endpoint actually carries modality data (as of
this writing, neither does).

**The snapshot re-applies it on read** (`snapshotSupportsAudio` /
`snapshotSupportsVideoInput`, `utilities/snapshot-media-capability.utility.ts`).
A scheduler now re-syncs every 6 hours (`MODEL_SYNC_INTERVAL_MS`), but before it
existed a row kept what the last admin-triggered sync wrote, so rows synced before the heuristic shipped kept the blanket `true`
in prod until 2026-09-25 (all 63 GEMINI rows, including imagen/veo/lyria).
The read-time guard only narrows, and it makes the deployed rule the truth
for routing and transcription whatever a row's age. An admin re-sync makes
the stored column match.

`apps/claw-file-service`'s `TranscriptionCapabilityClient` softens the blast
radius of this heuristic being wrong: `findCapableModels()` returns a ranked
list (up to two stable models per provider, previews last), and
`TranscriptionManager` moves to the next model on a "modality not enabled"
refusal or a 429 (rule 42 item 20).
That is a safety net, not a substitute for keeping this heuristic accurate —
see `skills/add-a-voice-note-or-transcription-path.md`.

## Media input capability flags — connector-service is the source of truth

Per-model media INPUT capability lives on `ConnectorModel` and flows to every
consumer from here (routing via `/internal/connectors/models-snapshot`,
file-service transcription, the chat picker via `/connectors/available-models`).
Where a provider reports what a model reads (Ollama, and the preset providers
whose list carries modalities), that report is the answer. Elsewhere the flag is
a **name-pattern heuristic in the adapter's own constants file, and it FAILS
CLOSED**: an id outside the confirmed family is `false`.

| Flag                 | Means                                                           | Snapshot `modalitiesIn` | How it is set                                                                                                                                                                                                                                                                                                                                                                                          |
| -------------------- | --------------------------------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `supportsVision`     | model accepts image input                                       | `IMAGE_INPUT`           | OpenAI: `isOpenAiVisionCapableModel` (`constants/openai-media-heuristics.constants.ts` — gpt-4o, gpt-4.1, gpt-4.5, gpt-4-turbo, gpt-5*, o1/o1-pro, o3/o3-pro, o4-mini; denies `-mini` reasoning models, `-audio`/`-realtime`/`-search`/`-transcribe`/`-tts`, gpt-3.5). Gemini/Anthropic: `true`. Ollama: what Ollama itself reports (see "Ollama vision" below), never the name. Grok: `vision` in id. |
| `supportsAudio`      | connector can serve speech-to-text / audio input for this model | `AUDIO`                 | Gemini: `isGeminiAudioCapableModel`. OpenAI: `resolveOpenAiAudioFlags` — per model (`-audio-*`, `-transcribe`), with a provider-level fallback (every row `true`, logged) only when the listing has no audio model, so file-service keeps an OpenAI candidate for `whisper-1`. Others `false`.                                                                                                         |
| `supportsVideoInput` | model accepts native video input                                | `VIDEO_INPUT`           | Gemini only: `isGeminiVideoCapableModel` (`constants/gemini-video-heuristics.constants.ts` — `gemini-<major≥2>-{flash,pro}[-lite][-preview][-<digits>]`, `models/` prefix stripped; image/tts/live/native-audio/exp/embedding refused). Every other adapter writes `false`.                                                                                                                            |

- The snapshot string for video is `VIDEO_INPUT`, not `VIDEO`: routing-service
  writes `modalitiesIn` straight into its Prisma `ModalityKind` enum column,
  and a non-member makes that row's upsert throw.
- `AUDIO` stays `AUDIO` because file-service's transcription client reads it.
  Routing's sync maps it to `AUDIO_INPUT` at the fetch boundary
  (`normalizeSnapshotModalities`, routing `sync/utilities/snapshot-modality.utility.ts`)
  and drops any unknown string. Until 2026-09-25 it did not, and every
  audio-flagged row failed its routing upsert.
- Both repository upsert paths (`upsertMany`, `replaceMany`) write every flag
  on create AND update, so a narrowed heuristic reaches existing rows on the
  next resync.
- Widening a heuristic is a confirmed, tested edit to its constants file.
  Never restore a blanket `true`.

## PAYG credit classification (`Connector.isPayAsYouGo`)

`Connector.isPayAsYouGo` decides whether inference through a connector debits a
user's PAYG credit wallet in auth-service. **This column is the runtime
authority** — `PAYG_DEFAULT_PROVIDERS` in `@claw/shared-constants` is only the
default the migration backfills with and `paygDefaultForProvider()` applies on
create. A predicate compiled into six `node_modules` copies would make the admin
toggle unenforceable without a six-container rebuild (ADR-082).

- **Default is `false`** — an unclassified provider is free until an operator
  says otherwise. The opposite default starts charging users the moment someone
  adds a connector nobody classified.
- **`OLLAMA` stays `false`** even for Ollama-Cloud connectors, which do cost
  money upstream. Provider is the classification grain and the two are
  indistinguishable at that grain; the per-connector toggle is the lever.
- **The toggle**: `PATCH /connectors/:id { isPayAsYouGo }`, guarded by
  `ADMIN_CONNECTORS_MANAGE`. Omit the field and the current value is untouched,
  so a rename cannot silently stop metering. Every flip is audit-logged
  (`connector_payg_enabled` / `connector_payg_disabled`) with the previous value.
- **Admin label: "credit connector".** The frontend Connectors page shows this column as a
  switch on create and edit (create always sends it, seeded from the provider default) and as
  a `Credit` / `Included` badge on the list. No separate field, no migration.
- **The read path**: `GET /internal/connectors/payg-policy` →
  `{ providers: { OPENAI: true, OLLAMA: false, … } }`. Provider grain, `true`
  when any **enabled** connector for that provider is PAYG. Rollup logic lives in
  `utilities/payg-policy.utility.ts`, never in the repository.
- **No cache-bust event.** auth-service caches the policy for 60 s
  (`PAYG_POLICY_CACHE_TTL_SECONDS`); do NOT invent
  `connector.payg_policy_changed`.

**The backfill lives in the migration, not a seeder.** This service has no seed
infrastructure at all — no `prisma/seed.js`, no `SeedExecution` model, no
`seed` script — and `tools/release/seed-versioned.mjs` skips
it. A seeder here is a file nothing runs.

## OpenAI-compatible connector presets (ADR-117)

15 providers (OpenRouter, Groq, Cerebras, SambaNova, DeepInfra, Fireworks,
Together, Mistral, Moonshot, Z.ai, Qwen, Cloudflare Workers AI, Vercel AI
Gateway, Perplexity, Cohere) are served by one class,
`OpenAICompatibleAdapter`, driven entirely by `CONNECTOR_PRESETS` in
`@claw/shared-utilities` — **never** hard-code a preset's base URL or display
name here; edit the registry instead. `tools/__tests__/
connector-preset-single-source.test.mjs` fails the build on a re-typed copy.

Adding provider #16: [`skills/add-an-openai-compatible-provider.md`](../../skills/add-an-openai-compatible-provider.md).

`Connector.accountId` (nullable) holds Cloudflare's account id, substituted
into the preset's `{ACCOUNT_ID}` URL placeholder by `ConnectorsManager.
getExecutionConfig` — the method chat-service's `getConnectorConfig` call
resolves through, so no caller ever sees a template URL. Validated as a
32-character lowercase hex string in `create-connector.dto.ts`.

## Exposure lookups normalize the model id (2026-09-25)

`POST /internal/connectors/models/validate-exposed` widens each requested id to
every catalog spelling (`modelKeyVariants`: as asked, bare, `models/<bare>`),
then answers with the pairs **as the caller spelled them**
(`requestedPairsMatching`, shared `modelMatchKey`). Before this, an exact match
refused `GEMINI/gemini-2.5-flash` — the VISION_HELPER role's model — because
the Gemini catalog stores `models/gemini-2.5-flash`. Found by the live
multimodal QA lane; rule 42 item 13 is the same bug class.

`findExposedPairs` asks **one condition per provider** (`modelKey in [...]`), never one per pair. A
custom provider's condition joins its definition, so one per pair grew with the catalog until the
answer took longer than the callers wait (5 s), and Highlight Studio's judge list could not load
(production, 2026-12-25).

## Key-credit headroom (ADR-124, 2026-09-25)

`GET /internal/connectors/credit-headroom?provider=` → `{ known, remainingMicroUsd }`
(integer micro-USD; `known:true, remainingMicroUsd:null` = unlimited key). It
is the OPERATOR's balance at the provider. Like every `internal/*` controller
here it sits behind a class-level `ServiceTokenGuard`.

**Every `internal/*` route needs the service token** (security audit
2026-11-27). `ConnectorsInternalController` used to guard only `config`;
`models-snapshot`, `health-snapshot`, `payg-policy` and
`models/validate-exposed` were open to anything on the Docker network. The guard
is now on the class, so every caller must send
`Authorization: Service <INTER_SERVICE_AUTH_TOKEN>`.
`tools/__tests__/internal-controllers-guarded.test.mjs` fails any internal
controller without a class-level guard.

- Which providers: those whose preset declares `creditHeadroom` (OpenRouter:
  `/key` `limit_remaining` and `/credits` `total_credits − total_usage`, smaller
  wins). Read by `OpenAICompatibleAdapter.getCreditHeadroom()` — optional on
  `ProviderAdapter`; a new provider adds a `ConnectorCreditHeadroomFormat`
  member and a `parseCreditHeadroom` case.
- `CreditHeadroomManager` caches the read promise per connector for 60 s;
  endpoints time out at 2.5 s. Every failure is `known:false` (fail open —
  chat-service then sends no pre-flight cap). Floats → micro-USD by
  `usdAmountToMicroUsdFloor` (fixed-decimal truncation, never `parseFloat`).
- Only statuses are logged for credit endpoints — their bodies carry account data.

## Model output ceilings (ADR-125, 2026-09-25)

- `max_output_tokens` = catalog value, overwritten on sync (`fromOpenAIEntry`
  reads `top_provider.max_completion_tokens` / `max_completion_tokens`).
- `learned_max_output_tokens` = from chat-service refusals via
  `POST internal/connectors/models/output-limit` (`ServiceTokenGuard`,
  `ModelOutputLimitService`); `lowerLearnedMaxOutputTokens` only lowers it.
  Never let a sync write it.
- Snapshot `maxOutputTokens` = `effectiveMaxOutputTokens(catalog, learned)`.
- Gemini: native `outputTokenLimit` read at sync (`fetchNativeLimits`, positive
  integers only). Ollama / Ollama Cloud: no trustworthy field exists (`/api/show`
  has only input `context_length`; `num_predict` is a default) — learned instead.

## Non-chat model ids are classified at sync (2026-10-02)

`utilities/model-kind.utility.ts` (`nonChatKindForModelKey`) names ids that look like chat
models but are refused by chat completions (xAI `grok-*-multi-agent-*`: `/v1/responses` only,
HTTP 400 otherwise). `ConnectorModelsRepository` writes `kind: TOOL` for them on create AND
update, so every sync repairs a row; catalog, router and picker all filter `kind = CHAT`.
Migration `20261002120000_reclassify_multi_agent_models` fixes existing rows (kind TOOL,
exposure UNEXPOSED). Add a new pattern there, never a UI special case. ADR-151 addendum.

## OpenAI responses-only models are TOOL (2026-10-02)

`*-pro` (gpt-5-pro, o1-pro, o3-pro, dated variants), `*-codex` and `deep-research` models
answer only `POST /v1/responses`; chat-service speaks `/v1/chat/completions` only, so a pin
404'd and a substitute answered. `OpenAIAdapter.syncModels` sets `kind` via
`classifyOpenAiModelKind` (`OPENAI_RESPONSES_ONLY_PATTERNS` in `openai.constants.ts`);
non-CHAT is written on create and update. Migration
`20261002121000_openai_responses_only_models_are_tool` fixes existing rows. Delete a pattern
only when chat-service gains a `/v1/responses` client. ADR-151 addendum.

## Model kind (what a synced model is FOR)

`ModelKind` = `CHAT | EMBEDDING | RERANKER | TOOL | AUDIO | IMAGE | VIDEO | TRANSCRIPTION | DECISION`. Only `CHAT` (and media-output models, see `isPickerKind`) reaches the picker,
the catalog and the router (`findExposedForCatalog`, `findExposedPairs`, routing
`exposed-models`). Both repository upsert paths spread `syncKindFields` (id rule + adapter verdict + reason) on create
AND update, so one resync repairs existing rows. Rules live in `constants/model-kind.constants.ts`
(word-boundary id patterns: tts, transcribe, whisper, realtime, live, native-audio, lyria,
embed, rerank, moderation, computer-use, deep-research, aqa, multi-agent, and the id suffix
`-streaming-preview`: Gemini WebSocket-only models 400 on chat). `gpt-4o-audio-preview`
is chat. A new non-chat family is a pattern edit plus a test AND the same regex in a new
reclassify migration. `supportsAudio` is untouched: file-service transcription still needs it.

## Gemini model kind comes from `supportedGenerationMethods` (ADR-151)

`GeminiAdapter.syncModels` reads each model's `supportedGenerationMethods` from the native list and
sets `NormalizedModel.kind` via `classifyGeminiModelKind`: `generateContent` or an unreadable list
is `CHAT` (no objection), embed methods are `EMBEDDING`, anything else (aqa) is `TOOL`.
`adapterKindFields` writes a non-chat kind on create and update and, on update, sets
`exposure = UNEXPOSED`. Catalog, router and picker filter `kind = CHAT`, so these never reach a user.

## Gemini agents and image aliases (2026-10-02)

`antigravity` joins `deep-research` and `computer-use` in `MODEL_KIND_TOOL_PATTERN` (tool-driven
agents; migration `20261002140000_reclassify_antigravity_agent_models`). Gemini TTS and Lyria are
`AUDIO`. `nano-banana-pro-preview` is NOT hidden: like every Gemini image model it stays a
chat-listed `CHAT` row and chat-service redirects a pin to `IMAGE_GEMINI`
(`IMAGE_OUTPUT_MODEL_PATTERNS_BY_CONNECTOR` in shared-utilities); routing-service seed v12 prices it
(unpriced means blocked).

## Retired models the provider still lists (ADR-151 addendum)

- OpenAI keeps listing models it no longer serves (404 `model_not_found`, "has been deprecated", or
  legacy completions / responses-only deployments). `OPENAI_RETIRED_MODEL_PATTERNS`
  (`constants/openai.constants.ts`, `isRetiredOpenAiModel`) makes the OpenAI sync record them as
  `SUNSET`; every catalog query filters `lifecycle: ACTIVE`, so they are never offered to chat.
- Learned path: chat-service POSTs `internal/connectors/models/unavailable` (service token) on each
  "model does not exist" answer. `recordUnavailable` counts it (`unavailable_count`/`unavailable_at`,
  reports older than 7 days reset); at 3 the row becomes `SUNSET` + `UNEXPOSED`. `replaceMany`
  re-applies that after every sync, so the provider's own listing cannot resurrect it. An admin
  re-exposing the model clears the count (`setExposure`).
- Data fix for already-known rows: migration `20261002130000_retire_unavailable_openai_models`
  (idempotent, same patterns). Tests: `retired-model.utility.spec.ts`, `openai.adapter.spec.ts`,
  `connector-models.unavailable.spec.ts`, `model-unavailable.service.spec.ts`.

## Prompt-caching switch (2026-10-01, ADR-153)

`connector_models.prompt_caching` defaults `false`, is set only by
`PUT /connectors/:id/models/prompt-caching` (ANTHROPIC rows, audit-logged), published on the models
snapshot as `promptCaching`, and reset to OFF when `replaceMany` marks a model REMOVED. A sync must
never write it: it changes what a request costs.

## Media-output models in the routing snapshot (2026-10-31)

The catalog has no IMAGE/VIDEO/AUDIO model kind, so media models are CHAT rows. `ModelsSnapshotManager` now sets `modalitiesOut` from the shared classifier (`utilities/snapshot-media-output.utility.ts`): `IMAGE_OUTPUT`, `VIDEO_OUTPUT` or `AUDIO_OUTPUT` instead of the old hard-coded `['TEXT']`, plus `mediaKind` / `audioKind` on the entry. routing-service stores the modality on sync.

`classifyMediaOutputModel(model, connector?)` (`media-output-model/`, with `audio-output-model/` and the image/video pattern tables) maps a model id to IMAGE / VIDEO / AUDIO (speech or music) by pattern, never by provider-named code. Add a new family by extending a pattern table. The browser cannot import the package root, so `apps/claw-frontend/src/constants/image.constants.ts` mirrors the image and audio patterns; keep them in step.

## Exposure policy for media-generation models (2026-11-01)

Exposure is normally an admin decision (new models arrive UNEXPOSED). Media models are the exception: an image, video, speech or music model that routing-service's cost seed prices is EXPOSED by policy, because the seed row carries a cost class (so plan cost-class limits apply) and an unpriced model is refused at the hold. The list is `PRICED_MEDIA_MODEL_KEYS_BY_PROVIDER` in `@claw/shared-utilities`; add a model there in the same change that seeds its price (a routing-service spec fails if the two drift). Aggregator ids (OpenRouter Lyria, ...) are never listed: they stay UNEXPOSED until priced individually.

- New rows: `newMediaModelExposure` creates them EXPOSED; an update never changes exposure, so an admin who hides one keeps it hidden.
- `adapterKindFields` ignores Google's `predict` verdict (TOOL) for these models, otherwise every sync would unexpose Veo.
- Migration `20261031150000_expose_priced_media_models` exposes the existing rows and repairs their kind (AUDIO for speech/music, else CHAT). Idempotent.
- `GET /connectors/available-models` returns CHAT plus audio-output AUDIO rows, with `mediaKind` / `modalitiesOut`.

### Follow-up 2026-11-01 (production QA v1.226.0)

Migration `20261031150000_expose_priced_media_models` missed Veo x3 (kind TOOL), `chatgpt-image-latest` and the dated `gpt-4o-mini-tts-2025-*` ids on prod. `20261101120000_expose_priced_media_models_v2` (the first is left untouched) matches the provider by enum OR provider-definition key, strips the `models/` prefix and a trailing `-YYYY-MM-DD` / `-YYYYMMDD` snapshot date, and repairs kind (speech/music AUDIO, the rest CHAT, so Veo leaves TOOL). If a row is still hidden after it ran, check the connector is enabled and the row ACTIVE, and that the migration shipped in that release. `isPricedMediaModel` applies the same prefix and date rules in sync. Unpriced ids (gemini-3.8-flash-tts, lyria-realtime-exp, OpenRouter lyria) stay UNEXPOSED. `available-models` reports `supportsVision` / `supportsVideoInput` false for speech and music models, and the picker never badges them with Vision.

Prod check 2026-11-01: Veo x3 and `chatgpt-image-latest` were lifecycle REMOVED (the provider's model list omits models that still work). v2 now also restores REMOVED rows of the priced list to ACTIVE + EXPOSED. Sync (`replaceMany`) no longer marks a known priced media model REMOVED when the provider list omits it, and brings an already-removed one back; omitted chat models are still REMOVED. `available-models` reads these rows from the database, with no live provider list call. SUNSET rows (retired after repeated "model unavailable" answers) are not restored.

Shut-down models (2026-11-01 check of Google's deprecations page): Veo 3.1 Lite/Fast/Standard (shut down 2026-10-22, replaced by `gemini-omni-1.1-flash`) and the Gemini 3.1 Flash Image / 3 Pro Image previews (2026-06-25) are listed in `RETIRED_MEDIA_MODEL_KEYS_BY_PROVIDER`; `isPricedMediaModel` returns false for them, so sync lets them go REMOVED and never restores them. Migration `20261101150000_retire_shut_down_media_models` retires the existing rows and exposes Omni. A new retirement goes in that list and a migration in the same change.

## Model visibility: kind reason, sync trail, "Why hidden?" (2026-11-22)

Production trap: `models/gemini-decision-1` (Google lists only `createDecision`, `outputTokenLimit` 1) was
correctly synced as TOOL, yet the admin list showed it Exposed / Credit / Active with no hint why chat hid it, an
owner re-exposed it as a "bug", and the earlier CHAT to TOOL flip had left no trail.

- **`connector_models.kind_reason`** (nullable): written with every non-CHAT kind a sync writes.
  `utilities/sync-kind-fields.utility.ts` (`syncKindFields`) is the ONE place both repository upsert paths take
  kind, reason and the adapter unexpose from: id rule (`nonChatKind`, reason "Model id matches the X name pattern")
  overridden by the adapter (`NormalizedModel.kindReason`; Gemini `geminiKindReason` = "Google lists only: ...",
  OpenAI `openAiKindReason`). Never spread `nonChatKind` / `adapterKindFields` separately again.
- **`connector_model_events`**: `ConnectorsManager.syncModels` runs `detectSyncModelEvents` (rows before the sync
  plus `syncKindFields`) after `replaceMany` and writes `KIND_CHANGED` / `UNEXPOSED_BY_SYNC` with before/after.
  Best effort; never fails a sync. Migration `20261122120000_connector_model_kind_reason_and_events` (additive).
- **Exposing a non-chat model is allowed**; `PUT /connectors/:id/models/exposure` returns `notInPicker`
  (kind + reason) and the admin page warns. `utilities/picker-kind.utility.ts` (`isPickerKind`: CHAT, or AUDIO
  that generates audio) is shared by `getAvailableModels`, this warning and the diagnostic.
- **`GET /connectors/model-visibility?provider=&modelKey=`** (`ADMIN_CONNECTORS_MANAGE`, `ModelVisibilityService`)
  walks EXISTS, CONNECTOR_ENABLED, LIFECYCLE_ACTIVE, EXPOSED, KIND_CHAT, IN_ROUTING_REGISTRY, NOT_ROUTER_ONLY,
  PRICED and returns each gate's PASS/FAIL/UNKNOWN/SKIPPED with a reason plus the model's last 10 trail events.
  The routing gates come from routing-service `GET /internal/router-models/visibility` (`RoutingVisibilityManager`,
  service token, 3 s timeout, failure = UNKNOWN) via `ROUTING_SERVICE_URL`: the shared `.env` value, defaulted,
  no new variable. Plan access is per user and not judged.
- The admin Model exposure panel shows a Kind column, "Not offered in chat" + reason, and a "Why hidden?" dialog
  per row (`docs/05-frontend/admin-model-billing-and-exposure.md`).

## Gemini 3.8 TTS exposed, preview TTS retiring (2026-11-29)

Migration `20261129130000_expose_gemini_38_tts` exposes the two priced 3.8 TTS rows. The 2.5 / 3.1
preview TTS ids joined `RETIRED_MEDIA_MODEL_KEYS_BY_PROVIDER` (shutdown 2026-12-18): their rows stay as
they are while Google lists them, and a later sync marks them REMOVED instead of keeping them.

## Base URLs are trimmed in one pass (2026-11-29)

`src/common/utilities/trailing-slash.utility.ts` (`trimTrailingSlashes`) takes the slashes off the end of a configured base URL
by walking back from the end. The pattern it replaced (`/\/+$/`) retried a slash run from every start and cost the square of the
run (200,000 slashes: 12 to 14 s, measured 2026-11-29). Same result, linear. Use it for every new base-URL trim; each service
keeps its own copy (services do not share code outside the `@claw/shared-*` packages).

## OpenRouter audio, image-output and long-prompt prices (2026-11-30)

`utilities/preset-published-prices.utility.ts` also reads `pricing.audio`, `input_audio_cache`, `image_output` and
`overrides[].min_prompt_tokens` (the lowest threshold wins; time-of-day overrides are ignored; a malformed list reads
as none). A zero is "not published". An audio price over 50 times the text input price is dropped as not per token.
Seven nullable `connector_models` columns (migration `20261130160000_add_connector_model_extra_prices`), written
through `extraPriceColumns` on both upsert paths, and published on the models snapshot, which routing-service prices
from. They stay NULL until the next model sync. Deploy connector-service and routing-service together or in either
order: each ignores what it does not know.

## Outbound requests are pinned (ADR-245, 2026-12-01)

Every provider call goes through `common/utilities/http.utility.ts`. A `*_URL` host of the deployment (local Ollama,
an internal service) keeps the ordinary `fetch`. Any other base is resolved once, every answer is checked and the
connection is made to a checked address: private is allowed for a connector base, cloud metadata never. A provider
definition base is `publicOnly` while a request still goes to its own host (`OpenAICompatibleAdapter` third argument).
A new adapter passes `declaredHost(url)` as before and needs nothing else. Tests replace the seams in
`common/constants/outbound.constants.ts` (`vitest.setup.ts`); never add a test that resolves a real name.
`outbound-call-sites.spec.ts` (2026-12-03, TD-047) fails if a raw `fetch`, axios or `node:http` client appears outside
`http.utility.ts`: add the call there, never beside it.

## Ollama vision: ask Ollama, never the name (2026-12-01)

`connector_models.supports_vision` for `OLLAMA` was a name pattern, so `gemma4:31b` was stored as blind (0 of 33 rows
in production) while ollama.com reports `vision` for it. Now `ollama.adapter.ts` reads the `capabilities` list:

- **ollama.com** puts it on every `/api/tags` entry (and on `/api/show`). No extra call.
- **A local Ollama (0.20.2 checked)** has it on `/api/show` only. The sync asks there, inside the bounds the
  context-window lookup already had (4 at once, 5 s a call, 100 calls and 30 s a sync, cached 24 h, failures 1 h).
- **No answer** (failed lookup, old server, empty or malformed list) sets `visionUnreported`: a new row is stored
  blind and a stored row **keeps** its flag (`syncVisionUpdate`). Both repository upserts must use it.
- Fixtures are the real bodies: `__tests__/fixtures/ollama-real-shapes.fixture.ts`. Re-capture them, never invent one.
- There is no per-model admin override of `supports_vision`; the sync owns the column. A custom provider
  definition's "Supports vision" box is a provider-wide default used only when its list reports no modality, so
  ticking it marks every listed model as seeing.
- `supportsTools` is still the family list (`ollama-tool-heuristics.constants.ts`); it was not changed.

## Forced password change (ADR-265)

- A caller who still has to change their password gets 403 `PASSWORD_CHANGE_REQUIRED`. The global
  exception filter keeps that code (`pickPasswordChangeRefusalCode`); do not drop it when editing the filter.

## A model is picked from the chat dropdown, never typed (rules/71)

A setting here that names a model is chosen in the UI with the chat dropdown (`ModelPicker`), never a text box or a
list built by the screen, and the route that saves it checks the model against the connector catalogue, not only its
shape. Steps: [`skills/pick-a-model-with-the-chat-dropdown.md`](../../skills/pick-a-model-with-the-chat-dropdown.md).

## Account deletion (2026-12-12)

Connector-service holds no per-user rows: connectors, models, health events and sync runs are administrator-owned platform
configuration (checked: `Connector`, `ConnectorModel`, `ConnectorModelEvent`, `ConnectorHealthEvent`, `ModelSyncRun`,
`ConnectorProviderDefinition`). The only trace of a person is `ConnectorProviderDefinition.createdBy` / `updatedBy`.
`modules/account-deletion` subscribes to `user.deleted` (re-published at +1 h and +24 h) and sets those to null; the
definition stays. A failure throws (broker retries, then dead letter); a second run finds nothing and succeeds.

## Media kinds and the models-by-kind catalogue (2026-12-24)

`ModelKind` also has `IMAGE`, `VIDEO`, `TRANSCRIPTION` and `DECISION` (migration `20261224120000_model_kinds_for_media`, additive). Rows keep their old kind until the next sync rewrites it (the scheduler runs every 6 hours, `MODEL_SYNC_INTERVAL_MS`). `GET /connectors/models-by-kind?kinds=IMAGE,VIDEO` (MODEL_USE_ALLOWED; kinds AUDIO, IMAGE, VIDEO, TRANSCRIPTION or DECISION, never CHAT) answers the exposed ACTIVE rows shaped like `available-models`, for the price screens and media pickers. A model is priced-and-exposed only when it is in `PRICED_MEDIA_MODEL_KEYS_BY_PROVIDER` (`packages/shared-utilities`), kept equal to the routing seed by `priced-media-models.spec.ts`; add a model there in the same change that seeds its price. Tests written, not run on Windows: `dto/__tests__/models-by-kind-query.dto.spec.ts`.

## A sync of thousands of models (2026-12-25)

A sync writes one statement per model in one transaction. The Prisma transaction limit is 60 s here
(`prisma.constants.ts`): 3000 new models took 24 s, far over the 5 s default.

## The models snapshot has views (2026-12-25)

`GET /internal/connectors/models-snapshot?view=capability|media|audio|exposed|highlight` answers only what that
caller reads (`SNAPSHOT_VIEWS`); no view, or an unknown one, answers everything, so services roll in any order.
A new field a caller reads goes into its view in the same change. A cut Ollama catalogue is logged as a warning.

## Settings registry

`modules/tunable-settings` (rule 76, ADR-300), API `/api/v1/connectors/admin/tunable-settings`, admin page
`/admin/settings/connector`. `connector.ollamaCatalogMaxModels` (250, 50 to 3000) is the most models an Ollama sync keeps;
what is left out is logged as a warning. `GET /api/v1/metrics` serves the registry's counters inside the network.

## Effort values include "off" (ADR-358, 2026-12-31)

- `effort_values` must list `none` or `minimal` when the model takes it: chat sends the lowest value by default, so a
  missing `none` switches thinking on for a model that is off by default. Check the vendor's model page for each new row.
