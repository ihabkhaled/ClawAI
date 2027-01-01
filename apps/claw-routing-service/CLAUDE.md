# Claw Routing Service - Development Rules

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../rules/65-akinator-runs-on-every-change.md)).**

> **Migrations, VERY STRICT:** `deprecated-prisma7-migrations/` is REFERENCE ONLY: never used, run, edited, added to,
> copied or named by a script (old migration names below are that history). Change `prisma/contract.prisma`, then
> `npm run migrate:dev -- --name x` (`prisma/migrations/app`). [Rule 52](../../rules/52-every-schema-ships-a-migration.md), [ADR-360](../../docs/13-adr/adr-360-every-service-runs-on-prisma-8.md).

## Service Overview

Routing microservice for the Claw platform. Manages AI routing decisions and policies. Runs on port 4004 with its own PostgreSQL database (claw_routing).

## Tech Stack

- **Runtime**: NestJS 10 with TypeScript (strict mode enabled)
- **Database**: PostgreSQL with Prisma ORM (claw_routing database, port 5444)
- **Cache**: Redis (ioredis)
- **Messaging**: RabbitMQ (amqplib)
- **Validation**: Zod (NOT class-validator, NOT class-transformer)
- **Auth**: JWT (jsonwebtoken) for token verification
- **Logging**: nestjs-pino / pino structured logging

## Baseline rules

Baseline rules for every backend service (commands, absolute rules, declarations, library wrapping, Docker rebuild, workflow phases, checklists, output format): [docs/04-backend/backend-service-baseline.md](../../docs/04-backend/backend-service-baseline.md). This file adds only what is specific to `claw-routing-service`.

## Architecture

```
Controller -> Service -> Repository
```

## Owned Tables

- RoutingDecision
- RoutingPolicy
- ModelDeployment — one reachable endpoint for one RouterModelRegistry definition.
  A definition can have several (direct API, private cloud, local runtime) with
  their own credentials, region, privacy class, limits, price and health. Stores
  only a `connectorId` reference; provider keys stay in connector-service.
- CapabilityEvidence — one sourced capability claim about a definition or a
  deployment, carrying provenance, confidence and expiry so a marketing claim is
  never indistinguishable from a measured probe.
- RouterConfiguration + RouterChainEntry — immutable revisions of the router's
  ordered fallback chain. An edit publishes revision N+1 and supersedes N, so a
  decision can always be traced back to the exact chain that produced it. A
  partial unique index enforces at most one PUBLISHED revision per scope.
- ModelCostVersion — immutable per-model price versions. Rates are integer
  micro-USD per million tokens; `activeKey` is an emulated partial-unique index
  so the database itself rejects a second ACTIVE price for one model. An
  automated sync must NEVER overwrite `isAdminOverride`.
- SeedExecution — ledger for versioned seeds (`cloud-smart-router-default-v1`,
  `router-model-deployments-backfill`, `model-cost-list-prices-2026-v1`). Seeds
  take a transaction-scoped advisory lock and never overwrite admin edits.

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

## Llamacpp runtime health

`LlamacppHealthManager` (`src/modules/routing/managers/llamacpp-health.manager.ts`) polls `${LLAMACPP_SERVICE_URL}/api/v1/health` every 30 s and subscribes to `llamacpp.model.{loaded,unloaded,crashed}` events. Populates `runtimeHealthCache.set(LLAMACPP_RUNTIME, ...)` consumed by `RoutingManager.isRuntimeHealthy()` for fallback decisions. NEVER call the manager directly from a controller — use the cache via `RoutingService.evaluateRoute()`. Uses the existing `httpRequest` utility (do NOT add `undici` as a dep here).

## Model prices are SEEDED, and that seed is launch-blocking

`ModelCostVersion` shipped with a schema, a service, a controller and a spec but
no seeder, so on a fresh install the price table was **empty**. PAYG treats an
unpriced model on a metered provider as **blocked, never free** — an unpriced
model is an unbounded liability, not a giveaway — so an empty table refused
every paid request on day one.

