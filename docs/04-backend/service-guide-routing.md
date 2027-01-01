# Service Guide: claw-routing-service

> Migrations named here with a 14-digit date are Prisma 7 history, in `apps/claw-routing-service/deprecated-prisma7-migrations/`: reference
> only, never run, edit or add to it. The schema is `prisma/contract.prisma` ([ADR-360](../13-adr/adr-360-every-service-runs-on-prisma-8.md)).

## Overview

| Property    | Value                       |
| ----------- | --------------------------- |
| Port        | 4004                        |
| Database    | PostgreSQL (`claw_routing`) |
| ORM         | Prisma 8                    |
| Env prefix  | `ROUTING_`                  |
| Nginx route | `/api/v1/routing/*`         |

The routing service decides which AI provider and model should handle each user message. It supports 7 routing modes, uses Ollama for intelligent AUTO routing, and maintains a history of routing decisions.

The service now also owns router education artifacts: execution outcomes, thumbs-derived feedback records, learned model/topic profiles, and versioned calibration snapshots.

## Database Schema

### RoutingDecision

| Column           | Type        | Notes                                  |
| ---------------- | ----------- | -------------------------------------- |
| id               | String      | CUID primary key                       |
| messageId        | String?     | Associated message                     |
| threadId         | String      | Thread context                         |
| selectedProvider | String      | Chosen provider (e.g., ANTHROPIC)      |
| selectedModel    | String      | Chosen model (e.g., claude-sonnet-4-6) |
| routingMode      | RoutingMode | Mode used for this decision            |
| confidence       | Decimal?    | 0.0-1.0 confidence score               |
| reasonTags       | String[]    | Why this route was chosen              |
| privacyClass     | String?     | Privacy classification                 |
| costClass        | String?     | Cost classification                    |
| fallbackProvider | String?     | Backup provider if primary fails       |
| fallbackModel    | String?     | Backup model                           |

### RoutingPolicy

| Column      | Type        | Notes                             |
| ----------- | ----------- | --------------------------------- |
| id          | String      | CUID primary key                  |
| name        | String      | Policy name                       |
| routingMode | RoutingMode | Which mode this policy applies to |
| priority    | Int         | Higher priority = evaluated first |
| isActive    | Boolean     | Soft enable/disable               |
| config      | Json        | Mode-specific configuration       |

### Router Education Tables

| Table                        | Purpose                                                           |
| ---------------------------- | ----------------------------------------------------------------- |
| `RoutingOutcomeRecord`       | Execution outcome history for routed messages                     |
| `RoutingFeedbackRecord`      | Explicit thumbs feedback signals joined back to routing decisions |
| `RouterModelProfile`         | Learned performance profile per provider/model/task family/topic  |
| `RouterTopicProfile`         | Learned best-route summary per task family/topic                  |
| `RoutingCalibrationSnapshot` | Versioned summary consumed by the router prompt                   |

## 7 Routing Modes

| Mode           | Logic                                                                                                                    |
| -------------- | ------------------------------------------------------------------------------------------------------------------------ |
| AUTO           | Dynamic prompt + category keywords + Ollama router + heuristic fallback                                                  |
| MANUAL_MODEL   | User explicitly selects provider + model (forcedProvider/forcedModel)                                                    |
| LOCAL_ONLY     | Category-aware: coding tasks go to LOCAL_CODING model, reasoning to LOCAL_REASONING, else gemma3:4b                      |
| PRIVACY_FIRST  | Local only; with no local model the turn is refused (`PRIVACY_FIRST_NO_LOCAL_MODEL`), never sent to a cloud model        |
| LOW_LATENCY    | Cheapest priced text chat model the plan, exposure and health allow (catalog price); AUTO if none                        |
| HIGH_REASONING | Dearest priced text chat model the plan, exposure and health allow under the Thorough output-price ceiling; AUTO if none |
| COST_SAVER     | Local if healthy; else cheapest cloud model                                                                              |

## AUTO Mode Deep Dive

AUTO mode is the most complex. It follows a 6-stage pipeline where each stage can short-circuit:

1. **Privacy enforcement** -- 30 privacy keywords scanned; if ANY match, forces local routing (no cloud fallback)
2. **Image detection** -- 70+ exact keywords + 5 detection layers (verb+noun combo, art styles, reference-based, strong nouns)
3. **File generation detection** -- `detectFileIntent` (phrases, extensions, strong/soft format words with create/delivery verbs in 13 locales, a bare leading pdf/docx/xlsx/xls/pptx/csv). Since ADR-119 it also runs before every non-AUTO mode; MANUAL_MODEL keeps the user's model as the file writer (`fileWriter`)
4. **Multimodal capability routing** _(SAR 2.0)_ -- detects audio/video/PDF/OCR/web-search/vision keywords; routes to best healthy cloud provider per capability priority (GEMINI first for most modalities); runs BEFORE category detection to prevent multimodal messages from incorrectly matching local categories
5. **Category detection** -- 1650+ keywords across 33 capability classes; maps to LocalModelRole and finds installed model
6. **Ollama router call** -- `PromptBuilderManager` builds dynamic prompt with installed models, adaptive insights, learned priors, and router education hints; sends to router model (default: gemma3:4b) with temperature 0 and Zod-validated JSON response
7. **Heuristic fallback** -- if Ollama fails or returns an invalid response, falls back to cloud priority order or local

## Dynamic Prompt Builder

The `PromptBuilderManager` builds the router prompt dynamically:

1. Fetches installed models from ollama-service internal API (`/api/v1/ollama/internal/installed-models`)
2. Groups models by category (CODING, REASONING, THINKING, etc.)
3. Only includes healthy and installed models in the prompt
4. Prompt is cached with 5-minute TTL (`PROMPT_CACHE_TTL_MS`)
5. Cache is invalidated on `MODEL_PULLED` and `MODEL_DELETED` events

## Category-Aware Routing

When LOCAL_ONLY mode is used (and in AUTO mode's category detection stage), the service detects task category from message content and maps to the appropriate local model role:

| Category         | Keywords (count) | Sample Keywords                                | Routes To             |
| ---------------- | ---------------- | ---------------------------------------------- | --------------------- |
| Security         | 25               | CVE, XSS, OWASP, pentest, threat model         | LOCAL_CODING          |
| Medical          | 19               | clinical, HIPAA, diagnosis, ICD-10             | LOCAL_REASONING       |
| Legal            | 21               | NDA, GDPR, contract, jurisdiction              | LOCAL_REASONING       |
| Coding           | 100              | typescript, debug, prisma, jest, SOLID         | LOCAL_CODING          |
| Infrastructure   | 33               | terraform, kubernetes, AWS, Lambda             | LOCAL_CODING          |
| Data Analysis    | 33               | pandas, ETL, BigQuery, window function         | LOCAL_REASONING       |
| Reasoning        | 21               | prove, theorem, probability, step by step      | LOCAL_REASONING       |
| Thinking         | 15               | research, deep dive, trade-offs, pros and cons | LOCAL_THINKING        |
| Business         | 30               | KPI, ROI, pitch deck, go-to-market             | LOCAL_FILE_GENERATION |
| Translation      | 12               | translate, localize, i18n, multilingual        | LOCAL_FALLBACK_CHAT   |
| Creative Writing | 26               | blog post, screenplay, tagline, ad copy        | LOCAL_FALLBACK_CHAT   |
| Default          | 0                | Everything else                                | gemma3:4b             |

The order in the table above reflects the detection priority -- security is checked first, creative writing last.

## Complexity Classification (SAR 2.0)

Every routing decision is enriched with automatic complexity classification via `ComplexityClassifierManager`:

| Class   | Criteria                                                    |
| ------- | ----------------------------------------------------------- |
| SIMPLE  | Short (< 30 chars), greetings, single-word queries          |
| MEDIUM  | Standard multi-sentence, single topic                       |
| COMPLEX | Long (> 200 chars), multi-intent, technical depth           |
| EXPERT  | Architecture/medical/legal + multiple complexity indicators |

The `RoutingDecision` record stores `complexityClass`, a structured `explanation` JSON (summary + factors array), and `routingDurationMs`. These are surfaced in the `RoutingTransparency` frontend component under "Why this model?".

## API Endpoints

| Method | Path                          | Description                                                                        |
| ------ | ----------------------------- | ---------------------------------------------------------------------------------- |
| GET    | /policies                     | List routing policies (paginated)                                                  |
| POST   | /policies                     | Create policy (ADMIN)                                                              |
| PATCH  | /policies/:id                 | Update policy (ADMIN)                                                              |
| DELETE | /policies/:id                 | Delete policy (ADMIN)                                                              |
| GET    | /decisions                    | List recent routing decisions                                                      |
| POST   | /evaluate                     | Evaluate routing for a message                                                     |
| POST   | /replay                       | Replay historical decisions against current router                                 |
| POST   | /internal/routing/turn-intent | Turn kind and file request of a send that has no `message.created` (service token) |
| GET    | /education/snapshot           | Latest router education snapshot                                                   |
| GET    | /education/model-profiles     | Learned model profiles                                                             |
| GET    | /education/topic-profiles     | Learned topic profiles                                                             |

`GET /routing/model-sizes` (`MODEL_USE_ALLOWED`, 2026-11-28, ADR-234) lists every live model's context window and
parameter count (`{ provider, modelKey, contextWindowTokens, parameterCountBillions, activeParameterCountBillions }`,
size only, no price); the model pickers join it on `(provider, modelKey)`.

`GET /internal/router-models/visibility?provider=&model=` (service token, 2026-11-22) answers
`{ provider, modelKey, inRegistry, lifecycle, isRouterOnly, costClass }` for one model: the registry row (or none),
its router-only flag and the cost class from `resolveCostClasses` (null = unpriced; a band, never a rate). Its only
caller is connector-service's admin "Why hidden?" diagnostic (`GET /connectors/model-visibility`).

## Events

| Event                        | Direction | Notes                                |
| ---------------------------- | --------- | ------------------------------------ |
| message.created              | Subscribe | Triggers routing decision            |
| message.completed            | Subscribe | Ingests execution outcomes           |
| message.feedback_set         | Subscribe | Ingests thumbs learning signals      |
| message.routed               | Publish   | Sends decision back to chat service  |
| routing.decision_made        | Publish   | Audit trail                          |
| connector.synced             | Subscribe | Updates healthy provider list        |
| connector.health_checked     | Subscribe | Updates provider health status       |
| model.pulled                 | Subscribe | Invalidates prompt cache             |
| model.deleted                | Subscribe | Invalidates prompt cache             |
| routing.model_cost.published | Publish   | Busts auth-service's PAYG rate cache |

`routing.model_cost.published` carries `{ provider, modelKey, version }` and
**never a rate** — a topic exchange is readable by any consumer that binds the
pattern, and a rate is a margin input. auth-service caches a provider rate for
300 s while reserving PAYG credit, so this is what makes an administrator's
repricing land on the next request instead of at the end of the TTL. It is
emitted from `ModelCostService.publish`, and therefore from `applySyncedRates`
exactly when a sync ACTUALLY changed a rate — never on `ADMIN_OVERRIDE_ACTIVE`
or `RATES_UNCHANGED`, so a nightly no-op sync stays silent. The first-boot price
seeder does not publish: there is nothing cached to bust.

## Model cost prices (`ModelCostVersion`)

**A publish keeps the rates it does not mention (2026-11-29).** On `POST /router-models/costs` a number sets a rate, an
explicit `null` clears it, and a rate or `costClass` left out of the body is copied from the version being replaced
(`carryOverRates`, applied inside the publish transaction). A model with no row of its own copies from the row it was
billed from (`models/` prefixed or dated-snapshot id, the same match `getSnapshot` uses), never from the provider
fallback row, which is another model. Input and output are mentioned together, and set or cleared together. The
provider price sync follows the same rule for a first dated or prefixed row, and refuses one (`NOT_A_TOKEN_MODEL`)
when that row is priced per unit. `currency`, `localComputeOwnership` and `notes` still describe the new version only.
Never add `.default(...)` to a rate in `publishModelCostSchema`: it turns "not mentioned" into "clear it". Rows
published before this fix are not repaired by it.
A model's **first** price with no class takes the class of the price ([ADR-344](../13-adr/adr-344-model-access-follows-the-price.md),
2026-12-30). The lines are registry settings `routing.access*`:

