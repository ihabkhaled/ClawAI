# Local-runtime rich-progress architecture

> **Status (2026-05-31): PR1 + PR2 + PR3 + PR4 + PR5 all shipped and on `main`.**
> The unified `ClawRuntimeProgressEvent` envelope, the admin probe contract,
> the llama.cpp think-tag leak fix, the chat-service text-runtime metrics +
> bottleneck wiring, the Stable Diffusion WebUI polling adapter, the ComfyUI
> WebSocket adapter, and the `/admin/runtime-progress` diagnostics screen are
> all live in production. A local-runtime chat (Ollama, llama.cpp) or image job
> (SD WebUI, ComfyUI) now produces the same depth of progress UI a cloud chat
> does. **This work EXTENDS the cloud rich-progress system in
> `claw-chat-service`. It does NOT build a parallel stack.**

---

## 1. Motivation — the cloud-vs-local perception gap

ClawAI's cloud chat path already streams **lifecycle stages + content deltas +
reasoning deltas + token/cost metrics** end-to-end. A user picking
`claude-sonnet-4` or `gpt-4o-mini` sees a live progress card the instant they
hit send: TTFT, tokens-per-second, partial answer text, partial reasoning,
provider/model badge, fallback chain. That live experience is the contract
defined in `STREAMING_AUDIT.md` and implemented in:

- `apps/claw-chat-service/src/modules/chat-messages/services/chat-stream.service.ts`
  (the per-thread RxJS Subject + replay buffer + monotonic sequence)
- `apps/claw-chat-service/src/modules/chat-messages/managers/provider-stream-executor.manager.ts`
  (the OpenAI-SSE + Ollama-NDJSON normalizer)
- `apps/claw-chat-service/src/modules/chat-messages/controllers/chat-stream.controller.ts`
  (`@Sse('stream/:threadId')` — fetch+ReadableStream from the FE, Bearer auth)
- `apps/claw-chat-service/src/common/enums/ai-stream-stage.enum.ts` /
  `ai-stream-protocol.enum.ts` (the contract)

A user picking a **local** runtime — Ollama, llama.cpp, ComfyUI, SD WebUI —
sees almost none of that. The progress signal stops at the chat-service
boundary: chat-service calls `ollama-service` or `llamacpp-service` over plain
HTTP, gets back a buffered JSON response, and only THEN emits a single
`COMPLETE` lifecycle event. ComfyUI's WebSocket progress events, llama.cpp's
`prompt_eval` timings, Ollama's `eval_count` / `eval_duration`, and SD WebUI's
sampling step progress are all thrown away.

