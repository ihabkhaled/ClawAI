# Service Guide: claw-ollama-service

## Overview

| Property    | Value                      |
| ----------- | -------------------------- |
| Port        | 4008                       |
| Database    | PostgreSQL (`claw_ollama`) |
| ORM         | Prisma 5.22                |
| Env prefix  | `OLLAMA_`                  |
| Nginx route | `/api/v1/ollama/*`         |

The ollama service acts as a proxy and management layer for the local Ollama runtime. It manages the model catalog (30 models across 6 categories), handles model downloads with SSE progress streaming, assigns model roles, and provides generation endpoints.

## Database Schema

### LocalModel

| Column       | Type           | Notes                              |
| ------------ | -------------- | ---------------------------------- |
| id           | String         | CUID primary key                   |
| name         | String         | Model name (e.g., "gemma3")        |
| tag          | String         | Tag (e.g., "4b")                   |
| runtime      | RuntimeType    | OLLAMA, VLLM, LLAMA_CPP, etc.      |
| sizeBytes    | BigInt?        | Model file size                    |
| family       | String?        | Model family                       |
| parameters   | String?        | Parameter count string             |
| quantization | String?        | Quantization type                  |
| category     | ModelCategory? | CODING, REASONING, THINKING, etc.  |
| isInstalled  | Boolean        | Whether model is locally available |

Unique constraint: `(name, tag, runtime)`

### LocalModelRoleAssignment

| Column   | Type           | Notes                               |
| -------- | -------------- | ----------------------------------- |
| id       | String         | CUID primary key                    |
| modelId  | String         | FK to LocalModel                    |
| role     | LocalModelRole | ROUTER, LOCAL_FALLBACK_CHAT, etc.   |
| isActive | Boolean        | Only one active assignment per role |

Unique constraint: `(role, isActive)` -- ensures one active model per role.

### ModelCatalogEntry

| Column         | Type          | Notes                   |
| -------------- | ------------- | ----------------------- |
| id             | String        | CUID primary key        |
| name           | String        | Model name              |
| tag            | String        | Model tag               |
| displayName    | String        | Human-readable name     |
| category       | ModelCategory | CODING, REASONING, etc. |
| description    | String?       | Model description       |
| sizeBytes      | BigInt?       | Expected download size  |
| parameterCount | String?       | Parameter count         |
| runtime        | RuntimeType   | Target runtime          |
| ollamaName     | String?       | Ollama pull identifier  |
| isRecommended  | Boolean       | Featured in catalog UI  |
| capabilities   | String[]      | Capability tags         |

### PullJob

Tracks model download progress with status (PENDING, IN_PROGRESS, COMPLETED, FAILED), progress percentage, and byte counts.

### RuntimeConfig

Per-runtime configuration (base URL, enabled flag). Ollama runtime defaults to `OLLAMA_BASE_URL`.

## Model Roles

| Role                   | Purpose                             | Default Model |
| ---------------------- | ----------------------------------- | ------------- |
| ROUTER                 | Makes routing decisions (AUTO mode) | gemma3:4b     |
| LOCAL_FALLBACK_CHAT    | Default local chat model            | gemma3:4b     |
| LOCAL_CODING           | Code generation and review          | phi3:mini     |
| LOCAL_REASONING        | Chain-of-thought reasoning          | llama3.2:3b   |
| LOCAL_FILE_GENERATION  | Structured file content generation  | gemma3:4b     |
| LOCAL_THINKING         | Research and analysis tasks         | gemma3:4b     |
| LOCAL_IMAGE_GENERATION | Local diffusion model               | sdxl-turbo    |

## API Endpoints

### Public API