| Price (the dearest one counts)         | STANDARD from | PREMIUM from | ULTRA from |
| -------------------------------------- | ------------- | ------------ | ---------- |
| Tokens, USD per million (input/output) | 1             | 6            | 40         |
| Picture, micro-USD each                | floor         | 150,000      | 500,000    |
| Video, micro-USD per second            | floor         | 300,000      | 1,000,000  |
| Audio, micro-USD per second            | floor         | 200          | 1,000      |
| Speech, micro-USD per character        | floor         | 150          | 500        |

Below STANDARD a token price is CHEAP (FREE when both rates are 0). The first row of a model billed until then from an
alias or dated-family row takes the dearer of that row's class and its price class. A picked class wins, and an existing
class is never moved by a price. No missing token rate or unit price lowers or raises anything: it stays STANDARD.

`ModelCostSeedService` seeds public LIST prices on first boot from
`router-models/constants/model-cost-seed.constants.ts` — the original 16
(OpenAI ×6, Anthropic ×3, Gemini ×3, DeepSeek ×2, Grok ×2) plus the image-gen
rows, plus (batch 2, ADR-117) one verified row each for 10 of the 15
connector-preset providers: Mistral, Together, Fireworks, DeepInfra,
SambaNova, Cloudflare, Perplexity, Cohere, Z.ai, Moonshot. **This is
launch-blocking**: PAYG treats an unpriced model on a metered provider as
blocked rather than free, so an empty table refused every paid request on day
one.

Groq, Cerebras and Qwen have NO seed row — their pricing pages render the
price table client-side and no number could be verified by fetch at the time
of writing. OpenRouter and Vercel AI Gateway have no seed row on purpose: both
are pass-through aggregators billing the underlying model's own list price,
so there is no single per-aggregator rate — each underlying model needs its
own row, which `findRate` already falls through to for an unseeded key. All
five stay BLOCKED on a PAYG request, never treated as free.

