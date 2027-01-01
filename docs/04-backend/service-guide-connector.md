# Service Guide: claw-connector-service

> Migrations named here with a 14-digit date are Prisma 7 history, in `apps/claw-connector-service/deprecated-prisma7-migrations/`: reference
> only, never run, edit or add to it. The schema is `prisma/contract.prisma` ([ADR-360](../13-adr/adr-360-every-service-runs-on-prisma-8.md)).

## Overview

| Property    | Value                          |
| ----------- | ------------------------------ |
| Port        | 4003                           |
| Database    | PostgreSQL (`claw_connectors`) |
| ORM         | Prisma 8                       |
| Env prefix  | `CONNECTOR_`                   |
| Nginx route | `/api/v1/connectors/*`         |

The connector service manages built-in AI provider connections and runtime-managed OpenAI-compatible providers. It stores encrypted API keys, syncs available models from each provider, and runs periodic health checks.

## Database Schema

### Connector

| Column                  | Type              | Notes                                        |
| ----------------------- | ----------------- | -------------------------------------------- |
| id                      | String            | CUID primary key                             |
| name                    | String            | User-friendly name                           |
| provider                | ConnectorProvider | OPENAI, ANTHROPIC, GEMINI, etc.              |
| status                  | ConnectorStatus   | HEALTHY, DEGRADED, DOWN, UNKNOWN             |
| authType                | ConnectorAuthType | API_KEY, OAUTH2, NONE                        |
| encryptedConfig         | String?           | AES-256-GCM encrypted credentials            |
| isEnabled               | Boolean           | Soft enable/disable                          |
| defaultModelId          | String?           | Default model for this connector             |
| baseUrl                 | String?           | Custom API base URL                          |
| region                  | String?           | AWS region (Bedrock only)                    |
| workspaceId             | String?           | Anthropic workspace header                   |
| encryptedGatewayHeaders | String?           | Encrypted JSON of LLM-gateway headers (F092) |
| isPayAsYouGo            | Boolean           | Debits PAYG credit (default false)           |

### Runtime provider definitions (ADR-157)

`ConnectorProviderDefinition` stores administrator-created OpenAI-compatible
provider metadata and the managed status for every built-in provider. A custom connector uses the generic
`CUSTOM_OPENAI_COMPATIBLE` enum plus `providerDefinitionId`; credentials remain
on the connector and encrypted in `encryptedConfig`. Built-in compatible runtime
settings still come from ADR-117; bespoke providers retain their specialized
adapters. Existing connectors link to their seeded built-in definition by enum.

Definition CRUD is available at `/connectors/provider-definitions` to callers
with `ADMIN_CONNECTORS_MANAGE`. Custom keys cannot change; every other field
(base URL, models path and list format, health path, auth type, key header, flags)
can be edited at any time, also while connectors use the provider - the runtime
reads the definition on every call. Built-ins only allow status changes and
cannot be deleted. Deactivation prevents new connections, catalog exposure,
health startup checks, and runtime config lookup while retaining history.
A custom definition is deleted once no connector uses it (`everConnected` no
longer blocks it).

Everything a provider needs is data on the definition, never code:
`modelsEndpoint` (a query string is allowed, e.g. AI Horde `?type=text`),
`modelsResponseFormat` (`OPENAI_LIST`, `BARE_ARRAY`, `COHERE_MODELS`,
`CLOUDFLARE_SEARCH`), `authHeaderName` and `authHeaderScheme` (`apikey` plus an
empty scheme sends the raw key) and `chatCompletionsPath` (where chat is served,
e.g. `/v1/chat/completions`). The adapter sends the key under that header;
chat-service always sends `Authorization: Bearer` and posts to
`<baseUrl>/chat/completions`, so `getExecutionConfig` adds a non-standard key
header to the gateway headers (`withCustomAuthHeader`) and folds the chat-path
prefix into the base URL it hands out (`chatBaseUrlWithPrefix`). A host-only base
URL with the default chat path therefore 404s on chat (the 2026-10-04 production
failure of Pollinations, NIM and Hugging Face): set the chat path. Keys accept
hyphens and spaces and are stored as `UPPER_SNAKE`. The model-list parser
tolerates `name`-only entries, `type: text` and a `capabilities` string list
(Pollinations); sync leaves out model ids over 128 characters because exposure,
plan access and quota tables are 128 wide. Custom providers show their own name
everywhere (connector list/detail, model rows, exposure table, public catalog)
through `providerDisplayName`, never the shared `CUSTOM_OPENAI_COMPATIBLE` enum.
A model the provider lists but the key cannot call (NVIDIA NIM `Function ...
Not found for account`) is classified as model-unavailable and retired after three
reports (ADR-151). Pitfall: zod `.partial()` keeps a field's `.default()`, so an
update schema must re-declare defaulted fields without the default or a PATCH
resets them.