| Method | Path                      | Description                                                      |
| ------ | ------------------------- | ---------------------------------------------------------------- |
| GET    | /models                   | List installed local models                                      |
| GET    | /models/:id               | Get model details                                                |
| GET    | /models/:id/roles         | Get role assignments for a model                                 |
| POST   | /models/:id/roles         | Assign role to model (ADMIN)                                     |
| DELETE | /models/:id/roles/:roleId | Remove role assignment (ADMIN)                                   |
| GET    | /catalog                  | Browse model catalog (filterable)                                |
| GET    | /catalog/:id              | Get catalog entry details                                        |
| POST   | /catalog/:id/pull         | Start model download                                             |
| GET    | /pull-jobs                | List active download jobs                                        |
| GET    | /pull-jobs/:id/progress   | SSE stream of download progress                                  |
| DELETE | /pull-jobs/:id            | Cancel a download                                                |
| POST   | /generate                 | Generate text with a local model (JWT or service token, ADR-146) |
| POST   | /chat                     | Native chat with tools (JWT or service token, ADR-146)           |
| DELETE | /models/:id               | Delete an installed model (ADMIN)                                |

### Internal API (service-to-service)

| Method | Path                          | Description                       |
| ------ | ----------------------------- | --------------------------------- |
| GET    | /internal/installed-models    | List installed models for routing |
| GET    | /internal/model-by-role/:role | Get active model for a given role |
| POST   | /internal/generate            | Generate text (no auth required)  |

> **Current state (ADR-146, 2026-10-02).** The real internal routes are
> `GET /internal/ollama/router-model`, `/internal/ollama/installed-models` and
> `/internal/ollama/installed-snapshot`. All three are service-token only
> (`@UseGuards(ServiceTokenGuard)`, `Authorization: Service <INTER_SERVICE_AUTH_TOKEN>`).
> `POST /ollama/generate` and `POST /ollama/chat` take a user JWT OR the service
> token (`@AllowServiceToken()`); anonymous calls get 401. On any route without
> `@AllowServiceToken()` a service token is refused. Only `/health` and
> `/ollama/health` are public. Callers: chat-service, routing-service,
> memory-service, workspace-service — each sends its `buildInterServiceAuthHeader()`
> (workspace: `buildAuthHeader()`). See
> [ADR-146](../13-adr/adr-146-model-inference-requires-auth.md).

## Model Pull with SSE Progress

The pull flow:

1. POST to `/catalog/:id/pull` creates a PullJob record (PENDING)
2. Service calls Ollama's `/api/pull` with streaming enabled
3. Progress updates are written to the PullJob record
4. Frontend connects to `/pull-jobs/:id/progress` SSE endpoint
5. SSE events include: `{ status, progress, downloadedBytes, totalBytes }`
6. On completion, the model is synced to LocalModel table and `model.pulled` event is published
7. On failure, error is recorded and `model.pulled` event includes error details

## Auto-Pull on Startup

Models listed in the `AUTO_PULL_MODELS` environment variable (space-separated) are automatically pulled when the Docker container starts. Default list: `gemma3:4b llama3.2:3b phi3:mini gemma2:2b tinyllama`.

## Events

| Event           | Direction | Notes                          |
| --------------- | --------- | ------------------------------ |
| model.pulled    | Publish   | After model download completes |
| model.deleted   | Publish   | After model removed            |
| catalog.updated | Publish   | After catalog seed/update      |

## Ollama API Proxy

The service wraps the Ollama HTTP API:

| Ollama Endpoint    | Purpose                                                                                 |
| ------------------ | --------------------------------------------------------------------------------------- |
| GET /api/tags      | List installed models                                                                   |
| POST /api/generate | Generate text completion                                                                |
| POST /api/pull     | Download model (streaming)                                                              |
| DELETE /api/delete | Remove a model                                                                          |
| POST /api/show     | Model details; its `model_info` `<arch>.context_length` is the context window (ADR-234) |

## A caller that leaves cancels the model run (2026-11-30)