`ModelCostSeedService` (`OnModuleInit`) + `ModelCostSeedRepository` fix that,
following the same run-once mechanism as `DeploymentSeedService`:
transaction-scoped advisory lock (`MODEL_COST_SEED_LOCK_ID = 740_040_003`, next
in routing-service's `740_040_00N` block) → `SeedExecution` ledger row keyed on
(name, version) → checksum comparison.

- Prices live in `constants/model-cost-seed.constants.ts`. **LIST prices from
  public price cards** — estimates an operator should verify against their own
  invoices, not a contract. 16 models: OpenAI ×6, Anthropic ×3, Gemini ×3,
  DeepSeek ×2, Grok ×2.
- Seeded as `source: SEED, confidence: ESTIMATED, isAdminOverride: false`, so a
  later automated sync MAY refresh them. **An admin override is never
  clobbered** — not by the seed, not by `applySyncedRates`.
- The seed only ever **fills a gap**. A model that already has ANY price history
  is skipped, which both protects an override and keeps the version counter
  honest (a retired v1 would collide on `@@unique([provider, modelKey, version])`).
- Changing a price without bumping `MODEL_COST_SEED_VERSION` is a
  `CHECKSUM_MISMATCH` warning and writes **nothing**. Bump the version to apply.
- **Per-unit models** (seed v4, 2026-09-25): OpenAI `gpt-image-1` $0.167,
  `dall-e-3` $0.040, `dall-e-2` $0.020 **per image** (`imagePerUnitMicroUsd`),
  output token rate `0` so an image is never billed twice. `ModelCostVersion`
  also carries `ttsPerCharacterMicroUsd` (migration
  `20260925120000_add_tts_per_character_rate`); `audioPerUnitMicroUsd` means per
  SECOND of input audio. A per-unit row is excluded from
  `findMostExpensiveForProvider`, or it would price an unknown chat model's
  output at $0.
- **Size-aware gpt-image-1** (seed **v7**, `model-cost-list-prices-2026-v7`,
  2026-09-25): three NEW keys, `gpt-image-1@1024x1024` $0.167 and
  `gpt-image-1@1024x1536` / `gpt-image-1@1536x1024` $0.25 per image (HIGH
  quality; same OpenAI pricing-page source as v4). image-service meters each
  image against the row for the size it sends (unknown size → the dearest row).
  New keys fill gaps, so no `routing.model_cost.published` event is needed
  (auth caches only rates it found). The v4 `gpt-image-1` row is untouched.
- **Grok Imagine per image** (seed **v8**, `model-cost-list-prices-2026-v8`,
  2026-09-25, owner-approved from docs.x.ai/developers/models as of
  2026-08-07): `GROK:grok-imagine-image` $0.02, `GROK:grok-imagine-image-2.0`
  $0.08 (top tier — image-service sends no quality/resolution), token rates 0.
  Before v8 they had no row, so `providerFallbackSnapshot` priced them at
  `grok-4`'s TOKEN rate and every Grok image settled at $0 — a per-unit model
  must never be left to the token fallback. Both entries set
  **`replacesFallbackRate: true`**: a filled gap over a model that was already
  callable is reported in `repriced` (version 1), so the seed publishes
  `routing.model_cost.published` and auth drops the cached fallback rate. Use
  that flag for any future per-unit model that was reachable before its row.
- **Quality-aware dall-e-3** (seed **v9**, `model-cost-list-prices-2026-v9`,
  2026-09-26): one NEW key `OPENAI:dall-e-3@hd` $0.080 per image (HD
  1024x1024; same OpenAI pricing-page source as v4). image-service meters a
  dall-e-3 call sent at `hd` (or an unrecognised quality) against it;
  `standard` / no quality stays on the v4 `dall-e-3` row ($0.040). Before v9 an
  HD image was charged the standard price. Fills a gap; no
  `replacesFallbackRate` (the key was never requested before v9). Deploy
  routing BEFORE image-service, or every HD hold is `PAYG_MODEL_UNPRICED`.
- **gpt-4o transcription** (seed **v10**, `model-cost-list-prices-2026-v10`,
  2026-09-29): NEW keys `OPENAI:gpt-4o-transcribe` 100 and
  `OPENAI:gpt-4o-mini-transcribe` 50 micro-USD per SECOND of audio
  (`audioPerUnitMicroUsd`; OpenAI's published estimate $0.006 / $0.003 per
  minute, https://developers.openai.com/api/docs/pricing, fetched 2026-09-29),
  token rates 0 because file-service settles on duration. Fills gaps.
  file-service still calls only `whisper-1` (`OPENAI_TRANSCRIPTION_MODEL` is a
  constant, not data-driven) — using these needs a caller change.
- **Official text-model prices** (seed **v13**, `model-cost-list-prices-2026-v13`,
  2026-10-30): 50 NEW keys for the Anthropic, OpenAI, Gemini and xAI models that were
  still billed at their provider's dearest row (`claude-sonnet-5` at $15/$75 instead of
  $2/$10). All fill gaps with `replacesFallbackRate`; the Gemini 2.5 cache-hit rates
  are corrected in place with `supersedesSeededPrice`. Sources, the rows left unpriced
  and the long-context gap: `docs/03-architecture/model-price-ledger-2026-10-30.md`.
- **Aggregator prices** (seed **v14**, `model-cost-list-prices-2026-v14`, 2026-10-31): 474 NEW keys for
  OpenRouter, NVIDIA NIM, Hugging Face, Groq and AI Horde models that were unpriced and so refused on
  every plan. Compact rows in `constants/model-cost-seed-aggregators.constants.ts`, expanded and classed by
  the dearer of input and output rate in `utilities/aggregator-cost-seed.utility.ts`. A genuinely free model (an OpenRouter `:free`
  route, AI Horde) is priced 0/0 AND classed FREE; any other zero is a missing price. 37 models are left
  unpriced on purpose (variable-price routers, floating `~...-latest` aliases, implausible published prices, non-chat models). Sources, estimates and every price:
  `docs/03-architecture/model-price-ledger-2026-10-31.md`.
- **Correcting a seeded price**: set `supersedesSeededPrice: true` on the entry
  and bump the seed version. A model whose ACTIVE row is still `source: SEED`
  (never an override, never a synced row) and whose rates differ gets that row
  retired and a new version appended, and `ModelCostSeedService` publishes
  `routing.model_cost.published` for it so auth's 300 s rate cache drops.
- Reasoning is priced at the output rate wherever it is set, because no provider
  bills it differently. `calculateCostMicroUsd` sums reasoning and output as
  **disjoint** buckets, so a caller must never put reasoning tokens in both.

## `routing.model_cost.published`

`ModelCostService.publish()` emits `EventPattern.ROUTING_MODEL_COST_PUBLISHED`
with `{ provider, modelKey, version }` — **never a rate**, because a topic
exchange is readable by any consumer that binds the pattern and a rate is a
margin input. auth-service consumes it to bust the rate cache it holds for 300 s
while reserving PAYG credit, so an administrator's repricing lands on the next
request instead of at the end of the TTL.

`applySyncedRates` routes through `publish`, so the event fires exactly when a
rate ACTUALLY changed — never on `ADMIN_OVERRIDE_ACTIVE` or `RATES_UNCHANGED`.
Publishing is `@Optional()` and fire-and-forget: the price is authoritative in
Postgres the moment the transaction commits, so a dead broker degrades to a
300 s staleness window rather than failing the repricing.

The seeder deliberately does NOT publish. At first boot there is nothing cached
to bust.

## The router meters its own paid calls (U5/U6)

The cloud router calls **real, billed models** (Gemini, Ollama Cloud) to decide
where a message goes. Those adapters always returned true token counts, which
landed in `router_attempts` and went no further.

`RouterInferenceCoordinatorManager.invokeMetered` now wraps every
`adapter.invoke` in a `PaygMeter` reserve → finalize / release cycle at
`PaygSurface.ROUTING`.

- **The meter is told `LOCAL` for the local Ollama entry** (`ROUTER_METER_PROVIDER_NAMES`). To auth-service `OLLAMA` is
  the hosted connector; `OLLAMA_CLOUD` and `LLAMACPP` go as they are. Only the meter's name differs: the call, the
  attempt record and the log keep `OLLAMA`.
- **`userId` is carried, never derived.** It comes off the `message.created`
  event (chat-service has always published it; `parseMessageCreatedPayload` used
  to drop it) and travels `RoutingContext` → `CloudRouteRequest` →
  `RouterCoordinatorOptions`. A walk without one is left **unmetered**, not
  billed to a guess.
- **One hold per ATTEMPT**, keyed `${traceId}:${entryId}:${attemptNumber}`.
  `reserve` is idempotent on `(userId, requestId)`, and a retry inside an entry
  is a second paid call — sharing the key would silently under-charge every
  retried route.
- **The granted ceiling always wins.** `hold.maxOutputTokens` is passed to the
  adapter as `request.maxOutputTokens`, which both cloud adapters prefer over
  `ROUTER_MAX_OUTPUT_TOKENS`. That is what makes an overspend impossible by
  construction rather than by reconciliation.
- **Fails closed, degrades to local.** A refused reservation — exhausted credit
  OR an unreachable auth-service — becomes `RouterErrorCode.BUDGET_EXCEEDED`,
  which is PROVIDER-scoped (2026-12-23): that provider is skipped and every other
  one needs its own hold. When none answers, `tryCloudRouting` returns null and
  AUTO mode drops to the local heuristic router. The user gets an answer, not a
  refusal (D4).
- **Classification is auth-service's, never this service's.** A local model
  comes back `metered: false` from `reserve`. Do NOT compile the predicate in
  here — six `node_modules` copies would make the connector admin toggle
  unenforceable without a six-container rebuild (ADR-082). `OLLAMA_CLOUD` is a
  routing-only provider name connector-service does not carry, so it resolves
  unclassified and therefore free, which is the default D1/A3 chose.

## `cost-budget/` was deleted (ADR-081)

Per-user spend capping is owned by the **auth-service PAYG credit wallet**, not
by routing-service. The module never shipped: it was never registered in
`app.module.ts`, `spend-tracker.manager.ts` threw `SCAFFOLD-R4`,
`UserCostBudget` was never in the Prisma schema, and its controller carried
seven handlers with no `@RequirePermissions`. Do not resurrect it —
`docs/15-ai-context/routing-flagship-streams/05-r4-cost-budget-intelligence.md`
is marked SUPERSEDED with the reasoning.

What routing-service keeps is **model prices** and **metering its own calls**.
It does not decide whether a user may spend.

## `GET /router-models/costs/catalog` — the only view of what a model costs

`ModelCostVersion` had a publish API and no way to READ the whole picture:
`GET /router-models/costs` lists only the rows that EXIST, which is exactly the
models that are not the problem. An operator could not see the 161 of 170
exposed models that have no price and are therefore charged at the provider's
dearest known rate.

`ModelCostCatalogService.listCatalog()` joins `RouterModelRegistry` (via the new
`RouterModelRegistryRepository.listCatalogEntries()`, a narrow
provider/modelKey/displayName projection that skips REMOVED rows) with the rate
`ModelCostService.getSnapshot` actually resolves.

- **It owns no resolution logic.** Every rate comes from the same `getSnapshot`
  the wallet calls, so the table can never disagree with what a user is charged.
  A second implementation would drift the moment an alias rule changed.
- **`pricingSource` is READ BACK from the snapshot**, in
  `utilities/model-cost-catalog.utility.ts`. Order is load-bearing:
  `isFallbackRate` is checked FIRST, because a fallback snapshot is another
  model's row wearing this model's identity and every other field looks like a
  published price. Then `version === 0` (nothing was read — local compute or
  nothing), then a half-priced row, then a key mismatch (`DATED_FAMILY`).
- **Batched, not fired all at once.** `MODEL_COST_CATALOG_BATCH_SIZE = 16`:
  ~166 models × 1–3 queries would ask a CPU-sized Prisma pool for several
  hundred connections on the admin's first page load.
- Gated like `POST`, not like the public read: one response carries the whole
  provider rate card, and a rate is a margin input.

Money crosses the wire as `number` micro-USD. BigInt cannot be JSON-serialised;
`toModelCostSnapshot` is the single conversion boundary.

**An empty registry is an OPERATOR condition, not an empty price list.** The
catalogue is built from `RouterModelRegistry`, which is populated by model
DISCOVERY — not by configuring a connector. A production install ran with 0
registry rows, so this endpoint returned `[]`, the admin price page was blank,
and its copy said models "appear here once a connector has been synced", which
implies it happens by itself. Every paid model was unpriced and refused.
`listCatalog` now logs a warning naming `POST /routing/models/discovery/run`,
and the admin empty state links to `/models/discovery`.

Reached from the edge through `location /api/v1/router-models` in
`infra/nginx/locations.conf` (and the distributed template) — these controllers
mount at `router-models/*`, NOT under the `routing/*` prefix nginx already
proxied, so without that block the route 404s in Docker while working on
`localhost:4004`. `/api/v1/internal/router-models` stays unproxied on purpose.

## File requests in every mode (ADR-119)

- `dispatchByMode` runs `detectExplicitModeFileRequest` before every non-AUTO
  handler. A file request keeps its mode; MANUAL_MODEL adds `fileWriter` (the
  user's provider/model), published on `message.routed`.
- Skipped for Runtime V2 (`RoutingContext.runtimeV2`), for a manual image or
  file provider, and for MANUAL_MODEL without a model (AUTO detects itself).
- **An explicitly picked image-output model is honoured (pack §90).**
  `resolveManualPick` maps a chat-connector image model (`GROK/grok-imagine-image`,
  `GEMINI/models/gemini-*-image`, `OPENAI/gpt-image-1`) to its own `IMAGE_*`
  provider — with or without image keywords, `models/` dropped. Never replace
  it with the "best" image provider: the user is billed for what routing picks.
  Only a picked CHAT model asking for an image goes to the best image provider.
  The predicate is `@claw/shared-utilities` `resolveImageCapabilityProvider` —
  the same one chat-service applies; never fork a local copy.
- `detectFileIntent` is Unicode-aware (`Intl.Segmenter`) with create/delivery
  verbs, negations and the word "file" in all 13 UI locales. Ambiguous format
  names stay SOFT and only pdf/docx/xlsx/xls/pptx/csv count as a bare leading
  word — see rule 51 §9–12 before adding a word.

## Assistant model role VISION_HELPER (ADR-120 batch 5, 2026-09-25)

`AssistantModelRole.VISION_HELPER` names the vision models chat-service uses to
describe an attached image for a lane whose model cannot see. Admin-managed on
the Smart Router "Assistant models" tab like `RESEARCH_GATE` and `FILE_WRITER`
(rule 51 item 7: a helper model gets a role, never a constant).

- **Migration**: `20260925150000_add_vision_helper_role`
  (`ALTER TYPE "AssistantModelRole" ADD VALUE IF NOT EXISTS 'VISION_HELPER'`).
  Deploy it before the new image boots, or `seedOnce` fails on an unknown label.
- **Seed** (`assistant-model-seed.constants.ts`, fills the role only while it
  has no rows): `GEMINI gemini-2.5-flash` order 1, `OPENAI gpt-4.1-mini`
  order 2, both enabled, `timeoutMs` 30 000, `maxTokens` 1 024. chat-service
  skips any candidate the connector catalog does not mark vision-SUPPORTED, so
  an unconfigured provider is simply not tried.
- **Endpoints**: unchanged — `GET/PUT /routing/assistant-models/VISION_HELPER`
  (admin) and `GET /internal/assistant-models/VISION_HELPER/candidates`.
- Metering happens in chat-service (`PaygSurface.VISION_HELPER`), not here.
- Runbook: [`skills/add-a-helper-model-role.md`](../../skills/add-a-helper-model-role.md).

## AUTO ranks by modality fit (multimodal batch 8, rule 51 item 13)

chat-service sends `attachmentMimeTypes`, `requiredModalities` and
`transformableModalities` on `message.created`
(`parseAttachmentModality` validates: ≤ 10 mime types, known values only,
transformable ⊆ required). They land on `RoutingContext` and reach
`selectCloudRouterCandidates` through `CloudRouterEligibilityManager`.

- Fit per deployment (`modalityFitOf`, pure): `DIRECT` reads every required
  modality (definition `modalitiesIn`, synced from connector-service;
  `ModelDeployment.supportsVision` overrides for images) · `TRANSFORMED`
  misses only transformable ones · `DEGRADED` misses one chat cannot transform.
- Order: exposure/health/plan filters FIRST (unchanged), then tiers DIRECT →
  TRANSFORMED, each with the old round-robin (ACTIVE first, one model per
  provider). DEGRADED is offered only when nothing else survived — AUTO never
  goes dark. No attachments → every row DIRECT → identical order.
- The cloud router prompt gets an `ATTACHMENTS:` line and a fit note per
  candidate; the decision gets `modalityFit:direct|transformed|degraded` in
  `reasonTags`. `routerModel` provenance and the plan gate are untouched.
- Every AUTO path ranks by fit (2026-09-29). The cloud router ranks its
  candidates before it picks; the keyword capability router, privacy-local,
  Ollama-assisted, category and heuristic paths pick first, then
  `RoutingManager.withModalityFit` → `CloudRouterEligibilityManager.rankDecisionByModalityFit`
  → pure `rankDecisionByModalityFit` stable-sorts `[selected, ...fallbackChain]`
  by the same `modalityFitOf` tiers. Nothing is removed (chat still transforms);
  a demoted pick adds `modality_fit_reranked`, every ranked decision adds
  `modalityFit:<fit>`, and one log line names the before/after pick and fit.
  Entries are keyed with `catalogMatchKey` (`local-ollama` → `OLLAMA`); a model
  with no catalog row ranks as "no known modality". No attachments → no catalog
  read, decision untouched. Image/file generation and `UNAVAILABLE` are never ranked.
- `findRoutableForCloudRouting` now also selects `supportsVision` and
  `definition.modalitiesIn`.

## Image-generation model ids (2026-09-25)

`IMAGE_MODEL_OPENAI` in `src/modules/routing/constants/routing.constants.ts` is
`gpt-image-1` — `dall-e-3` is retired for new OpenAI keys and image-service no
longer runs it. It must match image-service's `IMAGE_MODEL_OPENAI`. The
`IMAGE_PROVIDER_OPENAI` rule in `provider-inference.constants.ts` lists
`gpt-image` / `chatgpt-image` and sits ahead of the chat `OPENAI` rule
(`startsWith: ['gpt']`), otherwise a manual `gpt-image-1` pick is inferred as a
chat model.

## Assistant model role TTS_VOICE (multimodal batch 9, 2026-09-25)

`AssistantModelRole.TTS_VOICE` names the voice models chat-service uses for
"Read aloud" (text-to-speech of a reply).

- **Migration** `20260925230000_add_tts_voice_role`
  (`ALTER TYPE "AssistantModelRole" ADD VALUE IF NOT EXISTS 'TTS_VOICE'`).
- **Seed (changed 2026-12-24)**: none. An EMPTY role means chat-service reads aloud with the AUDIO_AUTO speech list
  (image-service media settings: Grok, ElevenLabs through OpenRouter, then Google). Rows saved here decide instead.
  Providers accepted: `GEMINI`, `GROK` (`grok-tts`), `OPENROUTER` (`vendor/model`), `OPENAI` (closes 2027-01-06).
  Migration `20261224180000_tts_voice_default_to_speech_chain` deletes the two old seeded rows (Gemini
  `gemini-3.8-flash-lite-tts` order 1 + OpenAI `tts-1` order 2, both enabled, nothing else) so an untouched role becomes empty;
  any other list is an administrator's own order and stays. Old seed, for the record: Gemini then OpenAI `tts-1`, 60 s, `maxTokens` 16,384.
- **Prices** (model-cost seed **v6**, `model-cost-list-prices-2026-v6`): `tts-1`
  `ttsPerCharacterMicroUsd` 15 ($15 / 1M chars), `tts-1-hd` 30, Gemini
  `gemini-2.5-flash-preview-tts` $0.50 / 1M input + $10 / 1M output tokens
  (OpenAI + Google pricing pages, owner-supplied 2026-09-25). `gpt-4o-mini-tts`
  deliberately unpriced (no usage to settle on — blocked, and chat skips it).
- **Endpoints**: unchanged — `GET/PUT /routing/assistant-models/TTS_VOICE`
  (admin) and `GET /internal/assistant-models/TTS_VOICE/candidates`.
- Metering happens in chat-service (`PaygSurface.TTS`), not here.

## Image edit intent (rule 51 item 18, 2026-09-26)

`imageIntentOf(context)` = `classifyImageIntent` (`@claw/shared-utilities`)
when `attachmentMimeTypes` holds an image, else the generation detector.
EDIT goes to `buildImageEditDecision`: the first HEALTHY provider in
`imageEditProviders()` (reason tags `image_edit`, `reference_image`; fallback
chain filtered to edit-capable; LOCAL_ONLY / PRIVACY_FIRST use SD only). None
healthy: the first edit provider anyway, so image-service answers
`IMAGE_EDIT_UNAVAILABLE` honestly. MANUAL_MODEL: `editCapablePick` keeps an
edit-capable picked image model (dall-e-3 becomes gpt-image-1) and moves a
pick that cannot edit (Grok, ComfyUI), only for an EDIT; plain generation
keeps rule 51 item 17. ANALYZE with an image never becomes an image job. The
keyword tables (`IMAGE_KEYWORDS`, image-detection.constants.ts) moved to
`@claw/shared-utilities` (`IMAGE_GENERATION_*`); `ImageDetectionManager`
delegates. Tests: `routing.image-edit.spec.ts`.

## Generation intent reads the request, not the material (2026-09-29, rules/57 item 10)

Both detectors scan `generationRequestText(message)` (`@claw/shared-utilities` `generation-request/`), not the raw message: negated clauses are removed in the 13 locales ("DO NOT generate an image…"), a pasted document (>= 1,500 chars, or >= 2 markdown headings and >= 600 chars) contributes only its first paragraph and a last paragraph that says "above", and a "save this as memory/context" command (`detectSaveToContextIntent`) is never a generation. `detectFileIntent` returns `none` when the filtered text is empty. Tests: `utilities/__tests__/file-intent-pasted-pack.spec.ts` and shared `generation-request/__tests__`.

## Enforced-local domains need a healthy Ollama (2026-09-29, rules/57 item 14)

`handleAuto` keeps medical/legal/finance/privacy content on local-ollama only when `isRuntimeHealthy('OLLAMA', context)` is true. With no healthy runtime (production has no ollama-service) the domain is downgraded with a WARN and the turn goes cloud router → `applyHeuristicRules` (best available cloud), never `detectCategoryRoute`/the Ollama router, which would pick local again. Test: `routing.manager.spec.ts` "privacy-enforced routing with no reachable local runtime". German and Chinese generation phrases were added to `IMAGE_GENERATION_KEYWORDS` as verb+noun phrases only.

## A model named in the prompt, and image intent (2026-10-03, rule 51 items 20-21)

`managers/named-model-request.manager.ts` + `utilities/named-model-request.utility.ts` + `constants/named-model-request.constants.ts`.
Catalog read is routing's own (`ModelDeploymentRepository.findRoutableForCloudRouting`); no directive word means no read.
`RoutingManager` takes it as its 10th constructor argument; specs that build it by hand pass a mock with `resolve`.
Image-intent tables are in `@claw/shared-utilities` (rebuild its `dist` before routing specs see a change).

## Plan model cost-class gate

AUTO routing filters primary and fallback candidates through the plan's `allowedCostClasses`. This class set is an upper bound even when an explicit model row exists; unknown classes are excluded. Canonical model cost classes come from router-model pricing. See [plan and quota specification](../../docs/06-data/plan-and-quota-specification.md#5-model-access).

**A model routing chose is never published off the plan (2026-11-30).** `applyPlanModelGate` returns an
`unsatisfiable` decision unchanged; chat-service dials a web AUTO decision without asking the plan again, so it was
answered by a model outside the plan. When `mustHonourPlan` (every mode but `MANUAL_MODEL`, and the event carries a
restricting plan), `PlanUnsatisfiedDecisionManager` takes the first eligible model (plus at most 3 as fallbacks), else
publishes `UNAVAILABLE/NONE`, empty chain, `routingRefusalCode=MODEL_NOT_ALLOWED_FOR_PLAN`. A local pick is never
swapped for a cloud model. **A picture route is gated like any model (2026-12-31)**: routing names a real `IMAGE_*` model
there, so it is checked as an automatic pick (unless it is the user's own pick, `isUserPick`), priced under its connector,
and never replaced by a chat model. Do not widen the exceptions: video and file routes (`isCapabilityRoute`; they name no
model, image-service and chat-service gate them) and events with no mode and no list. `ALLOW_ALL` and `LEGACY_UNRESTRICTED` are both
unrestricted (`isUnrestrictedPlanMode`). The gate matches by `modelMatchKey` and prices `local-ollama` as `OLLAMA`.
Test: `routing.plan-gate.spec.ts` (real consumer and `RoutingManager`).

The candidate SET (cloud-router eligibility, picked-model substitutes, named-model requests) reads the plan through `managers/plan-routing-access.manager.ts` only. A cost-class plan carries the deny-all key in `allowedModels`, so reading the list alone offered Free and Starter users nothing (`eligible=0`, fixed 2026-11-23, ADR-161 amendment). Never read `context.allowedModels` directly in a new candidate path.

`POST /internal/router-models/costs/classes` (service token, ADR-198) resolves up to 300 `{provider, model}` pairs to a cost class through `ModelCostService.getSnapshot`, so decorated ids, dated snapshots and the provider fallback behave as on send. It returns the class band only (null = unpriced), never a rate. With an optional `freeModelPriceCap` (micro-USD per million output tokens, ADR-162) each answer also carries `aboveFreeCap: true|false`, priced from the same snapshot auth-service charges; absent or null adds nothing. chat-service's model picker list is its only caller.

## Media-output models (2026-10-31)

Registry rows for image, video and audio generation models carry `IMAGE_OUTPUT` / `VIDEO_OUTPUT` / `AUDIO_OUTPUT` in `modalitiesOut` (set by the connector snapshot; backfilled by migration `20261031120000_media_output_modalities`, which also adds the five xAI `grok-imagine-*` rows under provider `GROK`; the seed carries them too). They are NOT offered for chat completion: `selectCloudRouterCandidates` drops them via `isMediaOutputModel`, and `findExecutionCandidates` excludes media modalities unless `requiredModalitiesOut` names one or `includeMediaOutput: true` is passed (pickers, media-tool targets).

Cost seed v15 (`model-cost-list-prices-2026-v15`): media prices checked 2026-10-31 (Gemini/OpenAI image tokens, Grok Imagine per image, Veo per second, aggregator sourced), plus audio rows mirroring image-service's `AUDIO_PRICE_TABLE`: `gpt-4o-mini-tts`, `gemini-2.5-pro-preview-tts`, `gemini-3.1-flash-tts-preview` on tokens; `lyria-3-clip-preview`, `lyria-3-pro-preview`, `lyria-3.5` per song in `imagePerUnitMicroUsd` (a song is metered as `imageUnits: 1`; `PaygSurface` has no per-song unit).

`classifyMediaOutputModel(model, connector?)` (`media-output-model/`, with `audio-output-model/` and the image/video pattern tables) maps a model id to IMAGE / VIDEO / AUDIO (speech or music) by pattern, never by provider-named code. Add a new family by extending a pattern table. The browser cannot import the package root, so `apps/claw-frontend/src/constants/image.constants.ts` mirrors the image and audio patterns; keep them in step.

## Cost seed v16 (2026-11-01)

Gemini video is `gemini-omni-1.1-flash` (Interactions API, about $0.10/s, routing seed v16). Google shut Veo 3.1 down on 2026-10-22; image-service walks a refused Veo pick to Omni. The v16 seed adds the `gemini-omni-1.1-flash` per-second row; the Veo rows stay for old receipts. `gemini-omni` is excluded from chat substitutes like Veo.

## Cost seed v17 (2026-11-01)

Gemini Nano Banana 2.1 (`gemini-nano-banana-2.1`) is a priced image model: input $1.50/M, image output $30/M (1K image $0.0336, 2K $0.0504, 4K $0.113), routing seed v17, source ai.google.dev/gemini-api/docs/pricing read 2026-11-01. The v17 seed adds its token-priced row.

## Model visibility for the admin diagnostic (2026-11-22)

`GET /internal/router-models/visibility?provider=&model=` (`ModelVisibilityInternalController`, service token)
returns `{ inRegistry, lifecycle, isRouterOnly, costClass }` for one model, the routing half of
connector-service's "Why hidden?" diagnostic. `ModelVisibilityService` reads the registry row and
`resolveCostClasses` (the picker's own class path), so it cannot disagree with the picker. Query params, not
path params: Gemini keys carry a slash.

## Rate-card routes are admin-only (2026-11-02)

`GET /router-models/costs`, `GET /router-models/costs/:provider/:model`, `POST /router-models/costs/estimate` and `POST /router-models/costs/price` return provider rate cards, which rule 37 keeps off every user surface. They were guarded only by the global auth guard, so any signed-in user could read them through the edge. They now carry `@Roles(ADMIN)` and `@RequirePermissions(ADMIN_MODELS_MANAGE)` (live check on the dev stack: a free user gets 403, the admin 200). The picker path is `POST /internal/router-models/costs/classes` behind the service token and returns bands only.

## Internal routes need the service token (security audit 2026-11-27, rules/68)

Every controller under `internal/...` here has a class-level `@UseGuards(ServiceTokenGuard)` (`@Public()` only lifts the
user JWT), and every call this service makes to another service's internal route sends
`Authorization: Service <INTER_SERVICE_AUTH_TOKEN>`. The repo test `tools/__tests__/internal-controllers-guarded.test.mjs`
fails on an unguarded internal controller. An anonymous call to a sibling's internal route now gets 401.

## HARNESS_COUNCIL assistant-model role (ADR-223, 2026-11-27)

A fifth assistant-model role (migration `20261127170000_add_harness_council_role`). Unlike the others (tried in order),
chat-service asks ALL its enabled entries in parallel and merges the votes. Seeded once by
`AssistantModelService.onModuleInit` (fills an empty role only): `beam`, `deepseek-v4.1-flash`, `mimo-v2.6-flash`,
`minimax-m3.1-flash` on `OLLAMA_CLOUD`, 10 s, 700 tokens. Same admin routes and permission as the other roles; an empty
role is refilled on the next boot, so switch members off rather than deleting them all.

## Model size: parameter counts (ADR-234, 2026-11-28)

`RouterModelRegistry.parameterCountBillions` / `activeParameterCountBillions` (migration
`20261128120000_add_model_parameter_counts`; `Decimal(9,3)`, billions, NULL = the maker publishes none).

- **A count is never invented.** Order: a local runtime's own report (`UpstreamModelSnapshot.parameterCount`, parsed by
  `parseParameterCountText`), then `PUBLISHED_PARAMETER_COUNT_RULES` (`constants/model-parameter-count.constants.ts`:
  EXACT normalised keys, each rule names the maker page it was read from, `:latest` is never listed because Ollama's
  default tag is often a small model), then the count a maker's own model name states for `PARAMETER_NAMING_FAMILIES`.
  A dated sibling is not assumed to share its base model's size: DeepSeek V3-0324 / V3.1-Terminus / V3.2 / R1-0528,
  GLM-4.7 and MiniMax-M2.1 were checked against the makers' cards and left NULL. Closed models are absent on purpose.
- **Adding a rule**: find the number on the maker's own page, add the exact keys and the page URL, add the key to
  `model-parameter-count.utility.spec.ts`, bump `MODEL_PARAMETER_SEED_VERSION` so `ModelParameterSeedService` applies it to
  rows that already exist. The sync fills every later row from the same table. No regex in a rule: the security lint
  rejects nested quantifiers and a pattern matches siblings nobody checked.
- **Only fills a gap.** The seed and the sync never overwrite an admin value; `parameterCountBillions` and
  `activeParameterCountBillions` are in `OVERRIDE_MANAGED_FIELDS`, a pinned total stops the sync from writing the active
  share, and the seed skips local rows (the runtime is the truth for its own file) and pinned rows.
- **`GET /routing/model-sizes`** (`ModelSizeController`, `MODEL_USE_ALLOWED`, size only, no price) is what the
  frontend pickers join on `(provider, modelKey)`; the window uses the same precedence as the internal `context-window`
  route. Keep it free of rates (rules 28, 37).
- **PATCH is partial again (fixed 2026-11-28)**: zod's `.partial()` keeps `.default(...)` values, so a `PATCH` that named
  one field also wrote `isLocal: false`, `lifecycle: ACTIVE`, `qualityTier: B` and the other defaults.
  `updateRouterModelSchema` is now built with `updateSchemaOf` (`src/common/utilities/zod-update-schema.utility.ts`),
  which strips every default. Use it for any new update DTO derived from a create schema.

## Cost seed v18: Google's December 2026 changes (2026-11-29)

- From 2026-12-01 Google answers `gemini-2.5-pro` with 3.8 Flash and bills 3.8 Flash rates, so its row is
  corrected in place to $1.50/M in, $7.50/M out, $0.15/M cached (the 2027 price; half price until
  2026-12-31, same policy as the 3.x rows). `gemini-2.5-flash` -> 3.5 Flash-Lite needs no price change.
  `gemini-2.5-flash-lite` stays; its audio rate is v19 below.
- `gemini-3.8-flash-tts` $1/$18 and `gemini-3.8-flash-lite-tts` $1/$12 (2027 price). The TTS_VOICE default
  is the Lite one (closest in price to the 2.5 preview). Migration
  `20261129130000_move_tts_voice_to_gemini_38` moves only a row still holding the old default.
- The 2.5 / 3.1 preview TTS models shut down 2026-12-18: they are in
  `RETIRED_MEDIA_MODEL_KEYS_BY_PROVIDER`, so a sync that no longer lists them lets them go REMOVED.
- Source: ai.google.dev/gemini-api/docs/pricing and /deprecations, read 2026-11-29.

## Assistant model role RESEARCH_VALIDATION (ADR-252, 2026-12-01)

research-service asks the first dialable model of this role which sentences of different sources state the same or
the opposite point. **Not seeded: empty = off.** `replaceRole` refuses providers the caller cannot dial
(`ASSISTANT_ROLE_DIALABLE_PROVIDERS`: Gemini and Ollama Cloud) with 400 `ASSISTANT_MODEL_PROVIDER_NOT_SUPPORTED`.
Migration `20261201180000_assistant_role_research_validation`; deploy before research-service.

## Assistant model roles RESEARCH_PLANNER and RESEARCH_NOTES (Deep research, 2026-12-17)

Two admin-picked roles for Deep research, stored and shown exactly like RESEARCH_VALIDATION. **Seeded once, only into an empty role**
(`gemini-3.1-flash-lite`, then `gemini-2.5-flash`, both priced, so the money cap can be checked; an admin's own rows are kept, but a role left empty is filled again at the next boot, so to stop a step use the research settings `research.deepPlanner.enabled` / `research.deepNotes.enabled`) (planner: the code writes the queries itself; notes: pages stay plain sources). The planner reads
only the topic and focus and returns queries, languages and countries; the notes model writes a short note per
studied page (page text is untrusted). research-service uses the first dialable model; both dial Gemini and Ollama
Cloud only (`ASSISTANT_ROLE_DIALABLE_PROVIDERS`). Cost falls on the platform inside the job's money cap.
Migration `20261217120000_assistant_roles_research_planner_notes`; deploy before research-service.

## Assistant model role RESEARCH_GATE: Gemini is the last backup (2026-12-24)

On 2026-12-23 every Ollama Cloud model answered 429 for about 50 minutes; chat-service's gate could dial only Ollama,
so live web search and the thinking lines stopped for everyone. `ASSISTANT_ROLE_DIALABLE_PROVIDERS` now lets
`RESEARCH_GATE` hold `OLLAMA_CLOUD`, `OLLAMA` **and `GEMINI`** (`HARNESS_COUNCIL` stays Ollama only: the council dials in
parallel and has no backup slot; OpenAI and the rest are still refused with 400 `ASSISTANT_MODEL_PROVIDER_NOT_SUPPORTED`).
**No seed row**: the admin adds Gemini as the LAST enabled entry (an order after every Ollama model), chat tries the list
in order, so Gemini runs only when each earlier model failed. The platform pays that call and records it (chat-service
`ResearchGateGeminiClient`, auth-service's unbilled-token record). Suggested row: provider `GEMINI`, a lite alias
(`gemini-3.1-flash-lite`), timeout 6000, max tokens 256. Spec: `assistant-models/services/__tests__/assistant-model.provider-guard.spec.ts`.
The admin page's picker (`ASSISTANT_ROLE_PICKER_RULES` in the frontend) offers the same three providers.

## Audio input rate (cost seed v19, 2026-11-29)

`ModelCostVersion.audioInputPerMillionMicroUsd` (migration `20261129140000_add_audio_input_rate`, NULL = the
input rate). Seeded for the models Google prices apart: `gemini-2.5-flash-lite` $0.30 (text $0.10),
`gemini-3.1-flash-lite` $0.50 ($0.25), `gemini-3-flash-preview` $1.00 ($0.50). A provider price sync carries
the active audio rate over; an admin publish without it keeps it too (only an explicit `null` clears it, and the
same holds for every rate and the cost class). The Model Prices form (2026-11-29) now has the audio
field and sends it with every publish, and `GET /router-models/costs/catalog` rows carry it (null = the input rate).
Cached audio has its own rate since 2026-11-30 (below).

## Text is read in one pass, never by a backtracking pattern (2026-11-29)

A pattern with a quantified tail (`\s+...$`, `[\s,;:-]+$`, `\{[\s\S]*\}`, `\d+\.?\d*`) is retried from every position inside
a long run, so its cost grows with the square of the run. A chat message, a model reply or a model name of 100,000
characters of one symbol held the event loop for seconds (200,000 characters: 12 to 20 s, measured 2026-11-29). The
reachable spots now use linear code with the same results; each has a parity test (the old pattern against the new code on
thousands of small generated texts) and a 200,000-character hostile test that must answer in under 500 ms.

| Where                                                             | Now                                                                                                                                                                  |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "use grok to ..." cut out of a chat message                       | `named-model-directive-span.utility.ts` (+ `named-model-remainder.utility.ts`, `edge-trim.utility.ts`, `case-fold.utility.ts`, `named-model-directive.constants.ts`) |
| Catalog model-id decorations (date stamp, "latest", "preview")    | `named-model-id-decoration.utility.ts` (`modelIdDecorationSteps`)                                                                                                    |
| JSON object inside a model reply (planner, intent, Ollama router) | `outerBraceSpan` (`common/utilities/brace-span.utility.ts`)                                                                                                          |
| Base URLs                                                         | `trimTrailingSlashes` (`common/utilities/trailing-slash.utility.ts`)                                                                                                 |
| File-intent word edges                                            | `trimEdgeCharacters`                                                                                                                                                 |
| Parameter sizes ("70b", "671B (37B active)", "17b-16e")           | `router-models/utilities/parameter-size-scan.utility.ts`                                                                                                             |

- **Do not write a new pattern with an unanchored or end-anchored quantified tail over user, web or model text.** Use an
  index search, a character loop from the end, or a bounded quantifier, and add both tests.
- `NAMED_MODEL_DIRECTIVE_PATTERN` is a literal (the lint rejects a pattern built at run time) with "the" and "model" as one
  alternation, not two `?` groups (the lint rejects a quantified group inside a quantifier). The words in it must equal
  `NAMED_MODEL_DIRECTIVES`; `named-model-directive-span.utility.spec.ts` fails when they drift and compares its matches with
  the original pattern.
- The runtime size strings are read by the frontend too (`apps/claw-frontend/src/constants/model-scale.constants.ts`,
  `utilities/runtime-size-text.utility.ts`). Both accept the same text: spaces, a number (`12`, `7.6`, `1.`), spaces, one of
  `k m b t` in either case, and for the active share `active` then `)`. Keep them in step.

## Price correctness (2026-11-30)

- **An empty value is never a rate.** `publishModelCostSchema` has no `z.coerce`: `Number('')`, `Number('  ')`,
  `Number(false)` and `Number([])` are 0, so a blank value published a free rate. A rate is a number or a digit
  string; anything else is a 400. Free is written `0`. `null` still clears, an omitted rate is still carried over.
- **A first price sets the class** (ADR-344): `routing.access*` settings, per kind of price; never a literal in a
  publish path. A first row never gets less than the alias row it was billed from. `ModelCostService` reads the lines
  (`readAccessClassEdges`); `RouterModelsModule` must keep importing `TunableSettingsModule`. Seed data keeps the frozen
  lines in `model-cost-seed-aggregators.constants.ts`.
- **Media models are not priced from a listing.** An id that classifies as media output once its vendor prefix is
  removed (`google/gemini-3-pro-image`) answers `NOT_A_TOKEN_MODEL`: the list's `completion` is the TEXT output
  price, and the image output price is up to 20 times it. A model with no row stays unpriced, so it is refused. A row
  published before this change stays until an administrator retires or corrects it.
- **Cached audio rate**: `cachedAudioInputPerMillionMicroUsd` (migration `20261130120000_add_cached_audio_input_rate`,
  NULL = the cached input rate, then the input rate). Same carry-over rules as every rate. Seed v20 sets it for
  Gemini 2.5 Flash-Lite, 3.1 Flash-Lite and 3 Flash preview. Rate-card figures are in
  [the routing service guide](../../docs/04-backend/service-guide-routing.md#price-correctness-2026-11-30).

## Long-prompt tier and cost seed v20 (2026-11-30)

[Guide](../../docs/04-backend/service-guide-routing.md#long-prompt-price-tier-2026-11-30) ·
[before/after table](../../docs/changes/2026-11-30-production-price-corrections.md).

- Four nullable `longContext*` columns. Settlement and hold both go through `@claw/shared-utilities`; never price a
  prompt from the base columns by hand.
- A price correction is a row in `model-cost-seed-corrections.constants.ts` plus a seed version bump. It supersedes
  only an active `SEED` row and **never lowers a cost class**.
- Raising a media row's class removes the model from the image, video and speech tools of Free and Starter
  (chat-service filters media candidates by cost class). That is an owner decision, not a price fix.
- A rate is also looked up under the decorated id (`models/<id>`), last. Add no other way to reach another row.

## Cost seed v21: missing cache-write rates (2026-12-10)

`MODEL_COST_CACHE_WRITE_FILLS_V21` is the only seed step that reaches an administrator override. It fills an EMPTY
cache-write rate (new version, every other field copied) when the input rate still matches. Do not widen it to
replace a value or touch another rate. [Change note](../../docs/changes/2026-12-10-gpt6-cache-write-rate.md).

## Privacy-first never uses a cloud model (2026-11-30)

[Behaviour](../../docs/03-architecture/routing-engine.md#privacy_first).

- Never add a cloud entry, fallback or substitute to a `PRIVACY_FIRST` decision. No local model: refuse with
  `RoutingRefusalCode.PRIVACY_FIRST_NO_LOCAL_MODEL`.
- Anything that runs after the decision (calibration, plan gate, shadow analyzers, replay) must check
  `mustStayOnPremise` (`utilities/local-only-routing.utility.ts`) before it may touch the prompt or the pick.
- "A local model" excludes `:cloud` / `-cloud` tags, and is read fresh from the installed list.

## Forced password change (ADR-265)

- A caller who still has to change their password gets 403 `PASSWORD_CHANGE_REQUIRED`. The global
  exception filter keeps that code (`pickPasswordChangeRefusalCode`); do not drop it when editing the filter.

## A model is picked from the chat dropdown, never typed (rules/71)

A setting here that names a model is chosen in the UI with the chat dropdown (`ModelPicker`), never a text box or a
list built by the screen, and the route that saves it checks the model against the connector catalogue, not only its
shape. Steps: [`skills/pick-a-model-with-the-chat-dropdown.md`](../../skills/pick-a-model-with-the-chat-dropdown.md).

## Account deletion (2026-12-12)

A `RoutingDecision` keeps up to 2000 characters of the prompt (`messageContent`) and had no owner. It now records
`userId` (set from the `message.created` event; migration `20261212090000_routing_decision_user_id`, nullable, indexed).
`modules/account-deletion` subscribes to `user.deleted` (re-published at +1 h and +24 h) and, in transactions of 200
decisions, deletes the user's decisions with their replay cases, feedback and outcome records (also matched by the thread
of those decisions), provider attempts and candidate scores. Shared configuration stays but loses the name:
`ModelCostVersion.createdByUserId` and `RouterConfiguration.publishedBy` become null, `RouterAdminOverride.setBy` a random
placeholder. **Not covered:** decisions written before the column existed have `userId` null and cannot be attributed.
A failure throws (broker retries, then dead letter); a second run finds nothing and succeeds.

## Admin-tunable settings live here (rule 76, ADR-295, ADR-298, 2026-12-12)

[Guide](../../docs/04-backend/service-guide-routing.md#admin-tunable-settings-rule-76-adr-295-adr-298). routing-service is on
`@claw/shared-settings`: `modules/tunable-settings/` owns the `routing.*` keys, mirroring auth's module.

- **A number an admin may retune is a key in `settings/routing.settings.ts`, not a constant.** Read it where it is used with
  `this.settings.get(routingSettingsRegistry.settings.<name>)` from the injected `CachedSettingsReader` (import `TunableSettingsModule`), never
  in a constructor. Today: `cbFailureThreshold`, `cbFailureWindowMs`, `cbOpenDurationMs` (dangerous), `plannerTimeoutMs`,
  `plannerMaxAttempts`, `semanticAnalyzerTimeoutMs`, `semanticAnalyzerMaxAttempts`, `cloudRouterMaxCandidates` (5 to 100, default 30, read by
  `CloudRouterEligibilityManager` where the router's candidate list is cut). Their old constants are gone; each `default` is the
  old value, pinned by `routing.settings.spec.ts`. **Every key fails to its default**: a router that refused to route because a table was
  unreadable is a worse outage than the old numbers.
- **Routes are `/api/v1/routing/tunable-settings`** (not `admin/...`, which nginx sends to auth): `GET` list and `GET :key/history` need
  `ADMIN_SYSTEM_VIEW`; `PUT` and `DELETE :key` need `ADMIN_SETTINGS_MANAGE`, a written reason and `expectedVersion`. Out of bounds is a 400,
  never clamped.
- **The boot seeder is `INSERT ... ON CONFLICT DO NOTHING`.** Never turn it into an upsert: a deploy would overwrite what an admin set.
- **`routing.syncedPriceMaxChangeFactor`** (2 to 20, default and maximum 20, Dangerous, Refuse, NextRun) is a tighten-only guard read once per sync
  run by `RouterSyncManager` and passed to `applyPublishedPrices`; raising it is impossible by design and a repricing beyond it goes through the
  audited admin publish (ADR-299). `npm run tunables:check` freezes the rest.
- **Metrics:** `GET /api/v1/metrics` (`modules/metrics`, internal only, no nginx route), series `claw_routing_settings_*`, scrape job
  `claw-routing-settings`, alerts in `infra/prometheus/rules/routing-settings.rules.yml`. A value is never a label or a log field.

## Assistant model role DEEP_RESEARCH_WRITER (ADR-307, 2026-12-17)

The model that writes a Deep research report when the one the user picked fails, and when the chat is on Auto. Admin orders it on the Smart Router "Assistant models" tab (shared ModelPicker). Seeded once per role with two Ollama Cloud models. chat-service reads `/api/v1/internal/assistant-models/DEEP_RESEARCH_WRITER/candidates`, caches it (`chat.deepResearchWriterListCacheMs`) and keeps only what the user's plan may use. An empty list means Auto chats cannot start Deep research. Migration: `20261217120000_assistant_role_deep_research_writer` (enum value only).

## Cost seed v22: sized video prices, per-unit prices in the form (2026-12-24)

- Seed v22 (`model-cost-seed-media.constants.ts`, other agents add rows there) holds sized video rows keyed `<model>@<height>p` (`gemini-omni-1.2-flash`, `grok-imagine-video`, `-1.5`, `-1.5-lite`), lyria-4, OpenRouter speech, transcription and decision rows. Seeds only fill gaps: a row an administrator has published (source not SEED) is never retired or overwritten; the corrections retire SEED rows only.
- An unseeded sized key falls to the dearest priced row of its media family (`isFallbackRate`), never to free; with no sibling the model is UNPRICED and refused. A dated snapshot id prices through its family row (`claude-haiku-4-5-20251001` through `claude-haiku-4-5`, $1 / $5; no second row is seeded because it would drift from the family row when an admin edits it).
- `isPriced` of a snapshot is `hasUsablePricing(rates)` (token pair OR any per-unit price), so a per-unit-only row published from the admin form is priced. The catalogue (`ModelCostCatalogRow`) returns the six per-unit fields (`imagePerUnitMicroUsd`, `videoPerUnitMicroUsd`, `audioPerUnitMicroUsd`, `ttsPerCharacterMicroUsd`, `searchCallPerUnitMicroUsd`, `toolCallPerUnitMicroUsd`), so the form prefills them; a publish that leaves one out keeps the replaced version's price. The seventh, `codeRunPerUnitMicroUsd` (column `code_run_per_unit_micro_usd`, migration `20261224120000_model_cost_code_run_rate`), is the price of one provider-run code execution, apart from plugin tool turns (`toolCall`) and search: null = none published, 0 = a known zero (Gemini bills tokens only). It rides on the cost snapshot, the catalogue and the publish DTO, but is not part of `isPriced`. Seed v22 fills it (and the search rate) per vendor on rows that lack it (`model-cost-seed-tool-rates.constants.ts`).
- The 20% media margin is NOT here: routing stores vendor prices only; auth-service adds the margin (see its CLAUDE.md).
- Tests written, not run on Windows: `__tests__/model-cost-per-unit-priced.spec.ts`.

## Lists grow with the catalogue (2026-12-25)

A lookup that takes many models reads a provider's price list once, not once per model (`readOnce` in
`resolveCostClasses`): 300 unpriced models took 37 s against 3000 price rows, and 0.4 s after.

## Imports and syncs of thousands of models (2026-12-25)

`importModels` writes the whole catalogue in one transaction, in batches: it is saved whole or not at all.
The router sync reads once per 200 models, inserts new rows together, only moves the timestamps of unchanged
ones and upserts the rest; a batch that fails is written row by row, so one bad row is skipped as before.