Provider URLs must use HTTPS and pass syntax/private-host validation. Model and
health requests also use the shared outbound host guard, timeout, and redirect
rejection. DNS rebinding is not pinned; restrict outbound network access when
administrators are not fully trusted.

**`isPayAsYouGo` is the runtime authority for PAYG classification**, not
`PAYG_DEFAULT_PROVIDERS` in `@claw/shared-constants`. That constant is only the
default: the `20260829120100_add_connector_payg_flag` migration backfills it for
`OPENAI, ANTHROPIC, GEMINI, DEEPSEEK, GROK, AWS_BEDROCK`, and
`paygDefaultForProvider()` applies it to newly created connectors. After that,
the admin toggle on `PATCH /connectors/:id` decides (ADR-082).

`false` is the safe default: a provider nobody has classified is free until an
operator says otherwise. `OLLAMA` stays `false` even for Ollama-Cloud
connectors, which do cost money upstream — the classification grain is the
provider, an Ollama-Cloud connector is indistinguishable from a self-hosted one
at that grain, and defaulting the pair to metered would charge users for
inference running on their own hardware. The toggle is the lever.

### ConnectorModel

| Column                   | Type              | Notes                                                                                                                             |
| ------------------------ | ----------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| id                       | String            | CUID primary key                                                                                                                  |
| connectorId              | String            | FK to Connector                                                                                                                   |
| provider                 | ConnectorProvider | Denormalized for queries                                                                                                          |
| modelKey                 | String            | API model identifier                                                                                                              |
| displayName              | String            | Human-readable name                                                                                                               |
| lifecycle                | ModelLifecycle    | ACTIVE, DEPRECATED, SUNSET                                                                                                        |
| supportsStreaming        | Boolean           | Streaming capability                                                                                                              |
| supportsTools            | Boolean           | Function calling support                                                                                                          |
| supportsVision           | Boolean           | Image input support                                                                                                               |
| supportsAudio            | Boolean           | Connector can serve speech-to-text / audio input for this model                                                                   |
| supportsVideoInput       | Boolean           | Native video input (migration `20260925120000_add_connector_model_video_input`)                                                   |
| supportsStructuredOutput | Boolean           | JSON mode support                                                                                                                 |
| maxContextTokens         | Int?              | Context window size                                                                                                               |
| effortValues             | String[]          | Effort levels the model accepts (`effort_values`, ADR-340). Empty means no effort setting; chat never sends one then.             |
| kind                     | ModelKind         | CHAT, TOOL, EMBEDDING, AUDIO, RERANKER. Only CHAT (and audio-output AUDIO) reaches the picker                                     |
| kindReason               | String?           | Why a sync said non-CHAT ("Google lists only: createDecision"). Migration `20261122120000_connector_model_kind_reason_and_events` |

`effortValues` comes from the provider listing where it says (Anthropic `capabilities.effort`, Ollama `/api/show`
`thinking.values`, OpenRouter `reasoning.supported_efforts`), else from the exact-id table in
`constants/model-effort.constants.ts` (OpenAI, Gemini, Grok, DeepSeek; taken from public documentation, not live-proven).

`none` and `minimal` belong in the list: chat sends the lowest value when nobody picked a level
([ADR-358](../13-adr/adr-358-a-call-nobody-picked-an-effort-for-gets-the-lowest.md)), and a model that does not think unless
asked (GPT-5.1, 5.2, 5.4, Gemini 2.5 Flash-Lite) would otherwise be switched on. OpenRouter never lists `none`, so the
parser adds it unless `reasoning.mandatory` is true. Migration `20261231120000_effort_values_thinking_off` fills stored rows.

Gemini lists its models as `models/<id>` and the table holds the plain id, so until 2026-12-30 no Gemini model ever got a
level and the user was told it was not applied. The prefix is now ignored for the lookup; a sync fills the column. Live
on a local stack, same question to `models/gemini-3.5-flash-lite`: Low 1,941 and High 3,503 thinking tokens. The user
pays for those tokens ([ADR-357](../13-adr/adr-357-the-user-pays-for-thinking-once-on-every-provider.md)).

### ConnectorHealthEvent

Records health check results with status, latency, and any error messages. Indexed by `checkedAt` for time-series queries.

### ConnectorModelEvent (`connector_model_events`, 2026-11-22)

The visibility trail. A sync that flips a model's kind (`KIND_CHANGED`) or unexposes it
(`UNEXPOSED_BY_SYNC`: adapter verdict, or the provider stopped listing it) writes one row with
`beforeKind`/`afterKind`, `beforeExposure`/`afterExposure` and `reason`. Computed by
`detectSyncModelEvents` from the rows read before the sync and the same `syncKindFields` the
repository writes. Best effort: a failed write is logged and never fails the sync.
`connector_health_events` was not reused: its `status` is a required connector-health enum.

