# Claw Ollama Service - Development Rules

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../rules/65-akinator-runs-on-every-change.md)).**

> **Migrations, VERY STRICT:** `deprecated-prisma7-migrations/` is REFERENCE ONLY: never used, run, edited, added to,
> copied or named by a script (old migration names below are that history). Change `prisma/contract.prisma`, then
> `npm run migrate:dev -- --name x` (`prisma/migrations/app`). [Rule 52](../../rules/52-every-schema-ships-a-migration.md), [ADR-360](../../docs/13-adr/adr-360-every-service-runs-on-prisma-8.md).

## Service Overview

Ollama microservice for the Claw platform. Manages local AI model lifecycle: pull, assign roles, generate, catalog browsing, and download progress tracking.

## Ownership

- **Model Catalog**: Browse 30+ models across 6 categories (Coding, File Generation, Image Generation, Routing, Reasoning, Thinking)
- **Model Pull**: Download models with real-time SSE progress tracking
- **Role Assignment**: Assign models to roles (Router, Coding, Reasoning, Thinking, etc.)
- **Generation**: Proxy text generation requests to Ollama runtime
- **Chat**: Proxy native `/api/chat` — the only Ollama surface that accepts
  tool definitions and returns `message.tool_calls`. `/api/generate` is
  prompt-completion (no message array, no roles) so tools cannot be retrofitted
  onto it; an agent run has to switch surfaces, not just add a field. The tool
  catalog is passed through unmodified — it is authored and validated by
  chat-service, and rewriting it here would show the model a schema this
  service invented rather than the one the executor enforces.
- **Health**: Runtime health checks

## Tech Details

- **Port**: 4008
- **Database**: PostgreSQL (`claw_ollama`)
- **Cache**: Redis (shared)
- **Message Broker**: RabbitMQ (shared)
- **Upstream**: Ollama API at `OLLAMA_BASE_URL`

## Database Tables

- `LocalModel` — installed models (name, tag, runtime, category, sizeBytes, family, parameters)
- `LocalModelRoleAssignment` — model-to-role mappings (ROUTER, LOCAL_CODING, LOCAL_REASONING, etc.)
- `PullJob` — download job lifecycle (PENDING → IN_PROGRESS → COMPLETED/FAILED, with totalBytes/downloadedBytes)
- `RuntimeConfig` — runtime service configurations (Ollama, vLLM, llama.cpp, LocalAI, ComfyUI)
- `ModelCatalogEntry` — browsable catalog of 30 models (name, tag, category, description, capabilities)

## API Endpoints

| Endpoint                            | Method    | Auth                 | Description                            |
| ----------------------------------- | --------- | -------------------- | -------------------------------------- |
| /ollama/models                      | GET       | Yes                  | List installed models (paginated)      |
| /ollama/pull                        | POST      | Yes                  | Pull model by name                     |
| /ollama/assign-role                 | POST      | Yes                  | Assign role to model                   |
| /ollama/generate                    | POST      | JWT or service token | Generate text (prompt-completion)      |
| /ollama/chat                        | POST      | JWT or service token | Native `/api/chat` — messages + tools  |
| /ollama/health                      | GET       | Public               | Runtime health check                   |
| /ollama/runtimes                    | GET       | Yes                  | List runtime configs                   |
| /ollama/catalog                     | GET       | Yes                  | Browse model catalog with filters      |
| /ollama/catalog/:id                 | GET       | Yes                  | Single catalog entry                   |
| /ollama/catalog/:id/pull            | POST      | Yes                  | Pull from catalog                      |
| /ollama/pull-jobs                   | GET       | Yes                  | List active downloads                  |
| /ollama/pull-jobs/:id/progress      | GET (SSE) | Yes                  | Real-time download progress            |
| /ollama/pull-jobs/:id               | DELETE    | Yes                  | Cancel download                        |
| /internal/ollama/router-model       | GET       | Service token only   | Get router model (internal)            |
| /internal/ollama/installed-models   | GET       | Service token only   | Installed models with roles (internal) |
| /internal/ollama/installed-snapshot | GET       | Service token only   | Routing sync snapshot (internal)       |
| /runtime-progress/probe             | GET       | ADMIN                | Local-runtime rich-progress probe      |

