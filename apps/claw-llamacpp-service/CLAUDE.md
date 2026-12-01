# claw-llamacpp-service — Service-Specific Rules

**Port:** 4017
**Database:** `claw_llamacpp` (PostgreSQL, prefix `LLAMACPP_*`)
**Codename:** "Local Frontier" — runs frontier open-weight LLMs (Kimi K2.6, GLM-5.1, DeepSeek V3.2/V4) via vanilla `llama.cpp` binary.
**Status:** v0.2 (foundation + full cross-stack wiring: dynamic resolver, audit consumer, connector adapter, chat dispatch, routing health probe, frontend page, multi-vendor GPU passthrough). Live inference still depends on a downloaded model + (optionally) GPU passthrough enabled at the host.

## Purpose

Manages the full lifecycle of frontier open-weight models that exceed Ollama's practical envelope (>70B parameters). Owns binary install, HF download, process supervision, runtime config, OpenAI-compatible inference proxy, and hardware preflight.

## Layer ownership

| Layer                          | Owner                                                                                                         | Notes                                                    |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Catalog browse / refresh       | `CatalogService` + `CatalogRefreshManager`                                                                    | HF metadata enrichment, paginated list                   |
| Pull jobs (HF download)        | `PullJobsService` + `PullJobRunnerManager` + `PullJobProgressEmitterManager`                                  | SSE + resume + SHA verify                                |
| Model load / unload            | `ModelsLifecycleService` + `LlamaServerLauncherManager` + `ProcessSupervisorManager` + `RuntimeConfigManager` | Single resident model in v1; mutex-guarded               |
| Inference proxy                | `InferenceService` + `InferenceProxyManager`                                                                  | Pass-through SSE / non-SSE to llama-server child process |
| Hardware detection / preflight | `HardwareService` + `HardwareDetectorManager` + `PreflightValidatorManager`                                   | Hard gate per `05-risk-register.md` R-60                 |
| Binary lifecycle               | `BinaryService` + `BinaryInstallerManager` + `BinaryReleaseRepository`                                        | Auto-installs llama-server on bootstrap                  |
| Health rollup                  | `HealthService`                                                                                               | Reports DB, binary, active model                         |

## Sensitive operations

- `llama-server` is spawned via `LlamaServerLauncherManager.spawn()` — argv is built from typed `RuntimeConfig`. NEVER interpolate user strings into argv. `customArgs` parser enforces allowlist (`--n-batch`, `--n-ubatch`, `--mlock`, `--no-mmap`, `--numa`, `--rope-freq-base`, `--rope-freq-scale`, `--cache-type-k`, `--cache-type-v`, `--keep`, `--main-gpu`, `--tensor-split`) and forbids shell metacharacters.
- All weight paths resolved via `resolveSafePath(LLAMACPP_DATA_PATH, segment)` which throws on traversal.
- llama-server always binds to `127.0.0.1` (config `LLAMACPP_BIND_HOST`); a random port from `[LLAMACPP_PROCESS_PORT_MIN, LLAMACPP_PROCESS_PORT_MAX]` (default 48500–48999) is allocated per load.
- **Binary install is dynamic** — `BinaryInstallerManager.resolveRelease()` queries `https://api.github.com/repos/ggml-org/llama.cpp/releases/latest` and matches `release.assets[].name` against `PLATFORM_ASSET_PATTERNS[platformKey]` (regex array per platform — supports `linux-x64-{cpu,cuda12,rocm,vulkan}`, `linux-arm64-{cpu,vulkan}`, `win-x64-{cpu,cuda12,cuda13,vulkan}`, `darwin-{arm64-metal,x64-cpu}`). The static `BINARY_RELEASES` map is a fallback only when the GitHub API is unreachable.
- Binary archive SHA-256 verification: `maybeVerifyArchive` only runs when a real (non-`0×64`) hash is pinned in `BINARY_RELEASES`. With dynamic resolution we WARN and skip — the GitHub-served URL is the implicit trust anchor. To re-enable per-archive SHA verification, fill real hashes into the static map and the verifier will pick them up.
- After extract, `locateBinary()` recursively searches the extracted tree for `llama-server[.exe]` (recent llama.cpp release archives nest binaries under sub-directories like `build/bin/`).
- `DELETE /models/:id/weights` requires `confirmName === "<name>:<tag>"` body and refuses if model is currently RESIDENT.