### ModelSyncRun

Tracks model sync operations with counts of models found, added, and removed per run.

## API Endpoints

| Method | Path                       | Auth   | Description                                             |
| ------ | -------------------------- | ------ | ------------------------------------------------------- |
| GET    | /                          | Bearer | List connectors                                         |
| POST   | /                          | ADMIN  | Create connector                                        |
| GET    | /:id                       | Bearer | Get connector details                                   |
| PATCH  | /:id                       | ADMIN  | Update connector                                        |
| DELETE | /:id                       | ADMIN  | Delete connector                                        |
| POST   | /:id/test                  | ADMIN  | Test connector connectivity                             |
| POST   | /:id/sync                  | ADMIN  | Trigger model sync                                      |
| GET    | /:id/models                | Bearer | List models for a connector                             |
| PUT    | /:id/models/prompt-caching | ADMIN  | Switch Anthropic prompt caching per model (default OFF) |
| GET    | /:id/health                | Bearer | Get health history                                      |
| PUT    | /:id/models/exposure       | ADMIN  | Expose/unexpose; answer adds `notInPicker` (see below)  |
| GET    | /model-visibility          | ADMIN  | "Why is model X not in the picker?" diagnostic          |

**Model visibility (2026-11-22).** `GET /connectors/model-visibility?provider=GEMINI&modelKey=models/gemini-decision-1`
(`ADMIN_CONNECTORS_MANAGE`; query params because Gemini keys carry a slash) returns
`{ provider, modelKey, visibleInPicker, firstFailingGate, model: { connectorId, connectorName, displayName, kind, kindReason, exposure, lifecycle } | null, gates: [{ gate, status: PASS|FAIL|UNKNOWN|SKIPPED, detail }], recentEvents: [...] }`.
Gates in order: `EXISTS`, `CONNECTOR_ENABLED`, `LIFECYCLE_ACTIVE`, `EXPOSED`, `KIND_CHAT` (connector side,
the `available-models` filter), then `IN_ROUTING_REGISTRY`, `NOT_ROUTER_ONLY`, `PRICED` from routing-service
`GET /internal/router-models/visibility` (service token; read with the shared `ROUTING_SERVICE_URL`). Routing down
reads `UNKNOWN`, never an error. A model on several connectors is judged on the row that passes the most connector
gates. Plan access is per user (auth-service) and not judged.

**Exposing a non-chat model is allowed** (tool use), but `PUT /:id/models/exposure` with `exposed: true` adds
`notInPicker: [{ modelKey, kind, kindReason }]` for every requested model the picker will still hide, and the admin
page shows a warning. Unexposing returns `notInPicker: []`.

`PATCH /:id` accepts `isPayAsYouGo` (`ADMIN_CONNECTORS_MANAGE`). Omitting the
field leaves the current classification alone rather than resetting it to the
provider default, so an unrelated rename can never silently stop metering. Every
flip is written to the structured audit log as
`connector_payg_enabled` / `connector_payg_disabled` with the previous value.

**Admin-facing name: "credit connector" (2026-10-01).** The Connectors page labels
`isPayAsYouGo` as a "Credit connector" switch on both create and edit, and shows a
`Credit` / `Included` badge on every connector card. No new column or migration:
`POST /connectors` also accepts `isPayAsYouGo` (the form always sends it, starting
from the provider default so an OpenAI connector begins ON and Ollama OFF), and every
list/detail response already carries it. Semantics: ON = usage is paid from the
user's credit and free plans get `creditConnectorFreeRequestsPerMonth` free requests
(plan setting, auth-service); OFF = included in the plan. Policy rollup unchanged.

### Internal endpoints (`/internal/connectors`)

| Method | Path                     | Consumer      | Description                                                         |
| ------ | ------------------------ | ------------- | ------------------------------------------------------------------- |
| GET    | /config                  | all services  | Decrypted provider credentials                                      |
| GET    | /models-snapshot         | routing, chat | Upstream model catalog; `supportsTools` decides chat's native tools |
| GET    | /health-snapshot         | routing       | Per-provider connector health                                       |
| POST   | /models/validate-exposed | auth          | Filter offerable provider/model                                     |
| GET    | /payg-policy             | auth          | Which providers debit credit                                        |

`GET /internal/connectors/payg-policy` returns
`{ providers: { OPENAI: true, OLLAMA: false, … } }` — one entry per DISTINCT
provider holding a connector row, `true` when **any enabled** connector for it
is PAYG. A disabled connector never makes its provider metered but still
contributes the key, so the caller gets an explicit `false` instead of an absent
key it would have to guess about.