`POST /ollama/generate` and `POST /ollama/chat` abort their runtime request when the caller disconnects before being
answered (a Stop in chat, or any caller's timeout: routing, memory and workspace included). The signal comes from the
response's `close` (`common/utilities/caller-disconnect.utility.ts`); the request's own `close` fires as soon as its
body has been read, so it never reports a caller that left.

Cancelling also cancels a cold load: on Ollama 0.20.2 a model that was still loading when its only caller left was not
loaded 12 s later, although the same load takes 1.4 s when waited for. A caller whose timeout is shorter than the load
(routing's local router allows 20 s) could then keep a model from ever loading. After a disconnect the adapter
therefore sends one request with the model name and no prompt, which loads it (a no-op when loaded) and generates
nothing, with the caller's `keep_alive`. Cloud tags (`:cloud`, `-cloud`) get none.

The caller's disconnect is logged as `cancelled, the caller left`, not as a runtime failure.

## Context window and size of installed models (ADR-234, 2026-11-28)

The routing snapshot (`GET /internal/ollama/installed-snapshot`) carries two size fields per installed model, which the
model pickers write beside its name ("40K context · 8.2B params"):

- **`parameterCount`**: Ollama's own `details.parameter_size` string stored on `LocalModel.parameters` ("7.6B"),
  forwarded as is; routing-service parses it.
- **`contextWindowTokens`**: read from Ollama itself, once per installed model, by `OllamaContextWindowManager`
  (`managers/ollama-context-window.manager.ts`). It calls `POST /api/show` (`OllamaRuntimeAdapter.showModel`, the
  optional `RuntimeAdapter.showModel`) and `parseOllamaContextLength` reads `model_info`: the architecture's own
  `<general.architecture>.context_length` wins, else the largest `*.context_length`. The parse is a mirror of
  connector-service's `parseOllamaContextLength`; the two services never import each other.

Bounds (`constants/ollama-show.constants.ts`): 4 lookups in flight, 5 s per lookup, at most 100 lookups and 30 s in
total per snapshot (a skipped lookup is not cached and is tried next sync). An answer is remembered for a day, a failure
or a missing key for an hour, and a window read earlier is kept through a later failed lookup (routing-service writes
NULL over a window the snapshot omits). The cache holds only installed models. Only rows whose runtime is `OLLAMA` are
asked about. **Never invented**: a model whose window cannot be read is forwarded without one, and the pickers then
show its size alone. Checked read-only on the dev stack with `ollama show`: all 16 installed models state a context
length, so one sync fills all 16.

## Library discovery reads fetched text in one pass (2026-11-29)

The discovery manager no longer uses one global pattern with lazy groups for the search page, nor a digit-run pattern for a
tag's size. `scanLibraryItems`, `findParameterSizeInTag`, `hyphenateLetterNumberRuns` and `trimTrailingSlashes` give the same
answers in a single pass, so a hostile or huge page cannot hold the service for seconds. What was replaced, the measured
before/after and the rule for new scans are in the service's `CLAUDE.md` ("Scraped pages and tags are read in one pass").

## ComfyUI weights are pinned and verified (ADR-261, 2026-12-03)

Image-generation catalog entries (runtime `COMFYUI`) are not pulled through Ollama. `ComfyUIRuntimeAdapter` downloads each
`.safetensors` file from Hugging Face into the shared `comfyui-models-data` volume. Each registry entry in
`comfyui-downloads.constants.ts` is pinned to a commit revision and carries the file's `sha256` and `sizeBytes`; the download is
streamed through SHA-256, refused and deleted on a mismatch, size-capped, and its redirects (Hugging Face answers with a 302 to
its CDN, `us.aws.cdn.hf.co` on 2026-12-03) are followed by hand, at most 5 hops, each `https` on a Hugging Face host and each
through `pinnedFetch`. An entry with no verified hash is refused before any request. Ollama model pulls are verified by the
Ollama daemon itself. Rules, how to take a hash and the spec names are in the service's `CLAUDE.md`; the decision is
[ADR-261](../13-adr/adr-261-comfyui-weights-are-pinned-to-a-commit-and-verified-by-sha256.md).

Concurrency, "already present" and disk (review RV-W, ADR-261 addendum): one download per target file (a second pull of the
same file joins the first; the temp file is `<file>.<uuid>.partial` and its size on disk is checked before the rename); a file
counts as installed only at the exact pinned size, otherwise it is downloaded again through the verified path; a download needs
its size plus 1 GiB free (`InsufficientDiskSpaceException`, 507) and stale `<file>.*.partial` files older than a day are deleted
at pull start. The in-flight guards are in memory: the service runs one replica.