## A caller that leaves cancels the model run (2026-11-30)

`POST /ollama/generate` and `/ollama/chat` pass `callerDisconnectSignal(response)` down to the runtime request. Until
this fix chat's Stop closed its own request and Ollama kept generating.

- **Watch the response's `close`, never the request's.** The request's fires once its body is read, before a handler
  runs.
- **After a disconnect the adapter sends a load-only request** (model, no prompt). Ollama abandons a model it is
  still loading when its caller leaves (seen on 0.20.2), so a short-timeout caller could keep a cold model from ever
  loading. A `:cloud` / `-cloud` tag gets none.
- A new inference route takes the same signal and posts through `postInference`.
- Spec: `modules/ollama/__tests__/caller-disconnect.spec.ts` (real controller, service, manager and adapter over
  HTTP).

## Inference requires login (ADR-146, 2026-10-02)

`POST /ollama/generate` and `POST /ollama/chat` were `@Public()`, so anyone who
reached nginx could run the GPU. Now:

- **Inference** carries `@AllowServiceToken()`: the global `AuthGuard` accepts a
  user JWT (`Bearer`) OR `Authorization: Service <INTER_SERVICE_AUTH_TOKEN>`
  (constant-time compare). On every route WITHOUT that decorator a service
  token is a 401 (`Service token not accepted on this route`).
- **`/internal/ollama/*`** is `@UseGuards(ServiceTokenGuard)` (service token
  only; `@Public()` there only skips the user-JWT guard).
- **Health** (`/health`, `/ollama/health`) stays public.
- **Callers** (chat, routing, memory, workspace) send
  `buildInterServiceAuthHeader()` / `buildAuthHeader()`. A new caller that
  forgets it gets `401 Missing authorization header`.
- Files: `src/app/guards/auth.guard.ts`, `src/app/guards/service-token.guard.ts`,
  `src/app/decorators/allow-service-token.decorator.ts`,
  `src/common/utilities/constant-time-equal.utility.ts`. Tests:
  `src/app/guards/__tests__/`.
- No plan/quota check here: any signed-in user may call inference directly.
  Metering still happens in chat-service.

## Runtime-progress probe (PR1 — local-runtime rich-progress)

`GET /api/v1/ollama/runtime-progress/probe` — admin-only diagnostic snapshot of
the Ollama runtime. Returns a `RuntimeProbeReport` (shape defined in
`@claw/shared-types/runtime-progress`) with reachability status, version,
installed models, optional execution profile, recent generate events, and a
boolean capability matrix:

```ts
RuntimeProbeReport = {
  provider: RuntimeProvider.OLLAMA,
  runtimeUrl: string,
  status: RuntimeProbeStatus,  // REACHABLE | UNREACHABLE | DEGRADED | …
  probedAtMs: number,
  latencyMs?: number,
  version?: string,
  models?: RuntimeProbeModel[],
  executionProfile?: RuntimeExecutionProfile, // CPU | CUDA | ROCM | METAL | …
  capabilities?: { streamingText, thinking, promptProgress, cancel, metrics, … },
  recentEvents?: RuntimeProbeRecentEvent[],
  errorType?: StreamingErrorType,
  errorMessage?: string,
};
```

Implementation: `src/modules/runtime-progress/controllers/runtime-progress.controller.ts`

- `services/ollama-probe.service.ts`. Guarded by `@Roles(UserRole.ADMIN)` —
  non-admins receive 403.

The probe powers the experiment-report capability matrix at
`docs/LOCAL_RUNTIME_PROGRESS_EXPERIMENT_REPORT.md`. Full architecture:
[`docs/03-architecture/runtime-progress.md`](../../docs/03-architecture/runtime-progress.md).

## Model Categories & Roles