**No `connector.payg_policy_changed` event accompanies a toggle, deliberately.**
auth-service caches this response for `PAYG_POLICY_CACHE_TTL_SECONDS` (60 s),
which already bounds the staleness of an action an administrator takes a handful
of times a year. Adding an exchange binding, a consumer and a boot-ordering
dependency to save at most 59 seconds is not worth the failure modes.

## The public model catalog

`GET /api/v1/internal/connectors/public-catalog` (`@Public()` + `ServiceTokenGuard`)
is what the marketing pages list models from. Three things about it are
deliberate:

**It reads `findExposedForCatalog` — the same query that fills the in-app model
picker.** So the public list and the list a signed-in user can actually choose
from cannot disagree. A page advertising a model nobody can select is a lie; one
omitting a model users have is a missed sale. Sharing the predicate keeps them in
step without anyone remembering to.

**It carries no price, no rate, and no connector identity.** Rule 37 forbids a
provider rate in any non-admin response, and a public page is the least-admin
surface there is; `usageTier` (a coarse band) is the most the public may learn
about relative cost. Connector ids, status and base URLs are this deployment's
operational detail, not product information.
`public-model-catalog.service.spec.ts` asserts all of that by serialising the
response and grepping it.

**Display names are formatted on read as well as on write.** Gemini's `/models`
returns ids namespaced as `models/gemini-2.5-pro`, and the old formatter
title-cased the whole string — the picker and the catalog both showed
"Models/gemini 2.5 Pro". `formatModelDisplayName` strips the namespace, keeps
acronyms uppercase (`TTS`, not `Tts`) and leaves version tokens alone (`70b`,
not `70B`). It is idempotent, and applied on read too, so rows synced before it
existed render correctly without waiting for an administrator to re-sync.

Note this fixes the NAME only. `modelKey` still carries Gemini's `models/`
prefix, because it is the key used for provider calls, plan model access and
cost lookups — changing it is a data migration, not a formatting change.

**The same formatting is applied to `getAvailableModels`**, the user-facing
endpoint behind the composer's model picker. It was missed on the first pass —
the public marketing catalog was fixed while signed-in users kept seeing
"Models/gemini 2.5 Pro" in the picker, which was found by opening the real
picker rather than by any test. Both read paths now format, so neither has to
wait for an administrator to re-sync a connector.

## Encryption

API keys and credentials are encrypted at rest using AES-256-GCM:

1. A 256-bit key is derived from the `ENCRYPTION_KEY` environment variable (64 hex characters)
2. Each connector config gets a unique IV (initialization vector)
3. The encrypted blob + IV + auth tag are stored together in `encryptedConfig`
4. Decryption happens only when the config is needed for an API call

### LLM-gateway headers (F092, 2026-09-29)

A connector can sit behind LiteLLM, Portkey, Helicone, Cloudflare AI Gateway or
a Bedrock/Vertex proxy: point `baseUrl` at the gateway and send
`gatewayHeaders` (`{ "x-portkey-api-key": "..." }`) on create/update.

- Validated by `dto/gateway-headers.dto.ts`: at most 10, RFC 9110 token names,
  no CR/LF/NUL in values, no duplicate names in any case, and never a name the
  connector owns (`Authorization`, `x-api-key`, `x-goog-api-key`,
  `anthropic-version`, `anthropic-workspace-id`, `Host`, `Cookie`, transport
  headers — `constants/gateway-headers.constants.ts`).
- Stored AES-encrypted in `encrypted_gateway_headers`; masked as `****` in
  every response; only the COUNT is logged.
- On update, `{}` clears them and omitting the field keeps them.
- `withGatewayHeaders` adds them UNDER the provider's own headers (OpenAI,
  Anthropic and every OpenAI-compatible preset adapter), and
  `/internal/connectors/config` returns them so chat-service does the same on
  the buffered and streaming cloud paths.
- The destination host is still checked per request by `assertSafeRequestUrl`
  with `declaredHost(baseUrl)`; gateway support adds no SSRF allowance.

Not built: a gateway entity of its own, per-gateway spend limits, group model
policy, SSO, gateway failover, an admin-UI field (API only today), and the
extension surface.

## Model Sync Process

When a sync is triggered:

1. Service calls the provider's model listing API (e.g., OpenAI `/v1/models`)
2. Compares returned models with stored `ConnectorModel` records
3. Adds new models, marks removed models as SUNSET
4. Updates capability flags on create AND update. Media input flags
   (`supportsVision`, `supportsAudio`, `supportsVideoInput`) come from per-adapter,
   fail-closed name heuristics in `constants/*-heuristics.constants.ts` — no provider
   list endpoint reports input modalities. The models snapshot maps them to
   `modalitiesIn` `IMAGE_INPUT` / `AUDIO` / `VIDEO_INPUT` — and for GEMINI it
   re-applies the audio/video heuristics on read (`snapshot-media-capability.utility.ts`),
   because there is no scheduled sync and a row synced before a heuristic
   changed keeps its old flag until an admin re-syncs. Per-provider table and
   the OpenAI audio provider-level fallback: `apps/claw-connector-service/CLAUDE.md`
   § "Media input capability flags".