## Testing patterns

- Mock `child_process` for launcher tests (verify argv only).
- Mock HuggingFace via `undici.MockAgent` for pull-job tests.
- Real binary integration test gated by `RUN_E2E_BINARY=1` env flag.
- Coverage target ≥ 70% (Vitest). Phase 12 raises to 92%.

## Common pitfalls

- **Windows paths**: `LLAMACPP_DATA_PATH` may contain spaces. Always use `path.join` / `path.resolve`, never string concat.
- **SSE buffering**: `pull-jobs/:id/progress` and `v1/chat/completions` are SSE. They have `@SkipLogging()` + `@SkipThrottle()` AND `app.module.ts`'s `pino-http autoLogging.ignore` excludes their URLs. nginx must have `proxy_buffering off` for those routes (`infra/nginx/nginx.conf`).
- **Process orphans**: `ProcessSupervisorManager.attach()` always replaces (`detach()`s) the previous instance before tracking a new one. On service shutdown `ModelsLifecycleService.unload()` SIGTERMs then SIGKILLs.
- **Mutex**: `ModelsLifecycleService` uses an `async-mutex` Mutex around load/unload. NEVER add a second mutex — there is one global lifecycle lock.
- **Stale READY on bootstrap**: `OnApplicationBootstrap` clears any READY/LOADING state in DB to UNLOADED, since the in-memory child is gone after a restart.

## How to add a new frontier model entry

1. Add the seed object to `prisma/seed-catalog.ts` (verify HF repo + `filePattern`).
2. Run `npm run seed:catalog` (idempotent upsert on `(name, tag)`).
3. Trigger `POST /api/v1/llamacpp/catalog/refresh` to backfill `fileSizeBytes` + `manifestSha256` from the HF API.

## How to upgrade pinned llama.cpp version

**Default path (recommended)** — do nothing. The dynamic resolver picks the newest release on every container start. To upgrade, just restart the container.

**Pinning a specific version** (only if you need reproducibility for prod):

1. Update `PINNED_LLAMACPP_VERSION` in `src/modules/binary/constants/binary-releases.constants.ts`.
2. Fill `archiveUrl` and `archiveSha256` for each platform with real values from the GitHub release page.
3. Restart container — current behavior always tries dynamic first; if you also need to bypass the API and ALWAYS use the static map, gate that in `resolveRelease()`.

## Cross-service wiring (read this if you touch any of these)

| Concern            | Lives in                                                                  | Notes                                                                                                                                                                                                                                                                                                   |
| ------------------ | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Audit              | `claw-audit-service/.../consumers/llamacpp.consumer.ts`                   | Subscribes to all 11 `LLAMACPP_*` event patterns; `pull.progress` intentionally suppressed (high frequency); writes under `entityType='llamacpp_model'`.                                                                                                                                                |
| Connector adapter  | `claw-connector-service/.../adapters/llamacpp.adapter.ts`                 | Calls `/api/v1/health` for status, `/api/v1/catalog?downloadStatus=READY` for sync. `LLAMACPP` enum value in `shared-types/ConnectorProvider`. Prisma migration `20260501000000_add_llamacpp_provider`.                                                                                                 |
| Routing health     | `claw-routing-service/.../managers/llamacpp-health.manager.ts`            | Polls `/api/v1/health` every 30 s + subscribes to `llamacpp.model.{loaded,unloaded,crashed}`; populates `runtimeHealth['LLAMACPP']` consumed by `RoutingManager.isRuntimeHealthy()`.                                                                                                                    |
| Chat dispatch      | `claw-chat-service/.../managers/chat-execution.manager.ts:callLlamacpp()` | Routes both `local-llamacpp` and `LLAMACPP` providers to `${LLAMACPP_SERVICE_URL}/api/v1/v1/chat/completions`. Bypasses connector-config fetch (no API key required).                                                                                                                                   |
| Inference auth     | `src/modules/inference/controllers/inference.controller.ts`               | ADR-146: `chatCompletions`, `completions` and `pull-jobs/:id/progress` take a user JWT OR `Authorization: Service <INTER_SERVICE_AUTH_TOKEN>` (`@AllowServiceToken()`). chat-service sends the token. `/internal/llamacpp/*` is `ServiceTokenGuard` only (routing sync sends it). Health stays public.  |
| Nginx prefix strip | `infra/nginx/nginx.conf`                                                  | Three location blocks (`/api/v1/llamacpp/`, `/api/v1/llamacpp/v1/`, `~ ^/api/v1/llamacpp/pull-jobs/[^/]+/progress$`) all rewrite `^/api/v1/llamacpp(/.*)$ → /api/v1$1` because controllers in this service do NOT use a `/llamacpp/` prefix (unlike ollama-service which does `@Controller('ollama')`). |