| Category         | Role Enum              | Example Models           |
| ---------------- | ---------------------- | ------------------------ |
| Coding           | LOCAL_CODING           | qwen2.5-coder:7b/14b/32b |
| Reasoning        | LOCAL_REASONING        | deepseek-r1:7b/14b/32b   |
| Routing          | ROUTER                 | qwen3:1.7b, phi4-mini    |
| File Generation  | LOCAL_FILE_GENERATION  | qwen3:7b, llama3.3:8b    |
| Thinking         | LOCAL_THINKING         | glm-4.7-thinking         |
| Image Generation | LOCAL_IMAGE_GENERATION | (ComfyUI models)         |
| General          | LOCAL_FALLBACK_CHAT    | gemma3:4b                |

## Baseline rules

Baseline rules for every backend service (commands, absolute rules, declarations, library wrapping, Docker rebuild, workflow phases, checklists, output format): [docs/04-backend/backend-service-baseline.md](../../docs/04-backend/backend-service-baseline.md). This file adds only what is specific to `claw-ollama-service`.

## Commands

```bash
npm run dev              # Start with hot reload
npm run build            # Production build
npm run typecheck        # Type check
npm run lint             # Oxlint
npm run test             # Unit tests
npm run migrate:dev -- --name <name>  # Plan a migration
npm run migrate          # Apply migrations
npm run prisma:generate  # Regenerate Prisma client
npm run seed:catalog     # Seed model catalog by hand
```

The catalog also seeds itself at boot (`CatalogSeedService.onApplicationBootstrap`). The
`seed:catalog` script calls `tsx`, which is not a repository dependency, so npx fetches it.

## Routing snapshot sizes (ADR-234, 2026-11-28)

`GET /internal/ollama/installed-snapshot` carries `parameterCount` (`LocalModel.parameters`, "7.6B") and
`contextWindowTokens`. The window is read from Ollama itself: `OllamaContextWindowManager` calls `POST /api/show`
(`OllamaRuntimeAdapter.showModel`) once per installed `OLLAMA` model and `parseOllamaContextLength` reads
`model_info` (`<general.architecture>.context_length`, else the largest `*.context_length`). Bounded in
`constants/ollama-show.constants.ts` (4 in flight, 5 s each, 100 lookups and 30 s per snapshot, cached a day, a failure an
hour, a window read earlier survives a failed lookup because routing-service writes NULL over an omitted window).
**Never invent a window**: no key, a timeout or a malformed body leaves it out. The parse mirrors connector-service's;
do not import across services. A spec that builds `RoutingSnapshotManager` must mock
`managers/adapters/runtime-adapter-factory` (importing it builds every runtime adapter and needs the full environment).

## Scraped pages and tags are read in one pass (2026-11-29)

The ollama.com search page and its tag lists are fetched text, and the old patterns re-scanned them from every start
(`<a ` x 66,667 took 4.3 s, 200,000 digits 13 s, 200,000 letters 14 s, measured 2026-11-29). Now:

- `utilities/library-listing-scan.utility.ts` (`scanLibraryItems`) reads the search cards: an anchor whose `href` is
  `/library/<slug>`, the first `<h2 ...>name</h2>` and the first `<p ...>summary</p>` after it, at most
  `LIBRARY_TOP_LISTINGS`. It lists every marker's positions once (`occurrence-index.utility.ts`) and answers each question by
  binary search. It gives the cards the single global pattern gave, including that pattern's quirks (the last `href` in a
  tag, a title with a nested `<span>` is not a card, so such a page falls back to the slug-only list).
- `utilities/parameter-tag.utility.ts` (`findParameterSizeInTag`) finds `7b`, `1.5B`, `135m` in a tag.
- `utilities/letter-number-hyphen.utility.ts` makes `qwen3` into `qwen-3` for library slugs.
- `common/utilities/trailing-slash.utility.ts` trims the configured base URL.

Do not put the old patterns back. A new scan over fetched text needs a parity test and a 200,000-character hostile test
(see `library-listing-scan.utility.spec.ts`; its fixtures were recorded from the old pattern, which is not repeated because it
is a tag-matching expression).

## ComfyUI weights are pinned and verified (ADR-261, 2026-12-03)

`ComfyUIRuntimeAdapter.pullModel` writes `.safetensors` files into the shared models volume. They are no longer fetched from
`/resolve/main/`:

- **Every entry in `comfyui-downloads.constants.ts` carries `url` (a full 40-hex commit), `sha256` and `sizeBytes`.** Take the
  hash from `GET https://huggingface.co/api/models/<repo>/tree/<commit>?recursive=true` (`lfs.oid`, `lfs.size`) and confirm with
  a HEAD of the resolve URL (`X-Linked-ETag`, `X-Linked-Size`). Never type or guess a hash. A file that is not LFS or a hash you
  cannot read means the entry is not added: `assertDescriptorIsPinned` refuses an entry without 64 lowercase hex and a size,
  before any request.
- **`utilities/verified-weights-download.utility.ts`** does the work: `fetchWeightsFollowingAllowedRedirects` (by hand, at
  most 5 hops, each through `pinnedFetch`, each target `https` on `huggingface.co` or a `.huggingface.co` / `.hf.co` host, see
  `isComfyUIDownloadUrlAllowed`) and `streamVerifiedToFile` (SHA-256 and byte counter while streaming, cut off at size + 1 MiB,
  `.partial` deleted and an error thrown on any mismatch; only a verified file is renamed into place). No retry in the adapter.
- **Do not put `redirect: 'follow'` or a `main` URL back.** A new redirect host that Hugging Face starts to use is a refused
  install until the suffix list in `comfyui.constants.ts` is extended.
- Ollama pulls are verified by the Ollama daemon (layer digests); this service sends no `insecure` flag. It is the only code
  here that writes downloaded bytes to disk (`ComfyUIRuntimeAdapter`; the llama.cpp, vLLM and LocalAI adapters throw "not yet
  implemented").
- Spec: `managers/adapters/comfyui-runtime.adapter.download.spec.ts` (real adapter, real `pinnedFetch`, a loopback HTTP server)
  and `constants/__tests__/comfyui-downloads.constants.spec.ts`.
- **One download per target file** (review RV-W, ADR-261 addendum). `pullModel` keeps a module-level map keyed by the target path
  (`pullsInFlight`): a second pull of the same file joins the first one's result and makes no request. The temp file is
  `<file>.<random uuid>.partial`, so nothing else ever opens it; after the stream closes its size on disk must equal
  `sizeBytes` before the rename. `OllamaManager.pullModelFromCatalog` has the same join (`catalogPullStarts`, by model name) so
  its "is a job active" check and job insert cannot both run for one model. **Both guards are in memory: the service runs one
  replica.** A second replica needs a lock in the database or on the shared volume.
- **"Already present" means the exact pinned size** (`size === descriptor.sizeBytes`, O(1), no hashing). Any other size (an old
  `resolve/main` download, a damaged file) is downloaded again through the verified path. A file of the right size but the
  wrong bytes is still not caught: only a pull that streams it can prove the hash.
- **Before a download:** `assertEnoughFreeDiskSpace` (`statfs` of the target directory) refuses with
  `InsufficientDiskSpaceException` (`INSUFFICIENT_DISK_SPACE`, 507) when free space is below `sizeBytes` +
  `COMFYUI_DISK_SPACE_MARGIN_BYTES` (1 GiB), or when free space cannot be read. `sweepStalePartialFiles` deletes
  `<file>.*.partial` of that target's own prefix older than `COMFYUI_STALE_PARTIAL_MAX_AGE_MS` (1 day) at pull start; other
  files and recent partials are kept.

## Forced password change (ADR-265)

- A caller who still has to change their password gets 403 `PASSWORD_CHANGE_REQUIRED`. The global
  exception filter keeps that code (`pickPasswordChangeRefusalCode`); do not drop it when editing the filter.

## A model is picked from the chat dropdown, never typed (rules/71)

A setting here that names a model is chosen in the UI with the chat dropdown (`ModelPicker`), never a text box or a
list built by the screen, and the route that saves it checks the model against the connector catalogue, not only its
shape. Steps: [`skills/pick-a-model-with-the-chat-dropdown.md`](../../skills/pick-a-model-with-the-chat-dropdown.md).