5. Records the sync run with counts
6. Publishes `connector.synced` event

## Health Checks

Periodic health checks verify each connector is reachable:

1. Sends a minimal API request to the provider
2. Records response time and status
3. Updates the connector's `status` field
4. Publishes `connector.health_checked` event

## Events

| Event                    | Direction | Consumers      |
| ------------------------ | --------- | -------------- |
| connector.created        | Publish   | audit          |
| connector.updated        | Publish   | audit          |
| connector.deleted        | Publish   | audit          |
| connector.synced         | Publish   | audit, routing |
| connector.health_checked | Publish   | audit, routing |

## Provider Adapters

Each cloud provider has specific API patterns:

| Provider    | Auth         | Model List API                     | Chat API                  |
| ----------- | ------------ | ---------------------------------- | ------------------------- |
| OpenAI      | Bearer token | GET /v1/models                     | POST /v1/chat/completions |
| Anthropic   | x-api-key    | GET /v1/models                     | POST /v1/messages         |
| Gemini      | API key      | GET /v1/models                     | POST /v1/generateContent  |
| DeepSeek    | Bearer token | GET /v1/models (OpenAI-compatible) | POST /v1/chat/completions |
| AWS Bedrock | IAM/SigV4    | ListFoundationModels               | InvokeModel               |
| Ollama      | None         | GET /api/tags                      | POST /api/generate        |
| Grok (xAI)  | Bearer token | GET /v1/models (filters grok-\*)   | POST /v1/chat/completions |

### Anthropic Adapter Notes

- **Base URL**: `https://api.anthropic.com/v1` — the adapter appends `/models`,
  so the stored value is the API root _including_ `/v1`. Leaving the field blank
  uses this default; `https://api.anthropic.com` requests `/models` at the host
  root and 404s.
- **`anthropic-version: 2023-06-01`** — a dated API version, not a feature flag.
  It does not follow the calendar: there is no `2024-06-01`, and sending one
  fails every call with HTTP 400 before the request is routed. Opt-in features
  (including the native `document` content part for PDFs) travel on the separate
  `anthropic-beta` header. The value is pinned in `anthropic.constants.ts` and a
  test fails if it moves — do not "bump" it to enable a feature.
- **Workspace ID**: an _identity-linked_ key (tied to a user, not scoped to a
  workspace) is rejected on every call until the request names its workspace.
  The connector stores it in `Connector.workspaceId` and the adapter sends
  `anthropic-workspace-id`. A workspace-scoped key needs none — and because a
  blank header is itself a 400, the adapter omits it when the value is unset or
  whitespace rather than sending an empty string.
- **Model list**: synced live from `GET /v1/models`; `display_name` is used when
  the provider sends one, otherwise the id is title-cased.
- **Capabilities**: every Claude model is registered as streaming + tools +
  vision + structured output, audio off.

### Grok/xAI Adapter Notes

- **Base URL**: `https://api.x.ai/v1` (OpenAI-compatible format)
- **Model filtering**: Only models with `grok-` prefix are synced (excludes image/embedding models)
- **Vision support**: Auto-detected from model name (`vision` substring)
- **Chat execution**: Uses the same `callCloudProvider()` path as OpenAI/DeepSeek (OpenAI-compatible endpoint)
- **Routing integration**: GROK is included in the fallback chain and capability priority map
- **Cost tier**: $3.00/$15.00 per 1M tokens (input/output) — same tier as Anthropic

### OpenAI-compatible presets (ADR-117)

15 more providers — OpenRouter, Groq, Cerebras, SambaNova, DeepInfra,
Fireworks, Together, Mistral, Moonshot, Z.ai, Qwen, Cloudflare Workers AI,
Vercel AI Gateway, Perplexity, Cohere — are served by ONE adapter class,
`OpenAICompatibleAdapter`, constructed once per preset from `CONNECTOR_PRESETS`
in `@claw/shared-utilities` (`connector-presets` subpath). Nothing
provider-specific is hard-coded in the adapter; everything comes from the
preset the registry defines: base URL, model-list endpoint and shape, health
endpoint (or a one-token completion for providers with no key-scoped GET,
e.g. Perplexity), a static model catalogue for providers with no usable list
endpoint (Z.ai, Perplexity), tool/vision support, and PAYG default.