## A caller that leaves cancels llama-server (2026-11-30)

`InferenceProxyManager` aborts the upstream request from the RESPONSE's `close` (when it closed unfinished), and at
once when the caller already left during a model load. It listened on `req.on('close')`, which fires as soon as the
body parser has read the body, before the handler runs, so Stop never reached llama-server. Do not move it back.
Spec: `modules/inference/__tests__/caller-disconnect.spec.ts` (real proxy behind a real body parser).

## Inference requires login (ADR-146, 2026-10-02)

The inference routes and the pull-progress SSE were `@Public()`; nginx exposed
them (and `/api/v1/llamacpp/internal/llamacpp/loaded-snapshot`, because the
llama.cpp location strips its prefix). Now:

- `@AllowServiceToken()` on `v1/chat/completions`, `v1/completions`,
  `pull-jobs/:id/progress`: the global `AuthGuard` accepts a user JWT OR the
  service token there, and refuses a service token on every other route.
- `CatalogInternalController` is `@UseGuards(ServiceTokenGuard)`.
- `POST /hardware/refresh` now needs `ADMIN_MODELS_MANAGE` (it spawns GPU probes).
- The frontend reads the pull SSE with `connectSse` (Bearer header), so no ticket is needed.
- `@SkipThrottle` stays on the streams.
- Files: `src/app/guards/auth.guard.ts`, `src/app/guards/service-token.guard.ts`,
  `src/app/decorators/allow-service-token.decorator.ts`. Tests: `src/app/guards/__tests__/`.

## The production image defaults to `nestjs` (ADR-246)

`Dockerfile` ends `USER nestjs`. Production compose starts this service with `user: '0:0'` so
`docker-entrypoint.prod.sh` can repair the data volume's ownership, then drop to `nestjs` with `runuser` before
Node starts. Started without root it exits with a message when the volume is not writable. The image has no
`npm`, and installs production dependencies from `package-lock.json` only
([rules/72](../../rules/72-production-images-install-from-the-lockfile.md)).

## GPU passthrough

`./scripts/claw.sh` auto-detects host GPU and applies `docker-compose.{dev,prod}.gpu-{nvidia,rocm,vulkan}.yml` overlay. Service-side `detectGpuBackend()` cascades NVIDIA → ROCm → Vulkan → CPU; with passthrough on, the dynamic binary resolver picks the matching CUDA / ROCm / Vulkan archive automatically.

## Runtime-progress probe (PR1 — local-runtime rich-progress)

`GET /api/v1/llamacpp/runtime-progress/probe` — admin-only diagnostic snapshot
of the llama.cpp runtime. Returns a `RuntimeProbeReport` (shape defined in
`@claw/shared-types/runtime-progress`) describing reachability, binary install
state, active model, slot/queue state, execution profile, and a boolean
capability matrix:

```ts
RuntimeProbeReport = {
  provider: RuntimeProvider.LLAMACPP,
  runtimeUrl: string,
  status: RuntimeProbeStatus, // REACHABLE | UNREACHABLE | BINARY_MISSING | …
  probedAtMs: number,
  latencyMs?: number,
  version?: string,
  models?: RuntimeProbeModel[],   // installed weights (PullJob completed)
  activeModelId?: string,          // currently RESIDENT in the child process
  executionProfile?: RuntimeExecutionProfile, // CPU | CUDA | ROCM | VULKAN | METAL
  queueDepth?: number,
  slots?: RuntimeProbeSlot[],     // llama-server parallel slot state
  capabilities?: { streamingText, thinking, promptProgress, cancel, metrics, … },
  recentEvents?: RuntimeProbeRecentEvent[],
  errorType?: StreamingErrorType,
  errorMessage?: string,
};
```

Implementation:
`src/modules/runtime-progress/controllers/runtime-progress.controller.ts` +
`services/llamacpp-probe.service.ts`. Guarded by `@Roles(UserRole.ADMIN)` AND
`@RequirePermissions(Permission.ADMIN_MODELS_MANAGE)`.