This document describes the foundation layer that closes that gap. It does NOT
yet rewire chat-service to consume local-runtime progress (that's PR2). PR1
ships the contract, the probes, and the visible-reasoning fix that the rest of
the work depends on.

---

## 2. Reuse story — extend the cloud rich-progress system

The existing cloud rich-progress system is the foundation. The decision is
deliberate: **extend the same pipeline, do not build a parallel one.**

| Cloud rich-progress (today)                                       | Local rich-progress (PR2+ direction)                                                   |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `ChatStreamService` (RxJS Subject per thread)                     | **Reused as-is.** Local runtime adapters publish into the SAME service.                |
| `ProviderStreamExecutor` (OpenAI-SSE / Ollama)                    | **Extended.** New adapters registered per `RuntimeProvider`.                           |
| `AiStreamProtocol` (`OPENAI_SSE` / `OLLAMA_NDJSON` / `SIMULATED`) | **Extended** with `LLAMACPP_NATIVE_COMPLETION`, `COMFYUI_WS`, `SDWEBUI_POLL` variants. |
| `AiStreamStage` (16-stage lifecycle)                              | **Superset** in `RuntimeProgressStage` (20 stages) — image-runtime stages added.       |
| `@Sse('stream/:threadId')` controller                             | **Reused.** Lane-aware fan-out via `laneId` (already present in the audit envelope).   |
| Frontend `useChatStream` + `thinking-indicator`                   | **Decomposed** into `RuntimeProgressPanel` + sub-panels (see §6).                      |

The trade-off: the new envelope (`ClawRuntimeProgressEvent`) is a **strict
superset** of `StreamEvent`. A future PR migrates `StreamEvent` callers to the
new envelope (one-way mapping is loss-free). Until then, the two envelopes
coexist behind a single SSE channel — local-runtime adapters emit
`ClawRuntimeProgressEvent`, cloud paths continue emitting `StreamEvent`, the
frontend handles both.

---

## 3. The unified envelope

Defined in `packages/shared-types/src/runtime-progress/`. Every local-runtime
adapter (Ollama, llama.cpp, ComfyUI, SD WebUI) normalizes its native protocol
into this single envelope shape. The envelope is **transport-agnostic** — it
ships unchanged whether the carrier is HTTP SSE, RabbitMQ, WebSocket, or
RxJS Subject.

### 3.1 Top-level event — `ClawRuntimeProgressEvent`

| Field                        | Type                       | Notes                                                                      |
| ---------------------------- | -------------------------- | -------------------------------------------------------------------------- |
| `id`                         | `string`                   | Per-event UUID. Idempotency key for de-dup on reconnect.                   |
| `runId`                      | `string`                   | Per-runtime-call UUID. All events for one inference share this id.         |
| `version`                    | `'runtime-progress-v1'`    | Schema version literal. Enables breaking-change rollout via a new literal. |
| `conversationId`             | `string?`                  | Chat thread id (text modality).                                            |
| `messageId`                  | `string?`                  | The ASSISTANT message id once known.                                       |
| `jobId`                      | `string?`                  | Image-generation job id (image modality).                                  |
| `laneId`                     | `string?`                  | Parallel-compare lane discriminator (PR2 + parallel-compare integration).  |
| `parallelGroupId`            | `string?`                  | Groups N lanes into one compare run.                                       |
| `provider`                   | `RuntimeProvider`          | `OLLAMA` / `LLAMACPP` / `STABLE_DIFFUSION_WEBUI` / `COMFYUI`.              |
| `modality`                   | `RuntimeModality`          | `TEXT` / `IMAGE` / `MULTIMODAL`.                                           |
| `modelId`                    | `string?`                  | The model the runtime is using (e.g. `qwen3:1.7b`, `Kimi-K2-Q4_K_M`).      |
| `runtimeUrl`                 | `string?`                  | The HTTP base URL the runtime is reachable at (probe + debug only).        |
| `eventType`                  | `RuntimeProgressEventType` | The semantic class (`CONTENT_DELTA`, `REASONING_DELTA`, `METRICS`, …).     |
| `stage`                      | `RuntimeProgressStage`     | The lifecycle position. ALWAYS set, even on content deltas.                |
| `createdAtMs`                | `number`                   | Server-side capture time (epoch ms).                                       |
| `sequence`                   | `number`                   | Per-`runId` monotonic counter. Receivers MAY reorder.                      |
| `contentDelta`               | `string?`                  | New visible answer text (never carry the FULL message — only the delta).   |
| `reasoningDelta`             | `string?`                  | New visible reasoning text (delta, never full).                            |
| `visibleReasoningSource`     | `VisibleReasoningSource?`  | Which channel surfaced the reasoning (think-tag, Ollama `thinking`, …).    |
| `nodeId` / `nodeName`        | `string?`                  | ComfyUI workflow-node id + display name when emitting node progress.       |
| `imagePreviewBase64`         | `string?`                  | Optional in-progress preview frame. RFC: cap at 64 KB, NEVER persist.      |
| `artifactId`                 | `string?`                  | Image-runtime: final saved artifact id (file-service).                     |
| `metrics`                    | `RuntimeProgressMetrics?`  | Token/timing/step/queue metrics (see §3.2).                                |
| `rawProviderEventType`       | `string?`                  | Verbatim source-event tag, for debug. Never UI-facing.                     |
| `errorType` / `errorMessage` | enum + `string?`           | Set on `ERROR` events.                                                     |

### 3.2 Metrics — `RuntimeProgressMetrics`

The metric channel carries everything a UI needs to render an HUD: token
counts, TTFT, tokens-per-second, step counts for image runtimes, queue depth,
estimated percent done plus a **confidence label** that says how trustworthy
that percent is.

| Field                                           | Notes                                                                                |
| ----------------------------------------------- | ------------------------------------------------------------------------------------ |
| `startedAtMs`                                   | When the runtime call started. Required.                                             |
| `elapsedMs`                                     | Now − startedAtMs. Required so the FE doesn't compute it locally.                    |
| `timeToFirstByteMs`                             | First HTTP body byte received.                                                       |
| `timeToFirstTokenMs`                            | First content delta after parser stripped think tags.                                |
| `timeToFirstThinkingMs`                         | First reasoning delta (think-tag or Ollama `thinking`).                              |
| `modelLoadMs`                                   | llama.cpp / Ollama: time spent loading weights.                                      |
| `promptEvalMs`                                  | llama.cpp: prefill time. Ollama: `prompt_eval_duration`.                             |
| `generationMs`                                  | Sampling/decoding time so far.                                                       |
| `samplingMs`                                    | Image: time spent in sampler stage (k-diffusion, Euler, etc.).                       |
| `saveMs`                                        | Image: encode+disk save time.                                                        |
| `promptTokens` / `outputTokens` / `totalTokens` | When the runtime reports them.                                                       |
| `tokensPerSecond`                               | Computed by the adapter, NOT the FE. Chat streams leave it out under 500 ms of text. |
| `currentStep` / `totalSteps`                    | Image runtimes — sampler step counter.                                               |
| `stepsPerSecond`                                | Image runtimes — sampler throughput.                                                 |
| `queuePosition`                                 | When the runtime queues (ComfyUI, llama.cpp single-slot).                            |
| `progressPercent`                               | 0-100. May be EXACT (image step ratio) or HEURISTIC (token-bound estimate).          |
| `progressConfidence`                            | `EXACT` / `RUNTIME_REPORTED` / `TOKEN_BOUND` / `HEURISTIC` / `STAGE_ESTIMATED`.      |
| `bottleneckStage`                               | Set by the adapter when one stage is dominating elapsed time (e.g. `MODEL_LOADING`). |

### 3.3 Enums — the contract surface

All enums live in `packages/shared-types/src/runtime-progress/`:

| Enum                        | Values (count) | Purpose                                                             |
| --------------------------- | -------------- | ------------------------------------------------------------------- |
| `RuntimeProvider`           | 4              | Which local runtime emitted the event.                              |
| `RuntimeModality`           | 3              | `TEXT` / `IMAGE` / `MULTIMODAL`.                                    |
| `RuntimeProgressStage`      | 20             | Lifecycle position. Superset of `AiStreamStage`.                    |
| `RuntimeProgressEventType`  | 11             | Semantic class of the event.                                        |
| `RuntimeProgressConfidence` | 5              | How trustworthy the `progressPercent` is.                           |
| `RuntimeExecutionProfile`   | 7              | `CPU` / `CUDA` / `ROCM` / `VULKAN` / `METAL` / `MIXED` / `UNKNOWN`. |
| `StreamingErrorType`        | 12             | Classified streaming-side failure modes.                            |
| `VisibleReasoningSource`    | 8              | Which channel surfaced the visible reasoning.                       |
| `RuntimeProbeStatus`        | 6              | Reachability status returned by the probe endpoints.                |

---

## 4. The probe contract

Two new admin-only endpoints expose a per-runtime capability snapshot. The
report shape is `RuntimeProbeReport` from `packages/shared-types`. Returning
the same shape from both services means the frontend admin page can reuse one
panel component for every runtime.

| Endpoint                                      | Service                 | Auth                          | Description                                                         |
| --------------------------------------------- | ----------------------- | ----------------------------- | ------------------------------------------------------------------- |
| `GET /api/v1/ollama/runtime-progress/probe`   | `claw-ollama-service`   | ADMIN role                    | Reachability + version + installed models + recent generate events. |
| `GET /api/v1/llamacpp/runtime-progress/probe` | `claw-llamacpp-service` | ADMIN + `ADMIN_MODELS_MANAGE` | Reachability + binary install state + active model + slot state.    |

### 4.1 `RuntimeProbeReport` shape (abbreviated)

```ts
{
  provider: RuntimeProvider,
  runtimeUrl: string,
  status: RuntimeProbeStatus,
  probedAtMs: number,
  latencyMs?: number,
  version?: string,
  models?: RuntimeProbeModel[],          // installed/known models
  activeModelId?: string,                // model currently loaded (llamacpp)
  executionProfile?: RuntimeExecutionProfile,  // CUDA / CPU / METAL
  queueDepth?: number,
  slots?: RuntimeProbeSlot[],            // llama.cpp: parallel slots
  recentEvents?: RuntimeProbeRecentEvent[],
  capabilities?: RuntimeProbeCapabilities, // see below
  errorType?: StreamingErrorType,
  errorMessage?: string,
}
```

### 4.2 `RuntimeProbeCapabilities` — the boolean matrix

```ts
{
  streamingText: boolean,
  thinking: boolean,
  promptProgress: boolean,
  nodeProgress: boolean,
  stepProgress: boolean,
  cancel: boolean,
  metrics: boolean,
}
```

This matrix is what powers the runtime comparison table in the experiment
report (§7). It's how the FE decides which sub-panels to enable per provider
(no point rendering a sampling-step bar for Ollama).

### 4.3 Why admin-only

The probe endpoints expose binary install state, model weights metadata, queue
depth, and GPU detection — all useful for ops/debugging, all sensitive enough
that non-admins should not see them. Both controllers are decorated with the
`@Roles(UserRole.ADMIN)` guard; the llamacpp controller additionally requires
the `ADMIN_MODELS_MANAGE` permission via `@RequirePermissions`.

---

## 5. The llama.cpp think-tag leak fix (Deliverable B)

### 5.1 The bug

`llama-server` emits `<think>…</think>` blocks inline in
`choices[].delta.content` for reasoning models (DeepSeek R1, GLM-Thinking,
QwQ, Qwen-Thinking). Without intervention these blocks would leak verbatim
into the user-visible answer text — the user would see the raw chain-of-thought
mixed into the prose.

This was a documented regression risk in the local-runtime audit synthesis: the
old behavior (pre-PR1) was raw pass-through. Multiple existing users would
have seen the leak immediately on a reasoning-model load.

### 5.2 The fix

`apps/claw-llamacpp-service/src/modules/inference/managers/inference-proxy.manager.ts`
now wraps every `choices[].delta.content` chunk through
`ThinkTagScanner` from `@claw/shared-utilities`. The scanner is a streaming-
safe state machine:

- Buffers across chunk boundaries (so a `<think` split across two SSE frames
  is still detected).
- Emits the inside-of-`<think>` text as `choices[].delta.reasoning_content`
  (a non-OpenAI extension already understood by ClawAI's chat-service parser).
- Emits the outside text as ordinary `choices[].delta.content`.
- On stream end, `flushStreamTail` drains the scanner state and surfaces any
  trailing reasoning fragment.

The scanner is implemented in `packages/shared-utilities/src/runtime-progress/think-tag-scanner.utility.ts`
so the same code path can later be used by chat-service (PR2) for Ollama paths
that hit `<think>` tags without the native `thinking` field.

### 5.3 The kill switch

A new env var **`LLAMACPP_REASONING_EXTRACTION_ENABLED`** (default `'true'`)
gates the scanner. Set to `'false'` to restore raw pass-through behavior for
debugging only. Defined in
`apps/claw-llamacpp-service/src/app/config/app.config.ts` as a Zod schema
field, transformed to boolean.

### 5.4 Why this fix lands in PR1

The fix has no dependency on the rest of the local-runtime work, but it's
co-shipped because:

1. The audit identified it as the highest-severity user-visible regression
   risk for any reasoning-model adoption (which is the precise driver for the
   local-runtime initiative).
2. The same `ThinkTagScanner` utility is what PR2 will use to surface visible
   reasoning into `ClawRuntimeProgressEvent.reasoningDelta` events for the
   Ollama and llama.cpp text adapters.

---

## 6. Frontend decomposition

The cloud rich-progress UI is a single 600-line `thinking-indicator.tsx`
component. PR1 decomposes the local-runtime equivalent into focused panels in
`apps/claw-frontend/src/components/chat/runtime-progress/`:

| Component                | Responsibility                                                       |
| ------------------------ | -------------------------------------------------------------------- |
| `RuntimeProgressPanel`   | Top-level orchestrator. Subscribes to one `runId`'s envelope stream. |
| `VisibleReasoningPanel`  | Collapsible reasoning card. Renders `reasoningDelta` accumulation.   |
| `RuntimeMetricsHud`      | TTFT, tokens/s, token counts, progress %, confidence label.          |
| `RuntimeRawEventsDrawer` | Dev-only side drawer that lists raw envelope events for debugging.   |
| `RuntimeStageTimeline`   | Stage progression sparkline. Stub in PR1 — fleshed out in PR3.       |

The existing `thinking-indicator.tsx` keeps its public import path; it now
delegates to `RuntimeProgressPanel` for local-runtime threads while preserving
its existing UI for cloud threads. Both code paths coexist behind one entry
component until PR3 finishes the migration.

The decomposition follows the FE extraction rules in the root `CLAUDE.md`:
zero inline types, zero hooks in `.tsx` (the panels are pure render
composition), all hooks in `src/hooks/runtime-progress/`, all types in
`src/types/runtime-progress.types.ts`.

---

## 7. Probe scripts (`scripts/local-runtime-probes/`)

Four pure-Node `.mjs` scripts that drive a single end-to-end call against each
local runtime and capture both the raw provider stream and a normalized
`ClawRuntimeProgressEvent` stream as JSONL:

| Runtime   | Script               | Output                            |
| --------- | -------------------- | --------------------------------- |
| Ollama    | `probe-ollama.mjs`   | `.local-runtime-probes/ollama/`   |
| llama.cpp | `probe-llamacpp.mjs` | `.local-runtime-probes/llamacpp/` |
| SD WebUI  | `probe-sd-webui.mjs` | `.local-runtime-probes/sd-webui/` |
| ComfyUI   | `probe-comfyui.mjs`  | `.local-runtime-probes/comfyui/`  |

Per-run output:

- `<iso-timestamp>.raw.jsonl` — one JSON object per provider chunk verbatim.
- `<iso-timestamp>.normalized.jsonl` — one `ClawRuntimeProgressEvent` per
  semantically interesting chunk, sequence numbers strictly monotonic per run.

The output directory `.local-runtime-probes/` is gitignored — these are
operator diagnostic dumps. The normalizer logic lives in
`scripts/local-runtime-probes/lib/normalize.mjs` and is the same logic the
chat-service adapters will use (PR2).

Requires Node 22+ (global `WebSocket` for ComfyUI). No `npm install` needed.

---

## 8. Delivery status

All five PRs that made up the local-runtime rich-progress initiative are on
`main` as of 2026-05-31. The historical roadmap below is preserved for the
audit trail; each entry is annotated with the shipped artifacts.

### PR2 — Chat-service text-runtime metrics + bottleneck UI — **shipped**

Wires Ollama-style final timings (`prompt_eval_duration`, `eval_duration`,
`load_duration` in nanoseconds) end-to-end. `NormalizedStreamFragment` gained
a `finalTimings` field that `ProviderStreamReader` populates on the terminal
NDJSON frame; `ProviderStreamExecutor` reads it in `applyFragment()`,
captures per-stage wall-clock windows via `transitionStage()` + `closeStageIfActive()`,
and the `finalize()` path calls `buildFinalMetrics()` which merges the live
tracker snapshot with `computeFinalStreamMetrics()`. The resulting `METRICS`
event now carries `modelLoadMs` / `promptEvalMs` / `generationMs` /
`tokensPerSecond` plus a `bottleneck` object (`{ stage, durationMs, percentOfTotal }`)
picking the slowest of (modelLoad, promptEval, generation), and a `stageTimings`
map keyed by `AiStreamStage`.

Frontend lit up two components: `RuntimeBottleneckBreakdown` (renders the
bottleneck badge and per-stage bars) and `RuntimeStageTimeline` — previously
a stub, now filled in with the stage-timestamps from `stageTimings`.
`RuntimeMetricsHud` shows the bottleneck stage as a colored chip when present.
All new text translated natively across all 9 locales.

Shipped artifacts:

- `apps/claw-chat-service/src/modules/chat-messages/utilities/final-metrics.utility.ts`
- `apps/claw-chat-service/src/modules/chat-messages/managers/provider-stream-executor.manager.ts` (finalize + buildFinalMetrics + transitionStage + closeStageIfActive)
- `apps/claw-chat-service/src/modules/chat-messages/utilities/provider-stream-reader.utility.ts` (terminal-frame `finalTimings` capture)
- `apps/claw-chat-service/src/modules/chat-messages/types/stream.types.ts` (`StreamMetrics`, `StreamBottleneck`, `StreamStageTimings`)
- `apps/claw-frontend/src/components/chat/runtime-progress/RuntimeBottleneckBreakdown.tsx`
- `apps/claw-frontend/src/components/chat/runtime-progress/RuntimeStageTimeline.tsx` (real implementation, no longer a stub)
- `apps/claw-frontend/src/utilities/bottleneck.utility.ts`
- 61 new chat-service tests (543/543 passing); 17 new frontend tests (32/32 passing)

### PR3 — Stable Diffusion WebUI progress adapter — **shipped**

New `stable-diffusion-webui-progress.adapter.ts` polls `/sdapi/v1/progress`
(default 1 000 ms, configurable down to 300 ms) while a `txt2img` request is
in flight, normalizes each poll into a `STEP_PROGRESS` event with
`currentStep` / `totalSteps` / `progressPercent`, emits `ARTIFACT_SAVED` on
completion, and exposes a `cancel()` method that calls `/sdapi/v1/interrupt`.
Two new env vars: `CLAW_IMAGE_PROGRESS_POLL_INTERVAL_MS` (default `1000`)
and `CLAW_IMAGE_PROGRESS_PREVIEW_ENABLED` (default `false`; when `true` the
`skip_current_image` query param is dropped and `current_image` base64 frames
flow through, hard-capped at 64 KB per the §10 policy).

Frontend lit up `ImageGenerationProgressPanel` — sampler step bar, step
counter, ETA, cancel button. Lives on the image-generation surface in chat.

Shipped artifacts:

- `apps/claw-image-service/src/modules/runtime-progress/adapters/stable-diffusion-webui-progress.adapter.ts`
- `apps/claw-image-service/src/modules/runtime-progress/constants/sd-webui-progress.constants.ts`
- `apps/claw-image-service/src/modules/runtime-progress/types/sd-webui-progress.types.ts`
- `apps/claw-image-service/src/app/config/app.config.ts` (`CLAW_IMAGE_PROGRESS_POLL_INTERVAL_MS`, `CLAW_IMAGE_PROGRESS_PREVIEW_ENABLED`)
- `apps/claw-frontend/src/components/chat/runtime-progress/ImageGenerationProgressPanel.tsx`
- 219-line adapter unit test (50/50 image-service tests passing)

### PR4 — ComfyUI WebSocket adapter — **shipped**

New `comfyui-progress.adapter.ts` (834 lines) drives the full
`POST /prompt` → consume `/ws` events → `GET /history/:promptId` → fetch
artifact loop. Consumes `status` / `executing` / `progress` / `executed` /
`execution_cached` / `execution_error` WebSocket frames and normalizes them
to `NODE_PROGRESS` / `EXECUTING_NODE` / `NODE_COMPLETED` / `ARTIFACT_SAVED`
events with `nodeId` / `nodeName` populated via the workflow node mapper
(`comfyui-workflow-node.mapper.ts`). A workflow template loader ships with
an `sd15-minimal.workflow.ts` baseline. One new env var: `COMFYUI_BASE_URL`
(default `http://comfyui:8188`).

Frontend lit up `ComfyUINodeTimeline` — per-node progression card with
node-id → human-readable name mapping, plus elapsed time per node.

Shipped artifacts:

- `apps/claw-image-service/src/modules/runtime-progress/adapters/comfyui-progress.adapter.ts`
- `apps/claw-image-service/src/modules/runtime-progress/workflows/sd15-minimal.workflow.ts`
- `apps/claw-image-service/src/modules/runtime-progress/workflows/comfyui-workflow-node.mapper.ts`
- `apps/claw-image-service/src/modules/runtime-progress/constants/comfyui.constants.ts`
- `apps/claw-image-service/src/modules/runtime-progress/types/comfyui.types.ts`
- `apps/claw-frontend/src/components/chat/runtime-progress/ComfyUiNodeTimeline.tsx`
- `apps/claw-frontend/src/utilities/comfyui-node-timeline.utility.ts`
- 303-line adapter unit test

### PR5 — `/admin/runtime-progress` diagnostics screen — **shipped**

New ADMIN-only page at `/admin/runtime-progress` invokes both probe endpoints
(`/api/v1/ollama/runtime-progress/probe` + `/api/v1/llamacpp/runtime-progress/probe`)
in parallel via `useRuntimeProgressPage` and renders one `RuntimeProbeCard`
per runtime — status icon, version, latency, capability matrix, installed
models, recent events. Guarded by `AdminGuard`; new sidebar entry under the
admin group.

Shipped artifacts:

- `apps/claw-frontend/src/app/(portal)/admin/runtime-progress/page.tsx`
- `apps/claw-frontend/src/hooks/admin/use-runtime-progress-page.ts`
- `apps/claw-frontend/src/components/admin/runtime-progress/RuntimeProbeCard.tsx`
- `apps/claw-frontend/src/components/admin/runtime-progress/RuntimeProbeCapabilitiesList.tsx`
- `apps/claw-frontend/src/components/admin/runtime-progress/RuntimeProbeStatusIcon.tsx`
- `apps/claw-frontend/src/components/admin/runtime-progress/RuntimeProbeModelRow.tsx`
- `apps/claw-frontend/src/components/admin/runtime-progress/RuntimeProbeEventRow.tsx`
- `apps/claw-frontend/src/components/admin/runtime-progress/RuntimeProbeCapabilityRow.tsx`
- `apps/claw-frontend/src/repositories/runtime-progress/runtime-progress.repository.ts`
- `apps/claw-frontend/src/constants/runtime-progress-diagnostics.constants.ts`
- Sidebar entry in `apps/claw-frontend/src/constants/sidebar.constants.ts`; route in `routes.constants.ts`
- Native i18n × 9 locales

### Live evidence

The end-to-end smoke for PR2-5 was run against the deployed `main` stack on
2026-05-31 by a parallel API-smoke agent. Captured probe responses, sample
runtime-progress events, and the admin-page screenshot are in
`.claude/Integrations/pr2-5__live_smoke.md` (gitignored, operator-local).

### Future-work backlog (post-PR5)

- **RabbitMQ pattern publishing.** The 12 `runtime.progress.*` patterns
  (§9) are still emitted only over the in-process SSE channel — no service
  has flipped to publishing them on the bus yet. When observability requires
  a durable history of runtime-progress events (e.g. for replay or dashboards)
  the publisher should be wired in `ProviderStreamExecutor` and the SD WebUI /
  ComfyUI adapters; audit-service is already set up to consume the patterns.
- **Image-runtime preview frames.** The 64 KB cap (§10.1) is honored by the
  adapter convention but is not yet enforced by a hard upper bound in the
  normalizer. Enable `CLAW_IMAGE_PROGRESS_PREVIEW_ENABLED=true` to opt in.
- **llama.cpp final timings.** The think-tag fix is live, but the
  PR2 `finalTimings` plumbing currently only consumes Ollama's NDJSON
  terminal frame. The llama.cpp OpenAI-compatible SSE path has a similar
  `timings` block that should be wired through the same
  `extractOllamaFinalTimings` -shaped extractor in a follow-up.

---

## 9. RabbitMQ event patterns (declared; SSE-only today)

PR1 declared 12 event patterns under the `claw.events` topic exchange. They
live in `packages/shared-constants/src/runtime-progress-events.constants.ts`
as a frozen pattern map. **As of 2026-05-31 (PR2-5 shipped), the chat-service
and image-service adapters emit `ClawRuntimeProgressEvent` envelopes over
the existing in-process SSE channel only — they do NOT publish to RabbitMQ
yet.** The pattern map is reserved for a follow-up that wires the
publisher in chat-service / image-service and the consumer in audit-service.
Frontend consumers (`useChatStream`, `useRuntimeProgressPage`, the
runtime-progress chat panels, the image progress panel, and the ComfyUI
node timeline) all rely on the SSE channel exclusively today.

| Pattern                                 | Planned publisher | Planned consumer | Purpose                             |
| --------------------------------------- | ----------------- | ---------------- | ----------------------------------- |
| `runtime.progress.stage_changed`        | chat              | audit            | Lifecycle stage transition.         |
| `runtime.progress.content_delta`        | chat              | audit            | Visible content text delta.         |
| `runtime.progress.reasoning_delta`      | chat              | audit            | Visible reasoning text delta.       |
| `runtime.progress.metrics_tick`         | chat              | audit            | Periodic metric snapshot.           |
| `runtime.progress.usage_final`          | chat              | audit            | Final token-count + cost summary.   |
| `runtime.progress.image_preview`        | image             | audit            | Optional in-progress preview frame. |
| `runtime.progress.node_progress`        | image (ComfyUI)   | audit            | ComfyUI workflow-node progress.     |
| `runtime.progress.step_progress`        | image (SD WebUI)  | audit            | Image sampler step progress.        |
| `runtime.progress.prompt_eval_progress` | chat              | audit            | llama.cpp prompt-eval progress.     |
| `runtime.progress.artifact_saved`       | image             | audit            | Image saved to file-service.        |
| `runtime.progress.error`                | chat / image      | audit            | Streaming-side classified error.    |
| `runtime.progress.cancelled`            | chat / image      | audit            | User cancelled mid-stream.          |

The envelope is delivered over the existing in-process SSE channel only as
of 2026-05-31. The patterns above remain declared on the bus for the
follow-up that wires durable publishing.

---

## 10. Open questions and known risks

Carried over from the audit synthesis. Tracked, not resolved in PR1:

1. **`imagePreviewBase64` size policy.** Capped at 64 KB by adapter convention,
   but the cap is not enforced anywhere yet. PR5 must add a hard upper bound
   in the adapter normalizer and document the policy in this file.
2. **`runId` lifecycle across retries.** When chat-service retries a fallback
   provider, does the second attempt get a new `runId` or share the original?
   PR2 must pick one. Current lean: new `runId` per provider attempt,
   `messageId` ties them together.
3. **Probe rate limiting.** The probe endpoints are admin-only but they DO hit
   the runtime over HTTP. Operator dashboards that poll on a 5s interval
   could thrash llama-server. PR3 should add a 30s cache layer per probe.
4. **`ChatStreamService` instance scope.** Today it's in-memory, single-pod.
   When chat-service is scaled horizontally, a thread's SSE stream is pinned
   to one pod. Either accept (sticky session via nginx) or promote the
   subject to Redis-backed (PR6+).
5. **Backpressure on slow consumers.** A slow FE consumer could fill up the
   per-thread replay buffer. PR2 should reuse the existing 100-event cap and
   document the drop policy.
6. **Visible-reasoning persistence.** `reasoningDelta` events stream through
   but are never persisted as part of the `ChatMessage` row today. PR5+
   should decide whether to store the accumulated reasoning text as
   `metadata.visibleReasoning` or leave it ephemeral.

---

## 11. Stage inventory + the retry-after-failure contract (2026-09-23)

### 11.1 Stage inventory audit

The requested "queued → thinking → crawling → researching → generating →
failed" lifecycle was audited against the code, not re-derived:

| Stage                            | Backend event                                                                                  | Status                                                                                                                                              |
| -------------------------------- | ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Request queued/sent              | `ChatStreamService.emitRequestAccepted`                                                        | Wired — `StreamEventType.REQUEST_ACCEPTED`.                                                                                                         |
| Routing decision                 | `emitRouterStarted` / `emitProviderSelected`                                                   | Wired.                                                                                                                                              |
| AI is thinking / reasoning       | `AiStreamStage.THINKING`, `emitReasoningDelta`                                                 | Wired — visible-reasoning delta channel (§5, §10.6).                                                                                                |
| Crawling a specific page         | `AiStreamStage.CRAWL_STARTED` / `CRAWL_DISCOVERING` / `CRAWL_READING_PAGE` / `CRAWL_COMPLETED` | **Declared** in `ai-stream-stage.enum.ts`. Emission site is `SearchFirstManager` — owned by the parallel research/crawl workstream, not this batch. |
| Researching / gathering evidence | `emitResearchStarted` / `emitResearchProgress` (5 sub-stages) / `emitResearchCompleted`        | Wired.                                                                                                                                              |
| Generating/streaming the answer  | `emitResponseStreaming`, `emitContentDelta`                                                    | Wired.                                                                                                                                              |
| Failed, with a specific reason   | `emitError` / `emitStreamError`                                                                | Wired — carries `code` / `messageKey`, not swallowed into a generic string.                                                                         |

No new backend SSE stage or frontend rendering component was added by this
batch: the stage set was already a superset of what the user report asked
for. What was missing was not a stage — it was the retry contract below.

### 11.2 The retry-after-failure contract

**Rule: a control gated on "a run is in flight" must be driven by a flag that
a terminal ERROR unconditionally clears — the same flag success clears.**
Two different shapes of this bug existed in the nine orchestration lab pages
(consensus, escalation, verify, repair, decompose, pipeline, cost-ensemble,
role-pack, best-of-n) and the standalone Compare page, all of which gate
their submit button on `!isPending && !isPolling`:

- `isPending` is a `@tanstack/react-query` mutation flag. It already resets
  on error automatically — this half of the gate was never the bug.
- `isPolling` is a hand-rolled `useState` in each `use-<lab>-poll.ts` hook,
  flipped to `false` only when the SUCCESS row (a `*Synthesis` /
  `bestOfN` / `parallelExecution`-tagged message) showed up. A run that
  failed server-side **before writing that row** left `isPolling` `true`
  forever: the submit button stayed disabled forever, with no way to retry,
  because nothing ever told the poll to stop.

Seven of the nine poll hooks (`use-best-of-n-poll.ts`,
`use-cost-ensemble-poll.ts`, `use-decompose-poll.ts`, `use-pipeline-poll.ts`,
`use-repair-poll.ts`, `use-role-pack-poll.ts`, `use-verify-poll.ts`) already
carried the fix: a `pollCountRef` max-count backstop
(`MAX_<LAB>_POLL_COUNT`, 60 polls) plus a fast path that stops polling the
moment a message tagged `metadata.error === true` shows up.
`use-consensus-poll.ts` and `use-escalation-poll.ts` (escalation had the
count backstop but not the fast error path) and `use-parallel-poll.ts` (the
Compare lab; no backstop, no fast path) did not. This batch brought all
three up to the same contract:

- `use-consensus-poll.ts` / `use-escalation-poll.ts`: added
  `MAX_CONSENSUS_POLL_COUNT` / (existing) `MAX_ESCALATION_POLL_COUNT` +
  the error-tagged-message fast path, returning `isConsensusError` /
  `isEscalationError`.
- `use-parallel-poll.ts`: added `MAX_PARALLEL_POLL_COUNT` (60 polls). No
  separate fast-error-path was needed here — a failed LANE already writes
  its own `parallelExecution`-tagged message (counted toward
  `allResponded`); only a run where **no** lane ever writes anything (the
  whole run failed before any lane started) needed the backstop.
- `use-escalation-page.ts` additionally regained an `errorMessage` return
  (previously computed only from the initial mutation's `isError`, silently
  dropping both the live SSE `ERROR` event and the poll-detected failure —
  same swallowed-reason bug rules/44 warns about). The standalone Compare
  page (`(portal)/chat/compare/page.tsx`) gained an `Alert` for the same
  poll-detected-failure case, reusing `orchestrationShell.errorTitle`.

The in-thread Compare panel (`use-in-thread-compare.ts`) was audited and
found NOT to have this bug: it never polls — it fires the mutation, closes
the panel on success, and the thread page (not this hook) renders the
streaming lanes. Its `canSend` gate is `!mutation.isPending` only, which
already resets on error.

The MAIN chat composer (`message-composer.tsx` /
`use-message-composer.ts`) was also audited and found NOT to have this bug:
`composer.isPending` is wired straight to `useSendMessage`'s
`mutation.isPending` (the initial POST only), not to the full streaming
lifecycle, so it was never capable of getting stuck on a stream-side error.
Regenerate-on-failure already works for the main chat without new code: the
error path stores an ASSISTANT message like any other, and
`message-bubble.tsx`'s Regenerate button renders for any assistant message
`onRegenerate` is supplied for — it is not conditioned on
`hasVisibleAssistantContent`.

Regression coverage:
`apps/claw-frontend/src/hooks/chat/__tests__/use-orchestration-poll-error-recovery.test.tsx`
reproduces the stuck-`isPolling` failure directly against
`useConsensusPoll` / `useEscalationPoll` / `useParallelPoll` (error-tagged
message → poll stops; no lane ever responds → max-count backstop trips).

---

## 12. The video project card (2026-12-24)

A multi-scene video project does **not** use the SSE progress envelope above. It is a poll: the chat card reads
`GET /api/v1/video-projects/:id` from image-service about every 3 seconds, at most 600 times, and stops when the project is
completed, failed or cancelled (frontend `video-project.constants.ts`). The card shows the steps (storyboard, voice,
music, shots, assemble, check; there is no pictures step; a voice or music that could not be made shows `failed` and the video finishes without it), a percent, the price and the buttons Start, Stop and Retry. The server side of the percent is
written by the image-service worker, which holds a lease on the project (`media.video.leaseSeconds`) and ticks every
`media.video.workerTickSeconds`. Live since 2026-12-24 (a filmed and a drawn video passed); the polling numbers should be rechecked against the
frontend constant when the card changes. Flow: [end-to-end-data-flow](end-to-end-data-flow.md#media-flows-voice-clip-video-project-vendor-tools-2026-12-24).

---

## 13. A coding agent's answer preview (2026-12-30)

The coding agent's run does not use the SSE envelope above; it reads the run journal. With
`chat.agentPreviewEnabled` on, the journal also carries `model.preview` `{turnId, text, hidden?}` while the model
writes. It is display only and is replaced by `model.delta`. Off by default. See
[ADR-337](../13-adr/adr-337-a-coding-answer-is-previewed-while-it-is-written.md).

---

## See also

- `STREAMING_AUDIT.md` — Phase 0 audit of the cloud rich-progress system.
- `docs/03-architecture/event-bus.md` — full event-bus topology.
- `docs/03-architecture/message-flow-complete.md` — end-to-end message flow.
- `docs/03-architecture/local-frontier-models.md` — llama.cpp service deep dive.
- `docs/LOCAL_RUNTIME_PROGRESS.md` — user-facing PR1 summary.
- `docs/LOCAL_RUNTIME_PROGRESS_EXPERIMENT_REPORT.md` — probe capability matrix.
- `docs/LOCAL_RUNTIME_PROGRESS_ADR.md` — the architecture decision record.