`Connector.accountId` is a new nullable column, used only by Cloudflare
Workers AI: its URLs are scoped to an account
(`https://api.cloudflare.com/client/v4/accounts/{ACCOUNT_ID}/ai/v1`), filled
from this column by `ConnectorsManager.getExecutionConfig` before chat-service
ever sees the URL. Validated as 32 lowercase hex characters in
`create-connector.dto.ts` before it is stored.

Adding provider #16: see
[`skills/add-an-openai-compatible-provider.md`](../../skills/add-an-openai-compatible-provider.md).
Never re-type a preset's base URL or display name anywhere else —
`tools/__tests__/connector-preset-single-source.test.mjs` fails the build if
you do.

## Key-credit headroom (ADR-124, 2026-09-25)

`GET /api/v1/internal/connectors/credit-headroom?provider=<PROVIDER>` (service
token required) answers `{ known, remainingMicroUsd }` for the connector
chat-service would execute on. Presets opt in with `creditHeadroom` in
`CONNECTOR_PRESETS`; OpenRouter reads `/key` (`limit_remaining`, `null` =
unlimited) and `/credits` (`total_credits − total_usage`), and the smaller
known balance wins. The adapter method is `getCreditHeadroom()` (optional on
`ProviderAdapter`); `CreditHeadroomManager` caches per connector for 60 s,
endpoints time out at 2.5 s, and every failure is `known: false` so chat-service
falls back to no pre-flight cap. USD floats are converted to integer micro-USD
by truncation (`usdAmountToMicroUsdFloor`).

## Prompt-caching switch (ADR-153, 2026-10-01)