## Think-tag leak fix (PR1, mandatory)

`llama-server` emits `<think>…</think>` blocks inline in
`choices[].delta.content` for reasoning models (DeepSeek R1, GLM-Thinking,
QwQ, Qwen-Thinking). Without intervention the raw chain-of-thought leaks into
the user-visible content stream.

`InferenceProxyManager` (`src/modules/inference/managers/inference-proxy.manager.ts`)
now wraps every streaming chunk through `ThinkTagScanner` from
`@claw/shared-utilities` (streaming-safe state machine that buffers across
chunk boundaries). Text inside `<think>` is re-emitted as
`choices[].delta.reasoning_content`; text outside is emitted as ordinary
`delta.content`. `flushStreamTail` drains the scanner state on stream end so
no trailing reasoning fragment is dropped.

**Kill switch:** `LLAMACPP_REASONING_EXTRACTION_ENABLED` (env var, default
`'true'`). Set to `'false'` to restore the pre-PR1 raw pass-through behavior
— debugging only. Defined as a Zod schema field in
`src/app/config/app.config.ts`, transformed to boolean.

**Do not bypass the scanner.** PR2 will use the same scanner for the Ollama
and llama.cpp text adapters in chat-service. Removing it here would re-leak
think tags into the chat UI.

Full architecture:
[`docs/03-architecture/runtime-progress.md`](../../docs/03-architecture/runtime-progress.md).

## Version comes from package.json with an import attribute (2026-11-27)

`SERVICE_VERSION` (`modules/health/constants/service-version.constants.ts`) is
`import packageJson from '../../../../package.json' with { type: 'json' }`. Node's ESM loader refuses a JSON module
without the attribute (`ERR_IMPORT_ATTRIBUTE_MISSING`), which crash-looped this service on Node 26 while the dev
container still reported "starting". Never go back to a named import from `package.json`.

## Routing snapshot sizes (ADR-234, 2026-11-28)

`GET /internal/llamacpp/loaded-snapshot` forwards `parameterCount` (the catalog string) and `contextWindowTokens`.
`CatalogEntry.contextLength` is NOT nullable, so a HuggingFace import with no GGUF metadata stores
`HF_IMPORT_PLACEHOLDER_CONTEXT_LENGTH` (32,768), which is not a window. Imports now read the real one
(`HfDiscoveryManager.getDetails` -> `GET /api/models/<repo>?expand[]=gguf` -> `gguf.context_length`, `parseGgufContextLength`),
and `forwardableContextWindow` never lets the snapshot carry a placeholder (license `HF_IMPORT_LICENSE` + the placeholder
value) or a non-positive window. Keep both import sites (`CatalogService.addFromHuggingFace`, `HfAutoSyncManager`) on
`details.ggufContextLength ?? HF_IMPORT_PLACEHOLDER_CONTEXT_LENGTH`.

## Hugging Face size guess is read in one pass (2026-11-29)

`catalog/utilities/hf-parameter-count.utility.ts` (`guessHfParameterCount`) is the one place both import sites
(`CatalogService.addFromHuggingFace`, `HfAutoSyncManager`) guess a model's size from its tags: the first tag that states a
size (`7b`, `1.5B`, `70 B`) wins, rounded to whole billions (at least 1); none reads as "Unknown", sized like a 7B. The
pattern it replaced was worse than quadratic on a long digit run in a fetched tag (1,000 digits 0.1 s, 2,000 digits 1.0 s, 4,000
digits 8.1 s, 8,000 digits 58 s, measured 2026-11-29). Do not copy the guess back into a manager or service.

## Binary archives are extracted with dynamic imports (2026-11-29)

`common/utilities/archive.utility.ts` (`extractArchive`) loads `tar` and `node-stream-zip` with `await import(...)`. This
service is an ES module (`"type": "module"`), where `require` does not exist: the old `require('tar')` threw
`require is not defined`, so `BinaryService.tryAutoInstall` failed on every platform and no llama.cpp binary could be
installed (dev stack, 2026-11-29). Vitest defines `require` for the modules it loads, so no spec saw it; the spec
`archive.utility.spec.ts` extracts a real `.tar.gz` and `.zip` and also fails if the file calls `require(` again. Live proof: after
the change the dev container installed `llama-server` b9095 (`llama-server --version` answers `version: 9095`). Never use `require` in
this service's source.