Run-once mechanism is the same as `DeploymentSeedService` — transaction-scoped
advisory lock `740_040_003`, a `SeedExecution` ledger row on
(`model-cost-list-prices-2026-v3`, version), and a checksum. Editing a price
without bumping the version is a `CHECKSUM_MISMATCH` warning that writes
nothing. Batch 2 bumped the seed name/version from v2 to v3 so the new rows
apply to installs that already ran v2. v4 priced OpenAI images per image, v5
`whisper-1` per second, v6 TTS per character, and v7 (2026-09-25) added
size-keyed `gpt-image-1@<w>x<h>` rows (1024x1024 $0.167, 1024x1536 / 1536x1024
$0.25) that image-service meters against — one immutable row per priced size,
never a price constant in image-service. v9 (2026-09-26) added
`OPENAI:dall-e-3@hd` at $0.080 per 1024x1024 image (HD; the v4 `dall-e-3` row
stays the $0.040 standard price), which image-service meters an `hd` call
against. v10 (2026-09-29) priced `OPENAI:gpt-4o-transcribe` (100) and
`OPENAI:gpt-4o-mini-transcribe` (50) micro-USD per second of audio, from
OpenAI's published $0.006 / $0.003 per-minute estimates
(https://developers.openai.com/api/docs/pricing); file-service does not call
them yet. v8 (2026-09-25) priced xAI Grok
Imagine per image: `GROK:grok-imagine-image` $0.02 and
`GROK:grok-imagine-image-2.0` $0.08 (top tier; source docs.x.ai/developers/models
as of 2026-08-07), token rates 0. They fill gaps, but are flagged
`replacesFallbackRate`: the models were callable before and priced by the
provider fallback (grok-4 tokens → $0 on a zero-token image finalize), which
auth may still cache, so the seed publishes `routing.model_cost.published` for
each filled row (identity + version 1, never a rate).

Seeded rows are `source: SEED, confidence: ESTIMATED, isAdminOverride: false`,
so an automated sync may refresh them later. The seed only ever **fills a gap** —
a model with any price history is skipped, which protects an administrator
override and keeps the version counter from colliding on a retired v1. The
prices are LIST prices off public cards, not contracts: an operator should verify
them against their own invoices.

## Connector presets batch 2 — RouterProvider, discovery, eligibility (ADR-117)

Connector-service's `ConnectorProvider` gained 15 OpenAI-compatible providers
in batch 1, but `RouterProvider` — the Prisma enum model discovery writes
deployment rows under — was not migrated with it, so a discovered
OpenRouter/Groq/etc. model had no enum value to persist as. Batch 2 closes
this:

- `RouterProvider` gained the same 15 values (migration
  `20260924120000_add_openai_compatible_router_providers`, additive
  `ALTER TYPE ... ADD VALUE`).
- `CONNECTOR_PROVIDER_TO_ROUTER_PROVIDER`
  (`router-models/constants/model-discovery.constants.ts`) maps each preset
  key to the RouterProvider of the same name, so `ModelDiscoveryRepository`
  can write a deployment row for a discovered model the moment an
  administrator connects one of these providers.
- `MODEL_COST_SEED_ENTRIES` gained the verified rows above.

**Free-plan eligibility for free-tier providers — not implemented, stated as
a gap rather than silently applied.** `ConnectorPreset.hasFreeTier` (batch 1)
is set on 7 of the 15 presets but nothing in routing-service, chat-service or
auth-service reads it for eligibility — there is no PlanTier-scoped provider
allowlist anywhere in the codebase to extend. A connected free-tier preset is
routing-eligible for every plan tier today, the same as a paid one. See the
"Batch 2 addendum" in
[ADR-117](../13-adr/adr-117-connector-presets-one-registry-generic-adapter.md#batch-2-addendum-2026-09-24--chat-service-and-routing-service-wiring).

## PAYG metering of the router's own calls

The cloud router calls real billed models (Gemini, Ollama Cloud) to decide where
a message goes. `RouterInferenceCoordinatorManager.invokeMetered` wraps every
`adapter.invoke` in a `PaygMeter` reserve → finalize / release cycle at
`PaygSurface.ROUTING`.

The meter is told `LOCAL` for the local Ollama entry, because auth-service reads `OLLAMA` as the hosted connector;
`OLLAMA_CLOUD` and `LLAMACPP` go unchanged. The call, the attempt record and the log keep the router's own provider.

`userId` rides the `message.created` event through `RoutingContext` →
`CloudRouteRequest` → `RouterCoordinatorOptions`; a walk without one is left
unmetered rather than billed to a guess. One hold per ATTEMPT (keyed
`traceId:entryId:attemptNumber`, since a retry is a second paid call). The
granted `maxOutputTokens` is always what reaches the provider, which is what
makes an overspend impossible by construction. A refused reservation — exhausted
credit or an unreachable auth-service alike — becomes `BUDGET_EXCEEDED`, which
skips that provider only (2026-12-23): a free model may still answer, and no call is
made without its own hold. When none answers, AUTO mode drops to the local heuristic
router rather than refusing the user's message.

## Key Constants

```
LOCAL_PROVIDER = 'local-ollama'
LOCAL_MODEL_DEFAULT = 'gemma3:4b'
CLOUD_MODEL_REASONING = 'claude-opus-4'
CLOUD_MODEL_DEFAULT = 'claude-sonnet-4-6'   // primary picks only; never a backup (see below)
CLOUD_MODEL_GEMINI_DEFAULT = 'gemini-2.5-flash'
```

> **Retired backup (2026-12-24).** Anthropic retired `claude-sonnet-4` (404), yet it was the
> backup of most AUTO turns and cost one failed attempt each time. `buildFallbackChain` now
> carries no Anthropic entry (OpenAI, Gemini, Grok and Ollama Cloud entries are unchanged), and
> `CLOUD_MODEL_DEFAULT` (the primary coding pick, the cloud-priority heuristic, the bare word
> "claude" and the capability matrix) is `claude-sonnet-4-6`: live, PREMIUM, same price as the
> retired one. A Claude model the user picks stays selectable and still runs as the primary. The
> router prompts interpolate the constant, so they cannot advertise a retired name again. The
> historical cost-seed and intelligence rows for `claude-sonnet-4` stay so old usage is priced.

## Key Managers

- **RoutingManager** -- orchestrates the full routing decision pipeline
- **OllamaRouterManager** -- calls Ollama with the router prompt and parses the response
- **PromptBuilderManager** -- builds dynamic router prompts based on installed models, telemetry, and replay-derived priors
- **ReplayManager** -- re-runs historical routing decisions against the current router for comparison
- **RouterEducationManager** -- ingests outcomes/feedback and computes bounded calibration profiles

---

## routing.constants.ts Keyword Reference

All keyword arrays are defined in `src/modules/routing/constants/routing.constants.ts`. The routing engine uses these for deterministic category detection before falling back to the Ollama router.

| Array Name                     | Count | Used By                          | Purpose                                                |
| ------------------------------ | ----- | -------------------------------- | ------------------------------------------------------ |
| `CODING_KEYWORDS`              | 100   | `detectCodingRequest()`          | Languages, tools, patterns, Git, testing, architecture |
| `IMAGE_KEYWORDS`               | 70    | `detectImageRequest()`           | Exact phrases for image generation detection           |
| `INFRASTRUCTURE_KEYWORDS`      | 33    | `detectInfrastructureRequest()`  | Cloud, containers, networking, serverless              |
| `DATA_ANALYSIS_KEYWORDS`       | 33    | `detectDataAnalysisRequest()`    | Data tools, SQL, ETL, warehousing, visualization       |
| `BUSINESS_KEYWORDS`            | 30    | `detectBusinessRequest()`        | Agile, KPIs, strategy, proposals, meetings             |
| `PRIVACY_KEYWORDS`             | 30    | `detectPrivacySensitive()`       | PII, medical, financial, legal privilege               |
| `CREATIVE_WRITING_KEYWORDS`    | 26    | `detectCreativeWritingRequest()` | Content types, copywriting, narrative                  |
| `SECURITY_KEYWORDS`            | 25    | `detectSecurityRequest()`        | Vulnerabilities, pentesting, OWASP, SOC                |
| `REASONING_KEYWORDS`           | 21    | `detectReasoningRequest()`       | Math, proofs, logic, step-by-step analysis             |
| `LEGAL_KEYWORDS`               | 21    | `detectLegalRequest()`           | Contracts, compliance, IP, litigation                  |
| `MEDICAL_KEYWORDS`             | 19    | `detectMedicalRequest()`         | Clinical, diagnosis, HIPAA, trials                     |
| `FILE_GENERATION_FORMAT_WORDS` | 18    | `detectFileGenerationRequest()`  | File extensions and format names                       |
| `THINKING_KEYWORDS`            | 15    | `detectThinkingRequest()`        | Research, investigation, comparison                    |
| `TRANSLATION_KEYWORDS`         | 12    | `detectTranslationRequest()`     | i18n, language conversion                              |
| `FILE_GENERATION_VERBS`        | 9     | `detectFileGenerationRequest()`  | Action verbs for file creation                         |
| `FILE_GENERATION_KEYWORDS`     | 7     | `detectFileGenerationRequest()`  | Exact file generation phrases                          |

**Total**: 370+ unique keywords. Image detection adds another 85+ terms via inline arrays in `detectImageRequest()` (12 verbs, 34 nouns, 18 strong nouns, 21 art styles).

### Additional Constants

| Constant                        | Value                          | Purpose                                 |
| ------------------------------- | ------------------------------ | --------------------------------------- |
| `CONFIDENCE_EXACT_KEYWORD`      | 0.95                           | Image/file exact match confidence       |
| `CONFIDENCE_VERB_NOUN_COMBO`    | 0.90                           | Verb+noun combo detection confidence    |
| `CONFIDENCE_CATEGORY_KEYWORD`   | 0.85                           | Category detection confidence           |
| `CONFIDENCE_HEURISTIC_FALLBACK` | 0.60                           | Heuristic fallback confidence           |
| `CONFIDENCE_PRIVACY_ENFORCED`   | 0.95                           | Privacy-forced local routing confidence |
| `PROMPT_CACHE_TTL_MS`           | 300000 (5 min)                 | Dynamic prompt cache lifetime           |
| `CATEGORY_TO_ROLE_MAP`          | Record<string, LocalModelRole> | Maps 14 categories to model roles       |

---

## All 15 Detection Methods

The `RoutingManager` class exposes 15 detection methods. Each takes a `message: string` and returns `boolean` (or a result object for image/file detection).

### Public Detection Methods

| Method                                  | Keyword Array               | Returns |
| --------------------------------------- | --------------------------- | ------- |
| `detectCodingRequest(message)`          | `CODING_KEYWORDS`           | boolean |
| `detectReasoningRequest(message)`       | `REASONING_KEYWORDS`        | boolean |
| `detectThinkingRequest(message)`        | `THINKING_KEYWORDS`         | boolean |
| `detectInfrastructureRequest(message)`  | `INFRASTRUCTURE_KEYWORDS`   | boolean |
| `detectDataAnalysisRequest(message)`    | `DATA_ANALYSIS_KEYWORDS`    | boolean |
| `detectBusinessRequest(message)`        | `BUSINESS_KEYWORDS`         | boolean |
| `detectCreativeWritingRequest(message)` | `CREATIVE_WRITING_KEYWORDS` | boolean |
| `detectSecurityRequest(message)`        | `SECURITY_KEYWORDS`         | boolean |
| `detectMedicalRequest(message)`         | `MEDICAL_KEYWORDS`          | boolean |
| `detectLegalRequest(message)`           | `LEGAL_KEYWORDS`            | boolean |
| `detectTranslationRequest(message)`     | `TRANSLATION_KEYWORDS`      | boolean |
| `detectPrivacySensitive(message)`       | `PRIVACY_KEYWORDS`          | boolean |

### Private Detection Methods

| Method                                 | Detection Logic                                                               | Returns                         |
| -------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------- |
| `detectImageRequest(context)`          | 5-layer image detection (exact, verb+noun, strong noun, art style, reference) | `RoutingDecisionResult \| null` |
| `detectFileGenerationRequest(context)` | Exact phrases + verb+format combo                                             | `RoutingDecisionResult \| null` |
| `detectCategoryRole(message)`          | Calls all 11 boolean detectors in priority order                              | `LocalModelRole \| null`        |

### Detection Priority in `detectCategoryRole()`

```
1. detectSecurityRequest      → LOCAL_CODING
2. detectMedicalRequest       → LOCAL_REASONING
3. detectLegalRequest         → LOCAL_REASONING
4. detectCodingRequest        → LOCAL_CODING
5. detectInfrastructureRequest → LOCAL_CODING
6. detectDataAnalysisRequest  → LOCAL_REASONING
7. detectReasoningRequest     → LOCAL_REASONING
8. detectThinkingRequest      → LOCAL_THINKING
9. detectBusinessRequest      → LOCAL_FILE_GENERATION
10. detectTranslationRequest  → LOCAL_FALLBACK_CHAT
11. detectCreativeWritingRequest → LOCAL_FALLBACK_CHAT
```

---

## PromptBuilderManager Dynamic Prompt System

The `PromptBuilderManager` generates router prompts dynamically based on which models are actually installed and healthy, plus recent telemetry and replay-derived priors.

### How It Works

1. **Fetch models**: Calls `GET /api/v1/internal/ollama/installed-models` on the ollama-service (5s timeout)
2. **Fetch adaptive insights**: Loads recent routing telemetry and replay-derived priors
3. **Group by category**: Models are grouped by their `category` field (CODING, REASONING, THINKING, etc.)
4. **Build local section**: Generates a formatted list of local models with roles and parameter counts
5. **Compute priors**: Adds connector-level weights from fallback rate, average confidence, and health state
6. **Merge with template**: Combines the dynamic local section with the static cloud models and routing rules
7. **Cache**: The generated prompt is cached for 5 minutes (`PROMPT_CACHE_TTL_MS`)
8. **Apply variables**: `{healthyProviders}` placeholder is replaced with the current healthy provider list

### Cache Invalidation

The cache is invalidated (both prompt and model list) when:

- `MODEL_PULLED` event is received (new model installed)
- `MODEL_DELETED` event is received (model removed)
- Cache TTL expires (5 minutes)

### Fallback to Static Template

If the ollama-service is unreachable or returns no models, the `ROUTER_PROMPT_TEMPLATE` constant is used as a static fallback. This template hardcodes the 5 default models (gemma3:4b, llama3.2:3b, phi3:mini, gemma2:2b, tinyllama).

### Dynamic Prompt Structure

```
You are an intelligent AI routing engine...

Available providers and models:

LOCAL MODELS (free, private, no internet needed):
  [CODING]
  - local-ollama / qwen2.5-coder:7b, 7B params (roles: LOCAL_CODING)
  [REASONING]
  - local-ollama / deepseek-r1:7b, 7B params (roles: LOCAL_REASONING)
  ...

CLOUD MODELS (paid, internet required, higher quality):
  - OPENAI / gpt-4o-mini ...
  - ANTHROPIC / claude-sonnet-4-6 ...
  ...

Healthy providers: OPENAI, ANTHROPIC, GEMINI, local-ollama

ROUTING RULES (follow strictly, in priority order):
  ...

User message: {message}
```

---

## How Category Detection Works in handleAuto()

The `handleAuto()` method is the core of AUTO mode routing. Here is the exact execution flow:

```
handleAuto(context)
  |
  1. detectPrivacySensitive(message)
  |   → If true: return buildLocalPrivacyDecision() [STOP]
  |
  2. detectImageRequest(context)
  |   → 5-layer image detection
  |   → If match: return image decision [STOP]
  |
  3. detectFileGenerationRequest(context)
  |   → Exact phrases + verb+format combo
  |   → If match: return file-gen decision [STOP]
  |
  4. detectCategoryRoute(context)
  |   → Check if Ollama runtime is healthy
  |   → detectCategoryRole(message) — runs all 11 keyword detectors
  |   → findModelForRole(role) — finds installed model with matching role
  |   → If role found AND model installed: return category decision [STOP]
  |
  5. ollamaRouter.route(context)
  |   → Build dynamic prompt via PromptBuilderManager
  |   → Send to Ollama with 10s timeout
  |   → Validate response with Zod schema
  |   → If valid: return Ollama decision [STOP]
  |
  6. handleAutoHeuristic(context)
      → Re-check image + file generation (safety net)
      → Re-check category route (safety net)
      → Short message + local healthy → local routing
      → Else: try cloud providers in priority order
      → Ultimate fallback: local-ollama/gemma3:4b
```

Each step can short-circuit the pipeline. Steps 1-3 are keyword-only (sub-millisecond). Step 4 may make an HTTP call to check installed models (cached). Step 5 calls the Ollama LLM (up to 10s). Step 6 is the final safety net.

---

## Routing Replay Lab

The Replay Lab allows admins to re-run historical routing decisions against the current router configuration and compare old vs new results. This is useful for measuring routing improvement after adding new models, updating keywords, or changing policies.

### How It Works

1. **Fetch historical decisions** -- query `RoutingDecision` records matching the filter criteria (date range, routing mode, provider)
2. **Re-route each message** -- feed the original message content through the current routing pipeline (same `handleAuto()` / mode-specific flow)
3. **Compare results** -- for each decision, produce an old-vs-new comparison with fields: `originalProvider`, `originalModel`, `newProvider`, `newModel`, `changed` (boolean), `improvementScore`
4. **Compute summary** -- total replayed, changed count, improvement score distribution

The replay summary is also a tuning input. It can inform future learned priors so the next router prompt reflects what actually worked on previous long-tail decisions.

### Improvement Scoring

The `ReplayManager` computes an improvement score for each replayed decision:

- **+1** -- new decision has higher confidence than original
- **0** -- no meaningful change (same provider/model or equivalent confidence)
- **-1** -- new decision has lower confidence or routes to a less capable model

The summary aggregates these into an overall improvement percentage.

### Replay Types

| Type            | Description                                                                                      |
| --------------- | ------------------------------------------------------------------------------------------------ |
| `ReplayFilter`  | Date range, routing mode, provider, limit filters                                                |
| `ReplayResult`  | Single decision comparison (old vs new provider/model, changed flag, improvementScore)           |
| `ReplaySummary` | Aggregated stats: totalReplayed, changedCount, improvedCount, regressedCount, avgConfidenceDelta |

### Endpoint

`POST /routing/replay` -- see [API Reference](../12-reference/api-reference-routing.md) for full request/response schema.

## Assistant model role VISION_HELPER (ADR-120 batch 5, 2026-09-25)

Canonical home: the "Assistant model role VISION_HELPER (ADR-120 batch 5, 2026-09-25)" section of [`apps/claw-routing-service/CLAUDE.md`](../../apps/claw-routing-service/CLAUDE.md).

## AUTO ranks candidates by modality fit (multimodal batch 8, 2026-09-25)

`message.created` now carries the turn's attachment needs
(`attachmentMimeTypes`, `requiredModalities`, `transformableModalities`).
`CloudRouterEligibilityManager` passes them to `selectCloudRouterCandidates`,
which — after the unchanged exposure, health and plan filters — orders
candidates DIRECT (reads the attachments) → TRANSFORMED (text-only, chat
converts: audio → transcript, video → frames + transcript, image → helper
vision on plans that have it) → DEGRADED (only when nothing else is left).
Each tier keeps the old ACTIVE-first, one-per-provider round-robin, so a turn
without attachments ranks exactly as before. The router prompt names the
attachments and each candidate's fit; the decision carries
`modalityFit:<fit>` in `reasonTags`. Code: `utilities/modality-fit.utility.ts`,
`utilities/attachment-modality.utility.ts`, `constants/modality-fit.constants.ts`,
`common/enums/modality-fit.enum.ts`. Rule 51 item 13.

**Every AUTO path (2026-09-29).** The capability (keyword), privacy-local,
Ollama-router, category and heuristic paths now rank too: after the path builds
its decision, `CloudRouterEligibilityManager.rankDecisionByModalityFit` reads the
catalog rows and `rankDecisionByModalityFit` (pure, same `modalityFitOf` tiers)
stable-sorts `[selected, ...fallbackChain]`. A text-only pick moves below a
capable fallback entry but stays in the chain. Tags: `modalityFit:<fit>` always,
`modality_fit_reranked` when the pick changed; a log line records before/after.
Turns without attachments skip it entirely.

## Assistant model role RESEARCH_VALIDATION (ADR-252, 2026-12-01)

Canonical home: the "Assistant model role RESEARCH_VALIDATION" section of [`apps/claw-routing-service/CLAUDE.md`](../../apps/claw-routing-service/CLAUDE.md).

## Assistant model roles RESEARCH_PLANNER and RESEARCH_NOTES (Deep research, 2026-12-17)

Canonical home: the "Assistant model roles RESEARCH_PLANNER and RESEARCH_NOTES" section of [`apps/claw-routing-service/CLAUDE.md`](../../apps/claw-routing-service/CLAUDE.md).

## Assistant model role TTS_VOICE (multimodal batch 9, 2026-09-25)

Canonical home: the "Assistant model role TTS_VOICE (multimodal batch 9, 2026-09-25)" section of [`apps/claw-routing-service/CLAUDE.md`](../../apps/claw-routing-service/CLAUDE.md).

## Which providers each assistant role accepts (2026-12-10)

`ASSISTANT_ROLE_DIALABLE_PROVIDERS` lists what the consumer can really call; saving anything else answers
`400 ASSISTANT_MODEL_PROVIDER_NOT_SUPPORTED`. Since 2026-12-24 `RESEARCH_GATE` takes `OLLAMA_CLOUD`, `OLLAMA` and `GEMINI`
(Gemini as the last backup, see the "RESEARCH_GATE: Gemini is the last backup" section of
[`apps/claw-routing-service/CLAUDE.md`](../../apps/claw-routing-service/CLAUDE.md)); `HARNESS_COUNCIL` stays Ollama only.

| Role                                                         | Providers accepted                       |
| ------------------------------------------------------------ | ---------------------------------------- |
| `HARNESS_COUNCIL`                                            | `OLLAMA_CLOUD`, `OLLAMA`                 |
| `RESEARCH_GATE` (Gemini = last backup, 2026-12-24)           | `OLLAMA_CLOUD`, `OLLAMA`, `GEMINI`       |
| `RESEARCH_VALIDATION`, `RESEARCH_PLANNER`, `RESEARCH_NOTES`  | `GEMINI`, `OLLAMA_CLOUD`                 |
| `TTS_VOICE` (empty = the AUDIO_AUTO speech list, 2026-12-24) | `GEMINI`, `GROK`, `OPENROUTER`, `OPENAI` |
| Every other role                                             | any                                      |

The Smart router page picks these, and chain entries, with the chat's own model dropdown, showing only models that can
do the job (rules in the frontend's `ASSISTANT_ROLE_PICKER_RULES`). Chain entries hide image, speech, embedding and
moderation models and show each model once.

## Image edit intent (2026-09-26)

An attached image plus an edit instruction routes to an edit-capable image
provider via the shared capability table; see rule 51 item 18 and
[`apps/claw-routing-service/CLAUDE.md`](../../apps/claw-routing-service/CLAUDE.md).

## Generation intent filter (2026-09-29)

Image and file intent detection run on `generationRequestText()` from `@claw/shared-utilities`: negations in 13 locales, pasted-document envelopes, and save-to-memory commands are excluded before any keyword matches. See rules/57 item 10 and ADR-127.

## Picked-model substitutes (ADR-151)

For a `MANUAL_MODEL` chat decision `PickedModelSubstituteManager` adds `pickedModelSubstitutes` (up to 5) to
`message.routed`: `rankPickedModelSubstitutes` over the AUTO eligible set (pool 200), same provider first, other
providers next, pricier models last and marked `costlier`. Never throws; a failure means no substitutes. An
`OLLAMA` pick's class is read from the `OLLAMA_CLOUD` price list (2026-12-30; before, every Ollama pick looked unpriced
and every substitute was called costlier).

## The picker's cost mark (2026-12-30)

`POST internal/router-models/costs/classes` answers `costClass` (what plan gates read) and `priceBand` (what the picker
shows). `priceBand` comes from the row's own token rates (`costClassForRates`: under $1 Low, under $6 Mid, under $40
High, else Top), keeps the stored class for per-unit media rows, and is null for an unpriced model or a stand-in
(fallback) rate. So a row's stored class can differ from its mark; Admin, Model Prices edits the stored class, which
still decides plan access.

## A model named in the prompt (2026-10-03)

See [routing-engine.md](../03-architecture/routing-engine.md) "A model named in the prompt". Files:
`named-model-request.{manager,utility,constants,types}.ts`, enum `NamedModelCapability`. Tests:
`utilities/__tests__/named-model-request.utility.spec.ts`, `managers/__tests__/named-model-request.manager.spec.ts`,
`routing.manager.spec.ts` "a model named in the prompt".

## Media-output models (2026-10-31)

Connector snapshot `modalitiesOut` now comes from the shared id classifier (`IMAGE_OUTPUT` / `VIDEO_OUTPUT` / `AUDIO_OUTPUT`, plus `mediaKind`). Routing stores it, leaves media models out of text AUTO and execution candidates, and keeps them for pickers and media-tool targets. Migration `20261031120000_media_output_modalities` backfills the registry and adds the xAI `grok-imagine-*` rows; cost seed v15 prices them and the audio models. See the workspace CLAUDE.md files.

## Turn intent classifier (ADR-218, 2026-11-22)

`TurnIntentManager` (`managers/turn-intent.manager.ts`) runs the published router chain through `RouterInferenceCoordinatorManager.runValidated` with its own prompt and Zod schema (`constants/turn-intent.constants.ts`). Input: message head and tail (1,500 + 1,500 characters), `previousTurnKind` from `message.created`, attachment mime types, the picked model's kind. Short deadline; any failure returns null and the keyword detectors decide (`source: HEURISTIC`). PAYG-metered like router calls. Result cached per turn in memory. Not called for privacy-enforced, LOCAL_ONLY/PRIVACY_FIRST or Runtime V2 turns. A generation-only pick with a `TEXT` answer at confidence ≥ 0.7 becomes an AUTO text decision with `pickOverridden`. Reason tags `intent_model_<kind>`, `intent_pick_overridden`. Off whenever the router configuration is disabled. Rule: [67](../../rules/67-turn-intent-is-semantic-keywords-are-only-the-fallback.md).

**An overloaded model is not a dead provider.** On 2026-12-23 `gemma4:31b` and `gpt-oss:120b` answered 503 for two minutes while
Ollama Cloud served other models. The walk dropped every other model of the provider after the first 5xx, so nothing read the
messages and "excel sheet of home costs" got advice instead of a file. Now a 5xx or a timeout (`OVERLOAD_ROUTER_ERRORS`)
sends the provider's other models to the end of the walk: other providers first, then those, each once, inside the same deadline and
attempt limit. A rate limit, a network or a key error still skips the provider. A failed reading is not cached.
**The backup is Gemini (owner, 2026-12-23):** the last entry of the published chain is `gemini-3.5-flash-lite`. It is asked as soon as one
Ollama Cloud model is overloaded (about 3% of the routing calls of the two weeks before), and it is paid from the sender's credit; without credit
it is skipped and the other free models are asked. Admin, router configuration, removes it. Symptom and check:
[runbook](../11-runbooks/runbook-routing-misclassification.md#file-requests-get-advice-instead-of-a-file).

### File requests (ADR-318, 2026-12-22)

**Clear words win over "just chat" (2026-12-23).** "And json" after "excel" was read as chat 3 times in 4. When the words alone name work
on a file that was attached or made (`isWorkOnFile`), that work is done; "what is json" stays chat. **Several attached files and a zip
need no question:** a reading that names no file takes all of them. When the reading holds no password while it asks, it stays a question,
so an open zip is never handed over as the locked one.

`message.created.attachedAppTurn` (the message hands the work to an app attached to it) makes the generation gates
of AUTO and of the explicit modes start no image or file maker, and a router answer naming one is rejected. A maker
the user picked by hand, or named in the message, stands. Such a turn is not classified by the gates.

When `message.created` carries `fileManifest` (the names and types of the chat's files, links and last answer, under handles
such as `ATT1`), the same classifier call also fills `turnIntent.file`. There is no second call.

- The model names handles, formats and operations only. `gateFileIntent` drops an unknown handle, format or value.
- `changesWords` tells chat that the text must change too, beside a type or an operation. When the model leaves the field
  out, and the plain words do not explain the whole message, the reading carries `mayChangeWords` and chat asks once.
  A pack (`archive`) carries them like a convert; opening an archive is never asked about in chat.
- Below the confidence setting, with more than one reading, the action becomes `ASK` with one short question.
- With no model, `fallbackFileIntent` reads the words of 31 languages and dialects (`constants/file-lexicon-*.constants.ts`).
  A bare request ("png please", "صغرها") works on the one possible file or the last answer; a document with its own subject
  ("make a pdf about sleep") is new content; anything else, code included, is chat. "Summarize this pdf" is a question about
  a file, not a request for one.
- Without the list of files (evaluate endpoint, replays, a list that could not be read) the same reading goes first, then the
  older `detectFileIntent`, which uses the same word classes to leave code and talk about a format in chat. With
  `fileIntentEnabled` off only `detectFileIntent` runs. A Runtime V2 agent run is never a file job.
- A request that names no source means what is attached now, then the file the last answer made, then the only file of the
  chat, then the last answer. The same holds when the model asks which file, points at the last answer ("Here is a.zip."), or
  calls a bare "word" new content: the real model does all three, and new content would be written from memory, not converted
  (measured on the live site, 2026-12-23). Text "of this message" (`PASTE`) is taken only when the message holds more than
  the request, or the file would say "put this in Word". "Make it shorter" about the last answer, with no file and no type
  named, stays in chat. A delete never guesses, and a send that names a stored file looks that file up. "Find my pdf files" lists that type only.
  Of earlier files with one name the newest is meant ("sound only" after a smaller copy of a clip), unless the work joins files.
- **A file sent with the request wins** (`sourcesMeant`): when the model names only the handles of earlier files, the attached one is used
  unless the message names the earlier file or says "previous", "old", "السابق" (`FILE_EARLIER_WORDS`). A listed file is found by its
  handle, its name, both ("ATT1 (report.pdf)") or the name without its type; of two with one name the attached one is meant, then the
  newest. A word that is neither listed nor in the message was made up: the likely file is taken, and several still ask. A file name
  nobody listed asks, and a delete is never settled by a shared name.
- **A slip of the model does not cost the request:** "none" as a refusal, an unknown kind of question or a copied field is ignored, and an
  operation written as the action ("sort"), or work with no action, is an edit. An unknown action, refusal or operation still asks. The
  log then says which part was unreadable (`classify: file part unreadable (action:invalid_value)`), never what was said.
- **Tables and page writing:** the model sees no table, so a column called by its name ("sort by age"), or a column number
  the user did not write (a guess: "only people over 30" filtered the city), is left to chat, which plans the change with the table
  open (`withoutGuessedColumns`). Page numbers or a watermark that the model also calls new words are checked by a short question
  first, because a new text loses the page layout. "Crop to a square" is a resize that fills the shape.
- Finding, deleting and sending a file are published as an ordinary text turn; chat does the work from `turnIntent.file`.
- A user's local-only choice keeps the message away from cloud models here too.
- Measured on the live site with the real model (2026-12-23): of 100 short messages in 34 languages and dialects 95 were right on
  v1.328.0 and 100 on v1.328.2. `apps/claw-routing-service/scripts/classifier-accuracy.mjs` sends 100 cases of the test table to the real model (paid; `--dry-run` sends nothing, `--export <file>` writes the cases).
- Work on a file sent in the same message is followed when the words say it whole ("sound only" with a video), also when the
  model answers that it is chat. About an earlier file the model's reading stands, with one exception: a short change that names
  no file ("first 2 seconds only" after "sound only") is about the file just made, not the one it was made from
  (`isOnOlderFile`). "Of the video", a file name or "the previous one" keeps the model's choice (`meansAnother`).
- **A written formula states the change** (`withStatedFormula`): when the model asks for a value, one file is the source and
  the message writes out a formula ("=SUM(B2:B5)"), the reading is an edit with `changesWords`, not a question. The prompt
  also says that naming what is wrong or missing in a file is an edit.
- **A value beside a file is a change.** "Tenant is Ali", "rent 450" or "السعر 500" with a file just sent is an edit with
  `changesWords`; a question, an opinion or a remark about the file stays chat. Measured on the real model on 2026-12-23: 21 of 22
  messages right, all 12 chat messages stayed chat.
- **One file in several types is one file.** Of `people.xlsx` made from `people.csv` a change takes the newest (`newestCopies`), and so
  does "save it to my drive" (`newestVersion`; nothing is sent before the user confirms). Joining, comparing and packing keep all. A
  convert that also changes something ("first 2 seconds only" as mp3) is a change here; a plain convert keeps every file named.
- "Sound only" with a video just sent is file work, also when the model calls it speech or takes the last answer for its source.
- **Removing a row, line or column is a change of one file.** "Delete the power row" was read as a comparison and asked for a second
  file; a comparison with one file in the chat becomes the change it is (`withoutLoneCompare`).
- **A table takes no watermark** (`withoutGuessedWatermark`): "add water 90 in planned" with an xlsx, csv or json is a change of the
  table, unless a word for watermark or stamp is in the message (`WATERMARK_WORDS`).

| Setting (`routing.`)             | Default | Bounds          | What                                      |
| -------------------------------- | ------- | --------------- | ----------------------------------------- |
| `fileIntentEnabled`              | on      |                 | Off: file requests are read as before     |
| `turnIntentTimeoutMs`            | 5,000   | 1,000 to 15,000 | Longest wait for the reading of a message |
| `turnIntentAttemptTimeoutMs`     | 3,500   | 500 to 15,000   | The same, for one model                   |
| `fileIntentMaxOps`               | 6       | 1 to 12         | Operations in one request                 |
| `fileIntentMaxSources`           | 10      | 1 to 50         | Files in one request                      |
| `fileIntentAskConfidencePercent` | 60      | 0 to 100        | Below this, ask                           |
| `fileFallbackMaxChars`           | 160     | 20 to 1,000     | Longest message the fallback acts on      |
| `fileFallbackMaxWords`           | 14      | 1 to 40         | The same, in words                        |
| `fileFallbackMaxCreateWords`     | 30      | 3 to 200        | The same, for "write me a ..."            |

Speed modes (`LOW_LATENCY`, `HIGH_REASONING`) leave out models that are not text chat models (speech, video, image,
embeddings), by the same id pattern that substitutes a picked model, and their fallback list alternates providers.
Thorough also leaves out a model whose output price per million tokens is above
`routing.speedThoroughMaxOutputUsdPerMillion` (default 75 USD); a model exactly at the ceiling stays.

| Setting (`routing.`)                  | Default          | Bounds     | What                                        |
| ------------------------------------- | ---------------- | ---------- | ------------------------------------------- |
| `speedThoroughMaxOutputUsdPerMillion` | 75 (USD/million) | 1 to 1,000 | Thorough leaves out a model priced above it |

Code: `settings/file-understanding.settings.ts`, `constants/file-format-aliases.constants.ts`, module notes in
[`modules/routing/CLAUDE.md`](../../apps/claw-routing-service/src/modules/routing/CLAUDE.md).

## Model size: context window and parameter count (ADR-234, 2026-11-28)

Every model list in the product writes "1M context · 750B params" beside the model. The numbers come from
`router_model_registry`:

- **Columns** (migration `20261128120000_add_model_parameter_counts`): `parameter_count_billions` and
  `active_parameter_count_billions`, nullable `Decimal(9,3)`, in billions (0.5 = 500M, 1000 = 1T). Total, and the
  per-token share of a mixture-of-experts model. NULL = the maker publishes none (every closed model); never a guess.
  The record (`RouterModelRegistryRecord`) returns them as numbers.
- **Where a count comes from** (`utilities/model-parameter-count.utility.ts`, most trusted first): the local runtime's
  own report (`UpstreamModelSnapshot.parameterCount`, a string such as `7.6B` or `671B (37B active)`, forwarded by
  ollama-service and llamacpp-service), then `PUBLISHED_PARAMETER_COUNT_RULES` (exact model keys, each rule naming the
  maker page), then the count the maker's own model name states for an allow-listed family. Rules and the checked-and-left-out
  list: `constants/model-parameter-count.constants.ts`.
- **Fill paths**: `RouterSyncManager` on every sync (create and update; an update never writes NULL), and
  `ModelParameterSeedService` once per `(name, version)` (`model-parameter-counts-2026` v1, lock `740_040_005`, skips
  local rows). Both only fill: an admin value is pinned by `OVERRIDE_MANAGED_FIELDS`, and a pinned total also stops the
  sync from writing the active share. Add or correct a rule, then bump `MODEL_PARAMETER_SEED_VERSION`.
- **Admin**: `PATCH /routing/models/:id` with `parameterCountBillions` / `activeParameterCountBillions` (`null` clears).
  There is no edit form for router models yet; the detail drawer shows the Parameters row.
- **Read**: `GET /routing/model-sizes` (`MODEL_USE_ALLOWED`) lists `{ provider, modelKey, contextWindowTokens,
parameterCountBillions, activeParameterCountBillions }` for every live row, nothing else (no price). The window is
  `maxContextTokens ?? contextWindowTokens ?? knownContextWindow(...)`, the same order as the internal
  `context-window` route. The chat picker's own list comes from connector-service, so the frontend joins the two on
  `(provider, modelKey)`.

## Hostile text and the audio input rate in the admin price form (2026-11-29)

- **Linear text handling.** The named-model directive strip, the catalog id decorations, the model-reply JSON span, base-URL
  trims, file-intent word edges and the parameter-size scans no longer use patterns that backtrack on a long run of one
  symbol. Results are unchanged; the list of replaced spots and the rule for new code are in the service's `CLAUDE.md`
  ("Text is read in one pass").
- **Audio input rate.** `GET /router-models/costs/catalog` now carries `audioInputPerMillionMicroUsd` on every row (null =
  audio is billed at the input rate, never free). `POST /router-models/costs` already accepted it
  (`publishModelCostSchema`, integer micro-USD 0 to 1,000,000,000 or null); the Model Prices page now sends it, so an admin
  edit keeps the audio rate a seed (v19) or a provider sync set. Rates the page does not carry (cache write, reasoning,
  per-unit rates) are carried over by the server, see "A publish keeps the rates it does not mention" above.

## AUTO never leaves the plan (2026-11-30)

The heuristic, mode and capability paths name models without asking the plan. The gate then promotes an allowed
fallback; when none is allowed it used to publish the pick unchanged, and chat-service answered ordinary web AUTO with
it. Now, for every mode but `MANUAL_MODEL` and an event that carries a restricting plan, the first eligible model on
the plan answers (`plan_substitute`), else the turn is refused (`plan_no_allowed_model`):

| `message.routed` field | Refusal value                                    |
| ---------------------- | ------------------------------------------------ |
| `selectedProvider`     | `UNAVAILABLE`                                    |
| `selectedModel`        | `NONE`                                           |
| `fallbackChain`        | empty                                            |
| `routingRefusalCode`   | `MODEL_NOT_ALLOWED_FOR_PLAN` (new, only on this) |

chat-service reads `routingRefusalCode`: a web turn is stored as a failed reply with `MODEL_NOT_ALLOWED_FOR_PLAN` (403)
and calls no model. An agent run is refused with the same code by chat's own check of the routed pick.

A picture route is gated too since 2026-12-31. Before, `IMAGE_*` picks skipped the gate, so a hidden or off-class picture
model could be chosen automatically. Now a picture model routing chose is checked as an automatic pick in every mode;
the first allowed model of its chain takes over, else the turn is refused as above, never answered by a chat model.
A picture model is known to a plan by its own name or its connector's (`IMAGE_GEMINI` or `GEMINI`), its class comes from the
connector's price row, and `IMAGE_LOCAL` counts as FREE. Video and file routes name no model here: image-service gates
video by plan, chat-service checks who writes the file.
`LEGACY_UNRESTRICTED` is now unrestricted for routing too; before, its cloud-router candidate list was empty.

Not covered: the event carries only allowed rows, so a per-model deny or a primary-use flag on a cost-class plan is
invisible to routing.

## Price correctness (2026-11-30)

| Path                                                                     | Before                                                                                           | Now                                                                    |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------- |
| `POST /router-models/costs` with `""`, blanks, `false` or `[]` as a rate | coerced to 0 and published                                                                       | 400; free is written `0`                                               |
| First price from a provider listing                                      | always `STANDARD`                                                                                | takes the class of its price, by the `routing.access*` lines (ADR-344) |
| Listing price for an image or video model (`google/gemini-3-pro-image`)  | text `completion` rate used for image output                                                     | `NOT_A_TOKEN_MODEL`, so the model stays unpriced and refused           |
| Cached audio tokens                                                      | text cache rate, and the same count of fresh text tokens could be billed at the fresh audio rate | own bucket; `cachedAudioInputPerMillionMicroUsd`, else the cache rate  |

**Deploy order** for the cached audio rate: routing-service (migration `20261130120000_add_cached_audio_input_rate`,
additive and nullable) and auth-service in either order; both default the field to null or 0. A caller's tokens are
split only once it forwards `usage.cachedAudioPromptTokens` to `credit/finalize`. Publish a cached audio rate only
after routing and auth both run this build.

**Gemini through OpenRouter** is priced only from `OPENROUTER` rows (seed v14 and v20, then the provider listing); an
unpriced one is refused, never billed at a `GEMINI` row. The list's `audio`, `input_audio_cache`, `image_output` and
long-prompt prices are now read (below). Not modelled: `web_search`. auth-service strips `:batch` from a model id
before the rate lookup, so a `:batch` id is billed at the full rate (never under).

**Cached audio list prices** (paid tier, Standard, per 1M tokens,
https://ai.google.dev/gemini-api/docs/pricing read 2026-11-30). Seed v20 publishes the first three:

| Direct `GEMINI` model                                                    | Cached text | Cached audio               |
| ------------------------------------------------------------------------ | ----------- | -------------------------- |
| `gemini-2.5-flash-lite`                                                  | $0.01       | $0.03                      |
| `gemini-3.1-flash-lite`                                                  | $0.025      | $0.05                      |
| `gemini-3-flash-preview`                                                 | $0.05       | $0.10                      |
| `gemini-3.5-flash-lite` (also serves `gemini-2.5-flash` from 2026-12-01) | $0.03       | one cached price, no split |

## Long-prompt price tier (2026-11-30)

Some models charge more once the prompt passes a size, on the **whole** request, output included: Gemini Pro and xAI
above 200,000 input tokens, OpenAI GPT-5.4 and later above 272,000, Claude Haiku 5.5 above 100,000.

- **Columns** (`model_cost_versions`, migration `20261130160000_add_long_context_tier`, all nullable BigInt):
  `long_context_threshold_tokens`, `long_context_input_per_million_micro_usd`,
  `long_context_cached_input_per_million_micro_usd`, `long_context_output_per_million_micro_usd`. NULL = one price.
- **One calculator** (`@claw/shared-utilities` `weighted-tokens/long-context-rates.utility.ts`). Settlement
  (`calculateCostMicroUsd`) uses `ratesForPromptTokens`: tier when fresh + cached + cache-written + audio tokens are
  over the threshold. Every hold (`estimateInputCostMicroUsd`, `clampOutputTokensToBalance`, `estimateWeightedTokens`)
  uses `ratesForHeldPrompt`, which steps up 20% early (`LONG_CONTEXT_HOLD_MARGIN_PERCENT`), because the prompt count
  before a call is an estimate and a charge never exceeds its hold. For equal counts a hold is never below the charge.
- **Never cheaper than the base.** A tier rate below the base rate reads as the base. No tier cache price means the tier
  input rate. Cache write, audio, cached audio and reasoning move by the same step as their base rate.
- **Residual risk:** a prompt estimated under 80% of the threshold and measured over it is still held at the base rate,
  and the platform absorbs the difference.
- **API:** `POST /router-models/costs` takes the four fields (input and output together; threshold at least 1; omitted
  = carried over; `null` = cleared). The cost snapshot and `GET /router-models/costs/catalog` rows carry them. The
  admin form does not edit them yet.
- **Not covered:** live-service's highlight estimate and file-service's chunk cost read rates through their own schemas,
  which drop the four fields. The wallet charge is auth-service's and applies the tier.
- A card with two thresholds (two Qwen models on OpenRouter) stores the first, so no prompt is billed above its price.

## Cost seed v20 (2026-11-30)

Production price corrections, every figure from a public price page read that day; before and after, with a URL per
row, in [the change note](../changes/2026-11-30-production-price-corrections.md). The list is
`model-cost-seed-corrections.constants.ts`, applied over the base entries by `applySeedCorrections` (a correction
naming no entry throws). It supersedes only an active `SEED` row, and the new version keeps the higher of the two cost
classes, so a correction never opens a model to a plan. Three models that billed at their provider's dearest row get
their own price at the stand-in's class.

**A price keyed with the provider's prefix is now found.** auth-service strips `models/` before it asks for a rate,
so a row published as `models/gemini-4-argon` was never used and the model settled at the dearest Gemini row.
`ModelCostService.findAliasRecord` now also looks under the decorated id, last, after exact, normalised and dated
family. A row under the bare id still wins.

**Provider listing sync** also takes `audioInputCostPerMTokMicroUsd`, `cachedAudioInputCostPerMTokMicroUsd`,
`imageOutputCostPerMTokMicroUsd` and `longContextPrices` from the connector snapshot. A listed **image** model with an
image output price is now priced, with that rate (never below the text rate) as its output rate; other media models,
and an image model without one, still answer `NOT_A_TOKEN_MODEL`. An unpublished field keeps the stored rate.

## Cost seed v21: missing cache-write rates (2026-12-10)

Seven direct OpenAI GPT-6 prices entered by an administrator get the cache-write rate they lacked (1.25 times input).
`cacheWriteFills` is the one seed step that reaches an administrator override, and it only fills an empty field: it
appends a version copying the active row, and skips a row that already has a rate or whose input rate differs. Table:
[the change note](../changes/2026-12-10-gpt6-cache-write-rate.md).

## The guess for an unpriced text model comes from a text row (2026-12-24)

`findMostExpensiveForProvider` still takes the provider's dearest priced row, but never an image, video, speech or
music model (`isMediaOutputModel`), nor a live, realtime, transcription, embedding or other non-chat one
(`NON_CHAT_TOOL_MODEL_PATTERN`), even when it bills per token. No text row left means unpriced. An unknown media
model keeps its own media-family fallback. Why: before, an unpriced Gemini chat model was priced by an image
model ($2 in / $120 out per M). After, on the seed it is `gemini-3.1-pro-preview` ($2 / $12).

## Cost seed v23: gpt-5.6-sol (2026-12-24)

The seeded price was below OpenAI's. Before $4 / $0.40 cached / $20 out per M; after $5 / $0.50 / $30, cache write
$6.25, and above 272K input $10 / $1 / $45. Source: developers.openai.com/api/docs/pricing and
/models/gpt-5.6-sol, read 2026-12-24. It applies at boot: a `SEED` row is superseded, an administrator's is not.

The first boot of a new seed version also appends versions to other corrected `SEED` rows that carry a search or
code-run rate: the supersede step drops those two rates and the fill step restores them. Prices do not change.

## Privacy-first never uses a cloud model (2026-11-30)

Behaviour: [routing engine](../03-architecture/routing-engine.md#privacy_first). `routingRefusalCode` on
`message.routed` and on `POST /routing/evaluate` can now be `PRIVACY_FIRST_NO_LOCAL_MODEL`
(`RoutingRefusalCode`, `@claw/shared-types`). chat-service must map that code to its own error; until it does, the
turn fails with `NO_REACHABLE_EXECUTION_MODEL` and still reaches no model.

The availability check reads the runtime's installed list on every privacy-first turn. Cached health is not enough:
routing hears `OLLAMA` is healthy only when a model is pulled, so after a restart it is unknown.
**Open:** AUTO's enforced-local domains still read that health flag and so usually treat the runtime as down
(rules/57 item 14 then routes them to the cloud). This change does not alter AUTO.

## Account deletion (2026-12-12)

Prompts leave the router in two places: the chat message (chat-service) and `routing_decisions.message_content`. Until now
the decision row carried no owner, so it could not be found when an account is deleted. `routing_decisions.user_id` (new,
nullable, indexed) is written from the `message.created` event. On `user.deleted` the account-deletion module removes, per
batch of 200 decisions and in one transaction: replay cases (`decisionId`), feedback and outcome records (by decision id
or by the decision's thread, because feedback survives its decision with a null link), provider attempts and candidate
scores (`decisionId`), then the decisions. Admin-authored configuration keeps its rows and loses the name (nulls, and one
random placeholder for the required `RouterAdminOverride.setBy`).

Gap, stated plainly: decisions created before this change have a null `user_id` and are not attributed to anyone, so the
purge cannot reach them. They still hold prompt text. Closing it needs an owner decision (a retention sweep on
`message_content`, or chat-service sending the deleted thread ids to routing-service).

Retry behaviour: failure throws, the broker retries (5/10/15 s) then dead-letters; each batch removes the rows from its
own filter, so the +1 h and +24 h re-deliveries find nothing and succeed.

## Admin-tunable settings (rule 76, ADR-295, ADR-298)

routing-service hosts a settings registry for the `routing.*` keys (`modules/tunable-settings/`, scope `routing`); the design is auth's
([auth guide](service-guide-auth.md#admin-tunable-settings-rule-76-adr-295)) and payment's ([payment guide](service-guide-payment.md#admin-tunable-settings-rule-76-adr-295-adr-297)).

**Keys** (each default is the old constant, pinned by `routing.settings.spec.ts`; every key but the last fails to its default and applies live, read at the
moment of use; the last, the price-move guard, is the one exception and is described below):

| Key                                   | Default | Bounds (step)              | Danger    | Replaces                         |
| ------------------------------------- | ------- | -------------------------- | --------- | -------------------------------- |
| `routing.cbFailureThreshold`          | 3       | 1 to 20 (1)                | dangerous | `CB_FAILURE_THRESHOLD`           |
| `routing.cbFailureWindowMs`           | 60,000  | 10,000 to 600,000 (1,000)  | dangerous | `CB_FAILURE_WINDOW_MS`           |
| `routing.cbOpenDurationMs`            | 60,000  | 5,000 to 3,600,000 (1,000) | dangerous | `CB_OPEN_DURATION_MS`            |
| `routing.plannerTimeoutMs`            | 15,000  | 2,000 to 60,000 (500)      | caution   | `AI_ROUTE_PLANNER_TIMEOUT_MS`    |
| `routing.plannerMaxAttempts`          | 2       | 1 to 4 (1)                 | caution   | `AI_ROUTE_PLANNER_MAX_ATTEMPTS`  |
| `routing.semanticAnalyzerTimeoutMs`   | 12,000  | 2,000 to 60,000 (500)      | caution   | `SEMANTIC_ANALYZER_TIMEOUT_MS`   |
| `routing.semanticAnalyzerMaxAttempts` | 2       | 1 to 4 (1)                 | caution   | `SEMANTIC_ANALYZER_MAX_ATTEMPTS` |
| `routing.cloudRouterMaxCandidates`    | 30      | 5 to 100 (1)               | caution   | `CLOUD_ROUTER_MAX_CANDIDATES`    |
| `routing.syncedPriceMaxChangeFactor`  | 20      | 2 to 20 (1), integer       | dangerous | `SYNCED_PRICE_MAX_CHANGE_FACTOR` |

The three breaker keys are read by `CircuitBreakerManager`; a breaker already open keeps counting from when it opened. The planner and
analyzer keys are read by `AIRoutePlannerManager` and `SemanticIntentAnalyzerManager` on every call. A timeout or network error in the
analyzer is never retried; only an invalid JSON reply uses a further attempt.

`routing.cloudRouterMaxCandidates` is how many models the cloud router lists in its prompt. `CloudRouterEligibilityManager.resolveEligibleDeployments`
reads it where the list is cut, on every call, so a change applies to the next AUTO turn. A caller that passes its own pool (the picked-model
substitute ranking asks for 200) is not affected. **Trade-off:** every name costs router tokens and a long list lowers pick quality, while a short
list hides connected providers from the router; the cut is round-robin across providers, so a lower number keeps one model per provider first. The
minimum is 5, not 1: the plan gate takes a first pick plus three fallbacks (`PlanUnsatisfiedDecisionManager`), and a window-fit decision is made
per picked model ([rule 51](../../rules/51-router-candidates-and-model-window-fit.md)), so the cut cannot lower what window fit assumes.

**The synced-price guard is tighten-only (money panel, [ADR-299](../13-adr/adr-299-money-adjacent-numbers-panel-verdicts.md)).**
`routing.syncedPriceMaxChangeFactor` is the factor, up or down, by which the provider price sync may move an existing stored rate in one run;
a listing that moves a rate further answers `IMPLAUSIBLE_CHANGE` and the model keeps its price. It is the only unattended guard between a
third-party price listing and a charged rate, so it differs from every other key here:

- **Default 20 is the maximum (2 to 20, integer).** The setting can only make the guard stricter. Raising it would let a settings
  administrator move charged rates without `ADMIN_MODELS_MANAGE` and its audit trail; a real repricing beyond the factor goes through the
  audited admin price publish (`POST /router-models/costs/price`). Integer because the guard computes `BigInt(factor)`, which throws on a fraction.
- **Dangerous, `failMode: Refuse`, `appliesAt: NextRun`.** `RouterSyncManager.syncAll` reads it ONCE per sync run (not per model) and passes
  the number down to `ModelCostService.applyPublishedPrices(prices, maxChangeFactor)` and `buildSyncedPriceInput(prices, active, maxChangeFactor, billedFrom)`,
  so the pure utility stays pure. If the registry cannot be read (before its first load) the run applies no listing price at all, logs one
  warning and still upserts the registry rows; the next run retries. It never falls back to a looser number.
- **Not touched:** a first price (no previous rate, or a previous rate of 0) is never checked against the factor, and
  `SYNCED_PRICE_MAX_MICRO_USD_PER_MTOK` (an absurd price, $1000 per million tokens) stays a constant.
- **Tests:** `model-cost-provider-sync.spec.ts` (default 20 equals the old behaviour at the exact bound, a lower factor changes the verdict, a first
  price is never checked), `router-sync.manager.spec.ts` (read once per run, unreadable registry writes no price), `routing.settings.spec.ts` (bounds 2..20, default 20).

**Why every other key fails to its default.** A router that refused to plan or to trip a breaker because the settings table was unreadable would
stop routing, which is worse than the old numbers. The reader serves the last good value, and the default before the first load or when a
stored value is invalid (the value is refused and counted, never clamped).

**Tables** (migration `20261212140000_tunable_settings`, additive, idempotent, no seeded rows; the boot seeder inserts missing defaults with
`ON CONFLICT DO NOTHING`, soft-fails, and then loads the reader): `tunable_settings` and the append-only `tunable_setting_history`. The
actor columns are opaque auth user ids with no foreign key.

**Routes** (`/api/v1/routing/tunable-settings`; nginx already sends `/api/v1/routing` here, and the bare `/api/v1/admin` prefix is auth's):

| Route                                              | Permission              | Notes                                                                                                                        |
| -------------------------------------------------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `GET /routing/tunable-settings`                    | `ADMIN_SYSTEM_VIEW`     | `{ scope: 'routing', items }` with bounds, default, value, version, source, danger, canEdit                                  |
| `GET /routing/tunable-settings/:key/history?limit` | `ADMIN_SYSTEM_VIEW`     | newest first                                                                                                                 |
| `PUT /routing/tunable-settings/:key`               | `ADMIN_SETTINGS_MANAGE` | body `{ value, reason, expectedVersion }`; 400 out of bounds or wrong type (with `min`, `max`), 409 stale (`currentVersion`) |
| `DELETE /routing/tunable-settings/:key`            | `ADMIN_SETTINGS_MANAGE` | body `{ reason, expectedVersion? }`; resets to the default                                                                   |

The admin page is the generic one at `/admin/settings/routing` (frontend maps scope `routing` to this base).

**Observability.** `GET /api/v1/metrics` is new on this service (`modules/metrics`, `RoutingMetricsService`, internal only, no nginx route);
series `claw_routing_settings_*` (invalid, invalid keys, load failures, staleness, admin changes, loaded fingerprint, rows, max version,
load timestamp). Scraped as `claw-routing-settings` (`routing-service:4004`, one instance); alerts `ClawRoutingSettings*` (five) in
`infra/prometheus/rules/routing-settings.rules.yml`. A setting's value is never a label, sample or log field.

**Runbook.** A bad edit: `DELETE` the key (the default returns, audited). Release rollback: an older image ignores the two tables and
reads its constants.

## Assistant model role DEEP_RESEARCH_WRITER (ADR-307, 2026-12-17)

Canonical home: the "Assistant model role DEEP_RESEARCH_WRITER" section of [`apps/claw-routing-service/CLAUDE.md`](../../apps/claw-routing-service/CLAUDE.md). Any provider may be chosen; chat-service filters by the user's plan.

## Update 2026-12-17 - Deep research writer seed

- The seeded `DEEP_RESEARCH_WRITER` list now ends with two Gemini models (`gemini-2.5-flash`, `gemini-3.1-flash-lite`) after the Ollama Cloud pair, so an install with only a Gemini connector still has a fallback writer.
- The admin replace route accepts a per-model timeout up to `ASSISTANT_MODEL_TIMEOUT_MAX_MS` (180000), so the seeded list can be saved unchanged.

## The request stamp on `message.routed` (ADR-324)

`message.created` carries the moment the sender published it (`timestamp`). Routing copies it to `message.routed` as
`requestedAt` (absent when the event had none). A redelivered event keeps the same stamp, while Regenerate or an edit
publishes a new one, so chat-service can tell "the same request again" from "a new request" and a platform change is
sent once. The event's fields are read by `utilities/message-created-fields.utility.ts`.

## Cost seed v22: sized video prices, per-unit prices in the form (2026-12-24)

- Seed v22 (`model-cost-seed-media.constants.ts`, other agents add rows there) holds sized video rows keyed `<model>@<height>p` (`gemini-omni-1.2-flash`, `grok-imagine-video`, `-1.5`, `-1.5-lite`), lyria-4, OpenRouter speech, transcription and decision rows. Seeds only fill gaps: a row an administrator has published (source not SEED) is never retired or overwritten; the corrections retire SEED rows only.
- An unseeded sized key falls to the dearest priced row of its media family (`isFallbackRate`), never to free; with no sibling the model is UNPRICED and refused. A dated snapshot id prices through its family row (`claude-haiku-4-5-20251001` through `claude-haiku-4-5`, $1 / $5; no second row is seeded because it would drift from the family row when an admin edits it).
- `isPriced` of a snapshot is `hasUsablePricing(rates)` (token pair OR any per-unit price), so a per-unit-only row published from the admin form is priced. The catalogue (`ModelCostCatalogRow`) returns the six per-unit fields (`imagePerUnitMicroUsd`, `videoPerUnitMicroUsd`, `audioPerUnitMicroUsd`, `ttsPerCharacterMicroUsd`, `searchCallPerUnitMicroUsd`, `toolCallPerUnitMicroUsd`), so the form prefills them; a publish that leaves one out keeps the replaced version's price. The seventh, `codeRunPerUnitMicroUsd` (column `code_run_per_unit_micro_usd`, migration `20261224120000_model_cost_code_run_rate`), is the price of one provider-run code execution, apart from plugin tool turns (`toolCall`) and search: null = none published, 0 = a known zero (Gemini bills tokens only). It rides on the cost snapshot, the catalogue and the publish DTO, but is not part of `isPriced`. Seed v22 fills it (and the search rate) per vendor on rows that lack it (`model-cost-seed-tool-rates.constants.ts`).
- The 20% media margin is NOT here: routing stores vendor prices only; auth-service adds the margin (see its CLAUDE.md).
- Tests written, not run on Windows: `__tests__/model-cost-per-unit-priced.spec.ts`.

**Ollama cloud prices (seed v24, 2026-12-24).** Ollama's published prices are seeded for the provider `OLLAMA_CLOUD`,
so its use counts toward a plan's monthly money limit. A model Ollama publishes no price for has no row and is recorded
as unknown, never given another model's price. Local models have no price. Prices an administrator set are kept.

## Many model prices in one call

`POST /api/v1/internal/router-models/costs/snapshots` (service token) takes up to 300
`{provider, model}` pairs and answers what `GET .../costs/:provider/:model` answers for each, in
the same order. Each provider's price rows are read once per request (`ModelCostSnapshotsService`).

## Completing an administrator's price row (seed v25, 2026-12-30)

`MODEL_COST_ROW_FILLS_V25` adds only what a row is missing (cache-write rate, long-prompt tier) and only raises its
class; see [the price change record](../changes/2026-12-30-gpt6-astra-row-completion.md).

## Ollama retirements of 2027-01-07

The seeds, the router chain seed and the `OLLAMA_ROUTER_MODEL` default name the successor models, and a data
migration moves admin role lists and the published router chain
([ADR-338](../13-adr/adr-338-a-retired-model-pick-moves-to-its-successor.md)).

## Token price list and denied models (2026-12-30)

`GET /api/v1/internal/router-models/costs/token-prices` (service token) lists every active token-priced model for
auth ([ADR-350](../13-adr/adr-350-a-plan-shows-the-models-its-credit-can-afford.md)). A `message.created` may carry `deniedModels`: the plan gate and the candidate filter drop them in every
access mode, the unrestricted ones included. `*` in the list denies every model. On a cost-class plan this list is the only way routing learns that a model is switched off (2027-01-01). `creditUnlockedModels` lets the plan
gate accept a model the user picked by name although its class is off the plan. A listed model is refused for every
fallback and every non-manual decision, unrestricted plans included, and router candidates never include one.

The plan gate honours a bought-credit model only for the hand-picked model of a `MANUAL_MODEL` message (ADR-350).