`connector_models.prompt_caching` (default `false`) asks Anthropic to cache a model's
prompt. It changes what a request costs (a cache write is billed at a premium in
routing-service's `ModelCostVersion.cacheWritePerMillionMicroUsd`), so it is an
administrator decision per model: `PUT /connectors/:id/models/prompt-caching`
`{ modelKeys (1..200), enabled }`, `ADMIN_CONNECTORS_MANAGE`, audit-logged as
`model_prompt_caching_enabled` / `_disabled`, ANTHROPIC rows only (a forged or foreign key
updates nothing). A sync never writes it; `replaceMany` resets it to OFF when it marks a
model REMOVED, like exposure. It is published as `promptCaching` on the models snapshot,
which chat-service caches for 60 s, so a flip takes effect inside a minute. Publish the
model's write AND read rates before flipping it on.

## Model output ceilings (ADR-125, 2026-09-25)

`connector_models.max_output_tokens` is the catalog's published output limit,
written by every sync (OpenRouter `top_provider.max_completion_tokens`, Groq
`max_completion_tokens`, Gemini native `Model.outputTokenLimit` via
`GeminiAdapter.fetchNativeLimits`). Ollama / Ollama Cloud publish no output
ceiling (`/api/show` only has the input `context_length`), so theirs stays NULL
and is learned from the first refusal. `learned_max_output_tokens` (+ `learned_max_output_at`)
is written by `POST /api/v1/internal/connectors/models/output-limit`
(`{ provider, model, maxOutputTokens }`, service token) when chat-service sees a
provider refuse a `max_tokens` — only ever lowered, never touched by sync, and
matched across catalog spellings (`modelKeyVariants`). The models-snapshot
publishes the smaller of the two as `maxOutputTokens`; routing-service's registry
sync and chat-service's pre-clamp both read it.

## Media-output models (2026-10-31)

Connector snapshot `modalitiesOut` now comes from the shared id classifier (`IMAGE_OUTPUT` / `VIDEO_OUTPUT` / `AUDIO_OUTPUT`, plus `mediaKind`). Routing stores it, leaves media models out of text AUTO and execution candidates, and keeps them for pickers and media-tool targets. Migration `20261031120000_media_output_modalities` backfills the registry and adds the xAI `grok-imagine-*` rows; cost seed v15 prices them and the audio models. See the workspace CLAUDE.md files.

## Exposure policy for media-generation models (2026-11-01)

Exposure is normally an admin decision (new models arrive UNEXPOSED). Media models are the exception: an image, video, speech or music model that routing-service's cost seed prices is EXPOSED by policy, because the seed row carries a cost class (so plan cost-class limits apply) and an unpriced model is refused at the hold. The list is `PRICED_MEDIA_MODEL_KEYS_BY_PROVIDER` in `@claw/shared-utilities`; add a model there in the same change that seeds its price (a routing-service spec fails if the two drift). Aggregator ids (OpenRouter Lyria, ...) are never listed: they stay UNEXPOSED until priced individually.

- New rows: `newMediaModelExposure` creates them EXPOSED; an update never changes exposure, so an admin who hides one keeps it hidden.
- `adapterKindFields` ignores Google's `predict` verdict (TOOL) for these models, otherwise every sync would unexpose Veo.
- Migration `20261031150000_expose_priced_media_models` exposes the existing rows and repairs their kind (AUDIO for speech/music, else CHAT). Idempotent.
- `GET /connectors/available-models` returns CHAT plus audio-output AUDIO rows, with `mediaKind` / `modalitiesOut`.

### Follow-up 2026-11-01 (production QA v1.226.0)

Migration `20261031150000_expose_priced_media_models` missed Veo x3 (kind TOOL), `chatgpt-image-latest` and the dated `gpt-4o-mini-tts-2025-*` ids on prod. `20261101120000_expose_priced_media_models_v2` (the first is left untouched) matches the provider by enum OR provider-definition key, strips the `models/` prefix and a trailing `-YYYY-MM-DD` / `-YYYYMMDD` snapshot date, and repairs kind (speech/music AUDIO, the rest CHAT, so Veo leaves TOOL). If a row is still hidden after it ran, check the connector is enabled and the row ACTIVE, and that the migration shipped in that release. `isPricedMediaModel` applies the same prefix and date rules in sync. Unpriced ids (gemini-3.8-flash-tts, lyria-realtime-exp, OpenRouter lyria) stay UNEXPOSED. `available-models` reports `supportsVision` / `supportsVideoInput` false for speech and music models, and the picker never badges them with Vision.

Prod check 2026-11-01: Veo x3 and `chatgpt-image-latest` were lifecycle REMOVED (the provider's model list omits models that still work). v2 now also restores REMOVED rows of the priced list to ACTIVE + EXPOSED. Sync (`replaceMany`) no longer marks a known priced media model REMOVED when the provider list omits it, and brings an already-removed one back; omitted chat models are still REMOVED. `available-models` reads these rows from the database, with no live provider list call. SUNSET rows (retired after repeated "model unavailable" answers) are not restored.

## Context windows from the provider (ADR-219, 2026-11-22)

An Ollama model with no entry in `OLLAMA_CLOUD_MODEL_METADATA` gets its window from Ollama `POST /api/show` during sync (`<arch>.context_length`, Zod-parsed; same base URL, key and declared host as `/api/tags`). Bounded: 4 concurrent, 5 s per call, 100 calls and 30 s per sync; cached 24 h (found) / 1 h (failed); a failure leaves the window unset and never fails the sync. The table wins when present. Preset lists also read Mistral `max_context_length`, vLLM `max_model_len` and Cloudflare's `context_window` property.

## Ollama vision comes from Ollama (2026-12-01)

The sync stores `supportsVision` from the `capabilities` list Ollama reports, never from the model name. ollama.com
lists it on `/api/tags`; a local Ollama only on `/api/show`, looked up within the bounds above. With no answer a new
row is blind and a stored row keeps its value. The old name pattern stored `gemma4:31b` as blind, so no
Ollama-connector model could see images anywhere (chat attachments, AUTO routing for image turns, Highlight judges).

**After a deploy** the scheduled sync of every keyed connector runs 3 to 13 minutes after boot and then every 6 hours,
so the flags correct themselves. To apply them at once, press Sync on the Ollama connector. Check:

```sql
select count(*), count(*) filter (where supports_vision) from connector_models
 where provider = 'OLLAMA' and lifecycle = 'ACTIVE';
```

routing-service and chat-service read the new flags from the models snapshot after the sync.

**Not changed, worth knowing:** for a custom provider whose list reports no modality (NVIDIA NIM lists ids only), the
provider definition's "Supports vision" box applies to every model of that provider. If text-only models there show as
seeing (for example `codegemma-7b`), check that box, untick it and sync.

## Base URLs are trimmed in one pass (2026-11-29)

`src/common/utilities/trailing-slash.utility.ts` (`trimTrailingSlashes`) takes the slashes off the end of a configured base URL
by walking back from the end. The pattern it replaced (`/\/+$/`) retried a slash run from every start and cost the square of the
run (200,000 slashes: 12 to 14 s, measured 2026-11-29). Same result, linear. Use it for every new base-URL trim; each service
keeps its own copy (services do not share code outside the `@claw/shared-*` packages).

## Which connector URLs may be private (SSRF, 2026-11-30)

- **Provider-definition links** (`defaultBaseUrl`, `registerUrl`, `apiKeyUrl`, `pricingUrl`, `docsUrl`) must be public
  https. `isAllowedCloudProviderUrl` uses the shared table (`packages/shared-utilities/src/network-address/`). Before this
  it knew three IPv6 prefixes and missed `100.64.0.0/10`, trailing-dot names and single-label service names.
- **A connector's own `baseUrl`** (`ADMIN_CONNECTORS_MANAGE`) may still be private on purpose: local Ollama, llama.cpp
  and self-hosted gateways. Cloud metadata is refused, in every spelling.
- **At request time the addresses decide ([ADR-245](../13-adr/adr-245-pinned-outbound-requests.md), 2026-12-01).** Every
  call goes through `common/utilities/http.utility.ts`:
  - a `*_URL` host of the deployment (`OLLAMA_BASE_URL`, `ROUTING_SERVICE_URL`) or a shared constant keeps the ordinary
    `fetch`, private addresses included;
  - any other base is resolved once, every answer is checked, and the connection is made to a checked address
    (`pinnedFetch`). A connector's base may be private; a name resolving to metadata is refused with nothing sent;
  - a **provider-definition** base (while a request still goes to the definition's own host) is **public only**: the
    runtime adapter passes `publicOnly`. A connector that overrides the base keeps the connector rule.
    Redirects stay refused. Tests replace `outboundTransport` / `outboundResolution`
    (`common/constants/outbound.constants.ts`, `vitest.setup.ts`); `http-pinned.utility.spec.ts` runs the real client.
    A pinned call opens a new connection and ignores `HTTP_PROXY`.
- The other definition links (`registerUrl`, `apiKeyUrl`, `pricingUrl`, `docsUrl`) are never fetched by a service: the
  text check is their whole check.

## Account deletion (2026-12-12)

No end-user data lives here: every connector (and its provider key) is created by an administrator, and models, health
events and sync runs belong to the connector. When an administrator account is deleted, `user.deleted` makes
`modules/account-deletion` null the `createdBy` and `updatedBy` of the provider definitions that person authored; the
definitions themselves are shared configuration and stay. The event is re-published at +1 h and +24 h; the update is
idempotent, and a failure throws so the broker retries and then dead-letters.

## Media kinds and the models-by-kind catalogue (2026-12-24)

`ModelKind` also has `IMAGE`, `VIDEO`, `TRANSCRIPTION` and `DECISION` (migration `20261224120000_model_kinds_for_media`, additive). Rows keep their old kind until the next sync rewrites it (the scheduler runs every 6 hours, `MODEL_SYNC_INTERVAL_MS`). `GET /connectors/models-by-kind?kinds=IMAGE,VIDEO` (MODEL_USE_ALLOWED; kinds AUDIO, IMAGE, VIDEO, TRANSCRIPTION or DECISION, never CHAT) answers the exposed ACTIVE rows shaped like `available-models`, for the price screens and media pickers. A model is priced-and-exposed only when it is in `PRICED_MEDIA_MODEL_KEYS_BY_PROVIDER` (`packages/shared-utilities`), kept equal to the routing seed by `priced-media-models.spec.ts`; add a model there in the same change that seeds its price. Tests written, not run on Windows: `dto/__tests__/models-by-kind-query.dto.spec.ts`.

### OpenRouter media models get their own kind (2026-12-24)

- OpenRouter names the output type itself, and that name wins over any guess from the model id: `speech` is AUDIO, `transcription`
  is TRANSCRIPTION, `decisions` is DECISION, `video` and `image` are media rows. `embeddings` and `rerank` are dropped.
- These rows arrive UNEXPOSED, so no chat dropdown offers a model that cannot chat.
- A listed price is kept as a token price only for a decision model or a model that also answers in text. The list puts prices per
  character, per second and per image in the same field, and reading those as token prices would charge a wrong amount.
- `context_length: 0` means "not published". Before this change it failed the check and the model was silently dropped.
- They arrive because the preset asks for `?output_modalities=all` (`packages/shared-utilities`). Without it OpenRouter lists text
  models only. That line landed after the kinds above on purpose: the other way round those models would arrive as chat models.

## Ollama catalogue limit is a setting

`connector.ollamaCatalogMaxModels` (default 250, 50 to 3000) is the most models one Ollama sync keeps.
Models above it are left out and `syncModels` logs how many. Admins change it on `/admin/settings/connector`
(API `/api/v1/connectors/admin/tunable-settings`, ADMIN only, audited, with history).

## Metrics

`GET /api/v1/metrics` (internal only, no nginx route) serves the settings registry series `claw_connector_settings_*`.
Prometheus scrapes it as `claw-connector-settings` (`connector-service:4003`); alerts are in
`infra/prometheus/rules/connector-settings.rules.yml` ([metrics](../08-runtime-devops/metrics-and-dashboards.md)).

## Ollama cloud context windows of the successor models (2026-12-30)

`ollama-cloud-models.constants.ts` lists `glm-5.3`, `glm-5.4`, `deepseek-v4.1-flash` and `mistral-large-4`, the
models that replace the ones Ollama retires on 2027-01-07
([ADR-338](../13-adr/adr-338-a-retired-model-pick-moves-to-its-successor.md)).
