# Service Guide: claw-chat-service

> Migrations named here with a 14-digit date are Prisma 7 history, in `apps/claw-chat-service/deprecated-prisma7-migrations/`: reference
> only, never run, edit or add to it. The schema is `prisma/contract.prisma` ([ADR-360](../13-adr/adr-360-every-service-runs-on-prisma-8.md)).

## Token windows and bought credit (2026-12-25)

`resolveQuotaHeadroom` admits a prompt a window has no room for, with no token ceiling, when auth says
`boughtCreditContinues`. A local model is checked against the windows alone at `reserveCredit`.

## Overview

| Property     | Value                                               |
| ------------ | --------------------------------------------------- |
| Port         | 4002                                                |
| Database     | PostgreSQL (`claw_chat`)                            |
| ORM          | Prisma 8                                            |
| Env prefix   | `CHAT_`                                             |
| Nginx routes | `/api/v1/chat-threads/*`, `/api/v1/chat-messages/*` |

The chat service is the central orchestrator for user conversations. It manages threads, stores messages, assembles context from multiple services, executes LLM calls with fallback chains, and streams responses via SSE.

**Boot contract:** the package is `"type": "module"`, so `dist/main.js` runs as ESM.
`main.ts` must not reference `__dirname` / `__filename` / `require` (banned by
lint rule `no-restricted-globals`, pinned by `src/__tests__/main-esm-bootstrap.spec.ts`),
and must not register `tsconfig-paths` at runtime — `tsc-alias -f` rewrites the
`@app/*` aliases at build time. The 2026-09-02 rollout crash-looped on exactly
this; see [build-system.md § Gotchas](../08-runtime-devops/build-system.md#7-gotchas--troubleshooting).

## Database Schema

### ChatThread

| Column                | Type        | Notes                                                                    |
| --------------------- | ----------- | ------------------------------------------------------------------------ |
| id                    | String      | CUID primary key                                                         |
| userId                | String      | Owner                                                                    |
| title                 | String?     | Auto-generated or user-set                                               |
| routingMode           | RoutingMode | AUTO, MANUAL_MODEL, LOCAL_ONLY, etc.                                     |
| lastProvider          | String?     | Last used provider                                                       |
| lastModel             | String?     | Last used model                                                          |
| isPinned              | Boolean     | User-pinned thread                                                       |
| isArchived            | Boolean     | Soft archive                                                             |
| preferredProvider     | String?     | Thread-level override                                                    |
| preferredModel        | String?     | Thread-level override                                                    |
| contextPackIds        | String[]    | Attached context pack IDs                                                |
| systemPrompt          | String?     | Custom system prompt                                                     |
| temperature           | Float?      | Default 0.7                                                              |
| maxTokens             | Int?        | Token limit override                                                     |
| branchedFromThreadId  | String?     | Source thread of a branch (plain id; survives source deletion) — ADR-130 |
| branchedFromMessageId | String?     | Fork message in the source                                               |
| branchRootThreadId    | String?     | First ancestor; one indexed read finds the whole branch family           |

### ChatMessage

| Column        | Type         | Notes                              |
| ------------- | ------------ | ---------------------------------- |
| id            | String       | CUID primary key                   |
| threadId      | String       | FK to ChatThread                   |
| role          | MessageRole  | SYSTEM, USER, ASSISTANT, TOOL      |
| content       | String       | Message text                       |
| provider      | String?      | Which provider answered            |
| model         | String?      | Which model answered               |
| routingMode   | RoutingMode? | Mode used for this message         |
| routerModel   | String?      | Which model made routing decision  |
| usedFallback  | Boolean      | Whether fallback was triggered     |
| inputTokens   | Int?         | Prompt token count                 |
| outputTokens  | Int?         | Completion token count             |
| estimatedCost | Decimal?     | Cost estimate (12,8 precision)     |
| latencyMs     | Int?         | End-to-end latency                 |
| feedback      | String?      | User feedback (thumbs up/down)     |
| metadata      | Json?        | Error flags, routing details, etc. |

### MessageAttachment

Links messages to files via fileId. Types include `document`, `image`, etc.

## API Endpoints

### Threads (`/api/v1/chat-threads`)

| Method | Path         | Description                                                                                                                       |
| ------ | ------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| GET    | /            | List user's threads (paginated)                                                                                                   |
| POST   | /            | Create new thread                                                                                                                 |
| GET    | /:id         | Get thread with recent messages                                                                                                   |
| POST   | /:id/branch  | Copy the thread up to `fromMessageId` into a new branch; `cut: INCLUDE` (default) or `BEFORE` (ADR-132); daily chat limit applies |
| GET    | /:id/lineage | `{ threadId, parent, parentDeleted, forkMessageId, branches }` — owner-scoped (ADR-130)                                           |
| PATCH  | /:id         | Update title, settings, etc.                                                                                                      |
| DELETE | /:id         | Delete thread and all messages                                                                                                    |

### Messages (`/api/v1/chat-messages`)

| Method | Path                           | Description                                                                                                                                                                  |
| ------ | ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | /thread/:threadId              | List messages (paginated)                                                                                                                                                    |
| POST   | /                              | Send new message (triggers flow); optional `quotes` (ADR-131) and `questionAnswers`                                                                                          |
| PATCH  | /:id/feedback                  | Submit feedback on a message                                                                                                                                                 |
| GET    | /pictures/settings             | `{enabled, windowMinutes, workMaxSeconds}` of the picture cards (ADR-359)                                                                                                    |
| POST   | /:messageId/pictures           | Picture cards of the caller's answer: `{state, items}`; the first ask of a fresh answer starts the work; owner-only (404) (ADR-359)                                          |
| POST   | /thread/:threadId/reply-choice | Pick the reply of a comparison the chat goes on with: `{messageId}`; owner-only (404), 409 once a later message exists, 403 while `chat.replyChoiceEnabled` is off (ADR-351) |
| POST   | /:id/context-save/confirm      | Confirm a PROPOSED save with the (edited) form `{memory, pack}`; owner-only, atomic, saves once; failure returns the card to PROPOSED with `proposalError` (ADR-168)         |
| POST   | /:id/context-save/dismiss      | Dismiss a PROPOSED save; owner-only, idempotent (ADR-168)                                                                                                                    |
| POST   | /:id/context-save              | Answer a save's "which pack?" card: `{packId}` or `{newPack: true}`; owner-only, saves once (ADR-134)                                                                        |
| POST   | /:id/save-to-context           | One-click "Save as context pack / Save to memory" on a message: `{target: MEMORY                                                                                             | CONTEXT_PACK, packId?}`; owner-only, no model involved, idempotent on the message id (`MessageSaveToContextService`) |
| POST   | /:id/regenerate                | Answer again; optional `{routingMode AUTO/MANUAL_MODEL, provider, model}`; same plan/quota check as a send (ADR-132)                                                         |
| POST   | /:messageId/file-delete        | Answer the delete card: `{confirm}`; owner-only (404), works once, a second click returns the same card, 409 `FILE_DELETE_NOT_FOUND` without a request (ADR-321)             |
| POST   | /parallel                      | Send prompt to 2-5 models simultaneously                                                                                                                                     |
| POST   | /consensus                     | Build a consensus answer from multiple models                                                                                                                                |
| POST   | /escalation-chain              | Escalate to stronger models if needed                                                                                                                                        |
| POST   | /repair                        | Repair or critique an answer                                                                                                                                                 |
| POST   | /decompose                     | Decompose a task into structured subtasks                                                                                                                                    |
| POST   | /best-of-n                     | Generate multiple candidates and choose one                                                                                                                                  |
| POST   | /cost-ensemble                 | Balance answer quality against spend                                                                                                                                         |
| POST   | /verify                        | Run verification checks on an answer                                                                                                                                         |
| POST   | /role-pack                     | Execute multi-role prompt pack workflows                                                                                                                                     |
| POST   | /pipeline                      | Execute staged prompt pipelines                                                                                                                                              |

## Message Flow (End-to-End)

1. **User sends message** -- POST creates a USER message record
2. **Publish `message.created`** -- routing service picks it up
3. **Routing decision arrives** -- via `message.routed` event with provider, model, fallback
4. **Context assembly** -- `ContextAssemblyManager` gathers:
   - User memories from memory-service (HTTP, limit 20)
   - Context pack items from memory-service (HTTP)
   - Workspace search results from workspace-service (HTTP). The search query is cut to
     500 characters, the workspace-service limit; before, a longer turn (coding-agent turns are
     about 6,000) got a 400 and no workspace context. Internal calls answered 204 or 205 are
     successes without a body; before, they logged `Unexpected end of JSON input` although the
     record was saved.
   - Attachment text from file-service (HTTP), via
     `GET /internal/files/:id/content` — **never** `/chunks`, which performs no
     ownership check. `extractedText` is used for every non-image file;
     `content` (base64) only for an image going to a vision model. See
     [ADR-095](../13-adr/adr-095-attachment-text-extraction-pipeline.md).
   - Thread message history
     4b. **Attachment readiness wait** -- `waitForIngestion` polls
     `GET /internal/files/:id/ingestion-state` until every attachment has
     finished extracting, bounded by `FILE_INGESTION_WAIT_TIMEOUT_MS` (12s).
     Extraction is asynchronous, so a message sent the instant an upload returns
     would otherwise race it. Expiry degrades rather than throwing: the turn
     proceeds and the model is told the file is still being read. **This is a
     blocking step inside the turn and it affects latency.** A voice note gets
     the same wait: file-service reports it as `PROCESSING` for as long as
     `extractedText` still holds the `[Audio file: …]` placeholder, even though
     the row itself is `COMPLETED` from the moment the upload lands — see
     [`skills/add-a-voice-note-or-transcription-path.md`](../../skills/add-a-voice-note-or-transcription-path.md#solved-a-voice-note-reaching-the-model-as-nothing-2026-09-23).
   - `decodeFileContent` frames a voice note's transcript as spoken words the
     user said (`VOICE_NOTE_TRANSCRIPT_FRAME`), never as a generic attached
     document, and never leaks the transcription placeholder itself into the
     prompt as if it were real content.
5. **Prompt building** -- a hidden platform self-awareness block first (ADR-136: never stored or returned, address from `PUBLIC_SITE_URL`), then system prompt, memories, packs, files, history, with token budget truncation. An attached file larger than its share of the window is fitted by relevance to the question (opening + most relevant passages, `fitFileTextsByRelevance`), with a note telling the model how much it sees; delivery reason `file_delivery.reason.relevance_fitted` ([ADR-219](../13-adr/adr-219-large-text-is-an-attachment-fitted-by-relevance.md)). A composer paste over 20,000 characters arrives as a `Pasted text N.txt` attachment; inline content is capped at `MESSAGE_CONTENT_MAX_CHARS` (100,000) on every surface. Before it, a **context-save pre-check** (ADR-134): a save-like message goes to the planner (`askPlanner`), the memory/pack saves run, and the platform note is appended to the system prompt so the model confirms them
   - **A text answer never claims file work (2026-12-23).** The pointer beside attached files ends with `ATTACHMENT_POINTER_NO_FILE_WORK`: when
     a request to change a file is answered in words, the reply gives the content and says that no new file was made. The call that writes a
     file (`writesFile`) and the picture helper (`visionHelperCall`) do not get this line.
   - **Attachment-only turns** (rule 42 §18–19). A send may carry files and
     no text (every send schema uses `requireContentOrAttachments`). The row is
     stored with empty `content`; `message.created` carries
     `ATTACHMENT_ONLY_ROUTING_HINT` instead (routing-service drops empty
     content); research is skipped. When the prompt is built, a final user turn
     that is empty or punctuation-only, with files attached, is replaced — per
     request, never in storage — by `buildAttachmentOnlyInstruction`: answer
     what a voice note said, describe an image/video, summarize a document and
     offer next steps, reply in the attachment's language. Log line to grep:
     `assemble: attachment-only turn — files=N mimeTypes=[…]`.
     Labs and Compare: `ChatContextGatewayManager.build` rewrites the bundle's
     latest USER row the same way (`withAttachmentOnlyUserTurn`), so a stage
     that appends its own prompt never sends an empty user message, and every
     lab that quotes the user's text (classifier, verifier, decompose merge,
     consensus synthesis, judge) quotes `resolveContextTurnText(...)`. Lab
     user rows store `metadata.fileIds`. Files attached but none readable
     (a video still processing): `ATTACHMENT_ONLY_UNREADABLE_INSTRUCTION`,
     logged as `assemble: attachment-only turn with no readable file`.
     **An EARLIER attachment-only turn (2026-12-15).** A voice note sent with no text is stored empty and
     replayed in history. Anthropic refuses an empty user message on every model, so every later turn of that
     thread failed (`messages.N: user messages must have non-empty content`, prod 2026-12-14, Sonnet, Fable and
     Haiku). `buildProviderChatMessages` now sends `EARLIER_ATTACHMENT_ONLY_TURN_NOTE` for an empty earlier user
     turn and drops an empty earlier assistant turn. Spec: `context-assembly-empty-history-turn.spec.ts`.
   - **What a file showed is kept with the thread** (rule 42 §26). When the
     vision helper describes a picture or video frames, the text is saved on the
     answer (`metadata.imageObservations`, `metadata.videoObservations`) on
     every surface except the coding agent. A follow-up reads it back instead of
     paying again, even after a restart. It is never sent to memory-service.
     Check live: `scripts/qa/live-chat-image-follow-up.mjs`.
6. **LLM execution** -- `ChatExecutionManager` calls the selected provider via connector-service
7. **Quality check** -- `QualityCheckManager` scores the response (length, repetition, error patterns, echo)
8. **Auto re-routing** -- if quality score < 0.4, re-routes to next candidate (max 2 re-route attempts)
9. **Fallback chain** -- if primary fails or is weak, tries next candidate in chain
10. **Store ASSISTANT message** -- with token counts, latency, provider metadata, re-routing metadata if applicable, `metadata.citations` (`[{index,title,url,snippet}]`, ≤200, the prompt's own numbering; none when SEARCH_FIRST applied — ADR-133), and on a save turn `metadata.contextSave` (the saved card — ADR-134; the model's note is in the system prompt and repeated after the final user turn via `saveTurnNote`)
    Compare and the lab surfaces store the same `citations` beside `researchTranscript` through
    `surfaceResearchMetaPart`, and rewrite `【n】` with `linkableAnswer` ([ADR-348](../13-adr/adr-348-every-surface-stores-its-numbered-sources.md)).
11. **SSE emission** -- `emitCompletion()` pushes to connected clients. No end frame is sent for an answer that a
    newer, still unanswered message overtook (`isSupersededRun`): it would end that message's live view. The narrated
    "back to the model" line is written only when the turn has earlier narrated steps. A stored failure whose own text
    named a host, an address or a URL is replaced by a general sentence with `errorMessageKey: chat.allProvidersFailed`
12. **Publish `message.completed`** -- memory service extracts facts (unless the chat has memory off, or it was a save turn: no `userContent` then); audit logs usage

## SSE Streaming

The chat service uses SSE for real-time message delivery. Key implementation details:

- SSE controller uses `@SkipLogging()` to avoid pino-http header conflicts
- SSE controller uses `@SkipThrottle()` to avoid rate limiting on long-lived connections
- SSE routes are excluded from pino-http `autoLogging` in `app.module.ts`
- Frontend uses `fetch()` with `ReadableStream` (not EventSource) to set Authorization headers
- Nginx must have `proxy_buffering off` for SSE routes
- A replay never crosses a run boundary: `ChatStreamBusService.replay` cuts the buffer at the
  latest `request_accepted` frame (`scopeToLatestRun`), so a client that attaches while the
  fire-and-forget buffer reset is still in flight cannot read the previous run's `done` and stop
  listening (2026-10-30). The buffer is still capped at 100 frames and 1 hour with no gap marker;
  that is open work in the [three-workstreams plan](../03-architecture/three-workstreams-plan-2026-10-30.md).

## Error Handling

When all providers fail, the service stores an error message as an ASSISTANT record with `metadata: { error: true }`. This ensures the frontend's polling logic finds a terminal message and stops the "AI is thinking..." indicator.

## Request Body Bounds

Chat bootstrap installs an explicit 1 MiB JSON parser bound before Nest's
default parser. The application DTOs remain the narrower semantic limits
(`content` is at most 100,000 characters for the standard message contract);
the larger transport envelope accounts for UTF-8 and JSON escaping when coding
clients attach bounded workspace context. Requests above the transport bound
return HTTP 413 with the middleware error code instead of being masked as a 500.

## Limit refusals must carry the machine code, not a message key

`AccessControlService.assertQuotaRemaining` threw
`'quota.dailyLimitExceeded'` as its `BusinessException` code. The frontend error
map keys on the stable billing value `QUOTA_DAILY_EXCEEDED`, so nothing matched
and every user in every locale saw the service's English sentence.

The rule that generalises: **the `code` on a `BusinessException` is a contract
with the frontend, not a translation key.** Use the enum
(`BillingErrorCode`, `Permission`, and the module's own `*-error-code.enum.ts`),
never a dotted message path.

`PLAN_CALL_LIMIT_EXCEEDED` (ADR-197) is a 402 from the credit reserve: one platform-paid request is larger than the plan allows for a single call. `PAYG_CREDIT_ERROR_MESSAGES` carries its sentence and the frontend maps the code in 13 locales; a refusal ends the candidate chain like any other 402.

Limit refusals are also not toasts any more. The frontend renders them as a line
in the transcript, because a toast that fades leaves a composer that appears to
have silently done nothing. The codes it recognises are the six quota/plan codes
plus `PLAN_TRIAL_EXPIRED` — which is not a quota at all: the free plan is a
timed trial (30 days by default, set per plan), so the day it ends is a wall, and "you used your allowance" is the wrong
sentence. Anything unrecognised stays a toast rather than being guessed at.

## Events

| Event             | Direction | Notes                          |
| ----------------- | --------- | ------------------------------ |
| message.created   | Publish   | After USER message stored      |
| message.routed    | Subscribe | Receives routing decision      |
| message.completed | Publish   | After ASSISTANT message stored |
| thread.created    | Publish   | After new thread created       |

## Inter-Service HTTP Calls

| Target Service          | Purpose                                                                                            |
| ----------------------- | -------------------------------------------------------------------------------------------------- |
| memory-service          | Fetch user memories, pack items                                                                    |
| workspace-service       | Fetch grounded workspace search results                                                            |
| file-service            | Fetch attachment text + ingestion state                                                            |
| file-service            | `files/transform` and its capabilities, `files/deliver`, `file-manage` search and delete (ADR-318) |
| routing-service         | `internal/routing/turn-intent`: the file request of a Compare, Consensus, Escalation or lab send   |
| live-service            | `platform-media/deliver`: audio or video of a platform link (ADR-320)                              |
| file-generation-service | `file-generations/generate`: render, and write a file                                              |
| connector-service       | Execute LLM calls; per-model media capability (`models-snapshot`, ADR-120)                         |
| ollama-service          | Execute local Ollama calls                                                                         |

## Key Managers

- **ContextAssemblyManager** -- assembles full prompt from multiple sources
- **AttachmentDeliveryManager** -- resolves each lane's attachments against that lane's own model capability (ADR-120)
- **VisionHelperManager** -- describes an image for a lane that cannot see, through the admin's VISION_HELPER models; metered on PaygSurface.VISION_HELPER (ADR-120 batch 5)
- **ChatExecutionManager** -- executes LLM calls with fallback chain, quality checking, and auto re-routing
- **QualityCheckManager** -- scores response quality (5 signals), recommends re-routing for weak answers
- **ParallelExecutionManager** -- executes the same prompt against 2-5 models simultaneously via `Promise.allSettled`
- **JudgeRefereeManager** -- runs the Critic → Judge quality pipeline on top of a single-answer response (chat, consensus, escalation — see [Judge + Critic Pipeline](#judge--critic-pipeline) below)
- **CompareJudgeManager** -- Compare's judge: ONE comparative call that ranks every completed lane together (ADR-116 — see [Compare's Comparative Judge](#compares-comparative-judge-adr-116) below)
- **FileTurnManager** -- decides what a message asks of a file, on every surface (see [Files from chat](#files-from-chat-adr-318-2026-12-22) below)

### Where `ChatExecutionManager`'s code lives

`chat-execution.manager.ts` keeps the billing chokepoint (`callProvider`, `streamCandidate`, PAYG holds, usage
records, Stop, lab admission, attachment delivery) and builds the classes below in its constructor. They are not
Nest providers. Token money moves only in the chokepoint, the `generateOnce` path and the tool loop's per-turn
holds (`ollama-tool-turn.manager.ts`). All file names are under `modules/chat-messages/managers/`.

| Concern                                             | File                                                                          |
| --------------------------------------------------- | ----------------------------------------------------------------------------- |
| Wiring of the provider-call classes                 | `chat-execution-lanes.manager.ts`                                             |
| Candidate chain: skip, fail over, final error       | `candidate-chain.manager.ts`                                                  |
| Before the first call: chain, options, search-first | `execution-preparation.manager.ts`                                            |
| Fast-path escalation, quality re-route, judge       | `answer-review.manager.ts`                                                    |
| Output clamps, one retry, circuit breaker           | `provider-recovery.manager.ts`                                                |
| Request bodies                                      | `provider-request-body.manager.ts`, `provider-request-params.manager.ts`      |
| Provider-specific bodies                            | `{anthropic,gemini,ollama}-request-body.manager.ts`                           |
| Connector base URL and key                          | `provider-connector-config.manager.ts`                                        |
| Buffered HTTP calls                                 | `provider-transport.manager.ts`                                               |
| Streamed calls                                      | `provider-stream-transport.manager.ts`, `simulated-stream.manager.ts`         |
| Ollama Cloud tool loop                              | `ollama-tool-loop.manager.ts`                                                 |
| One paid tool-loop turn; one turn's tool calls      | `ollama-tool-turn.manager.ts`, `ollama-tool-call.manager.ts`                  |
| Image and file generation lanes                     | `image-generation-dispatch.manager.ts`, `file-generation-dispatch.manager.ts` |

Pure helpers moved to `utilities/` (`execution-options`, `provider-request-shape`, `cloud-provider-request`,
`candidate-attempt`, `chain-failure`, `prompt-estimate`, `ollama-connector-url`, `payg-refusal`,
`tool-lifecycle-label`). Log lines keep the `ChatExecutionManager` context.

## OpenAI-compatible connector presets (ADR-117, batch 2)

`KNOWN_JUDGE_PROVIDERS` and `PROVIDER_BASE_URLS`
(`common/constants/execution.constants.ts`) admit the 15 presets from
`CONNECTOR_PRESETS` (`@claw/shared-utilities`) — OpenRouter, Groq, Cerebras,
SambaNova, DeepInfra, Fireworks, Together, Mistral, Moonshot, Z.ai, Qwen,
Cloudflare Workers AI, Vercel AI Gateway, Perplexity, Cohere — alongside the
eight bespoke-adapter providers. Both constants are DERIVED from
`CONNECTOR_PRESETS` (`preset.key`, `preset.defaultBaseUrl`), never
hand-copied — that duplication is the exact bug ADR-117 exists to prevent.

No new dispatch code was needed: `callCloudProvider()` already builds
`${baseUrl}/chat/completions` with a `Bearer ${apiKey}` header for any
provider that isn't OPENAI/ANTHROPIC/GEMINI/OLLAMA/LLAMACPP's bespoke
branches, and every one of these 15 presets is OpenAI-compatible by
definition. `resolveProviderConfig()` resolves `baseUrl` from the connector
row first, falling back to `PROVIDER_BASE_URLS` only when the row has none.
Cloudflare's `PROVIDER_BASE_URLS` entry still carries the unresolved
`{ACCOUNT_ID}` placeholder — it is a fallback of last resort; the real,
resolved base URL always comes from the connector row via
`ConnectorsManager.getExecutionConfig`.

Test: `common/constants/__tests__/connector-preset-provider-wiring.spec.ts`
(every preset registered, sourced from the registry) and
`modules/chat-messages/__tests__/chat-execution.manager.spec.ts` →
"connector-preset provider dispatch (OpenRouter, representative)" (base URL,
Bearer auth, response parsing through the real dispatch path).

---

## Native tool calls on Gemini 3 (2026-11-29)

Chat calls Gemini on its OpenAI-compatible endpoint. From 2026-12-01 Google serves
`gemini-2.5-flash` with `gemini-3.5-flash-lite` and `gemini-2.5-pro` with `gemini-3.8-flash`.
Three behaviours of the 3.x models broke tool calls (all measured live on 2026-11-29):

- **Thought signatures.** A tool call arrives with `extra_content.google.thought_signature`.
  Replaying the call without it is a 400. The signature is kept from the stream reader and the
  buffered response through `NormalizedToolCall.providerExtraContent` into
  `ToolTurnCall`, and `buildOpenAiToolTurnMessages(turns, provider)` sends it back **only when
  the provider is `GEMINI`**. The first call of a turn that has no signature (another model made
  it) gets Google's documented `skip_thought_signature_validator`.
- **No `index` on streamed calls.** Each parallel call is its own delta without `index`.
  `ProviderStreamReader` keys such a delta by its `id`: the same id continues the call, a new id
  starts the next one. Before, both calls merged into one broken call.
- **Missing `operation`.** The model can answer with only `{"arguments": {...}}`. A tool with
  exactly one operation now defaults it, as the only target already did. A wrong operation, or a
  missing one on a tool with several, still fails.

Any new tool loop must build its turns with `toToolTurnCall`, or the signature is lost.

## Anthropic prompt caching and gateway headers (F093 / F092, 2026-09-29)

Since 2026-12-24, with prompt caching on, each system part of a request is its own system block, and the first and the last block are marked (at most three of the four marks Anthropic allows). The tool messages of the coding agent used to be joined into one changing system string, so only the tool list was read from cache; a step now only adds blocks at the end and the next step reads everything before them. With caching off the system text is one string as before, and the saving is not measured live yet (ADR-153, 2026-12-24 amendment).

**Prompt caching ([ADR-153](../13-adr/adr-153-anthropic-prompt-caching-with-cache-write-billing.md),
2026-10-01).** Default OFF, per model. The administrator's switch
(`connector_models.prompt_caching`) reaches this service on the models snapshot
(`ModelCapabilityClient.resolvePromptCaching`, false on any doubt). Both chat
chokepoints (`callProviderOnce`, `streamCandidateOnce`) call
`applyPromptCaching` BEFORE the PAYG hold: `PromptCachePolicyService` →
`isPromptCacheEligible` (ANTHROPIC, switch ON, tool catalog expressible on the native body, no
caller-supplied hold) sets `ExecutionOptions.anthropicPromptCache`. When set:

- `reservePaygHold` adds `cacheWritePromptTokens` (the estimated prompt plus the tool catalog's
  tokens) so auth holds the premium; settlement is capped at the hold, so an unsized premium is margin loss.
- The call is Anthropic's own `POST {baseUrl}/messages`: `x-api-key` +
  `anthropic-version` (`buildAnthropicNativeHeaders`), `max_tokens` always set, and
  `applyAnthropicPromptCache` marks the system block plus the automatic top-level
  breakpoint (two of four). Buffered replies go through
  `parseAnthropicMessagesResponse` + `extractAnthropicUsage`; streams use
  `AiStreamProtocol.ANTHROPIC_SSE` (`AnthropicStreamFrameReader` merges `message_start`
  and `message_delta` usage into ONE fragment).
- `LlmResponse.cacheCreationPromptTokens` flows to `settlePaygHold` →
  `finalizeCredit`, which sends it on the wire only when positive.

A tool-carrying agent turn is cached since 2026-11-01 (ADR-153 amendment): the catalog rides the
native body (`attachAnthropicTools`, inside the cached prefix) and `tool_use` is read from the buffered
reply and from `input_json_delta` stream frames. Not cached, on purpose: a catalog the native body
cannot express (`toolsUnavailable`, e.g. over the byte budget), a compare lane (its hold is taken
before the call, unsized), every other provider. The legacy
`ENABLE_ANTHROPIC_NATIVE_PDF` body no longer carries breakpoints (nothing reads its
cache usage). Stable prefix inside one run (2026-11-01): the Runtime V2 loop's per-turn tool result
is `systemPromptTail`, sent as the last block of the last user turn on the cached body
(`anthropic-turn-tail.utility.ts`), never in front of the messages; live, turn 2 read 8,990 cached
tokens and wrote 128. Hold sizing for a cached tool call (2026-11-01, found by an independent review): the
tool catalog and the tool-result history (`context.toolTurns`) are sized at 2.5 bytes per token
(`CACHED_JSON_BYTES_PER_TOKEN`), not 4, and 400 tokens (`CACHED_TOOL_PROMPT_MARGIN_TOKENS`) cover
Anthropic's hidden tool-use system prompt. A reply cut off by `stop_reason` `max_tokens` drops
`tool_use` blocks whose arguments are not complete JSON (complete ones are still released). Fixed
2026-11-02: a stream cut off (no `message_stop`) after `tool_use` blocks started now ends with usage
then `done` with finishReason `length`, never `tool_calls` or `stop`, so the turn counts as unfinished
for tools, is warned, and fast-path escalation treats it as a cut-off answer (before, no `done` was
emitted and the finish defaulted to `stop`; the symptom first described, `done` as `tool_calls` with
zero calls, was not reachable). Specs run in Linux or CI only (Smart App Control blocks `@swc/core` on
the Windows host). Tests: `__tests__/payg-credit-anthropic-cache.spec.ts`,
`__tests__/anthropic-stream-protocol.spec.ts`, `utilities/__tests__/anthropic-*.spec.ts`.

**Stop reasons (2026-10-30).** `ANTHROPIC_STOP_REASON_MAP` turns `end_turn` and `stop_sequence`
into `stop`, `max_tokens` into `length` and `tool_use` into `tool_calls`. `pause_turn` (a paused
server-tool turn) is **not** mapped: it passes through as `pause_turn`, so it is no longer reported
as a finished answer, and `runExecutor` logs a warning. Nothing resumes a paused turn yet, and the
product sends no Anthropic server tools today, so the case is latent. The continuation (resend the
paused content as a new turn under the parent budget) is the planned follow-up
([plan](../03-architecture/three-workstreams-plan-2026-10-30.md)).

**Gateway headers.** `resolveProviderConfig` returns the connector's
`gatewayHeaders`; `withConnectorGatewayHeaders` merges them under the provider
auth header on the streaming (`runExecutor`) and buffered
(`postCloudProviderRequest`) cloud paths, and the internal-generate paths
(`generateOnce`, `generateOnceStream`) send them too. The Ollama-cloud tool-loop
path does not send them yet.

## Deep research mode in chat (ADR-307, 2026-12-17)

`ResearchMode.DEEP_RESEARCH` is picked by the user only; AUTO, a model, a tool or a helper never produces it (AUTO may only set the `deepResearchSuggestion` metadata flag, switch `chat.deepResearchSuggestEnabled`).

1. **Start.** `ChatMessagesService.createMessage` branches to `DeepResearchStartManager.start`: model required, allowance preflight (429 `DEEP_RESEARCH_ALLOWANCE_TOO_SMALL`), then `POST /internal/research/deep/jobs` (key `chat:<userMessageId>`) BEFORE any model call. The body names no search, page or minute numbers: research-service starts the job on its registry defaults (`research.deepAdmission.defaultMax*`), never the plan maximum (2026-12-18). 409 `DEEP_RESEARCH_CONSENT_REQUIRED` / 402 `DEEP_RESEARCH_NO_CREDIT_OR_LIMIT` store nothing; a retry with `confirmedPaid: true` continues. Started: the user message plus a placeholder assistant message (metadata `type: deep_research`, `deepResearch.jobId`). No search, no answer, no token spend.
2. **Write.** `DeepResearchReportConsumer` handles `research.deep_job.sources_ready`; `DeepResearchReportWriterManager` is idempotent (Redis done marker plus a renewed lock, safe for 4 replicas), reads the evidence route, writes section by section with the model stored on the job through `ModeExecutionGatewayManager` (the token chokepoint: counts against daily and monthly limits), cleans citations to known numbers, assembles summary, sections, disagreements, unverified, source list and coverage line, stores it in the message, streams it on the stream bus and writes back (`WRITTEN` or `FAILED`, `partial`). Evidence is fenced as hostile web text. Limit exhausted or Stop keeps the finished sections and marks the report partial. Stop key is `deep-research:<jobId>`, never the thread id.
3. **Endpoints** (`/api/v1/chat-messages/deep-research`): `POST preflight`, `POST messages/:id/stop`, `POST messages/:id/summary` (short version, ordinary chat spend).
   **Newer price rule (2026-12-30).** A job whose `pricePolicyVersion` is above 1 may be written only with a funding grant. The report writer asks for one before each call (see "A report the job pays for" below); a surface run (Compare, a lab) cannot and still refuses such a job (`needsFundingGrant`). No such job can be started yet.
4. **Follow-ups** use the latest finished job in the thread: `ContextAssemblyManager.assemble` adds its fenced sources, so every surface gets them.
5. **Other surfaces refuse it.** `researchFields` (compare, consensus, escalation, judge, labs, pipelines) rejects it with `DEEP_RESEARCH_NOT_AVAILABLE_HERE` (400); regenerate and edit-and-resend answer 409 `DEEP_RESEARCH_RERUN_NOT_SUPPORTED`; voice-note-only, attachment-only, zero-retention and local-only turns are refused. Agents have no research mode; shared chats are read-only.
6. **Known gaps.** No router fallback model yet (`DeepResearchFallbackModelClient.resolve` returns null, so a failing model writes back FAILED); no "known slow" warning; AUTO thread with no picked model is refused (`DEEP_RESEARCH_MODEL_REQUIRED`); a deleted chat makes the writer write back FAILED, there is no cancel route; streaming is per section, not per token.
7. **Settings:** 15 `chat.deepResearch*` keys (report words 2,000-6,000, evidence window, retries, warn thresholds, timeouts, lock TTL and more). Audited 2026-12-18 (rule 76): `chat-messages/constants/deep-research.constants.ts` holds no tunable number any more. What is left is names, codes, Redis prefixes, Lua scripts, the citation regex, marker lists and a few size caps on text that came from the open web, each with an `// invariant(...)` note; `tunables:check` is green and the chat baseline has no Deep research entry.

## A report the job pays for (2026-12-30, dark)

For jobs of a price rule above 1, which cannot be started yet. Jobs of rule 1 are written and billed as before.

1. **Who pays.** `research.deep_job.priced_sources_ready` reaches the same writer with `priced: true`. The evidence decides: a job of a
   newer rule is paid by the job; an event that says so for a job of rule 1 is refused.
2. **How long the report can be.** `DeepResearchReportFundingManager.terms` asks research-service what is left for the report and what each
   usable writer model costs. `reportBudgetOf` plans it: the first model that can write the full length, else the one that answers the most
   sub-questions. Sections get shorter first, then read fewer sources, then sub-questions are left out; the "what could not be verified" part
   says what. Nothing fits: the source list, as when no model can write.
3. **Each call.** `open` asks for a grant (new operation id, prompt tokens estimated high, most output wanted). The question is in Redis
   before it is asked; without an answer it is asked once more under the same id, and a grant that never arrives is given back by that id. The chokepoint takes a grant once
   and touches neither credit nor allowance, and `close` sends the real tokens. Amounts are worked out by research-service only.
4. **How it ended.** `ANSWERED` with tokens; `NOT_SENT` when nothing left or the provider refused (money back); `UNUSABLE` for a
   stop of ours, a timeout or an empty answer (money stays held); `STOPPED_BY_OWNER` for the owner's own stop, with the tokens reported so
   far (charged) or without (money stays held, the platform pays). A lost run lock is a stop of ours. An answer without token counts is `UNUSABLE` too: its section is kept, the platform pays.
5. **A booking that fails.** The end is in Redis (`chat:deep-research:bookings:<jobId>`) before the call leaves. It is sent again at the next
   run, before the report is written back, after it (`chat.deepResearchBusyRetries` times), and when the event comes again.
6. **Limits.** The start check still asks for the user's allowance; a report cut by the job's money uses the same "partial" words as a used-up
   allowance; money left over from the search is not lent to the report.

Tests: `deep-research-paid-report-chokepoint.spec.ts` (real chokepoint), `deep-research-report-writer.paid.spec.ts` (writer, runner and
funding against a ledger double), `deep-research-funding.client.spec.ts` (exact bodies over HTTP).

## Clarifying questions in an answer

Behind `chat.questionsEnabled` (seeded off; `chat.questionsMaxQuestions`, `chat.questionsMaxOptions`,
`chat.questionsOtherMaxChars`). Off: no prompt changes.

- A normal web turn gets a hidden note (`question-offer.utility`): when a choice is needed, end the reply with one
  ` ```claw-questions ` JSON block. No tool call and no second paid call.
- `shapeQuestionAnswer` validates the block, gives server ids, applies the caps, rewrites `content` as readable text and
  stores `metadata.blocks` (`text` + `questions`). An unreadable block stays as written.
- The next send may carry `questionAnswers {sourceMessageId, answers[{questionId, optionIds, otherText?}], note?}`.
  `applyQuestionAnswers` accepts it only for an assistant set in the same (owned) thread
  (`QUESTION_SET_NOT_FOUND`, `QUESTION_ANSWER_INVALID`), writes the message text from the stored labels and keeps the
  structured answers on the user message. Answering keeps working when the switch is off.
- Voice answers (web): a microphone beside each typed-answer field and one under the note, for all
  questions at once. Consent, `useMediaRecorder`, then `POST /files/transcribe-text` (scanned, billed,
  nothing stored). The words only fill the field; the user checks them and presses Send, which waits
  while a note is being read. A browser that cannot record shows no microphone.
- Limit notices for daily, weekly and monthly windows show the reset moment in the reader's time zone.
  The frontend works it out from the UTC window (`limit-reset-time.utility.ts`); the server sends no
  time, so a changed window on the server must change that file too.
- Not built: the coding agent's multi-question form.

## Research on a voice-note-only turn (2026-12-16)

A turn with no typed text and a voice note or recording still researches when a research mode other than NONE is
chosen. `ChatMessagesService.runResearchIfRequested` (the one place normal chat and Threads share) asks
`researchIntentOf`: typed text wins; else `spokenResearchIntent` builds the research text from the delivered
transcript of the turn's audio or video (any language). No usable transcript (placeholder, failed, empty, unreadable)
means no run, a `research_failed` work-log step, and the model is told the web step did not succeed. Research off
stays off. The labs' `enrichForOrchestration` never searches an empty query (warning `research.noQuery`); they do not
read the transcript yet. Change note: `docs/changes/2026-12-16-research-on-voice-note-turns.md`.

## One judgement of a model turn (2026-12-11)

`classifyModelTurn`
(`utilities/model-turn.utility.ts`) says what a reply came back as. Do not read `content`,
`toolCalls` or `finishReason` to decide this anywhere else. The order is the rule; the first
match wins:

| `ModelTurnKind`  | When                                                    |
| ---------------- | ------------------------------------------------------- |
| `CANCELLED`      | Stop, or the caller gave up                             |
| `TOOL_REQUEST`   | it asks for an offered tool, with or without text       |
| `SEARCH_REQUEST` | no text, only a web search although no tool was offered |
| `REFUSED`        | a refusal or filter finish reason, with or without text |
| `REASONING_ONLY` | thinking and no answer                                  |
| `EMPTY`          | nothing                                                 |
| `PROVIDER_ERROR` | the text is the provider's error body                   |
| `CUT_OFF`        | text ended by the output limit (`length`, `max_tokens`) |
| `PAUSED`         | `pause_turn`                                            |
| `ANSWERED`       | any other text                                          |

`outcome.cutOff` is set whatever the kind; `isUnansweredTurn` is "no text, no request, not
stopped". Used by the plugin and media tool loops, Runtime V2, the stream and buffered reply
readers, internal generate, the long-input and long-output continuers, fast-path escalation, the
truncation banner and the fallback chain's error-envelope check. A thrown provider failure is not
a turn. Rules that follow from it:

- A stopped turn runs no tool and starts no further model call.
- Runtime V2 asks again on an empty or thinking-only turn, thrown or returned, up to the setting
  `chat.runtimeV2EmptyResponseRetries` (2), then fails with `CLOUD_PROVIDER_EMPTY_RESPONSE`. A returned
  reply was already paid for and each retry is another paid call; 0 turns the retry off. A refusal is
  not asked again. An empty **repair** turn is not asked again. Changed 2026-12-30: an OpenAI-compatible
  reply that spent 9,149 tokens thinking and returned nothing ended a coding run half way.
- The fallback chain still fails a candidate whose reply has no text, a `SEARCH_REQUEST` included.
- The Ollama Cloud web tool loop reads its raw provider reply itself and does not use this.

## Judge + Critic Pipeline

**This section describes single-answer review (chat, regenerate, consensus,
escalation) only. Compare does not use this pipeline any more — see
[Compare's Comparative Judge](#compares-comparative-judge-adr-116) below.**

### When the pipeline runs

`JudgeRefereeManager.evaluate()` is invoked from `ChatExecutionManager.execute()` (through `AnswerReviewManager`)
(step 8a of the message flow above). It activates when **(a)** the
thread carries `judgeEnabled=true`, or **(b)** the routing decision flagged an
auto-trigger category (coding, security, medical, legal, finance,
data-analysis). On success the manager returns a `JudgeRefereeResult`
containing the original response, the critic evaluation, the judge verdict,
and (optionally) a revised or escalated response.

### Critic target resolution

`resolveCriticTarget(generatorProvider, config)` picks the model for the
critic LLM call in this order:

1. **User-supplied wins**. If `config.criticEnabled === true` AND
   `config.criticModel` is a non-empty string, the value is parsed via
   `parseJudgeModel()` (the same `PROVIDER:model` parser the Judge uses).
   A known provider (e.g. `anthropic:claude-sonnet-4`) routes through that
   connector so token usage is captured natively; a plain model name routes
   through Ollama with `resolveModel()` mapping `AUTO` to the configured
   default local model.
2. **Auto-pick fallback**. Otherwise `selectCriticModel()` returns the first
   entry of `CRITIC_CLOUD_MODELS` whose provider differs from the generator
   (avoids self-critique bias) **and that the user's plan allows** (judge access
   with cost class, exposure, own published price, free-credit price cap;
   2026-11-30). Else the installed local default if allowed. Else no critic runs
   and the review stores "No critic ran: your plan includes none of the automatic
   critic models." A local-only turn considers the local default only. `CRITIC_CLOUD_MODELS`
   holds Gemini and OpenAI only: the retired `claude-sonnet-4` was removed on 2026-12-24 (it 404s);
   a critic the user picks from the dropdown can still be any live Claude model.

The DTO refinement (`apps/claw-chat-service/.../parallel-message.dto.ts`)
enforces `criticEnabled ⇒ criticModel != ''` AND
`criticEnabled ⇒ judgeEnabled` before the request reaches the manager, so the
gate above only has to make a positive selection.

### A run without a critic (2026-12-30)

The stored placeholder for a critic nobody asked for has score 1 and no feedback. It is never shown to the judge as a
review: the judge's question carries `JUDGE_NO_CRITIC_NOTE` instead (no critic was requested, never mention one).
Before this, a judge wrote "the critic gave a score of 1 with no issues found" beside "Critic was not requested".

### Plan and price check on picked reviewers (2026-11-29)

A judge or critic the **user** picked on the thread passes
`AccessControlService.assertCanUsePickedReviewModel` right before its call: judge plan access with the cost class,
and exposure. There is no price rule here: a stand-in rate bills as before, and the credit hold refuses a model it
cannot price. There is no quota check, because the review runs after the answer it was admitted with. Entitlements that cannot be read refuse the review.

| Reviewer             | Chosen by                             | Checked               |
| -------------------- | ------------------------------------- | --------------------- |
| Judge, `judgeModel`  | the user                              | yes (local ones skip) |
| Judge, none set      | the platform: the local default model | never                 |
| Critic, named        | the user (`criticModel`)              | yes (local ones skip) |
| Critic, none named   | the platform: `selectCriticModel()`   | yes, before the pick  |
| Revision of a REVISE | the generator that already answered   | no second check       |

A refusal skips only that review. The answer is kept, the judge is `UNAVAILABLE` (the muted badge, never
"Verified"), the critic shows its failure marker, and the stored summary says the chosen model is not available on the
plan. Nothing is substituted. A judge that routing switched on by category still uses the thread's stored
`judgeModel`, so a stored pick the plan no longer allows now shows as unavailable. Compare checks its judge and critic
at lab entry and at the chokepoint, unchanged. Spec: `__tests__/chat-review-plan-gate.spec.ts`.

### Critic output parsing

`parseCriticOutput(content)` is fault-tolerant by design — critic models
sometimes wrap JSON in prose or fenced code blocks. The parser:

1. Strips a ` ```json ... ``` ` fence if present.
2. Extracts the first `{ ... }` block via regex.
3. JSON-parses and clamps `score` into `[0, 1]`, filters non-string feedback
   entries, falls back to a derived summary when `summary` is missing.
4. **On any failure**, returns
   `{ feedback: [], score: 1.0, summary: CRITIC_PARSE_FAILURE_SUMMARY, parseFailed: true }`
   and logs `parseCriticOutput: failed to parse critic output. Persisting
parse-failure marker.` so the failure is observable without poisoning the
   downstream Judge decision.

### Persistence into ChatMessage.metadata

`buildMetadata()` assembles a `JudgeRefereeMetadata` object stored under
`ChatMessage.metadata` (JSON column). The critic-specific fields are
`criticModel`, `criticFeedback`, `criticScore`, `criticSummary`,
`criticRequested`, `criticParseFailed`, plus a `criticLatencyMs` rolled up
into `judgeTotalLatencyMs` and (when the run had real token accounting)
combined judge+critic token usage in the top-level
`judgeInputTokens/judgeOutputTokens` for a single `TokenLedgerContext.JUDGE`
ledger entry. The full payload also lands in `metadata.judgeReview`
(`JudgeReviewPayload`) so the FE can render the Judge panel without
recomputing anything.

### Judge failure is not a pass

A provider failure, malformed JSON or ambiguous plain-text reply yields
`JudgeDecision.UNAVAILABLE` with zero confidence and an empty review response.
The original answer remains available, but the UI shows a muted warning badge;
it must not show the green `Verified` badge. Explicit plain-text pass, revise or
escalate language remains parseable. The shared context assembler also adds a
short accuracy note on turns that mention mental-health conditions; it asks the
model to describe observed behavior, avoid diagnosis from anecdotes and
distinguish AI metaphors from human clinical diagnoses. The note is included in
the token budget and reaches chat modes through the shared gateway.

### Plan-feature gating

`AccessControlService.assertCanSendMessage()` (chat-service) is called by
`createParallelMessage()` BEFORE the manager fires. It pushes plan-feature
checks into a single `requireFeature: PlanFeature[]` call:
`allowCompareMode` (always), plus `allowJudgeMode` when `judgeEnabled`, plus
`allowCriticReview` when `criticEnabled`, plus `allowResearchMode` when the
research enricher is requested (not for `DEEP_RESEARCH`, see below). A locked plan flag returns `403
MODEL_NOT_ALLOWED_FOR_PLAN` before any LLM tokens are spent.

`PATCH /chat-threads/:id` checks the same flags and `JUDGE_USE` when it turns Judge or Critic on (`PLAN_FEATURE_DISABLED`
or `INSUFFICIENT_PERMISSIONS`, 2026-12-31); before, it saved them and every later message of the thread was refused.
Turning them off, or saving other settings of a thread that already has them, is never refused.

## Compare's Comparative Judge (ADR-116)

Compare's judge is a **separate manager, `CompareJudgeManager`**, not the
`JudgeRefereeManager.evaluate()` pipeline above. It replaced a design that
called `evaluate()` once per lane — every lane's score came from its own
call, so scores were never on the same scale and the "best" badge was
whichever per-lane call happened to be more generous.

### One call, every lane, one scale

`ParallelExecutionManager.applyJudgeToResponses()` waits for **every** lane in
the run to settle, then calls `CompareJudgeManager.judge()` exactly once:

1. Completed lanes only (`status === 'completed'`) are sent. Fewer than two →
   `CompareJudgeVerdictStatus.SKIPPED`, `CompareJudgeFailureReason.NOT_ENOUGH_ANSWERS`,
   no provider call.
2. `buildLaneShuffle(runId, laneIndices)` — a SHA-256-seeded Fisher-Yates
   shuffle, deterministic per run — assigns each lane a label (A, B, C…) in a
   shuffled presentation order. The mapping is recorded on the verdict
   (`CompareJudgeShuffle`) so `laneIndexForLabel` can always unshuffle a label
   back to its lane.
3. If the critic is on, `JudgeRefereeManager.critiqueLane()` (a thin new entry
   point reusing `resolveCriticTarget` + `callCriticWithModel`) still runs
   once per lane. Its **notes** are folded into the comparative prompt as
   `Critic notes on candidate X: …`; its **score is dropped** — a per-lane
   score is exactly the uncalibrated signal this ADR removes.
4. Each answer is fitted to the judge model's own context window via
   `fitAnswersFairly` (max-min "water-filling" — every shortened answer cut to
   the SAME length, never a flat percentage), budgeted by
   `computeAnswerBudgetChars` against `ChatContextGatewayManager`'s
   `ChatSurface.JUDGE`-sized bundle. The prompt names which candidates were
   shortened and to what length.
5. The one call goes through `ModeExecutionGatewayManager.run()` →
   `ChatExecutionManager.callProvider` — the same billing chokepoint every
   mode uses — as `TokenLedgerContext.JUDGE` /
   `PaygSurface.JUDGE` / `PAYG_WORKFLOW_COMPARE_JUDGE = 'compare-judge'`, with
   `requestId = ${runId}:compare-judge`. **Exactly one reservation per Compare
   run.**
6. The reply is parsed by `parseCompareJudgeOutput` against a strict Zod
   schema PLUS cross-field invariants: every shown label appears exactly once
   in `ranking` AND `scores`, and walking `ranking` best-first never meets a
   score higher than the one before it. Any violation — or a non-JSON reply —
   returns `null`.

### Verdict shape — failure is never a fake winner

`CompareJudgeVerdict.status` is `RANKED | UNAVAILABLE | SKIPPED`. Only
`RANKED` carries `lanes` and a `winnerLaneIndex`; the other two carry an empty
`lanes` array, `winnerLaneIndex: null`, and a `CompareJudgeFailureReason`
(`CALL_FAILED` / `PARSE_FAILED` / `NOT_ENOUGH_ANSWERS`). Ranks are competition
ranks (`1, 1, 3` on a tie) — a tie for first place leaves `winnerLaneIndex:
null` and lists the tied lanes in `tiedLaneIndices`; there is no
first-one-wins tiebreak.

The same verdict object is stamped on **every** `ParallelModelResponse` of the
run (`compareJudge`), alongside that lane's own `compareLaneIndex`. A lane
that did not complete is always `judgeState: CompareJudgeState.SKIPPED`
regardless of the run's overall verdict. `CompareJudgeState.RANKED` is the new
badge state the frontend renders for a ranked lane.

### Research workflow selection: mapping vs. classifying

`ChatMessagesService.runResearchForIntent` is the only single-message
research call site (compare-mode's `ContextAssemblyManager` has its own,
separate one). It picks which `ResearchWorkflow` to request from
research-service via `classifyResearchWorkflow`
(`common/utilities/research-intent-classifier.utility.ts`), not the plainer
`mapResearchModeToWorkflow` compare-mode still uses.

The difference: `mapResearchModeToWorkflow` is a pure lookup from the
user-facing `ResearchMode` toggle (NONE/SEARCH/SEARCH_FETCH/SEARCH_EXTRACT).
`classifyResearchWorkflow` calls that lookup first, then upgrades the result
to `ResearchWorkflowKind.SITE_CRAWL` when the message itself contains a URL
plus deterministic crawl-intent language ("crawl", "audit this website",
"map the site") — see
[ADR-092](../13-adr/adr-092-site-crawl-reuses-fetchservice-no-new-fetch-path.md).
It never upgrades `SEARCH_ONLY` (chosen and priced as fetch-free) and never
runs at all when research is off — research stays opt-in; this only makes
the already-on state smarter about which workflow to request.

Compare-mode is excluded on purpose: crawling once per parallel model lane
would multiply the cost by the number of providers being compared.

### Live SITE_CRAWL progress: a third dedicated Redis subscriber

`runResearchForIntent` always sets `ResearchRequest.correlationId` to
`threadId` (harmless to send for every workflow — research-service only acts
on it during `SITE_CRAWL`). `ResearchProgressBridgeService`
(`modules/chat-messages/services/research-progress-bridge.service.ts`)
subscribes to `RESEARCH_CRAWL_PROGRESS_CHANNEL` (`@claw/shared-constants`) on
its own `RESEARCH_PROGRESS_SUBSCRIBER_CLIENT` connection
(`infrastructure/redis/constants/redis.constants.ts`) — a third dedicated
subscriber alongside `CHAT_STREAM_SUBSCRIBER_CLIENT` and
`STREAM_CANCEL_SUBSCRIBER_CLIENT`, not a share of either, because ioredis
puts a subscribed connection into a mode that rejects ordinary commands and
each existing subscriber already owns exactly one channel's handler slot.

Every message it receives is parsed as a `ResearchCrawlProgressMessage`
(`@claw/shared-types`) and mapped
(`utilities/research-progress-bridge.utility.ts`'s
`mapCrawlPhaseToResearchProgress`) onto the existing
`ChatStreamService.emitResearchProgress(threadId, …)` lifecycle — the same
method the search-then-fetch research enricher already uses, so the frontend
needs no new event type to render a live crawl. A malformed payload (bad
JSON, missing `correlationId`/`phase`) is logged and dropped, never thrown:
one bad tick must not take down the subscriber loop every other thread's
progress also flows through. Full design and why Redis pub/sub instead of a
RabbitMQ `claw.events` topic:
[ADR-092](../13-adr/adr-092-site-crawl-reuses-fetchservice-no-new-fetch-path.md)'s
live-crawl-progress amendment.

### Mid-generation crawl retrieval: `get_crawled_page` (Ollama Cloud only)

A completed `SITE_CRAWL` run's pages are already fully in the initial
prompt — real crawls have overflowed the context window this way, per
ADR-095. `extractCrawlRetrieval` (`utilities/research-record.utility.ts`) reads the same
`metadata.research.bundle.items` field `synthesizeTranscriptFromBundle`
(`utilities/research-transcript-metadata.utility.ts`) uses for the FE transcript, and — only when the triggering
message's research `mode` was literally `'SITE_CRAWL'` — passes a
`CrawlRetrievalContext` (`modules/chat-messages/types/crawl-retrieval.types.ts`)
as `execute()`'s new fourth parameter.

When the resolved candidate is `OLLAMA_CONNECTOR_PROVIDER` and that context
has at least one page, `ChatExecutionManager.tryRunCrawlRetrievalTurn`
routes the turn through `runOllamaCloudRetrievalTurn` instead of the normal
streaming/single-shot path: it builds the request the usual way
(`buildOllamaChatRequestBody`), appends a `get_crawled_page` tool definition
listing every crawled URL
(`utilities/crawl-retrieval-tool.utility.ts`'s
`buildGetCrawledPageToolDefinition`), and drives it through
`runOllamaCloudToolLoop` — the same agentic loop `web_search`/`web_fetch`
already use, reused here for the first time in production (see ADR-095 for
why that loop had no production callers before this). A `get_crawled_page`
call is answered from the in-memory pages, not the network
(`executeGetCrawledPage`) — no PAYG hold, no feature-usage record, because
the crawl that produced the content was already metered when it ran.

**Billing note, because this path deliberately bypasses `callProvider`.**
The loop takes its own PAYG hold per turn; going through `callProvider` too
would double-bill. `runOllamaCloudRetrievalTurn` redoes only the two things
that chokepoint would otherwise have done for it —
`assertExposedForExecution` and `recordChokepointUsage` — see ADR-095 for the
full reasoning and the test that proves exactly one hold per completion.

Ollama Cloud only: OpenAI/Anthropic/Gemini candidates never see this tool,
even with a populated `CrawlRetrievalContext` — extending it is real,
separate scope (ADR-095's "Revisit when").

---

## Deep research needs no research unlock (2026-12-31)

A `DEEP_RESEARCH` send, also from the AUTO suggestion card, needs the `RESEARCH_USE` permission but not the plan's
`allowResearchMode`, exactly like the Deep research page: auth decides the monthly count, the credit and the price when
the job is admitted. So Starter and Plus start it from chat, Compare and the labs alike. Every other named mode still
needs the unlock.

## Deep research on Compare, Consensus, Escalation and the labs (ADR-307, 2026-12-17)

One research job per send, never one per model. At the send a surface (compare, consensus, escalation, repair, decompose, best of N, verifier, cost ensemble, role pack, pipeline) passes its usual gates, then `DeepResearchSurfaceStartManager` admits ONE job exactly as normal chat does (consent `409 DEEP_RESEARCH_CONSENT_REQUIRED`, the monthly count, the one-dollar charge, idempotent `clientRequestId`) and stores the question and the job's card, which keeps the validated request. Before that, `DeepResearchSurfacePreflightManager` checks EVERY model the surface will run (each weak model named, estimates summed over all runs, every step of a chain or pipeline counted) and refuses with `DEEP_RESEARCH_ALLOWANCE_TOO_SMALL` when the sum exceeds the allowance; `POST deep-research/surfaces/preflight` returns the same check. A local-only conversation or a message with no typed text is refused with `DEEP_RESEARCH_NOT_AVAILABLE_HERE`. When `research.deep_job.sources_ready` arrives, `DeepResearchSurfaceRunManager` (Redis lock, done marker, redelivery-safe) reads the evidence, packs it once for the smallest model window among the picked models, and calls the surface's own entry point again inside an async-local scope; every model is given the same sources and the surface then does its normal work (judge picks, consensus merges, escalation climbs). The card ends WRITTEN (sources list), PARTIAL (a plan or quota gate refused the run) or FAILED (no sources), and the result is written back to research-service. A deleted thread falls through to the normal report writer. Regenerate rewrites from the same sources with no new job; editing the question is refused. Public contract: each of the ten response types carries an optional `deepResearch: true`. See `context/chat-surface-parity-map.md`.

## Advanced Orchestration Modes

The chat service now exposes a family of higher-order endpoints for structured response generation and comparison:

- **`/consensus`** -- collect candidate answers and synthesize one consensus result
- **`/escalation-chain`** -- try lower-cost or faster models first, then escalate when thresholds are not met
- **`/repair`** -- critique and repair a candidate answer
- **`/decompose`** -- split a complex prompt into ordered subtasks
- **`/best-of-n`** -- generate multiple candidates and choose the strongest output
- **`/cost-ensemble`** -- balance quality and cost across model choices
- **`/verify`** -- run lightweight verification against explicit checks
- **`/role-pack`** -- apply structured multi-role prompting
- **`/pipeline`** -- execute staged prompt steps with a final aggregated result

These flows live alongside the standard message path and the parallel compare path. They share the same service boundaries: context assembly stays in chat, provider configuration stays in connector-service, local model support stays in ollama-service, and external grounding stays in workspace-service.

---

## Parallel Multi-Model Response Mode

The parallel compare feature lets users send a single prompt to multiple models at once and view responses side by side. This is useful for comparing model quality, latency, and cost across providers.

### How It Works

1. **User selects 2-5 models** -- frontend multi-select picker allows choosing provider/model pairs
2. **POST /chat-messages/parallel** -- sends the prompt, threadId, and list of models
3. **ParallelExecutionManager** -- fires all LLM calls via `Promise.allSettled()` so failures in one model do not block others
4. **Store responses** -- each model's response is stored as a separate ASSISTANT message with its own token counts, latency, and provider metadata
5. **Return all results** -- response includes an array of model responses with status (fulfilled/rejected), content, latency, and token usage

### ParallelExecutionManager

The `ParallelExecutionManager` handles:

- Building the prompt once via `ContextAssemblyManager` (shared across all models)
- Dispatching concurrent calls to each selected provider/model
- Collecting results via `Promise.allSettled()` -- each call is independent
- Recording per-model latency and token counts
- Storing each response as a separate ASSISTANT message linked to the same thread
- Publishing `message.completed` events for each successful response

### Types

| Type                  | Description                                                                                         |
| --------------------- | --------------------------------------------------------------------------------------------------- |
| `ParallelRequest`     | threadId, content, models (array of {provider, model}), fileIds                                     |
| `ParallelModelResult` | provider, model, status (fulfilled/rejected), content, inputTokens, outputTokens, latencyMs, error? |
| `ParallelResponse`    | threadId, userMessageId, results (array of ParallelModelResult), totalLatencyMs                     |

### Constraints

- Minimum 2 models, maximum 5 models per request
- Each model must belong to a healthy, active connector (or be a local Ollama model)
- Thread ownership is validated before execution
- All models share the same assembled context (system prompt, memories, files, history), budgeted for the smallest lane's real window (`laneTargets`, rule 51 item 4)
- A file from an earlier turn is still given to the model (ADR-152), marked `carried` in `fileDelivery`, and left out of the stored `metadata.fileDelivery`, so an answer lists only the files of its own turn (2026-12-31).
- Each lane's attachments are resolved against that lane's own model (ADR-120): a text-only lane gets no image bytes, and its `fileDelivery` says so

## Coding agent conversations are a separate origin

The VS Code coding agent talks to this service through the same endpoints as
the web app, authenticated as the same user. Until `ThreadOrigin` existed, that
meant every agent run appeared in the user's chat list beside conversations
they had held themselves, and nothing in the data said which was which.

`ChatThread.origin` is `WEB`, `CODING_AGENT` (VS Code) or `CODING_AGENT_CLI`
(the headless CLI, F094), defaulting to `WEB`. The two agent values are one
family: listing `CODING_AGENT` returns both, and the agent transcript endpoint
admits both (`isCodingAgentOrigin`), so a terminal run is resumable in the
editor while each surface can still label where a thread began. Three
things follow, and the first is the one that surprises people:

- **`listThreadsQuerySchema` defaults `origin` to `WEB`, not to "any".** A list
  that returned every origin would put the agent's runs straight back where
  they were. The repository's `buildWhereClause` applies the same default
  again, so a caller that bypasses the DTO still gets one origin rather than
  all of them.
- **The migration made every existing row `WEB`.** Nothing moved out of
  anyone's chat list; only threads created from here on separate.
- **`coding-agent-chats` is read-only by construction.** The module has a
  controller with two `@Get` routes and a service with no create, update or
  delete method, so a later change cannot add a write by accident. nginx also
  refuses anything but `GET`, `HEAD` and `OPTIONS` on that path, in both
  `locations.conf` and the distributed template.

The web app shows what the agent did. It does not join in: a reply typed into a
finished run has no agent listening for it.

Each read in `CodingAgentChatsService` pins `origin` as well as `userId`. The
origin filter is what keeps agent runs out of the web list; pinning it again on
the agent endpoint is what stops that endpoint becoming a second, unfiltered
way to read the user's ordinary conversations. A missing thread, another user's
thread and a web thread all refuse identically, so the endpoint cannot be used
to learn which thread ids exist.

The daily chat ceiling still counts agent threads. They cost the same money.

## AUTO research: the narrated planner loop (2026-09-19)

AUTO research is no longer a yes/no gate inside the POST. See
[ADR-098](../13-adr/adr-098-auto-research-is-an-ai-driven-narrated-loop.md) and
[rules/50](../../rules/50-agentic-research-loop-and-narration.md).

- `createMessage` stores the user row and returns; `runResearchIfRequested`
  runs afterwards and `publishMessageCreated` is in `finally`.
- `runAutoResearch` checks `hasResearchAccess` first, then hands the turn to
  `ResearchOrchestratorManager`: `ResearchGateService.plan()` →
  crawl (`SITE_CRAWL`, `maxPages`) → `followUpAfterCrawl()` → search
  (`SEARCH_THEN_FETCH`, `searchQuery`) → one merged bundle.
- **Language** ([ADR-323](../13-adr/adr-323-the-work-log-speaks-the-apps-language-the-answer-the-messages.md)): work-log lines are in the app's language (`Accept-Language` →
  `AppLanguageInterceptor` → `harnessLanguageOf`); a model line in another language is left out (`harnessLine`). The answer
  follows the newest message (`linkedLanguageNoteFields`, on every chat turn). For "ok", an emoji or a product name, code
  names the language: the user's earlier messages (or the answer a short one got), then the app's, then English.
  A short follow-up whose language code can read (`seenLanguageOf`) has it named in the note as well. The note
  ends with that language too, so web sources in another one do not decide it.
- `NarrationService` keeps the turn's work log in `claw:chat:narration:<threadId>`
  and streams each milestone as a `narration` frame; `storeAssistantResponse`
  copies it to `metadata.narration`. `ResearchProgressBridgeService` streams
  every crawl tick to the live progress timeline, but only named milestones are
  saved in the work log; per-page ticks would otherwise make it hundreds of
  lines long. Milestone broadcasts use a per-tick dedupe key because every
  replica receives them.
- Research is called on `POST /api/v1/internal/research/runs` with the service
  token and the user id — never the user's bearer.
- URL detection is `detectPromptUrls` → `@claw/shared-utilities`
  `detectUrlsInText`; bare domains count.

## Agent runs assemble context like chat, or they should

`RuntimeV2LoopManager` builds context twice — once for the first turn, once per
continuation — and both calls go through `ContextAssemblyManager.assemble`, the
same entry point ordinary chat uses. What differed was the arguments, and every
difference was a feature quietly missing from the coding agent:

| Argument            | Was                     | Now                             |
| ------------------- | ----------------------- | ------------------------------- |
| thread settings     | `{ maxTokens: 96_000 }` | `runtimeThreadSettings(thread)` |
| `fileIds`           | `undefined`             | `latestUserFileIds(history)`    |
| `maxTokens` meaning | assumed context budget  | answer length (ADR-086)         |

**The token one is the subtle one.** `ThreadSettings.maxTokens` feeds
`requestedOutputTokens`, which feeds `reservedOutputTokens`, and nothing else.
Passing the context budget there did not enlarge the prompt; it reserved the
resolver's 32,768-token ceiling for the answer and shrank the input by exactly
that much. Two tests asserted the old value, so the mistake was frozen rather
than caught — they now assert the reserve and say why.

**The rule for changing this.** Any argument added to `assemble` must be added
to `helpers/runtime-thread-context.helper.ts` as well, or the coding agent
starts diverging from chat again, silently, in whatever the new argument
controls.

## Cross-thread retrieval: read the score before changing the score

Retrieval across a user's other conversations was red for months and explained
each time as "it is only lexical". It was not. Six separate defects, each
hiding the next, all of them a bound, a ranking rule or a weight — never a
missing embedding. ADR-087 D9–D14 has the full record with the measured
numbers. What matters for anyone touching it again:

- **An opted-out chat is never a candidate** (SEC-006): `findCandidateThreads`
  requires `useMemory` AND `useCrossThreadContext` on the candidate thread, so a
  chat with either switch off is never read FROM; only
  `useCrossThreadContext=false` also stops it reading other chats.
- **The current thread's whole branch family is excluded** (ADR-130):
  `excludedThreadIds` reads the root, then every thread sharing it, and passes
  them all as `notIn`. A branch must never retrieve its source's post-fork turns.
- **Stage 1 reads, stage 2 ranks.** The candidate query takes one bounded slice
  per term and returns them all. The manager scores and cuts. A repository that
  also ranks decides which threads the scorer may consider, and it decided
  wrongly.
- **A thread is ranked by the rarest term it matched**, not by how many terms.
  Term count measures how much of the _question_ a thread repeats, and the
  conversation holding the answer repeats none of it. Every previous asking of
  the same question repeats all of it.
- **Rarity is measured against a corpus that contains the question.** A word
  that occurs nowhere but in this question's own phrasing looks rare and is
  worthless. This is why summing cannot be tuned into working.
- **An answer does not resemble its question.** Scoring a message purely on
  similarity to the prompt ranks the prompt itself top and the answer below
  the threshold. Messages also score on the search terms directly, and a
  near-verbatim restatement of the prompt is discarded.
- **`entityOverlap` returning 0 can mean "no entities existed".** Weighting it
  at 0.6 regardless cost every identifier-free prompt 60% of the scale. Use
  `hasEntities` to tell the two apart.

**Before changing any weight here, read the logs.** Stage 1 logs every
candidate with its score, stage 2 logs what every message scored. Four of the
six defects were diagnosed by rebuilding the ranking in SQL afterwards, because
the log gave a count and no names.

## The silent stop has two shapes, and one of them looks like success

`isUnfulfilledIntent` has always caught the model that announces work it never
does. A live round found the mirror image: the prompt asked for a file, the
model replied `DONE`, the run recorded `run.completed`, and the workspace was
empty. Nothing in the stream said otherwise — an announcement at least reads
as unfinished, while a completion claim reads as success.

`isHollowCompletion` catches that, gated to the **first turn**. Before any tool
has run, a completion claim is a claim about work that cannot have happened.
After one, "done" is ordinary, so continuations are exempt and the caller
passes the flag rather than the predicate guessing.

**What keeps it from firing on real answers** is the remainder test. A reply
that explains itself — "Done. The file already contained the value, so nothing
needed changing." — has content after the claim and is left alone. Only a bare
assertion is hollow. The false-positive cases in
`utilities/__tests__/hollow-completion.utility.spec.ts` are the important half
of that suite: this predicate decides whether to spend another provider call.

### A finished report is an answer (2026-12-24)

A live run wrote the file it was asked for and closed with "I created `src/orders/orders.controller.ts`. … If you use
Express, I will switch it". The offer matched the announcement patterns, so the run paid for three corrections and
then failed with "nothing ran". Three rules now decide it:

- **An offer is not an announcement.** A sentence that opens with "if you", asks ("tell me", "would you like") or
  follows such an ask waits for the user. "Let me check if you have tests" is still an announcement.
- **After a tool has run, a reply that opens with finished work is judged on its last sentence**
  (`isUnfulfilledIntentAfterTools`). "I created the file. Let me add the tests." is still owed work. The same reply may
  also say what it cannot do ("I can't run it without a database") without being read as a capability denial.
- **"Nothing ran" is said only when nothing ran.** After tools, the failure says the finished work is kept and to send
  "continue". The code stays `MODEL_ANNOUNCED_WITHOUT_ACTING`.

### A run goes on until the request is done (2026-12-30)

The owner's runs stopped after a plan or after one small fix, mostly in Arabic, and he had to type "don't stop".
A run ends on any reply without a tool request, and only English announcements were caught. Three changes:

- The model instruction says it: never ask whether to continue, never end on the next step, stop only when every
  part is done or when blocked on something only the user can give.
- Arabic announcements are read as work still owed, like English ones (up to three corrections, then
  `MODEL_ANNOUNCED_WITHOUT_ACTING`).
- A bare "Shall I continue?" (English or Arabic) that ends the reply costs one extra turn telling the model to go
  on. **Only a read goes on by itself:** the turn is accepted when its tool name and operation are on the read
  allow-list (files, Git and editor reads). Anything else, a write, delete, command or push included, keeps the
  question for the user to answer. Read-only (Plan) runs may ask.
- **The user's own questions stay the user's.** The reply goes back to him, with no extra turn and no other
  correction, when it names a destructive or out-of-scope action anywhere (delete, remove, drop, truncate, reset,
  revert, uninstall, push, merge, release, send, transfer, deploy, publish, pay, token, API key, credentials, and
  their Arabic roots) and asks something or says "please confirm", or when the continue question names more than
  "the rest" (`asksToContinue`, `waitsForTheUser`). A corrected reply that asks this is returned as it is too.
- **One Arabic exemption (2026-12-30):** the word for "send" does not count when it is the "send button" the reply says it
  fixed or changed (`أصلحت` or `عدلت زر الإرسال`). A reply that plans to press that button still goes back to the user.
  The list is `RUNTIME_V2_RISKY_ACTION_PATTERNS`; the English words have no such exemption.
- The model instruction and both corrections say that being pushed on confirms nothing destructive or out of scope.

The read gate covers the continued turn. Later turns of the run are approved by the client's permission mode, as in
any run.

Limit: the check is a phrase list. A model can still stop with a reply no list matches, in particular in a language
other than English or Arabic.

## Is a run still going on this thread? (F095)

`GET /chat-threads/:id/active-run` returns `{ active, runId?, startedAt? }` and
nothing else. A run is bound to the USER message that started it
(`metadata.runtimeV2.{runId, generation}`), so the newest user message names
the only run that can still be live; the store's `READ_BINDING` and a
`READ_EVENTS` from past the journal's end give its terminal flag without
returning events or refreshing any TTL. Missing thread and another owner's
thread are the same 404. An expired run (`RUNTIME_RUN_NOT_FOUND`) is
`active: false`; `RUNTIME_STATE_UNAVAILABLE` stays a 503, because a client that
read an outage as "not running" would post on top of a live run. The coding
agent's resume command calls this and falls back to its old transcript guess
only on a 404 from a backend that predates the route.

## Attachments on an agent run

A coding-agent run posts to `/chat-messages/runtime/runs`, whose schema is
`.strict()`. It had no `fileIds`, so there was no way to send an attachment
with an agentic request — and the extension worked around that by routing any
request carrying a file down the legacy chat path instead. The workaround was
silent and expensive: attaching a file cost the user the agent's tools.

`fileIds` is now part of the run start and is stored on the created user
message as `metadata.fileIds`. Nothing downstream changed, because that is
already where `ContextAssemblyManager` looks for attachments — the same field
ordinary chat has always written.

**If you add another way to start a run**, write the attachments to the same
place. A second lookup path is how the coding agent and chat drifted apart the
first time.

## Every lane gets the media its own model can read (ADR-120, 2026-09-25)

Canonical home: the "Every lane gets the media its own model can read (ADR-120, 2026-09-25)" section of [`apps/claw-chat-service/CLAUDE.md`](../../apps/claw-chat-service/CLAUDE.md).

## Helper vision: a lane that cannot see gets a description (ADR-120 batch 5, 2026-09-25)

Canonical home: the "Helper vision: a lane that cannot see gets a description (ADR-120 batch 5, 2026-09-25)" section of [`apps/claw-chat-service/CLAUDE.md`](../../apps/claw-chat-service/CLAUDE.md).

## Media plan gates (ADR-122, 2026-09-25)

- **Image turn on a free plan**: `callImageService` asks
  `hasPlanFeatureFor(userId, 'allowImageGeneration')` before the vision prompt
  hop and before image-service. "No" → a finished reply with
  `planFeatureRefusal`, stored as `metadata.type = 'plan_feature_disabled'`,
  `planFeature: 'allowImageGeneration'`; the frontend renders a translated
  upgrade notice. image-service's own 403 maps to the same reply. Outage → 503.
- **Helper vision on a free plan**: `VisionHelperManager` skips the helper,
  keeps OCR + the honest note, reason `file_delivery.reason.helper_vision_plan`;
  no candidate lookup, no hold, no call. Asked only when an image is blind, so
  ordinary chat never pays for or fails on the check.

## Video a lane cannot watch: frames + transcript (multimodal batch 8, 2026-09-25)

A lane that cannot take the video bytes natively no longer gets "cannot watch
this video". Once file-service has written the timestamped document, the lane
receives `FileDeliveryMode.VIDEO_FRAMES_AND_TRANSCRIPT`: a framed block

```
VIDEO: clip.mp4 (duration 01:23, 1280x720, audio: yes)
TRANSCRIPT (timestamped):
[00:00–00:04] …
FRAMES: sampled at 00:05, 00:20 — attached as images …   (or: FRAME AT mm:ss + derived observations)
Cite moments by their timestamps …
```

plus the sampled frames — `image_url` parts labelled with their time for a
lane that can see, the VISION_HELPER role's timestamped descriptions for one
that cannot, or the honest "frames could not be viewed; only its transcript was
used" note. Still-processing and failed videos say so (plan limits named).
A silent video (file-service `NO_SPEECH`) carries "No speech detected in the
audio track." as its transcript line, so the model is told there are no words
rather than that none could be read.

- Pieces: `resolveAttachmentDelivery` (strategy, pure) → `VideoDeliveryManager`
  (frames, after `VisionHelperManager`) → `ContextAssemblyManager`
  (`renderVideoText`, `buildVideoFrameParts`). Frame timestamps:
  `selectVideoFrameTimestamps` (question-biased, deterministic). Frames:
  `VideoFramesClient` (one fetch per user/turn/video). Descriptions:
  `VisionHelperManager.describeVideoFrames` (plan-gated, metered, VIDEO_FRAME).
- Budget: everything textual shares the file share; native frames capped by
  `nativeFrameCap`; framing reserved.
- Provenance: `fileDelivery[].frameDelivery` + `frameTimestampsMs` (+ helper);
  `helperExecutions[]` kind `VIDEO_FRAME` with `timestampMs`; `videoDelivery`
  log line (no transcript, no frames).
- `resolveVideoAttachmentCandidates` no longer throws
  (`VIDEO_ATTACHMENT_PROVIDER_UNSUPPORTED` / `…_LOCAL_MODEL_UNAVAILABLE` are
  never raised now) and no longer forces AUTO onto Gemini — routing-service
  ranks by modality fit instead.
- `message.created` carries `attachmentMimeTypes` / `requiredModalities` /
  `transformableModalities`; AUTO research's planner sees a short attachment
  digest. Details: `apps/claw-chat-service/CLAUDE.md`, rule 42 item 16, rule 51
  item 13, ADR-120 addendum.

## "Read aloud" — progressive text-to-speech of a reply (batch 9; async since 2026-09-25)

Since 2026-12-24 the default voices are the AUDIO_AUTO speech list (Grok, ElevenLabs v4 Turbo through OpenRouter, then Gemini 3.8),
read from image-service; an admin's own TTS_VOICE rows still decide (the production rows were emptied on 2026-12-24, so Grok speaks first), and OpenAI speech is skipped from 2027-01-06. Details in the
canonical section below.

Canonical home: the "Read aloud" section of [`apps/claw-chat-service/CLAUDE.md`](../../apps/claw-chat-service/CLAUDE.md) (it also covers the voice picker and the metrics).

Stop: no new part is started; a part already with the voice provider finishes, is stored and is charged on its measured
units. A part with no audio costs nothing (rule 37 item 20).

## Reasoning never reaches the answer (rule 56, 2026-09-25)

Canonical home (the incident, `splitBufferedReasoning`, `parseOllamaChatResponse`, the
"reasoned but produced no answer" error): the "Reasoning never reaches the answer" section of
[`apps/claw-chat-service/CLAUDE.md`](../../apps/claw-chat-service/CLAUDE.md). One detail kept here:

- **True streams (added the same day).** OpenRouter and OpenAI-compatible
  presets stream token by token, so the text before a bare `</think>` used to
  be emitted before the tag arrived. `StreamingReasoningSplitter` — the one
  split every path uses — holds the start of the answer (≤512 chars) until a
  closing tag, an opening tag, a `reasoning` / `reasoning_content` field delta,
  or the end of the stream decides. A normal answer waits at most for that
  prefix; one after a reasoning field is not held. Reasoning longer than the
  hold is removed from the STORED answer at the end of the stream
  (`resplitLeakedReasoning`, logged as a warning). Rule 56 §5–7.

## Internal generate: bounded by silence, not by the clock (ADR-175, 2026-10-13)

**Symptom it fixes:** a Threads model call was killed at 180 s (thread side) or
300 s (here, a total wall-clock cap) while the model was still answering or
thinking; cancelling a job waited out the call in flight; a reasoning model
returned an empty answer after spending its whole output budget thinking.

**Highlight Studio picks and images (2026-11-29).** `surface: HIGHLIGHT_MODELS` requires `requestId` and passes the
send gate plus `assertCanUseHighlightPick` before any hold: compare access, a published price of the model's own
(`HIGHLIGHT_MODEL_NOT_PRICED`; the provider's stand-in rate is refused), not a media generator
(`HIGHLIGHT_MODEL_NOT_ALLOWED`) and, with images, a model not known to be blind (422 `HIGHLIGHT_MODEL_NOT_VISION`).
Only this surface may send `images: [{ base64 }]`: JPEG, at most 16, 300 KB each, 4 MiB together (12 and 3 MB until 2026-12-13: a seeing judge call sends a sweep sheet and a close look for each of 8 candidates). Each image is held as
2,000 prompt tokens (also added when the provider reports no usage). OpenAI-compatible providers get `image_url` data
parts, Ollama the native `images` field. `POST /internal/chat/generate` alone takes a body up to 6 MiB, and only from a
caller whose service token the body parser itself verified; every other path and caller keeps 1 MiB.

**Caller-settled picks (2026-12-01, [ADR-250](../13-adr/adr-250-unusable-model-replies-are-the-platforms-cost.md)).**
With `settlement: "CALLER"` (surface `HIGHLIGHT_MODELS` only, not with `platformPaid`) `generate` takes the credit
hold and charges nothing and counts no token quota; the reply adds `settlement: {reservationId, usage, toolCalls}` and,
`unreportedOutputTokens` for billed tokens nobody is charged for. The caller then sends
`POST /api/v1/internal/chat/generate/settle` (service token, not routed by nginx) with `{userId, requestId, surface,
provider, model, verdict: "CHARGE"|"RELEASE", settlement}`. Reply `{settled, costMicroUsd?}` (cost for a
pay-as-you-go user only). `CHARGE` finalizes the hold and counts the tokens once; `settled: false` means it was
already settled or auth had taken it back; 503 `SETTLEMENT_UNCONFIRMED` means ask again. Both can be repeated. A hold
nobody settles is released by auth's sweep after 15 minutes.

**Gemini thinking (same date).** For `HIGHLIGHT_MODELS` calls to `GEMINI` without `thinking: true`, chat sends
`reasoning_effort`: `none` (2.5 Flash), `minimal` (3, 3.5, 3.6 Flash), `low` (3.7, 3.8, newer 3.x and the Pro
models), nothing for lite models. Measured on the live models; without it `gemini-3-flash-preview` used 3,932 tokens
of a 4,096 cap thinking. The table is `geminiThinkingSetting` in `@claw/shared-utilities`, shared with live-service.
These hidden tokens are charged with the output (see
[Thinking is charged once](#thinking-is-charged-once-on-every-provider-2026-12-31-adr-357)).
A Pro model cannot be turned off, so its answer budget grows by 2,048 before the hold is taken
(`gemini-3.1-pro-preview` at `low` was cut off on the 1,536 clip-text call): the hold, `max_tokens` and the charge all
include that room. A caller that pays the provider itself adds `outputTokens` and `unreportedOutputTokens`, which
together are every billed token.

**Endpoints.** `POST /api/v1/internal/chat/generate` answers one JSON body (workspace-service, live-service).
`POST /api/v1/internal/chat/generate-stream` takes the same body and answers
`application/x-ndjson`: any number of `{"type":"activity"}` lines, written only when
provider bytes arrived (at most one a second), then exactly one terminal line,
`{"type":"result","data":{...}}` (the `/generate` JSON plus `costMicroUsd` for a
pay-as-you-go user) or `{"type":"error","status","code","message"}`. Service-token
and validation refusals are plain HTTP statuses; everything after the headers is a
coded line.

| Limit                                           | Value | Where                               |
| ----------------------------------------------- | ----- | ----------------------------------- |
| Silence (no provider byte, first byte included) | 300 s | `INTERNAL_GENERATE_IDLE_TIMEOUT_MS` |
| One call, never reset                           | 600 s | `INTERNAL_GENERATE_MAX_TOTAL_MS`    |
| Provider that cannot stream, one buffered call  | 600 s | `INTERNAL_GENERATE_BUFFERED_MAX_MS` |

They are constants, not environment variables. `httpStream` takes `timeoutMs`
(idle) and an optional `maxTotalMs` (ceiling) and aborts with a typed reason.

**Money.** `generateOnce` and `generateOnceStream` share `prepareInternalGenerate`
(connector, then `reserveCredit`) and `settleInternalGenerate` (`finalizeCredit`), and
release the hold on any failure: `TIMEOUT` for idle and ceiling, `CANCELLED` when the
caller disconnected (the provider fetch is aborted with it), `PROVIDER_ERROR`
otherwise. A caller that cancels after streamed text settles on the streamed-character
estimate (ADR-175 addendum); every other failure releases, and the streamed character
count is logged.

**Token quota (2026-11-29).** auth's credit settlement does not move the token-quota windows, so a settled internal
call records its tokens through the same `recordChokepointUsage` chat uses. Before this, Live Enhance and Highlight
picks checked a quota they never used up.

| Surface                                 | Quota checked here | Tokens counted | Why                                                       |
| --------------------------------------- | ------------------ | -------------- | --------------------------------------------------------- |
| `LIVE_ENHANCE`, `HIGHLIGHT_MODELS`      | yes                | yes            | The user's own per-token pick                             |
| `THREADS`                               | no                 | no             | Limited by the Threads allowance and the job's spend cap  |
| `WORKSPACE_ACTION`                      | yes (quota only)   | yes            | Owner decision 2026-11-30: counts toward token limits     |
| `HIGHLIGHT_STUDIO`, `LIVE_INTELLIGENCE` | not applicable     | no             | Fixed price: auth refuses a token hold, so they never run |

`INTERNAL_GENERATE_PLAN_GATED_SURFACES` and `INTERNAL_GENERATE_QUOTA_ONLY_SURFACES` drive both columns. A finalize reply of `settled: false` means a
second call with the same `requestId` shared the first one's hold: not counted again. A call with no finalize reply
(unmetered, or the settle failed) is counted. A failed or released call is not. A cancel after text counts the same
estimate the credit settles on. The record is not awaited and a failed one is only logged, as in chat. Internal
generate still does not cap output to the quota left. Spec: `__tests__/internal-generate-quota.spec.ts`.

**Codes.** `MODEL_IDLE_TIMEOUT`, `MODEL_HARD_CEILING` (504), `MODEL_REASONED_NO_ANSWER`
(502; thinking with no answer, both endpoints), existing codes unchanged.
`think` is sent to the Ollama connector as `false` unless the request says
`thinking: true`.

Tests: `__tests__/internal-generate-stream.spec.ts`,
`__tests__/internal-generate-idle-timeout.spec.ts`,
`common/utilities/__tests__/http-stream-timers.spec.ts`. Caller side:
[service-guide-thread-generation.md](service-guide-thread-generation.md).

## Provider-key credit and provider error text (ADR-124, 2026-09-25)

**Symptom it fixes:** a turn on OpenRouter ended with the raw provider JSON as
the reply — "requested up to 31776 tokens, but can only afford 9063 ... visit
https://openrouter.ai/.../keys/<hash>".

**Error hygiene.** `toProviderHttpFailure` is the single translation from a
provider's non-2xx to a thrown error for every hop (stream, buffered, tool
loop, `generateOnce`, local runtimes). Credit refusals become
`PROVIDER_CREDIT_EXHAUSTED` (HTTP 503, `messageKey`
`chat.errors.providerCreditExhausted`, translated in 13 locales, rendered from
the stored reply's metadata after a reload). A provider sentence is shown only
when it carries no URL; logs get `redactProviderText`. The chain failure, the
fallback-attempt SSE event and the stored reply each re-check for URLs.

**Output budget.** A hosted provider's default output cap is 16,384
(`computeDefaultMaxTokensForProvider`), whatever the prompt's length; only a
local runtime derives it from its resident context (changed 2026-12-10: long
chats were capped at 512 and thinking models returned nothing). Explicit thread
caps, tool-loop / Runtime V2 caps and file generation are unchanged. The final
`max_tokens` is the minimum of: thread / fast-path cap, `applyQuotaCeiling`, the
hosted default, the key-credit cap below, and the PAYG hold.

**A window that ran out after admission.** Sends made at the same moment can all
pass the entry gate. When `applyQuotaCeiling` then finds no useful room left, the
turn is refused with the window's quota code (`QUOTA_DAILY_EXCEEDED`, 429) before
any provider is called. It never sends `max_tokens: 0` (fixed 2026-12-11).

**Key-credit pre-flight.** For presets with `creditHeadroom` (OpenRouter),
`applyProviderCreditCap` asks connector-service for the key's remaining credit
(60 s cache there) and routing-service for the model's rate, and caps
`max_tokens` to `floor((remaining − input cost) / output price × 0.9)` before
the PAYG hold. Below 256 tokens the call is refused with no hold; AUTO moves to
the next candidate. Anything unknown ⇒ no cap.

**Reactive retry.** A credit refusal that states N is retried exactly once at
min(cap, 90% of N), as a separate PAYG hold (`<requestId>:provider-retry`).

## OpenAI request shape for gpt-5 and later (2026-12-10)

| Field              | gpt-5 and later, o1/o3/o4 | Older OpenAI models and other providers |
| ------------------ | ------------------------- | --------------------------------------- |
| Output cap         | `max_completion_tokens`   | `max_tokens`                            |
| Custom temperature | not sent                  | sent                                    |

Effort goes to OpenRouter as `reasoning: { effort }`; every other OpenAI-compatible provider gets `reasoning_effort`.

**xAI reasoning tokens.** When a Grok reply's `total_tokens` equals prompt + completion + reasoning, the reasoning was
reported beside the completion count; it is added to the output before settlement by the one rule of
[Thinking is charged once](#thinking-is-charged-once-on-every-provider-2026-12-31-adr-357).

## Tool turns on gpt-5.6 and later use the Responses API (2026-12-10)

gpt-5.6 and later refuse function tools on Chat Completions while reasoning ("Function tools with reasoning_effort are
not supported for gpt-5.6-luna in /v1/chat/completions. To use function tools, use /v1/responses or set
reasoning_effort to 'none'."), and some of them do not accept `"none"`. Until this change such a turn was refused and
another model answered.

The translation sits at the OpenAI boundary only; everything else still speaks Chat Completions.

| Turn                                                                    | Endpoint            |
| ----------------------------------------------------------------------- | ------------------- |
| Provider `OPENAI`, gpt-5.6 or later, tools offered (also `none`)        | `/responses`        |
| The same models, tool calls or results in the history, no tools offered | `/responses`        |
| Everything else: no tools, older models, every other provider           | `/chat/completions` |

| File (`modules/chat-messages/utilities/`)   | Does                                                          |
| ------------------------------------------- | ------------------------------------------------------------- |
| `openai-responses-route.utility.ts`         | `needsOpenAiResponsesApi`: the rule above                     |
| `openai-responses-request.utility.ts`       | Chat body to Responses body (`store: false`, `strict: false`) |
| `openai-responses-response.utility.ts`      | Buffered reply to Chat Completions shape                      |
| `openai-responses-stream.utility.ts`        | SSE events to Chat Completions chunks; throws on error events |
| `openai-responses-stream-target.utility.ts` | Streaming URL and body; drops tool calls that were cut off    |
| `openai-responses-reasoning.utility.ts`     | Puts reasoning items on the tool call they led to             |

- **Wired in** `callCloudProvider` (every buffered surface, tool-loop rounds included) and `resolveStreamCloudRequest`.
- **Reasoning items** are sent back with the tool results, in their original order. With `store: false` OpenAI returns
  their `encrypted_content` by default. They travel in `extra_content.openai`, which no other provider is sent.
  Runtime V2 replays results as text, not as tool calls, so it carries none.
- **More than 128 tools** is refused by OpenAI, so such a catalog takes the prompt-JSON lane.
- **A stream with no terminal event** is a provider failure: the credit hold is released and fallback runs.
- **Cache writes** (`input_tokens_details.cache_write_tokens`, 1.25x input) are read as `cacheCreationPromptTokens`.
  The shared extractor reads `prompt_tokens_details.cache_write_tokens` for every OpenAI-compatible reply.
- **Not yet verified against the live API.** The tests use fake replies.

## Every provider's refusals recover at the chokepoint (ADR-125, 2026-09-25)

Production showed Groq / Ollama Cloud "max_tokens exceeds the model maximum",
OpenRouter `:free` "temporarily rate-limited upstream", and OpenAI / Anthropic /
Gemini "out of credit" — some as raw JSON from compare / consensus lanes.

- **Output limits.** The refusal's stated ceiling is parsed per provider
  wording, the call is retried once at it (own PAYG hold), and the ceiling is
  written to connector-service (`learned_max_output_tokens`, only lowered).
  Every later call is pre-clamped from the models-snapshot `maxOutputTokens`
  (catalog or learned, whichever is smaller), before the PAYG hold.
- **Rate limits.** One retry after 1.5 s; then the translated
  `chat.errors.providerRateLimited` sentence and AUTO moves on.
- **Account out of credit.** Translated `PROVIDER_CREDIT_EXHAUSTED`; the
  provider is skipped for 10 minutes on EVERY replica (half-open: one probe
  fleet-wide). State lives in Redis (`claw:chat:provider-breaker:*`); when
  Redis is down or slower than 250 ms, each replica falls back to its own
  in-memory copy (ADR-125 addendum).
- **Admin view.** `GET /api/v1/chat-messages/admin/provider-breakers` →
  `{ source: REDIS|MEMORY, providers: [{ provider, reason, skippedUntil,
trippedAt, probing }] }`; `DELETE …/provider-breakers/:provider` → 200
  `{ provider, cleared }`. ADMIN only (global `RolesGuard`). The `/connectors`
  page shows the list to admins, joined to their connectors by provider, with
  a Clear button.
- **Lanes.** Compare and consensus store only our sentence for a failed lane.

## Read-aloud voice and media metrics (2026-09-26)

- Read aloud uses the user's saved voice (auth `User.ttsVoice`) for the provider
  it belongs to and that provider's default otherwise; the voice is part of the
  replay key. Details: `apps/claw-chat-service/CLAUDE.md` § Voice picker.
- `GET /api/v1/metrics` (internal): attachment delivery modes, vision-helper
  outcomes, read-aloud segments / first audio / job status. List:
  `docs/08-runtime-devops/metrics-and-dashboards.md`.

## Attached-image edits (2026-09-26)

Edit intent comes from routing's model `turnIntent` (`IMAGE_EDIT`, [ADR-218](../13-adr/adr-218-turn-intent-is-decided-by-a-model-in-any-language.md));
the shared `classifyImageIntent` (rule 51 item 18) decides only when routing sent no MODEL intent. The
reference prompt keeps the user's instruction first and verbatim and sends
`originalPrompt` to image-service (pack §79). Details in
[`apps/claw-chat-service/CLAUDE.md`](../../apps/claw-chat-service/CLAUDE.md).

## Image card assistant-message link (2026-09-29)

After `storeAssistantResponse` stores an image turn's assistant message,
`ImageGenerationLinkClient` posts `{ userId, assistantMessageId }` to
image-service `POST /api/v1/internal/images/:generationId/assistant-message`
(fire-and-forget, 5 s timeout, never throws). The thread owner is the owner
image-service checks against. A failed link leaves the column null; the card
reads `metadata.generationId` and does not depend on it.

## Local read-aloud voice (ADR-128)

`SpeechProvider.LOCAL` is a read-aloud candidate served by the `speech`
container (Kokoro, model `speaches-ai/Kokoro-82M-v1.0-ONNX`, fixed voice
`af_heart`). `SpeechSynthesisManager.candidates()` appends it after the admin
`TTS_VOICE` rows (and the AUDIO_AUTO speech list behind them) when `SpeechConnectorClient.isConfigured(LOCAL)` (a 2 s
`/health` probe) is true. `LOCAL_SPEECH_BASE_URL` is blank by default, so a deployment without the container never probes (2026-12-24: the old
`http://speech:8000` default logged `refusing the internal host name speech` on production about once a minute). It goes through `SpeechProviderClient.openAi` with the
container base URL and is unmetered (`PAYG_EXEMPT_PROVIDERS`).

## Inpainting mask forwarding (2026-09-29)

The composer uploads a mask PNG as a file (`purpose: IMAGE_MASK`, so it is not listed in the file library) and sends its id as `maskFileId`. chat-service stores it on the user message metadata and forwards it to image-service with the reference image. image-service 422 codes `IMAGE_MASK_INVALID`, `IMAGE_MASK_NOT_SUPPORTED` and `IMAGE_TOO_MANY_REFERENCES` (with `max`) and the 503 `IMAGE_GENERATION_DISABLED` (pictures switched off) become a stored assistant refusal message (`metadata.type = image_mask_refusal`) that the frontend renders as a localized notice. Only OpenAI honours masks; Gemini and Stable Diffusion refuse with `IMAGE_MASK_NOT_SUPPORTED`.

## Runtime V2 native tool calling (ADR-129, 2026-09-30)

Runs with web research or with no tools at all: [Runtime V2 cases](service-guide-chat-runtime-v2-cases.md).

- Every agent turn now passes its admitted tools as `executionOptions.toolCatalog`
  (`runtimeV2TurnExecutionOptions`). The provider layer offers them natively or
  drops them: lane off, provider without native tools, or over
  `CHAT_TOOL_CATALOG_MAX_BYTES`. That last case falls back to the prompt-JSON
  lane now instead of throwing.
- `callWithRepair` prefers `response.toolCalls` over the text
  (`runtimeV2OutputFromNativeCalls`), under the same schema and admitted-tool
  checks. `MODEL_TOOL_UNKNOWN` / `MODEL_TOOL_ARGUMENT_INVALID` from the provider
  layer get the repair turn (`settleNativeTurn`). Native tool arguments cut off
  before the closing brace count as truncated and get the three shrinking
  repairs; other invalid JSON gets one. Changed 2026-12-30: a reply that opens as a tool request and does not parse gets the repair turn even when its braces balance (a wrong bracket); before, the raw JSON ended the run as the answer. A reply that only mentions the protocol discriminator, in prose, in backticks or in a closed code fence, stays a final answer; it counts as cut off only when an object opening on that discriminator never closes.
- A model sometimes sends `arguments` as a JSON string, or as an empty object with the fields beside `operation`. A string is now parsed and the loose fields are used when `arguments` is empty. An array, a number, a boolean or broken JSON raises `MODEL_TOOL_ARGUMENT_INVALID`, so the model is asked again instead of a large file write reaching the user's machine as an empty call.
- `normalizeToolCalls` resolves both `workspace.files` and `workspace_files`,
  reads flattened input and an `operation` inside `arguments`, and defaults a
  single-target tool's `targetId`. Its errors list the valid choices.
- To check it live: `docker logs claw-chat-service-1 | grep -E 'attached [0-9]+ native tools|native tool call'`.
- **Gateway vendors are decided per model (2026-12-24).** `PROVIDER_TOOL_DIALECT_BY_PROVIDER` names only the vendors with one known
  answer. OpenRouter, Groq and every preset vendor serve many models, so `RuntimeV2ToolLaneService` asks the catalog
  (`supportsTools` in connector-service's models snapshot) and sets `nativeToolsProven`. No row, no flag or no snapshot means the text
  format, as before. Do not add a gateway to the table: its models without tool support would be sent tools they refuse.
- **A refused tool list costs one more call, never the run.** When the vendor says the model takes no function tools
  (`ProviderFunctionToolsRejectedException`, `function-tools-rejection.constants.ts`), `paidCall` asks once more with
  `nativeToolsOff`, the full tool list in the prompt and a new hold. The process then remembers that model until it restarts. A second
  refusal ends the turn. A refusal of the vendor's OWN search or code tool is a different failure with its own retry (`vendorToolsOff`).
- **Vendor tool markup in an answer is a correction, never a call.** DeepSeek's `<｜DSML｜…` and minimax's `]<]minimax[>[`
  (`RUNTIME_V2_VENDOR_TOOL_MARKUP_PATTERN`) get the repair turn. Markup inside a code block or inline code is a quote and stays an
  answer. Nothing written that way is executed: a file the model repeats could carry the same text.
- **What it fixed.** Agent runs on OpenRouter failed because the vendor was missing from the table: the tools went out as text and cheap
  models answered in their own markup. The running production servers had logged `has no known native tool surface` 280 times.

### Narration beside a tool call (2026-12-29)

- The short prose a model sends together with a tool request is published before `tool.requested` as `model.turn.started`
  plus `model.summary` (`RuntimeV2Store.appendNarration`, `runtimeV2Narration`). It is one line of at most 500 characters,
  cut where tool syntax starts. A bare request publishes nothing.
- It is never a `model.delta`: clients add delta text to the answer. No new event type or payload key, so released
  extension versions accept it and show it as a "Summary" activity line.
- It is journal only: not stored as a message and not replayed to the model.
- The native tool prompt asks for that one sentence. The text-format prompt still asks for JSON only; prose written there
  before the JSON is published the same way.

## Live preview of a coding agent's answer (ADR-337, 2026-12-30)

Off by default: `chat.agentPreviewEnabled`. Do not switch it on before the open findings of its security review are
closed ([ADR-337](../13-adr/adr-337-a-coding-answer-is-previewed-while-it-is-written.md)).

- `RuntimeV2LoopManager.paidCallWith` puts `answerPreview` on the context of one call. Holds, settlement of a
  finished call, quota, refunds, retries and the stored answer do not read it. The one billing use is Stop:
  `settleStoppedAgentCall` charges the words already shown (owner, 2026-12-30).
- Only the run's owner reads it: the stream checks thread ownership and the journal binding checks the run's owner.
- A stream that breaks withdraws its preview, so a retry never writes after it.
- `ProviderTransportManager` then calls `streamedProviderRequest`, which returns the body `httpRequest` would have
  returned, so the same parser runs. The assemblers are `streamed-reply-openai` (Chat Completions and Responses) and
  `streamed-reply-anthropic`. A stream cut before the provider's end marker fails the call.
- Only providers in `ANSWER_PREVIEW_PROVIDERS` stream. Adding one needs a live comparison of its streamed and
  buffered usage first: a difference there changes the bill.
- `RuntimeV2PreviewManager` writes `model.preview` `{turnId, text, hidden?}`; a new `turnId` replaces the preview.
  `AnswerPreviewGate` stops at a tool or reasoning marker. The Redis script `runtime-v2:preview` counts the run's
  events so they stay a small part of the 1000-event journal.
- A continuation of a cut answer previews only the new part; the final `model.delta` carries the whole text.

## One meter for the web app and the coding agent (2026-11-30)

A coding-agent (Runtime V2) run spends the same allowance as a web chat and is refused by the same limits.

**The call gate.** Every Runtime V2 model call (first turn, continuation, repair, correction and retry) is admitted at
the `callProvider` chokepoint, before the credit hold, by `AccessControlService.admitAgentCall`. It is the lab
admission seam (`takeLabRoom`): all three windows, the whole prompt counted first (`estimatePromptTokens`, tool-result
tail included), the output ceiling clamped to what is left, and the user's calls still in flight on this replica
counted with the labs'. It fails closed, as the web send's entry gate does. The call's quota record is awaited before
the turn ends, so the next turn finds the counters moved on any replica.

**The start.** `RuntimeV2RunService.start` reads the plan (an expired trial keeps `PLAN_TRIAL_EXPIRED`), asks auth for
the admission (read-only, see the auth guide), and stores the first message through
`createUserMessageWithinDailyLimit`, the web's own daily message limit insert. Only a new start inserts.

**AUTO.** An AUTO start publishes the plan on `message.created` exactly as a web send does (`allowedModels`,
`modelAccessMode`, `allowedCostClasses`, `freeModelPriceCap`) and sends `x-claw-runtime-plan-routing: 1` to auth.
Routing returns a decision it cannot satisfy unchanged, so the loop checks the routed model against the plan
(`assertRoutedAgentModel`) before the first call.

**Credit request ids.** `<runId>:turn:<generation>:<16 hex>` (`:repair:` for a repair turn): new for every paid call.

**One usage row per metered call.** The credit hold settles first; the quota record then names it
(`settledReservationIds`) and auth writes no second row. Nothing is named when the call is unmetered, the credit
finalize failed, or another call settled the shared hold. The Ollama Cloud tool loop names its turn holds only when
every metered turn settled.

### How a refusal reaches an agent client

At the start, as the HTTP answer of `POST /chat-messages/runtime/runs`; no run is returned:

| Status | Code                                                                      | When                                                                              |
| ------ | ------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| 429    | `QUOTA_DAILY_EXCEEDED`, `QUOTA_WEEKLY_EXCEEDED`, `QUOTA_MONTHLY_EXCEEDED` | A window is used up                                                               |
| 429    | `PROVIDER_COST_BUDGET_EXCEEDED`                                           | The plan's monthly usage limit on real provider cost is reached                   |
| 429    | `PLAN_DAILY_MESSAGE_LIMIT_EXCEEDED`                                       | The daily message limit. Only a start can raise it: a run stores one user message |
| 403    | `PLAN_TRIAL_EXPIRED`                                                      | The trial is over                                                                 |
| 403    | `RUNTIME_ADMISSION_DENIED`                                                | Permission or model not allowed                                                   |
| 429    | `RUNTIME_QUOTA_EXCEEDED`                                                  | Only from an auth-service older than this change                                  |

Once the run exists, as its terminal event, with `payload.reason = { code, message }`:

| Event        | Codes                                                                                                                                                                                                                                  |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `run.paused` | Any credit refusal (HTTP 402 family), for example `PAYG_CREDIT_EXHAUSTED`, `PAYG_FREE_ALLOWANCE_EXHAUSTED`. Read the code: not every 402 is solved by adding credit                                                                    |
| `run.failed` | `QUOTA_DAILY_EXCEEDED`, `QUOTA_WEEKLY_EXCEEDED`, `QUOTA_MONTHLY_EXCEEDED`, `PROVIDER_COST_BUDGET_EXCEEDED`, `PLAN_TRIAL_EXPIRED`, `MODEL_NOT_ALLOWED_FOR_PLAN`, `MODEL_NOT_EXPOSED`, `ENTITLEMENTS_UNAVAILABLE`, and every other fault |

**Plan usage limit (2026-12-24, REQ-QUOTA-001).** A plan is limited by tokens and by real provider cost, whichever comes
first. Before: only token windows refused. After: when auth-service sends `quota.providerCostReached: true`, every place
that uses `resolveQuotaHeadroom` refuses before a provider is called with 429 `PROVIDER_COST_BUDGET_EXCEEDED`; an absent
field means not reached; admin and unlimited accounts bypass. It is checked before the token windows because its wait is a
month. It stops every model, local ones included. A user who still holds bought credit goes on with it while credit
billing is on (REQ-QUOTA-002); the monthly grant does not count. The refusal and the UI never show a cost, amount or
ceiling.

**Both events end the run.** There is no resume route, and the journal answers `RUN_TERMINAL` to any later command. A
client must close the stream on either. When the refused call is a continuation, the `POST .../results` that
triggered it also answers with the refusal's status and code. No correction or retry swallows these refusals
(`isRuntimeV2AccessRefusal`). Zero data retention purges a paused run like any other ended run.

**Deploy order: auth-service first, then chat-service.** Both mixes are safe against overspend.

| Mix                | What happens                                                                                                                                                                                                                                                                                                          |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| New auth, old chat | Starts are refused on any used-up window (old chat reports `RUNTIME_QUOTA_EXCEEDED`). Admission no longer charges its estimate, and old chat has no per-call gate, so one admitted run can pass a window until chat is deployed. AUTO stays refused on restricted plans (no header). Two rows per metered call remain |
| New chat, old auth | Every call is gated. Old admission still adds its estimate to the day counter, so the gate sees less day allowance than is really left: it can clamp or refuse early, never late. Old auth ignores `settledReservationIds` and the header                                                                             |

Known limits: the in-flight count is per replica, and a web send does not count agent calls in flight; the Ollama Cloud
crawl tool loop records only its last turn's tokens on the quota (older than this change); a retried start HTTP request
answers `409 START_REPLAY_CONFLICT` because the message id is new each time, so it stores nothing twice.

Specs: `__tests__/runtime-v2-shared-meter.chokepoint.spec.ts`, `managers/__tests__/runtime-v2-loop.shared-meter.spec.ts`,
`services/__tests__/runtime-v2-start.shared-meter.spec.ts`. Live: `scripts/qa/live-shared-meter.mjs`.

### Plan refusals and plan gates around AUTO (2026-11-30)

- **Routing's refusal.** `message.routed` with `UNAVAILABLE` / `NONE` and
  `routingRefusalCode: MODEL_NOT_ALLOWED_FOR_PLAN` fails the turn with that code and 403. Without the code the failure
  stays `NO_REACHABLE_EXECUTION_MODEL`. The web does not map this code to a translated chat message yet.
- **Labs on AUTO research.** On a plan without research (`hasResearchAccess` false) Consensus, Escalation and the seven
  other labs behind the same gate run with research `NONE`: research-service is not called and no research warning is
  stored. An explicit research mode still answers 403. Compare follows the same rule: `assertCompareAccess` gates
  only a named mode, and `createParallelMessage` passes the mode `gateOrchestrationResearch` returns.
- **Open: a hand-picked local model.** On a cost-class plan the picker and the send refuse a hand-picked
  `local-ollama` model, because routing prices it only under `OLLAMA` (agent runs already ask under that name).
  Mapping the name alone is not enough: a hand-picked send also passes `assertModelExposed`, and on the dev stack on
  2026-11-30 the model registry held no local row, so the send answered `403 MODEL_NOT_EXPOSED` for every account.
  The mapping was therefore not shipped. Whether a local runtime model needs a registry row is not decided.

Specs: `chat-execution-routing-refusal.manager.spec.ts`, `chat-messages.service.spec.ts`,
`services/__tests__/access-control.service.spec.ts`, `services/__tests__/access-control.routed-agent.spec.ts`.

### Stop on an agent run (2026-11-30)

`POST /chat-messages/runtime/runs/:runId/cancel` ends the run **and** aborts its model call in flight. It reuses the
web Stop's cross-replica registry (`StreamCancellationService`), under the key `runtime-v2:<runId>`.

- **Order.** `RuntimeV2CommandService.cancel` checks that the caller owns the thread and the run, writes
  `run.cancelled` to the journal, then broadcasts. A refused cancel (another user's run, or a run that already ended)
  broadcasts nothing. Replaying the same cancel broadcasts again and changes nothing.
- **Every paid call is covered.** `RuntimeV2LoopManager.paidCall` is the loop's only route to a provider (turn,
  continuation, repair, correction, retry). `RuntimeV2RunStopService.guard` registers the key first and reads the
  journal second, so a Stop cannot fall between them: an ended run starts no call.
- **After a Stop** nothing is retried or repaired, no second terminal event is written, no assistant message is
  stored, and a `POST .../results` whose continuation was stopped still answers its acknowledgement.
- **The journal is written before the reply is stored** (`finishFirstTurn`, `finishContinuation`). A Stop that lands
  after the provider answered, while the call settles or the answer is being written, is refused its journal write, so
  the reply is not saved. `endedByStop` then ends the work quietly when the run is already over. It also covers a Stop
  that arrives before routing delivered the run (the claim is refused). Before this fix (M3b QA, 2026-11-30) the
  reply was saved to the cancelled run, a continuation's result POST failed and an early Stop was logged as a
  routing failure.
- A Stop pressed after `run.completed` is refused (`409 RUNTIME_TRANSITION_DENIED`) and changes nothing.

| When the Stop lands                           | Money and quota                                                                       |
| --------------------------------------------- | ------------------------------------------------------------------------------------- |
| Before the hold                               | Nothing is held, called or counted                                                    |
| Hold taken, request not yet sent              | Hold released once as `CANCELLED`; nothing counted                                    |
| Request sent to the provider, answer not back | Hold **finalized** once on the prompt estimate with 0 output; the same tokens counted |
| After the answer arrived                      | Billed on its measured usage; the reply is not saved if the run was not yet complete  |

The third row is the web Stop's rule for a cancelled run (the prompt estimate plus what reached us, never zero).
**With the live preview on** (ADR-337) the output is the estimate of the words the run journal had accepted as
`model.preview`, so the owner pays for what was shown and nothing held back. **Limit:** without a preview every agent
call is buffered and no output is billed; output the provider generated but the preview did not show is never billed.
A web chat on a streaming provider bills the characters it received. The stopped call publishes the usual content-less `message.completed`; it gets no `run.usage` journal
event, because `run.cancelled` closed the journal. Not aborted: a paid vision-helper call made while the turn is being
prepared (no further call follows it). Since 2026-11-30 ollama-service and llamacpp-service cancel their own runtime
call when chat closes its request.

Spec: `__tests__/runtime-v2-stop.chokepoint.spec.ts` (two replicas, a real journal store and a real HTTP provider).

**Live token count (`run.usage`, 2026-12-28).** After every paid model call of a run (turn and repair turn) the
journal gets one `run.usage` event. Payload, numbers only: `turnInputTokens`, `turnOutputTokens`,
`turnCachedInputTokens` (part of the input, when the provider reports it), for every user; `costMicros`, for a
PAYG user only (F108). The counts are per call, so a client sums them. They are deliberately not named
`inputTokens` / `outputTokens`: released coding agents add those to a sub-agent's spend and fail the task once it
passes its token budget. A call with neither a count nor a cost publishes nothing.
Live: `scripts/qa/live-shared-meter-m3.mjs` (a real wallet hold, a Stop race, the headless agent, two replicas).

### What an agent run start can carry (ADR-328, 2026-12-24)

`POST /chat-messages/runtime/runs` takes six optional fields so the old chat engine can be retired. A request without
them is stored, charged and published exactly as before.

| Field                                | What the server does                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `workspaceContext`                   | Refused above `chat.runtimeV2WorkspaceContextMaxBytes` (UTF-8 bytes) with `413 RUNTIME_WORKSPACE_CONTEXT_TOO_LARGE`, before anything is reserved or written. Counted in the start's token estimate. Stored on the first message as `metadata.workspaceContext`, never as its content. Every model turn shows it fenced as untrusted data, cut with a visible note to at most half of the input room, and counted in the history budget. |
| `researchMode`, `researchProviderId` | The send's gate: a named mode needs `allowResearchMode` and the research permission, AUTO on a plan without research becomes NONE. `DEEP_RESEARCH` is `400 RUNTIME_RESEARCH_MODE_UNSUPPORTED`. The choice is stored under the keys the ordinary send uses; the agent loop does not run research yet.                                                                                                                                    |
| `routingMode`                        | `MANUAL_MODEL` with a pinned provider and model, or any other mode with the AUTO sentinel. Both together, or `MANUAL_MODEL` with the sentinel, is `400 RUNTIME_ROUTING_MODE_CONFLICT`.                                                                                                                                                                                                                                                  |
| `clientIntent`                       | Stored as the ordinary send stores it.                                                                                                                                                                                                                                                                                                                                                                                                  |
| `readOnly`                           | Stored as `metadata.readOnly`. The loop refuses every tool request whose definition has a risk class other than `inspect` or `database-read`: the model is told once, a second ask ends the run with `403 RUNTIME_READ_ONLY_REFUSED`. A result for an invocation the run never issued is refused by the store.                                                                                                                          |

The stored read-only promise fails closed: a missing first message, metadata that is not an object, or any flag value other
than `false` is read as read-only, so a damaged record can never let a run write.

Specs: `dto/__tests__/runtime-v2-carriers.dto.spec.ts`, `services/__tests__/runtime-v2-start.carriers.spec.ts`,
`runtime-v2-access.carriers.spec.ts`, `managers/__tests__/runtime-v2-loop.read-only.spec.ts`,
`chat-context-gateway-workspace-context.spec.ts`, `context-assembly-workspace-context.spec.ts`,
`services/__tests__/runtime-v2-command.read-only.spec.ts`.

### Pasted links and large files in an agent run (ADR-345, 2026-12-30)

An optional start field `outsideReading: true` is the client's declaration that it has marked the conversation as
holding text from outside, so every later change asks first. It is stored on the first message.

- **Pasted link:** read only for a read-only run that is not a sub-agent, only from the typed words (`clientIntent`)
  and only when they hold `http://` or `https://`. It goes through the platform link gate of `ChatContextGatewayManager`.
  Never on a local-only turn. A run that can write reads no link on the server; it has `workspace.web` under approvals.
- **Large attachment:** the parts too large for the model are read once, before the first turn, by the one long-input
  reader (ADR-231), for any run that declared the field. The notes are stored as `metadata.runtimeFileNotes` on the first
  message and applied again on every later turn. Each part is one of the run's paid calls (surface `CODING_AGENT`):
  `admitAgentCall` checks the token window before it, the run's Stop aborts it in flight, and it is reported in the
  run's usage and step totals. Notes that could not be stored are not used. The answer-each-part mode is off.
  A failed reading leaves the file cut, as before.
- An answer built with link text, linked media or these notes is stored with `metadata.outsideTextUsed: true`.
- A client that does not send the field gets exactly the previous behaviour.

Specs: `utilities/__tests__/runtime-v2-outside-reading.utility.spec.ts`,
`managers/__tests__/runtime-v2-outside-reading.manager.spec.ts`,
`managers/__tests__/runtime-v2-loop.outside-reading.spec.ts`, `managers/__tests__/chat-context-gateway-media-links.spec.ts`.

### Marking an agent start as published (2026-12-30)

`markPublished` replaces the metadata of the run's first message, so its base is the stored row, read again. Until
2026-12-30 the base was rebuilt from the request body, which dropped what the server adds at create time: the picked
effort (`effortProfile`, from the `X-Claw-Effort` header) and the app language. So no agent run ever used the picked
effort, although `chat.effortEnabled` was on. Proof on a local stack, same question to `openai/gpt-oss-20b`: Low 490 and
High 1,442 output tokens after the fix, 560 and 606 before. Spec: `services/__tests__/runtime-v2-start.carriers.spec.ts`.

### The web sources of an agent run (2026-12-30)

An answer written by the agent engine is stored with `citations`, built by `toStoredCitations` from the evidence its
last context showed the model, and its `【n】` and `[1, 2]` marks become `[n]`, as in normal chat. Before, the answer
cited numbers and no client could say what they meant. Without web results nothing is added. Spec:
`managers/__tests__/runtime-v2-loop.sources.spec.ts`.

### A retried agent start (2026-11-30)

`POST /chat-messages/runtime/runs` with the same `idempotencyKey` and the same body answers the first start again
(`replayed: true`, same `runId` and `messageId`), also after the run has ended. Nothing is stored, counted or published
a second time; an unpublished first attempt is published once. The same key (or `clientRequestId`) with any different
input stays `409 RUNTIME_REPLAY_CONFLICT`. A retry that arrives before the first attempt stored its message answers
`409 RUNTIME_START_INCOMPLETE`; so does a retry of a start that failed and was undone.

From `aa4055f04` (2026-08-02) to this fix every retry answered 409, for two reasons that both had to be fixed:

1. The start fingerprint hashed the proposed `messageId`, which the service draws at random on each attempt. It now
   hashes the client's input only.
2. On `REDIRECT` the store replayed with the stored run id but the NEW message id. The Lua requires every key it is
   given to exist, so fixing only (1) turned the 409 into `404 RUNTIME_RUN_NOT_FOUND`. The replay now names the stored
   message id.

The Redis state-machine fake had no such existence check, so it accepted what real Redis refuses; it does now. The
service specs that mock the store could not see either fault: `services/__tests__/runtime-v2-start.replay.spec.ts`
runs the real run service over the real store. Real Redis: `runtime-v2.redis.e2e.ts`.

## Stop reaches local Ollama and Ollama Cloud (2026-11-30)

Until this fix the web Stop aborted streamed cloud and llama.cpp answers and native Gemini, but no local Ollama or
Ollama Cloud call: neither registered with `StreamCancellationService`. Stop answered `cancelled:false`, the model kept
generating and the whole answer was stored and billed.

| Path                                                      | How Stop reaches it                                                                                               |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Single chat and Compare lanes (buffered answer, replayed) | `replayBufferedAnswer` (also native Gemini) registers the lane or thread key; a lane follows the run's thread key |
| Plugins and other buffered answers                        | `underOllamaTurnStop` holds the thread key for the whole answer, so a Stop between rounds is kept                 |
| Crawled-page tool loop (Ollama Cloud)                     | `userStopSignal`: the turn in flight is aborted; no further turn, tool or wrap-up runs                            |
| Media tools, labs, Compare run, long reading              | the chokepoint (`openBufferedOllamaStop`) follows whoever already holds the thread key                            |
| Judge, critic, escalation, file writer, vision helper     | the chokepoint registers the thread key for that one call                                                         |
| Consensus synthesis (its own post, TD-044)                | the lab turn's signal (`MediaFinalStepManager.turnSignal`)                                                        |

Billing follows the web Stop rule, and each hold ends exactly once:

| When the Stop lands                     | Answer stored         | Billed and counted                                                           |
| --------------------------------------- | --------------------- | ---------------------------------------------------------------------------- |
| Before the request leaves               | no text, `cancelled`  | nothing: the hold is released as `CANCELLED` (ADR-291)                       |
| An earlier round already saw the Stop   | no text, `cancelled`  | no hold, no request                                                          |
| Request sent, answer not back           | no text, `cancelled`  | hold finalized once: prompt estimate, 0 output                               |
| During the replay of a finished answer  | the text shown so far | the words shown plus hidden thinking, never above measured (2026-12-31)      |
| A Compare lane's own deadline (no Stop) | lane error, unchanged | hold released as `TIMEOUT`; a streamed lane that showed text is billed on it |

**Words shown (owner, 2026-12-31).**

- A stopped replay (local Ollama, Ollama Cloud, native Gemini) bills the estimate of the text and thinking shown, plus
  the thinking the provider counted and never gave as text (`stopped-replay.utility.ts`).
- A stopped long-answer continuation keeps its words in the stored answer (`LongOutputManager.completeWith`).
- The judge review runs under one turn Stop (`runJudgeRefereePipeline` -> `underTurnStop`): a Stop during the critic
  calls no judge and no revision.
- The web live text is cleared on `FALLBACK_ATTEMPT`, so the next model's words never follow the failed model's.

A stopped turn never falls back to another model, is not quality re-routed or judged, drops any tool or search the
unfinished reply asked for, writes no file, and keeps the first answer when a revision or escalation was stopped. An
answer stopped before any text shows the existing "no visible final answer" notice, like any stream stopped that early.

**Streamed lanes, plugin lanes and web tools (2026-12-12, ADR-291).** A streamed call stopped before its first byte bills
the prompt estimate (the provider had the request). A deadline with no text shown releases as `TIMEOUT`. A request that
never left is marked `requestNeverSent` and the chokepoint releases it as `CANCELLED`, recording no usage. A Compare lane
with plugins runs its buffered branch under the run's thread key, so Stop and the deadline end the plugin loop. Hosted
and platform `web_search` / `web_fetch` stop before dispatch and after the reply (`throwIfToolStopped`) and pass the signal
to research-service. Not covered: a Stop during a streaming lane's hold reservation (`admitLabCall` refuses it once the
run is stopped), plugin invokes and promised-search calls. Live check on the dev stack with a slow provider: not run.

**Limits.** A buffered answer arrives whole, so output generated before the abort is not billed. Since 2026-11-30
Stop also ends streamed Compare lanes of every provider, buffered calls to every provider, the hosted web search
inside the crawled-page loop and further plugin tools. A stopped call bills as above. Image and file generation run
in their own services and are not ended here. The research gate's small local classification call has its own
deadline.

Spec: `__tests__/web-stop-ollama.chokepoint.spec.ts` (real Stop registry, stream executor and `httpRequest` against a
local server). Live: `QA_SECTIONS=webstop,replay` in `scripts/qa/live-shared-meter-m3.mjs`.

**Tests that run a local runtime must declare it in the environment.** `httpRequest`'s host allowlist is built once
from every `*_URL` variable. A shell with none turns the check off, so a spec that puts its fake runtime only in a
mocked `AppConfig` passes locally and fails on CI, where other `*_URL` variables are set (run 46354893990: the local
Ollama and llama.cpp cases of `runtime-v2-stop` timed out because the request never left). Use
`vi.stubEnv('OLLAMA_SERVICE_URL', origin)` and `resetInternalHostAllowlist()`.

## Provider base URLs are pinned (2026-12-12, ADR-292)

Canonical home: "Provider base URLs are pinned" in [`apps/claw-chat-service/CLAUDE.md`](../../apps/claw-chat-service/CLAUDE.md).
Summary: the HTTP helpers send an administrator-typed connector base (and a provider's own host) through
`pinnedFetch` (`allowPrivate: false`, no redirect, no environment proxy, a new connection per call); a host a
`*_SERVICE_URL` / `*_BASE_URL` variable names (Ollama, llama.cpp, the local speech container, sibling services) keeps the
ordinary client. This reverses the 2026-12-03 "not pinned" decision (ADR-245 amendment, TD-047). A private
OpenAI-compatible server must be named in a chat-service `*_BASE_URL` variable. Specs:
`common/utilities/__tests__/declared-destination-fetch.utility.spec.ts` (denied: private literal, rebinding, mixed
answers, metadata, redirect, every helper; allowed: platform-chosen local runtime, pinned host).

## Runtime V2 settled cost in the journal (F108, rule 37 item 23)

Canonical home: the "Runtime V2 settled cost in the journal (F108, rule 37 item 23)" section of [`apps/claw-chat-service/CLAUDE.md`](../../apps/claw-chat-service/CLAUDE.md).

## Runtime V2 run totals on the final answer (2026-12-23)

Canonical home: the "Runtime V2 run totals on the final answer (2026-12-23)" section of [`apps/claw-chat-service/CLAUDE.md`](../../apps/claw-chat-service/CLAUDE.md).
In short: the final answer of an agent run keeps the last step's `input_tokens` and adds `metadata.runtimeV2.runTotals`
(`steps`, `inputTokens`, `outputTokens`, optional `cachedInputTokens`) summed from a per-run Redis hash written once per paid
call; a one-step run adds nothing. The web chat message details read it (`readAgentRunTotals`) and say which number is the
whole request and which is the last step.

## Video generation (ADR-137)

A picked veo/grok-video model, or an AUTO video request, routes to `VIDEO_GEMINI` /
`VIDEO_GROK` (both built and live), planned by the same gate as images and run by image-service. See
[ADR-137](../13-adr/adr-137-video-generation.md). A tool-calling chat model can also request an image, video or audio itself through `generate_image` / `generate_video` / `generate_audio`, see [ADR-213](../13-adr/adr-213-chat-models-make-media-through-tools.md).

## Prompt library

- Module `src/modules/prompt-library` ([ADR-138](../13-adr/adr-138-prompt-library.md)); table
  `prompt_templates`; routes under `/api/v1/chat-prompt-templates` (nginx `location` in
  `infra/nginx/locations.conf` and `nginx.distributed.conf.template`).
- `GET /` (query `q`, `tag`, `favorite`, `cursor`, `limit` 30/100) returns
  `{ items, nextCursor }`, favourites first, then last used, then last edited.
  `POST /` (201), `GET /:id`, `PATCH /:id`, `DELETE /:id` (204), `POST /:id/use`
  (bumps `usageCount`, sets `lastUsedAt`). Every view carries `variables: string[]`.
- `GET /tags` returns `{ items: [{ tag, count }] }` for the caller (most used first, at most
  100). Declared before `/:id`. Not consumed by the UI yet.
- The 200 cap is atomic: `createWithinLimit` runs count + create in one transaction under
  `pg_advisory_xact_lock(hashtext(userId))`, so parallel creates at 199 admit exactly one.
  Search `q` escapes `%`, `_` and backslash so they match literally.
- Rules: 200 templates per user (409 `PROMPT_LIBRARY_FULL`); title 1-120; body 1-20000;
  tags at most 10, 1-32 chars, trimmed/lowercased/deduplicated; `{{name}}` variables
  (`[a-z][a-z0-9_]{0,31}`, at most 20 distinct) or 400 `PROMPT_TEMPLATE_INVALID`.
- Identity only from `@CurrentUser`; every repository read and write filters by `userId`,
  so a foreign template is a 404. Titles and bodies are never logged.
- UI: the composer dialog is described in [`chat-surface-layout.md`](../05-frontend/chat-surface-layout.md).

- **Runtime V2 result receipt mismatch (2026-10-01):** a tool result (including a
  failed/MCP one) whose receipt `resultHash`/`outputBytes` disagrees with its
  output now returns 422 `RUNTIME_RESULT_RECEIPT_MISMATCH`, not an unhandled HTTP
  500 from a bare `Error`. Other plain `Error`s in `runtime-v2.store.ts` (epoch,
  generation, catalog-hash mismatch) are still 500s.
- **Mistral error envelope (2026-10-01):** `provider-error-response.utility.ts`
  (chat-service, not connector-service) now recognises Mistral's flat
  `{"object":"error","message",...}` body, besides `{"error":{...}}`. Before, a
  Mistral error returned as a 200 body was stored as the assistant reply and the
  fallback chain did not advance. There is no Mistral adapter: Mistral goes
  through the OpenAI-compatible connector preset.

- **Repository reference on a thread (F095, 2026-10-01):** `POST /chat-threads` accepts
  `repositoryRef: { name, remoteUrl?, branch? }`; the thread row returns it unchanged.
  Stored as nullable JSONB `chat_threads.repository_ref` (migration
  `20261001120000_thread_repository_ref`), so every existing thread and every old client
  is unaffected. `name` is a folder or repository name, not a path; `branch` is a git ref
  name (no whitespace, `~ ^ : ? * [ \`); `remoteUrl` is reduced to one identifier,
  `https://host[:port]/path` (ssh, git and scp-like forms map to it; `.git`, trailing
  slashes, credentials, query and fragment are dropped; `file:`, `javascript:`, local
  paths and `..` are 400). It is an identifier for matching a workspace to a thread, not
  a clone URL. A branch copies it. Create-only: `PATCH` leaves it alone. The runner side
  of resume is agent-service `GET agent/runners/:id/resume` (see its service guide).

## A picked model that fails (ADR-151)

See [ADR-151](../13-adr/adr-151-picked-model-smart-fallback.md) and the chat-service CLAUDE.md section:
substitutes come from routing-service (`pickedModelSubstitutes`), at most two are tried after a provider
failure only, the answer is labelled (`metadata.pickedModelFallback`), and an all-failed turn stores
`PICKED_MODEL_FAILED` with three `suggestedModels`. A `costlier` substitute is tried only when routing named no
same-or-cheaper one (2026-12-30).

## Surface parity (2026-10-03)

Every orchestration surface shares chat's pipeline: [rule 59](../../rules/59-chat-surfaces-are-one-pipeline.md),
[ADR-155](../13-adr/adr-155-chat-surfaces-are-one-pipeline.md), [parity map](../../context/chat-surface-parity-map.md).
`resolveOrchestrationThread` replaced ten copies of thread creation; a supplied `threadId` that is not
the caller's is a 403 `FORBIDDEN_THREAD_ACCESS`. `contextPackIds` on a lab/compare/consensus/escalation
request is stored on the thread it creates. Guard: `orchestration-parity.spec.ts`.

## Cloud models in the routing labs (2026-11-29)

The seven single-picker labs (Repair, Verify, Decompose, Best-of-N, Cost-Aware Ensemble, Role Pack, Pipeline) run
connector models; before this they refused every provider but local Ollama. Compare, Consensus and Escalation
already ran them. All ten bill through the one chat chokepoint (`callProvider` / `streamCandidate`): PAYG hold,
settle or release, and the token-quota usage record. No second billing path.

- **Entry gate** (`assertLabEntry`, before any thread or message): the plan's daily message limit, the daily chat
  limit when the run opens a chat, then `AccessControlService.assertCanUseLabModel` for every connector model the
  request names (`utilities/lab-model-target.utility.ts`: picks, lanes, candidates, tiers, `models[]`, custom
  stages, Compare judge and critic).
- **Per target:** chosen-model **and** compare access (a judge or critic: judge access) with the cost class,
  exposure, the token quota, and, in the seven labs that are new to cloud models, a published price of the model's
  own (a stand-in rate is refused: 402 `PAYG_MODEL_UNPRICED`). Compare, Consensus and Escalation ask no price rule
  (`runAsLabRunKeepingStandInPrices`): on 2026-11-30, 12 working production models, Claude Sonnet 5.5 among them,
  had only a stand-in rate, and refusing them there is an owner decision. Ollama Cloud (`OLLAMA`) is not metered here, as in chat, so no price is asked of it.
  Local runtimes are not checked. Image, video and file providers are refused by the seven labs
  (`ADVANCED_MODULE_MODEL_PROVIDER_UNSUPPORTED`); Compare image lanes are billed by image-service as before.
- **Per call** (`admitLabCall`, before the hold; a lab ledger context, or any call inside a lab run): the target
  again (once per run; helper surfaces `VISION_HELPER` and `FILE_GENERATION` are exempt from the plan check), the
  token quota counting the user's lab calls still running **on this replica**, an output cap of what is left, and
  the run's ceilings. A refusal releases a hold already taken (a Compare lane's).
- **Run ceilings:** 500 model calls (`LAB_RUN_MAX_MODEL_CALLS`) and 2,000,000 prompt plus output tokens
  (`LAB_RUN_MAX_TOKENS`), retries, continuations and long-file reading parts included:
  `LAB_RUN_BUDGET_EXHAUSTED`. PAYG holds still stop a run at the user's credit.
- **Calls one run makes** before retries, continuations of cut answers, reading parts, @mention plugin rounds and
  the media final step: Compare up to 11 (5 lanes, 1 judge, 5 critic), Consensus 5, Escalation 5, Repair 1,
  Verify 8, Decompose 7, Best-of-N 5, Cost-Ensemble 4, Role Pack 3, Pipeline 5.
- **Caller holds (2026-11-29):** a hold taken before the call (a Compare lane's, the vision helper's) is used by one
  paid pass or released at once, whatever ends the call first: the provider circuit breaker, the provider-key credit
  pre-flight, a plan notice, a deadline. A later pass that still carries a used hold takes a new one (before this, the
  media loop's answer-without-tools retry ran on a released hold and was free). Spec:
  `__tests__/compare-lane-hold-release.chokepoint.spec.ts`.
- **Lane deadlines (2026-11-29):** a timed-out Consensus candidate, and a timed-out Compare lane on the buffered path
  (plugins, media tools, a provider that cannot stream), now abort the provider request
  (`AssembledContext.callAbortSignal`). The aborted call delivered and measured nothing, so its hold is released
  (`TIMEOUT`) and no tokens are counted; tool rounds that finished before it stay billed. No further model round or
  plugin tool starts, and a running media generation is cancelled without marking the other lanes stopped. A provider
  may still charge ClawAI for what it generated before the abort. Spec:
  `__tests__/lane-timeout-billing.chokepoint.spec.ts`.
- **Stop:** `POST .../stream/:threadId/cancel` makes the run call no further model (`LAB_RUN_STOPPED`) wherever the
  run holds the thread's Stop key. A call already sent is aborted (2026-11-30) and billed as a stopped web call.
  Repair holds the key only while reading a large file or continuing an answer.
- **Errors:** lab rows, stages and stream errors store `userFacingErrorText` (never a provider URL or JSON body).

## @mentioned plugin tools (plugins batch 4, 2026-10-14)

A message that `@`-mentions installed plugins gets ONLY those plugins' tools, as native tools, and
runs a bounded tool loop. The contract and every file below are the ones to read before changing it.

- **Request field.** `pluginRefs: [{ installId (uuid), toolName?, label }]`, max 5, from
  `dto/plugin-fields.dto.ts` (`pluginFields`). Spread into all 11 request DTOs (create, parallel,
  consensus, escalation, repair, decompose, best-of-n, verify, pipeline, cost-ensemble, role-pack);
  `orchestration-parity.spec.ts` fails when one is missing. The text is never parsed for mentions.
- **Storage.** Each surface stores `pluginRefs` on the USER message metadata (`pluginRefsMetadata`),
  the same way it stores `fileIds`. That row is the contract: `ChatContextGatewayManager.build` reads
  it back (or takes `request.pluginRefs`) and sets `AssembledContext.pluginRefs`, so every surface
  that builds through the gateway gets the same behaviour. Normal chat sets it in
  `handleMessageRouted`. `PLUGIN_TOOL_SURFACES` lists the surfaces that ANSWER the user (chat,
  compare, consensus, escalation, decompose, best-of-n, pipeline, cost-ensemble, role-pack); repair,
  verify, the judge, the critic and the agent never get plugin tools.
- **One injection point.** `ChatExecutionManager.callProvider` hands a context with `pluginRefs` to
  `PluginToolLoopManager`; each tool round re-enters `callProvider` WITHOUT `pluginRefs`, so it is its
  own metered chokepoint call (own PAYG hold, `paygForPluginRound` gives round N a distinct
  `requestId:plugin-rN` and drops a spent caller hold). Streaming is bypassed for such a message
  (`invokeProviderWithProgress`, `streamModelForLane` take the buffered path) because tool calls need
  the whole response.
- **The loop** (`managers/plugin-tool-loop.manager.ts`). `PluginInvokePort.resolve` -> tools allowed by
  the refs (a plugin ref allows all of its tools, a tool ref one) -> Runtime-shaped definitions
  (`toToolCatalog`, held to `toolDefinitionSchema`, one operation `call`, one target = the install id,
  native name `plugin_<slug>_<tool>`) -> up to `limits.maxRounds` (`loop.maxRounds`) tool rounds and
  `limits.maxCallsPerTurn` calls -> `PluginInvokePort.invoke` per call -> result fenced as
  `<tool_result ... trust="untrusted">` (`fencePluginResult`: control, zero-width and bidi characters
  stripped, closing tag defanged, capped) and fed back as a `toolTurn` -> a last round with tools
  switched off (`toolChoice: NONE`) if the model still wants more. A call made after any result is in
  the context carries `tainted: true`. A consent-required call is answered to the model as "not
  approved, do not retry" and noted (`PLUGIN_CONSENT_NOT_AVAILABLE`): there is no in-chat approval UI
  yet. plugin-service being down never fails the message: it answers without tools and says so
  (`pluginNotices`).
- **Billing.** The model rounds are billed by the chokepoint like any call; the tool calls themselves
  are counted by plugin-service as `PLUGIN_CALLS`. chat-service adds nothing.
- **What is stored.** The assistant message's metadata gets `pluginCalls` (plugin, tool, status, duration,
  a capped plain-text excerpt of the result; never arguments) and `pluginNotices`; the frontend draws them
  above the answer (`PluginCallTimeline`).
- **The port.** `clients/plugin-invoke.port.ts` is the contract; `PluginInvokeClient` is the HTTP
  adapter (`PLUGIN_SERVICE_URL`, service credential, user id in the body):
  `POST /api/v1/internal/plugins/resolve {userId, surface, refs[]}` ->
  `{tools[{nativeName, installId, pluginSlug, toolName, title, description, inputSchema, riskLevel}],
systemBlock, limits{maxRounds,maxCallsPerTurn,timeoutMs}, notices[]}` and
  `POST /api/v1/internal/plugins/invoke {userId, installId, toolName, args, callId, surface (lower case), conversationId?, messageId?,
tainted}` -> `{status OK|ERROR|CONSENT_REQUIRED|BLOCKED|RATE_LIMITED|QUOTA_EXCEEDED, content?, truncated,
durationMs, errorCode?}`. plugin-service owns ownership, plan gates, consent, quota and the audit;
  every answer is schema-checked here and a malformed one is treated as "service unavailable".
  `installId` on a resolved tool is an addition to the design doc's response, needed to address a call.
- **Not built yet.** No `PLUGIN_*` SSE events and no consent card (a consent-required call is told to the model as
  "not approved"); no tool-capable-model preference in AUTO routing; no deferred catalog loading; own MCP servers are
  not offered by `resolve` yet. The two plugin-service internal routes exist (`PluginInternalController`, integrated 2026-10-14).

## Harness council (ADR-223)

The research decision is taken by the admin's `HARNESS_COUNCIL` models (routing assistant models; defaults `beam`,
`deepseek-v4.1-flash`, `mimo-v2.6-flash`, `minimax-m3.1-flash`), asked in parallel by `HarnessCouncilService`. Each
returns `{needsWeb, depth 0-5, languages, subQuestions, platforms, reason}`; the decision is taken at the first strict majority of
members asked (a tie researches), depth = upper median of the winners, languages by count, sub-questions interleaved.
`needsWeb` uses it first; `plan` runs it beside the planner and `applyCouncilToPlan` lets the majority decide whether
and how deep (page floor per depth `HARNESS_COUNCIL_DEPTH_MIN_PAGES`), keeping the planner's query/URLs and never
overruling a user link. No council or no answer → the single-model `RESEARCH_GATE` chain.

### Gemini is the gate's last backup (2026-12-24)

On 2026-12-23 every Ollama Cloud model answered 429 for about 50 minutes and the gate (the only caller of
`RESEARCH_GATE`, and of `askPlanner` for context-save and platform-need judges) could dial nothing else, so live search and
the thinking lines stopped for everyone. An admin may now end the `RESEARCH_GATE` list with a `GEMINI` row. Every walk
(`needsWeb`, `plan`, `followUpAfterCrawl`, `gapCheck`, `confirmsPlatformQuestion`, `askPlanner`) tries the rows in order,
so Gemini runs only when each earlier row failed; a council that fails whole still falls to this list (`mergeCouncilVotes`
of no votes is null). `ResearchGateGeminiClient` calls Gemini's OpenAI-compatible `/chat/completions` with the key of the
`GEMINI` connector (header, never a URL; the connector's gateway headers are kept), JSON mode, temperature 0 and thinking
turned down by the shared `geminiThinkingSetting` table (a model that cannot turn it off gets the table's extra room), so a
small ceiling cannot be eaten by hidden thinking. A reply with no text, a refusal, a missing key or a thrown error returns
null and the walk ends as it did before. A local-only turn never reaches it: `isOnPremiseCandidate` now names the local
providers (`RESEARCH_GATE_ON_PREMISE_PROVIDERS`) instead of "anything but Ollama Cloud", so a cloud provider added later is
refused on a private turn until someone lists it. **Who pays: the platform, never the user** (the gate takes no user, and
search must work for a user with no credit): no hold, quota or wallet. **Recorded:** one record per call the provider
answered, through `UnbilledThinkingClient` into auth-service's `unbilled_thinking_records` (ADR-267), user
`platform:research-gate`, context `RESEARCH_GATE_BACKUP`, tokens = answer plus hidden thinking, cost at the model's published
output rate (the prompt's input price is not in the estimate). Worst-case added delay per walk is the sum of the failed rows'
timeouts (each up to its row's `timeoutMs`, 6 s in production, plus a 3 s connector lookup for an Ollama row) before Gemini's
own timeout; a 429 returns in well under a second, so an outage of refusals adds about a second or two. Specs:
`services/__tests__/research-gate-gemini-backup.spec.ts`, `utilities/__tests__/research-gate-gemini.utility.spec.ts`.

## Which addresses research may open, and who decides AUTO (ADR-239, 2026-11-30)

- **Proof, not trust.** A model-written URL is fetched only when the user typed it, a search or a read page returned
  it, or it is on `PUBLIC_SITE_URL`. The planner's other URLs are dropped (the plan searches instead and shows no
  sentence about reading them). The `web_fetch` tool refuses them before metering and tells the model to
  `web_search`; links in the user's turns, the system prompt, fenced web results and crawled pages are followed.
- **Not proof:** an assistant's own text, saved memory and (for the planner) attachment text.
- **Over-research.** No phrase match overrules a model: "paraphrase: we search the web ..." no longer searches.
  Compare and the labs on AUTO ask the same gate as chat. The platform's own site is read only after a model confirms
  the question is about this app. Word lists apply only when no model answers.
- **Debugging.** A planner search where you expected a crawl: the planner's URL had no proof. A `web_fetch` turn with
  `ok: false` and "web_fetch refused": same. Logs: `plan: action=...`, `confirmsPlatformQuestion: ...`,
  `resolveMode: AUTO needsWeb=... answered=...`.

## Research rounds, depth and the web-source fence (ADR-224, 2026-11-28)

- **Fence.** Every web source a model reads is printed as `<web_source n="<n>" url="…" trust="untrusted">` (research
  block on every surface, search-first, `web_search` / `web_fetch` / `get_crawled_page` results, crawl summary, gap
  check), sanitised by `untrusted-fence.utility.ts` (shared with plugin results, whose output is unchanged).
  `WEB_SOURCE_UNTRUSTED_INSTRUCTION` tells the model the blocks are data. `[n]` numbering and stored citations are
  unchanged.
- **Plan → run.** `ResearchPlan` carries the council's `subQuestions`, `languages` (base codes), `platforms` (source
  kinds, ADR-225; research-service searches its registry for them from depth 2) and `depth` (clamped to
  `RESEARCH_MAX_DEPTH = 5`; research-service applies the plan's own cap and bounds, ADR-248; no council = depth 1). The search step sends `threadId`, `queries` (sub-questions minus the
  primary, capped by `RESEARCH_DEPTH_QUERY_BUDGET`, a mirror of research-service's table), `languages`, `depth`,
  `round` and `excludeUrls` (`research-request.utility.ts`). The council's `maxPages` sizes crawls only; depth sizes
  searches.
- **Rounds.** `ResearchOrchestratorManager`: after round 1, depth ≥ 2 asks `ResearchGateService.gapCheck` what is
  missing; new queries run as the next round without re-reading this turn's URLs; `mergeResearchRuns` joins them. At
  most `depth` rounds; a round starts only while 20 s of the 60 s budget remain (`RESEARCH_ROUND_MIN_REMAINING_MS`,
  `RESEARCH_ROUNDS_BUDGET_MS`). Narration params: `round`, `queries`, `languages`, `duplicatesRemoved`,
  `reusedFromThread` (from `bundle.stats`).
- **Stop.** Research holds the thread's Stop key while it runs; a user Stop ends research (evidence kept) and
  `StreamCancellationService.carryStop` leaves a 20 s Redis marker so the answer that follows, on any replica, starts
  stopped. A run replaced by a newer one (`STREAM_RUN_REPLACED_MESSAGE`) is never carried.
- **A new turn replaces the running one on every replica.** Send, edit and regenerate call `replaceRun(threadId)`: the
  local controller is aborted as replaced and `claw:chat:replace` tells the other replicas (each ignores its own
  message). A refused send replaces nothing.

## Stopped answers are marked (2026-12-31)

An assistant message whose model call ended as `cancelled` (Stop, or a run cut by a deadline) stores
`metadata.answerStopped: true` (`buildStoppedMetaPart`), in normal chat and in each Compare lane. The words already
produced are kept and billed as before; the chat only says the answer was stopped.

## Read it all, write it all (ADR-231, 2026-11-28)

A file larger than the answering model's window is read in model-sized parts (one metered call each) and answered from
complete notes, or, for whole-document requests such as translation, each part's result is the answer, joined in
order. An answer cut by the output limit is continued until it ends.

**The coding-agent loop (2026-12-29).** A closing answer of a Runtime V2 run that stops for length with text is
continued too (`RuntimeV2LoopManager.continueCutAnswer`, at most `LONG_OUTPUT_MAX_ROUNDS`), published and stored once.
Each round is one paid call of the run. A failed, refused, empty or tool-calling round keeps what was written and the
message carries `truncatedAtContextLimit`. A normal finish reason is never continued. The stored `inputTokens` is the
last call's, `outputTokens` the sum. The journal still clamps one turn's text to 64 KiB.

**Every chat surface (amendment 2026-11-28).** Compare (page and in-thread), Consensus, Escalation and the labs use the
same two managers through `SurfaceLongIoManager`:

- `fit` refits the shared context's files to this model's own window (routing's catalog; unknown keeps the shared fit),
  with no model call. `read` reads what is still oversized (`LongInputReaderManager.readFor`). `finish` continues a cut
  answer (`LongOutputManager.completeWith`) through the surface's own call: the same lane stream for Compare,
  `callProvider` elsewhere.
- Labs go through `ModeExecutionGatewayManager.run`; each call declares `longIo` (`LongIoPolicy`: `FULL`, `NOTES`,
  `NONE`; graders and classifiers are `NONE`). A new lab call must declare it (`orchestration-parity.spec.ts`).
- Metered per part on the surface's ledger context, workflow `long-input-read`, short request ids. Continuations take
  their own hold. Models never share another model's notes; the same model reuses its own within a lab run (10 min).
  Only whole notes are reused: a failed or refused part or merge, or a Stop, means the next call reads again.
  A lane reads at most 400 parts per file, 3 at once, and lanes reading together share 1,200.
- Compare is the only surface that holds credit before any model runs. It fits every lane, then `reserveAllLanes`
  holds all of them or none. A lane with a file to read hands its hold back before any lane starts
  (`releaseHoldsOfReadingLanes`); its parts, answer and continuations each reserve at their own call, so the answer is
  held for the context with the notes in it. If that reservation is refused, the lane fails with the credit refusal and
  the other lanes keep their answers. A lane that fits keeps its up-front hold. There is no reading time limit.
- Compare reads before the lane's 300 s clock. Consensus keeps a candidate written in full (part by part or continued)
  as the final answer instead of the short synthesis merge.
- Stop (`.../stream/:threadId/cancel`) ends reading and continuation; Compare holds the thread's Stop key for its run,
  orchestrated turns use `MediaFinalStepManager.turnStop`.
- Logs: `readAll: model=<p>/<m> file=<id> chars=… parts=N read=N notesChars=…`,
  `answerEachPart: model=… files=… chars=…`, `complete: thread=… model=… round=… chars=… finish=…`.

Decision and open gaps: [ADR-231](../13-adr/adr-231-read-it-all-write-it-all.md#amendment-2026-11-28-every-surface).

## A promised search is finished (ADR-227, 2026-11-28)

A reply that only promises a search (or asks for an unoffered web tool) is stored as its own message, the search runs
once when research is on and in the plan, and the model answers in a second message. Earlier files (12, videos as
transcripts) and earlier answers' sources stay in later prompts; planning prompts state today's date.

## Promised and model-requested search on every surface (ADR-244, 2026-12-01)

- **Where.** Compare lanes, Consensus candidates and Escalation tiers call `SurfacePromisedSearchManager.offer` then
  `finish`. The seven labs build their bundle with `withRunWorkspace` and set `finishSearch: true` on answering calls;
  `ModeExecutionGatewayManager` does the rest. Never on the decompose planner, verifier check, cost classifier or any
  judge. Normal chat keeps the two-message flow above and uses the same vetting.
- **Ask.** A turn with web sources, research on, plan allowed and not local-only gets `MODEL_RESEARCH_ABILITY_NOTE`;
  the model replies with only `<request_research>query</request_research>` (or a `request_research` tool call). The tag
  is never shown: a leftover one is removed, and an answer that was only a tag reads "The model asked for more research
  and gave no answer. Please regenerate."
- **Bounds** (`constants/model-research.constants.ts`): one round per answer; per run 4 distinct searches, 12 extra
  model calls, no new search 180 s after the first. Normal chat makes no extra call without token-quota room.
- **Vetting** (`utilities/model-research-request.utility.ts`): a source naming the ability or carrying tool-call markup
  disables it; a copied query of six or more words is refused (memories, context packs and other-chat excerpts count as
  sources); links, domains, `site:` filters, emails and secret-like tokens the user did not type are removed (quoted
  text proves nothing); 200 characters at most, cut between words. A fence is read up to its own closing tag. After a
  call that ran plugin or web tools, only the user's own words are searched.
- **Stop:** a Stop during the follow-up search makes no second model call. Normal chat also holds the thread's Stop
  key during the promise check (`finishPromisedSearch`, `openStopScope`): the stopped turn keeps the first reply (bare
  tool markup becomes a stopped answer) and no search or second call follows.
- **Live adversarial fixes (2026-12-01, ADR-244 amendment).** No run of six words of private text (files, memories,
  packs, workspace, other chats) in a query unless typed; the planner's fallback query is vetted; the follow-up uses
  the user's `researchProviderId` (now stored on the user message).
- **Vetting stays cheap on big sources.** A long source (2,000 characters or more) is folded once and its word index
  remembered (`LongTextCache`, 16 texts and 4,000,000 result characters at most), so a query against a megabyte of
  private text costs about 5 ms after the first (29 ms). `vettingCacheStats()` exposes exact counts for the timing spec.
- **Web calls in the crawl tool loop** (`utilities/tool-loop-web-gate.utility.ts`): chat offers only
  `get_crawled_page`, but a `web_search` or `web_fetch` a model makes anyway needs the plan, no local-only turn, the
  same vetting, and fits in 4 searches and 8 fetches an answer. A refused call returns an error result to the model.
- **Citations (ADR-133 amendment, 2026-12-01).** Both evidence blocks carry `RESEARCH_CITATION_RULE`; the last-turn
  reminder asks for `[n]` only when a numbered source exists. Both also ask for a Markdown link to the source, titled and with its
  exact address, when the user asks for a link (2026-12-31). `get_crawled_page` carries the page's evidence number
  (`numberCrawlPages`, else `n="0"`). A follow-up search on a lane or lab numbers its sources after the shown ones
  (`ResearchEnrichInput.numberSources`) and appends them to the run's `researchTranscript.sources`.
- Specs: `chat-execution-tool-loop-research-bounds.spec.ts`, `research-citation-instructions.spec.ts`,
  `surface-promised-search.manager.spec.ts`, `model-research-request.utility.spec.ts`,
  `model-research-review.spec.ts`,
  `search-continuation-turn.spec.ts`, `mode-execution-gateway.manager.spec.ts`, `orchestration-parity.spec.ts`.
  Decision: [ADR-244](../13-adr/adr-244-model-requested-research-is-bounded-and-vetted-by-code.md).

## Claim statuses in the research block (ADR-243 consumer, 2026-12-01)

`researchClaimsOf` reads `bundle.validation.claims` leniently (absent from an older research-service: nothing
changes). `formatResearchBlock` prints them after the sources as fixed platform text plus a
`<research_validation trust="untrusted">` fence: status, claim, the `[n]` that support or disagree, explanation; at
most 8 claims, angle brackets removed so nothing can close the fence. The tokens are counted in the system overhead,
`mergeResearchRuns` keeps both rounds' claims, and the text is part of the ADR-244 injection scan. Only run-based
research carries validation; the lab search path does not.

## Whole-context awareness (ADR-226, 2026-11-28)

Memory is never filtered (up to 50 memories per turn, ordered by relevance), the fast path keeps memory and history,
every text matcher works in any language, research plans from the whole chat plus memories, text lookups search the
exact words, near-identical lines count as matches, and `【n】` / `[2, 4]` citations are normalised to linkable `[n]`.

## Research gateway (ADR-212)

Every chat surface reaches research-service through one client, `utilities/research-gateway.utility.ts`; the old per-surface clients (enricher, search-first, orchestrator, explicit modes, context assembly) are gone, and `research-gateway-parity.spec.ts` fails if one comes back.

- **Calls.** `gatewaySearch` (user bearer, `POST /api/v1/research/search`), `gatewaySearchForUser` (service token, `POST /api/v1/internal/research/runs` with `SEARCH_ONLY`; used by search-first and the `web_search` tool), `gatewayFetchPages` (`POST /api/v1/research/fetch`, bounded parallel batch under one deadline), `gatewayRun` (a whole run), `gatewayToolFetch` (`web_fetch`).
- **Timeouts** (one set, `common/constants/research-client.constants.ts`): search 24 s, fetch phase 36 s, run 60 s, each above research-service's own 20 s / 30 s bound so a slow provider's results are never cut off by chat.
- **Order.** The answering model starts after the gateway returned: normal chat publishes the turn after research settled (in `finally`), Compare and the nine orchestration managers await `ResearchEnricherManager`, search-first and context assembly are awaited. A failed or timed-out search is announced and the model answers with what came back.
- **What the model gets.** Merged results of every provider with provenance and fetched page text, fitted to 45% of the window. Compare/labs assume a 16,384-token window unless the caller passes `contextWindowTokens`. Dropped sources are stated in the prompt.
- **Narration.** `SEARCH_DONE` gets `providers` / `providerCount` params when research-service reports `providers[]` (or the attempted providers on the old shape); the stream's `RESEARCH_SOURCES_FOUND` carries `providers`.
- **Tools.** `web_search` uses the configured providers (all in parallel); the hosted Ollama search is the fallback. Independent tool calls of one turn run in parallel, at most 4, in call order.
- **Metering.** research-service records one unit per provider call; chat adds none on the research path.

## Credit fallback mode: FALLBACK or STOP (ADR-161 amendment, 2026-11-02)

- A used-up credit model either falls to an included model with a notice (`FALLBACK`, shown as Auto-free; `ASK` is the same swap with a banner that links the setting, the start value of a new account) or ends the turn with the original 402 (`STOP`). Since 2026-12-12 the same setting also drives the AUTO credit guard (a paid pick that would spend purchased credit is set aside while an included model can answer; see the chat CLAUDE.md section and the ADR-161 amendment). The guard's per-turn allowance ceiling is not chat's: auth sends it as `paygWallet.turnCeilingMicroUsd` (setting `auth.freeTurnCeilingMicroUsd`, [ADR-296](../13-adr/adr-296-the-free-turn-ceiling-is-one-auth-owned-setting.md)), and without it the guard does not fire. The user picks it in Settings; auth-service owns `User.creditFallbackMode`.
- `AccessControlService.creditFallbackModeFor(userId)` reads it from `GET /internal/users/:id/entitlements` (absent means `FALLBACK`). `CandidateChainManager` asks lazily, only after the first 402, so a turn with no credit refusal makes no extra call.
- Under `STOP`, `skipChainCandidate` skips every remaining candidate (`creditFallbackStops`, `skipsAfterCreditStop` in `credit-fallback.utility.ts`; `creditStopped` in `candidate-chain.utility.ts`) and the chain ends in the credit refusal. A provider outage still falls to a substitute under `STOP`. Routing's `withIncludedSafetyNet` is unchanged. Spec: `__tests__/credit-fallback-mode.spec.ts`.
- Every `message.created` publisher carries the plan's `modelAccessMode` AND `allowedCostClasses` (guard: `services/__tests__/message-created-publishers.spec.ts`). Until 2026-11-23 the main send left the classes out, so routing offered a Free or Starter user no substitute and the FALLBACK above never fired for a picked model (ADR-161 amendment).

## Model access carries cost marks (ADR-198 amendment, 2026-11-02)

- `POST /chat-messages/model-access` entries: `{ provider, model, allowed, hidden?, costClass?, coveredByAllowance? }` (`types/access-control.types.ts`). `hidden` marks a model the plan's credit cannot pay for (ADR-350); the pickers leave it out. A send with a model and no provider is refused. `costClass` is the band only (rule 37). `coveredByAllowance` is `allowed` minus models above the free plan's ADR-162 price limit: when the plan has one, chat-service asks routing's internal `POST /internal/router-models/costs/classes` with `freeModelPriceCap` and gets a yes/no per model (`aboveFreeCap`, never the rate; an outage marks nothing dear). The send path stays the gate.
- `listModelAccess` always fetches the bands (one cached batched call to routing's `POST /internal/router-models/costs/classes`). A failed lookup leaves the fields absent. Never put a rate in this response.
- **Ollama connector band (2026-12-28).** The connector `OLLAMA` is hosted and its published prices are listed under `OLLAMA_CLOUD`; routing's `OLLAMA` rows are the free local runtime, so the picker showed `FREE` for a priced cloud model. The shown `costClass` now comes from the `OLLAMA_CLOUD` list (`utilities/model-cost-band.utility.ts`); a connector model that list does not name carries no band. `local-ollama` still shows `FREE`. Display only: `allowed`, `coveredByAllowance` and the send gate read the same class as before.

## Turn intent (ADR-218, 2026-11-22)

Routing publishes `turnIntent` on `message.routed`; `turn-intent.utility.ts` parses it. A `MODEL` intent is authoritative: `TEXT` blocks `detectFileGenerationFollowUp`, `detectImageFollowUp`, `detectVideoRequest`, `detectImageFromAttachment` and media-tool creation; `FILE`/`IMAGE_*`/`VIDEO`/`AUDIO_*` need no trigger words. `HEURISTIC` or absent keeps the keyword rules (rule 67). chat-service sends `previousTurnKind` on `message.created` (new, regenerate, edit-and-rerun) once the thread has an answer; the first message goes without it. The assistant row stores `turnIntent` and, when a picked generation-only model was replaced by a chat model, `intentPickOverridden` (rendered as a notice). Compare, Consensus, Escalation and labs do not receive `message.routed` and still use the keyword rules.

## Update 2026-11-29 - linear text readers and Compare lane abort

- **Why.** Twelve steps of the speech cleaner and a dozen other text reads (model JSON and fences, quote and slash trims)
  were backtracking regular expressions. On 100,000 to 200,000 characters of spaces, newlines, brackets, quote marks or open braces each held the event loop for 11
  to 23 s. The worst reachable one was `POST/GET /chat-messages/:id/speech` (the whole reply is cleaned before the
  12,000-character cap): 13.6 s for 100,000 spaces, 13.2 s for newlines, 23.3 s for table bars and blanks. All are single
  passes now (4 to 12 ms), with the same output.
- **Where.** `toSpeakableText` (`speakable-code-blocks`, `speakable-links`, `speakable-inline-markers`,
  `speakable-line-markers`; the fenced-code step was found quadratic in review on fence markers separated by U+2028 or
  U+2029: 1.2 s at 100,000 and 4.5 s at 200,000 characters, 12 ms now), the JSON object
  read of the judge, critic, consensus synthesis, verifier, research gate, research planner and compare judge
  (`brace-span`, `first-fenced-block`), the Runtime V2 fence (`whole-text-fence`), the harness council quote trim and the
  speech paragraph trim (`trim-run-ends`), and every base-URL or evidence-URL trim (`trim-trailing-slashes`,
  `strip-url-fragment`: Ollama Cloud base URL, platform identity origin, `PUBLIC_SITE_URL`, public share URL, provider base
  URL, `evidenceUrlKey`, the enricher's de-duplication).
- **Proof.** Parity specs run the old pattern and the new code on 5,000 to 6,000 generated inputs per step (the character
  class helpers `isRegexWhitespace` and `isLineTerminator` are compared with the regex engine for all 65,536 code
  units); time-budget specs run 200,000 hostile characters
  under 500 ms. The review re-ran every step and the whole cleaner against the old patterns on 40,000 to 150,000 inputs
  per step from a different token set (U+0085, U+180E, lone surrogates, `\r`, U+2028) and on real markdown files. Old versus new at 200,000 characters (dev container, 2026-11-29): brace span 13,656 ms to 0.4, judge fence
  3,422 to 1.7, Runtime V2 fence 11,716 to 0.3, trailing slashes 12,688 to 0.2, URL fragment 13,248 to 0.1, quote trim
  11,152 to 0.2, paragraph trim 12,223 to 0.1. The one pattern that must not be written down (an HTML tag filter) is pinned
  with fixed cases instead.
- **Timed-out lane with a card (2026-12-25).** Its stored text is `MEDIA_LANE_TIMED_OUT_TEXT`, not the Stop text;
  the compare card shows `compare.timeoutNotice` (13 locales) for every `timeout` lane instead of the stored text.
- **Picture lanes (2026-12-25).** An `IMAGE_*` lane stores the started picture as `mediaGenerations` (the card), and
  has no lane clock: the image-service request has its own limit, and giving up early would lose the picture's id.
- **Compare lane timeout.** The lane clock (`OLLAMA_GENERATE_TIMEOUT_MS`, 300 s) used to return "timed out" while the
  provider request kept streaming and the whole answer was settled afterwards. Each lane now owns an `AbortController`; the
  clock aborts it with `LaneTimeoutError`; `StreamContext.abortSignal` carries it to `streamModelForLane` and the
  streaming routes; `withCallerAbort` merges it with Stop. The request closes, the provider stops, the hold settles on
  what streamed (like Stop). Plugin or media-tool lanes and Consensus candidates go through `callProvider`; they are
  aborted since the billing-gap fix of the same day ("Lane deadlines" in "Cloud models in the routing labs").
- **Over-research of small talk (council prompt).** The decision harness (the real `ResearchGateService` and
  `HarnessCouncilService` against the running stack, four council members and the admin planner list) showed the council
  researching greetings, thanks, maths and translations typed in languages a model knows poorly: 8 of 90 no-research cases in
  the 300-case run of 2026-11-28 and 10 of 120 in a fresh small-talk run (Breton, Guarani, Scottish Gaelic, Tigrinya,
  Frisian, Lingala, Oromo, Cebuano, Zulu, Lebanese Arabic in Latin letters). A member that did not recognise a word called it
  an "unfamiliar term" or a bare lyric line, and a 2-2 tie researches by design. The planner had said "answer" in 7 of the
  first 8. `HARNESS_COUNCIL_SYSTEM_PROMPT` now names unfamiliar names, brands and technical terms, says a short greeting,
  thanks, wish, farewell or joke request is small talk in every language and never a lyric to identify, and lists small talk
  in any language and explaining a short phrase under "not needed". The same 55 cases (15 low-resource languages: chitchat,
  greeting, translation, writing, maths) before and after: researched 26 times, then 6. Lookups that must research (60 lyric,
  quote, who-sang and error-message cases): 59 of 59 before and after. Must-research messages (64 news, weather, price,
  fact-check, medical, docs, comparison and local cases): 64 of 64. The tie rule is unchanged. Pinned by
  `common/constants/__tests__/harness-council-prompt.spec.ts`; a model run is not deterministic, so re-run the harness after
  any prompt edit.
- **Invented planner URLs: not reproduced.** Across 714 harness decisions (706 messages without a link) the planner
  returned a URL on none of the 706; all 8 URLs came from the 8 messages in which the user wrote the link. `mergeUrls` already
  re-detects every model URL and drops one that points at a host an attachment mentioned.

## Local-only turns (2026-11-29)

A turn is local-only when the message or its thread is `LOCAL_ONLY` or `PRIVACY_FIRST`. On such a turn no reviewer or
helper reaches a cloud model:

| Call                                                      | On a local-only turn                                                        |
| --------------------------------------------------------- | --------------------------------------------------------------------------- |
| Judge or critic the user picked (normal chat and Compare) | A cloud pick is not called. The answer arrives; the judge reads unavailable |
| Automatic critic, default judge                           | Local (Compare's automatic critic used to pick a cloud model)               |
| Research gate, council, planner, gap check, save judge,   | Local candidates only; with none, the usual fail-closed path runs           |
| search-promise judge, long-file judge, video planner      |                                                                             |
| Image-prompt helper (cloud vision model)                  | Not called; the user's own words are the prompt                             |
| The answering model                                       | `LOCAL_ONLY` / `PRIVACY_FIRST`: local only. Thread-only: the manual pick    |

Mechanism: a turn scope (`local-only-turn.utility.ts`), a guard in both model-call chokepoints, a filter in the
planner's one send, and an explicit check on each reviewer. A refused call is `LOCAL_ONLY_CLOUD_MODEL_BLOCKED`.

Compare, Consensus, Escalation and the seven labs obey it since 2026-11-30 (below).

Not covered: agent (Runtime V2) runs, read-aloud, web search queries, transcription at upload,
and routing's turn-intent classifier when only the thread is local-only. `PRIVACY_FIRST` never answers with a cloud
model: with no local model the turn is refused (below).

## Which app a turn came from (2026-11-30, ADR-238)

**Analytics only** (`utilities/client-surface.utility.ts`). `ClientSurfaceInterceptor` runs every request inside an
`AsyncLocalStorage` scope holding the token's `clientSurface`. Routed answers carry no token, so every
`message.created` publisher first saves the app under the user message id (`TurnClientStore`, Redis
`chat:turn-client:<messageId>`, 24 h; `message-created-publishers.spec.ts` fails a publisher that does not).
`onMessageRouted` and the Runtime V2 result route run inside the saved app, so a run keeps the app that started it
whoever posts the next result. Both Redis calls are bounded to 250 ms (the main client queues forever during an
outage); a failure is logged and the turn continues unattributed.

`AccessControlService.reserveCredit` and `recordUsage`, the only two spend points, add `clientKind` when it is known.
Web completions carry `clientSurface`.

**Agent usage events.** Each paid call of a run (turns and repair turns) publishes `message.completed` built by
`buildAgentUsageEvent`: usage, latency, provider, model, `tokenContext: 'CODING_AGENT'`, `useMemory: false`, and
**never** `content` or `userContent`, whatever the retention setting. memory-service stops at a completion without
content. routing-service reads it as it reads a web completion (latency average and circuit, outcome record). A
publish failure is logged and never fails the turn. Web chat never reaches this path and agent runs never reach
`publishMessageCompleted`, so nothing is counted twice.

## Daily chat and message limits survive deletes (2026-11-30)

Both limits used to be a `COUNT` of stored rows since UTC midnight, so deleting a thread (or rewinding, or editing a
prompt) gave the allowance back and a user at the limit could carry on. They now read the `chat_daily_usage` counter
([schema](../06-data/chat-database-schema.md#chat_daily_usage)).

| Action                                                         | Effect on today's count                |
| -------------------------------------------------------------- | -------------------------------------- |
| New chat: web, agent, CLI, branch, lab run, seeded thread      | Chat +1                                |
| User message: web send, agent start, lab run, seeded thread    | Message +1                             |
| Delete thread, rewind, edit and rerun                          | None                                   |
| A branch's copied messages                                     | Not counted (they were not sent again) |
| A coding-agent start that could not be published (our failure) | Message -1                             |

- `createWithinDailyLimit`, `createBranchWithinDailyLimit` and `createUserMessageWithinDailyLimit` check and count
  under the same per-user advisory lock as before, so concurrent requests cannot pass the limit.
- Branching used to raise the daily message count by the number of copied user messages made today. It no longer does.
- The lab entry pre-checks read the same counter. They are still a check before the insert, as before: two lab runs
  started at once can both pass at the last slot.
- chat-service has no account-deletion consumer, so account cleanup removes no chat rows.
- Deploy: the migration seeds today's counters from the rows stored today. While old and new replicas run together, a
  chat created by an old replica for a user who already has a counter is not counted.
- Test: `chat-threads/__tests__/daily-usage-survives-delete.spec.ts`.

## A reply the provider blocked

A buffered cloud reply whose first choice has no `message` (Gemini `content_filter`) is the coded error
`CLOUD_PROVIDER_EMPTY_RESPONSE`, not a 500. The credit hold is released and the usual fallback rules apply.

## Final chat batch (2026-11-30)

| Area                                            | Behaviour                                                                                                                                                                                                                                                                                    |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Labs on a `LOCAL_ONLY` / `PRIVACY_FIRST` thread | A cloud pick (judge and critic too) is 409 `LOCAL_ONLY_CLOUD_MODEL_BLOCKED` (`chat.errors.localOnlyConversationCloudModel`) before anything is stored. The run's scope allows no cloud model; no cloud media generation; only local attachment helpers                                       |
| Hand-picked local model                         | Allowed when installed on the local runtime (Ollama installed list, llama.cpp loaded snapshot; 60 s cache, fail closed) and the plan allows the `OLLAMA` / `LLAMACPP` cost class. Anything else stays 403 `MODEL_NOT_EXPOSED`. `model-access` marks the same picks, so picker and send agree |
| Automatic critic                                | Only a plan-allowed model, else an honest note                                                                                                                                                                                                                                               |
| Workspace AI actions                            | Token quota checked and tokens counted, cloud (here) and local (workspace-service)                                                                                                                                                                                                           |
| Audio tokens                                    | `audioPromptTokens` and `cachedAudioPromptTokens` reach the reply and the credit finalize. Buffered and streamed replies both read them                                                                                                                                                      |
| Stop                                            | Streamed lanes and buffered calls of every provider, hosted search, plugin tools                                                                                                                                                                                                             |
| Promised search                                 | Compare and Consensus run it once (research on and in the plan) and the lane answers again; otherwise the model is told the web is off. Lane metadata `promisedSearch {query, searched}`                                                                                                     |
| Pasted internal link                            | A user-typed internal address that would be opened (research on, or "crawl <url>" in chat) with research on the plan posts `SSRF_REFUSED` (source `chat-service`) to auth, at most once a minute per user across replicas. Regenerate and edit are not counted                               |

### Platform-paid internal generate

For Free Highlight jobs. Caller: live-service, which enforces the daily platform spend cap.

- **Request:** `POST /api/v1/internal/chat/generate` or `/generate-stream`, service token, the usual body plus
  `"platformPaid": true` (the JSON literal; anything else is 400; leave it out for a user-paid call). `surface` must
  be `HIGHLIGHT_MODELS`; `requestId` and `maxTokens` (at most 32768) are required.
- **Effect:** no user token-quota check or record, no credit hold. Every call still checks that the plan allows the
  model as chosen and as a compare model (cost class), that it is exposed, has its own published price and, with
  images, is not known blind.
- **Reply:** `{content, provider, model, inputTokens, outputTokens, durationMs, clamped: false, platformPaid: true}`.
  `costMicroUsd` is never returned; the caller prices the tokens. A 200 without `platformPaid: true` is a contract
  error.
- **Errors** (`{statusCode, message, code}`; a stream ends with an NDJSON error line): 403
  `HIGHLIGHT_MODEL_NOT_ALLOWED`; 403 `HIGHLIGHT_MODEL_NOT_PRICED` (also when routing cannot be reached); 422
  `HIGHLIGHT_MODEL_NOT_VISION`; `PLAN_TRIAL_EXPIRED`; 503 `ENTITLEMENTS_UNAVAILABLE`; 503
  `PROVIDER_CREDIT_EXHAUSTED`; provider 408/429/500/502/503/504 as 400 `CLOUD_PROVIDER_UNAVAILABLE`; another provider
  failure 400 `CLOUD_PROVIDER_REQUEST_FAILED`; 404 `PROVIDER_MODEL_UNAVAILABLE`; 413 `PROVIDER_REQUEST_TOO_LARGE`; 400
  `CLOUD_PROVIDER_EMPTY_RESPONSE` (the provider may have billed); 400 `MISSING_PROVIDER_API_KEY` /
  `MISSING_PROVIDER_BASE_URL`; 400 `VALIDATION_FAILED`; 500 without a code on a transport timeout. No quota or 402
  code occurs.
- **No idempotency:** every request calls the provider again. The caller keeps the replay record and caps calls per
  `requestId`.
- **Deploy:** chat before or with live. An older chat answers 400 `VALIDATION_FAILED` before any call. Roll back live
  before chat. Local models are not reachable on this route.

### Privacy-first with no local model, and the local model list

- Routing publishes `routingRefusalCode: PRIVACY_FIRST_NO_LOCAL_MODEL`. Chat answers 409 with that code and
  `chat.errors.privacyFirstNoLocalModel`: "Privacy-first mode only uses models on this server, and no local model is
  available. Start a local model or choose another routing mode." The check runs before context save, follow-up
  overrides, long-file reading and any model call, on sends, regenerate, edit-and-rerun and the agent loop. A lab on a
  `PRIVACY_FIRST` thread answers the same before anything is stored when no local model is installed.
- The attached-image edit override does not run on a `LOCAL_ONLY` or `PRIVACY_FIRST` message: before this it could
  send the picture to a cloud image editor.
- `GET /api/v1/chat-messages/model-access/local` (any signed-in user):
  `{ "privacyFirstAvailable": boolean, "models": [{ "provider": "local-ollama" | "local-llamacpp", "model": string }] }`.
  Models come from the lists a send is checked against (60 s cache); `:cloud` / `-cloud` tags are left out; a runtime
  that does not answer contributes nothing. `privacyFirstAvailable` is routing's rule: at least one non-cloud Ollama
  model (llama.cpp alone does not count). It does not know routing's live health or circuit state, so a send can
  still be refused. The list ignores the plan: ask `POST /chat-messages/model-access` for `allowed`.
- shared-utilities `extractOpenAiCompatibleUsage` (buffered replies) now reads `prompt_tokens_details.audio_tokens`
  and `cached_tokens_details.audio_tokens`, like the stream reader.

## Thinking is charged once, on every provider (2026-12-31, ADR-357)

[ADR-357](../13-adr/adr-357-the-user-pays-for-thinking-once-on-every-provider.md). The user pays for the model's thinking, shown or not. `withHiddenThinkingBilled`
(`utilities/hidden-thinking-usage.utility.ts`) is the only place that adds thinking to a reply's output; the buffered
reader, the streamed reader and internal generate all call it. It looks at `total - prompt - completion`:

| Provider report                                                                 | What happens                                                               |
| ------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| The total adds up (reasoning is inside completion)                              | nothing is added                                                           |
| `GEMINI`, a gap                                                                 | the gap is thinking: added to `outputTokens`, and set as `reasoningTokens` |
| Any other provider, a gap equal to its reasoning                                | proven beside the completion (xAI): added                                  |
| A Gemini model id on any other connector, a gap, no reasoning stated            | Google's report relayed raw: added                                         |
| `PERPLEXITY` `sonar-deep-research`, stated reasoning larger than the completion | outside even the total: the stated count is added                          |
| Any other gap                                                                   | not proven: kept in `unreportedOutputTokens`, not billed                   |
| Native Gemini, Anthropic, Ollama                                                | their counts already hold thinking: nothing is added                       |

Stated reasoning is read by `readStatedReasoning` (`@claw/shared-utilities`): `completion_tokens_details.reasoning_tokens`,
else a flat `reasoning_tokens`.

| Call                                            | Who pays for its thinking                                                 |
| ----------------------------------------------- | ------------------------------------------------------------------------- |
| Any answered `callProvider` or streamed surface | the user: credit, daily tokens and the usage row                          |
| Stopped after a usage report                    | the user, on the reported tokens                                          |
| Stopped before any usage report                 | the user, on an estimate of the text streamed, shown thinking included    |
| No answer at all, or a failed call              | ClawAI: one `unbilled_thinking_records` row for Gemini, `answered: false` |
| Platform-paid internal calls and helpers        | ClawAI, booked by the caller                                              |

**Money held.** Thinking shares the output limit, so a metered call always sends a limit no larger than the hold
(`applyPaygCeiling`); a buffered call used to send none. A Gemini Pro internal call holds its 2,048 token room. xAI does
not count reasoning against the limit, so `AccessControlService.reserveCredit` holds
`chat.grokThinkingHoldTokens` (8,192) more for a Grok model that reasons; the answer limit does not grow. Settlement
never passes the hold, so thinking beyond it is ClawAI's.

## Platform links in chat (2026-12-04, ADR-271)

[ADR-271](../13-adr/adr-271-chat-reads-and-watches-public-platform-links.md). A pasted video, post or picture link, and
videos among chat's own search results, are read through live-service. It works with research on or off. live-service
decides what a platform link is, so chat has no host list.

A few words that name a file type beside such links ("mp3 <link>") want the file itself, so no research is planned and the
page is not crawled (`wantsFileOfPlatformLink`; the crawl held the answer back for 56 seconds on the live site, 2026-12-23).

| Step     | Where                                                                                     |
| -------- | ----------------------------------------------------------------------------------------- |
| Describe | `MediaLinkClient.describe`: at most 2 pasted links, then 3 search results                 |
| Decide   | `buildMediaWatchPrompt`, a platform-paid planner call; no usable answer downloads nothing |
| Gate     | video: plan limit readable and long enough; picture: no video limit; never local-only     |
| Download | `MediaLinkClient.fetch` as the user's own file: at most 2 pasted and 1 from search        |
| Store    | user message `metadata.mediaLinks` and `metadata.fileIds`                                 |
| Prompt   | fenced `linked_media` block; the downloaded file's text fenced the same way               |

- Normal chat: the work runs in the send's background path before routing, then publishes with the new `fileIds`. A
  failure still publishes the turn.
- A follow-up may download a pasted link an earlier turn only read (`isFollowUpCandidate`).
- Edit and rerun drops what the new text no longer links, reuses what it had downloaded (`reusable`), and reads first.
- Compare and the labs: `ChatContextGatewayManager` (`MEDIA_LINK_SURFACES`). Every later search (research, promised
  search, search-first, a model's `web_search`) goes through `withSearchLinks`; at most 1 search video per message.
- Never pay twice: match by canonical address, write with `keepingMediaLinks`, claim in `MediaLinkClaimStore` (Redis).
- Captions that could not be read (a failed describe item with a `description`): stored with its title and description,
  `failureCode` and `captionsUnread`. Never offered to the watch decision or a follow-up, so never downloaded or charged;
  read again when linked again. The block says the captions could not be read and why, never "no captions". A pasted one
  is narrated with `captionsUnread` ("could not read the captions, used the title and description"); a search find is
  not narrated. An earlier good read or a paid file wins over it.
- **Injected text (2026-12-30).** Before fencing, `screenLinkedText` leaves out any part that instructs a model
  (title, description, uploader, transcript, a single comment, image note, warning) and the block says so. The same
  detector covers a downloaded video's transcript and the titles sent to the watch planner. The media file is not
  screened.
- After slow work, re-read the message; edited or removed means no write and no publish.
- Narration kinds `MEDIA_LINK_*`: failure `MediaLinkFailureCode`, refusal `MediaWatchRefusal`, credit
  `MediaTranscriptRefusal` (from file-service's `creditRefusal`).
- The work log and the model get the site of the canonical address (`mediaLinkSiteName`), never live-service's platform
  code. Reasons reach the model as sentences (`LINKED_MEDIA_*_REASONS`), never as codes.
- Answer language: that of the user's latest message, never of the link, earlier threads or memory
  (`LINKED_MEDIA_LANGUAGE_RULE`). Said in the block, again after everything else, and on the turn being answered with
  the user's own words quoted (`linkedLanguageNoteFields`: only on the user's own stored message, never on a turn the
  platform appends or its searched-videos note). A model can still miss
  it: seen live on Compare lanes with earlier Arabic threads.
- Same language note now fires for a plain crawled web article too (2026-12-05), not just a platform media link:
  `ContextAssemblyManager.pushLinkedMediaLanguage` triggers on `mediaLinkEvidence !== undefined` OR
  `researchGroundingInjected === true` (rules/41 item 19). Before this fix, pasting a non-English article link got an
  English reply on Compare/Consensus/Escalation/labs because only the media-link path set the note.
- Times are asked for only when there are some: `LINKED_MEDIA_TIMES_ASK` with timed captions,
  `LINKED_MEDIA_NO_TIMES_LINE` on a video with neither captions nor a download, and `VIDEO_BLOCK_UNTIMED_GUIDANCE` for
  any video block (uploads too) with no stamped transcript line and no frame.
- Native Gemini URLs come from `geminiGenerateContentUrl`, which accepts the id with or without `models/`.
- When the admin turns the YouTube-download switch off in live-service, a YouTube link fetch refuses the download with
  `DOWNLOAD_DISABLED` before any slot, quota or charge; titles and captions still read. The failure reason tells the
  user to upload the file instead (`LINKED_MEDIA_FAILURE_REASONS[DOWNLOAD_DISABLED]`).
- Env: `LIVE_SERVICE_URL`. Deploy live-service and file-service before or with chat-service. No migration.

## Redelivered turns, blocked links, typed links and answer language (2026-12-10)

- **A redelivered `message.routed` does not run again.** A restart between storing the answer and the broker ack
  redelivers the event, which used to call the model and charge a second time. `handleChatTurn` now skips it when an
  assistant row for that user message exists from the event's own `timestamp` on (`hasAnswerSince`). A regenerate or
  edit publishes a later timestamp, so it still runs. If the check itself fails, the turn is answered. A restart before
  anything is stored runs the turn again without billing it again (next section).
- **Two deliveries of one turn never run together.** A lost broker connection delivers a turn again while its first run is
  still alive. `TurnRunStore` (Redis lock per turn, 20 s, renewed while the run lives) lets one run; the other waits, then
  finds the answer or goes on in place of a run that died. Redis down: both run, as before.
- **A link that was not read says why.** Only login wall, captcha, rate limit, forbidden and script-only pages are
  reported as "the platform blocked it". Not found, unsupported, unavailable and a refused scan each narrate their own
  code (`PLATFORM_CONTENT_FAILURE_CODES`). When a video was described but its download failed, the model is told the
  title and description were read and the file could not be downloaded (`LINKED_MEDIA_DOWNLOAD_FAILED_LINE`).
- **Typed links are marked.** Research requests carry `userLinkUrls` (`userTypedLinkUrls`, the user's own message
  only, at most 6). research-service reads those even when robots.txt disallows them
  ([ADR-121 addendum 5](../13-adr/adr-121-pluggable-fetch-strategy-layer.md)).
- **Older chats do not set the answer language.** The linked-content language note (rules/41 item 19) also fires when
  cross-thread excerpts are in the prompt, on every surface that goes through `ContextAssemblyManager`.

## A restart never bills twice and never leaves a run silent (2026-12-11, ADR-286)

**A stop signal comes first (2026-12-24, [ADR-326](../13-adr/adr-326-a-restart-finishes-or-hands-back-the-answers-being-written.md)).**
`TurnShutdownManager` stops taking messages, gives running answers 10 seconds to finish and leaves the rest unacknowledged for
another replica. Compose gives chat-service 20 seconds to stop, and the release script stops a replica before it removes it.
A coding-agent run that had already started is ended with the interrupted notice, because it cannot be delivered twice.

**File turns say what they left out (2026-12-24).** A password typed in the same message as a locked file is used even when
the reading of the message returned no "open" step. When a message names a change of the words and no helper model could say
whether it is one, the file is made and the reply says the text inside was not changed.

**Chat turns.** A restart before the answer is stored delivers `message.routed` again and the turn is answered again.
Each billed effect is claimed in `chat_turn_charges` (key: message id plus event timestamp, and a slot such as
`credit:1` or `usage:2`) just before it is made.

| Effect                                        | On a later delivery                                                        |
| --------------------------------------------- | -------------------------------------------------------------------------- |
| The n-th credit settlement (`finalizeCredit`) | If already made, the new hold is released                                  |
| The n-th quota count (`recordUsage`)          | If already made, skipped                                                   |
| Image, video, audio or file generation        | Not started again; the turn says it was interrupted or the tool is refused |
| A call the first delivery never reached       | Billed as usual                                                            |

If the claim cannot be written the call is billed as usual. Claims are pruned after 7 days.

**Compare and the labs.** Each run has a row in `chat_background_runs`, refreshed every 15 s. A redeploy stores the
interrupted reply at shutdown. After a kill, the first replica to sweep (on boot, then every 60 s, 20 runs at most)
claims each row that is 2 minutes without a heartbeat and stores the same reply. The run is not resumed and not
started again; the user sends it again.

**Not covered.** The coding agent's runs (their own journal); allowances counted by another service (a web search run
again is counted again); a duplicate `message.routed` published by routing-service with a new timestamp.

## Interim bubbles: what a model says before a tool call (2026-12-11, ADR-289)

A turn that writes text and asks for a tool used to lose the text. Each tool loop now keeps it with
`keepAnswerSegment` (`utilities/answer-segment.utility.ts`).

| Loop             | Where                                                                       |
| ---------------- | --------------------------------------------------------------------------- |
| `@`plugin tools  | `PluginToolLoopManager.toolRounds`                                          |
| Media tools      | `MediaToolLoopManager.keepSaid` (a claim of unmade media is stripped first) |
| Ollama web tools | `OllamaToolLoopManager.driveToolLoopTurns`                                  |

- **Stored:** `metadata.answerSegments: string[]` (at most 10 of 8,000 characters, reasoning removed). `content`
  is the final answer only. Written by `buildToolMetaPart` (chat) and `mediaGenerationsField` (lanes and labs).
- **Live:** one `assistant_segment` frame `{ segment: { index, text } }` per kept turn, chat answers only.
- **Billing:** unchanged. One hold per model call.
- **Dropped** under zero data retention. Never in `message.completed`.
- Specs: `__tests__/answer-segments.spec.ts`, `__tests__/payg-credit-surfaces.spec.ts`.

## Account deletion (2026-12-12)

When auth-service hard-deletes a user it publishes `user.deleted` (`{ eventId, userId, deletedAt, timestamp, round? }`)
and publishes the same event again at +1h (`round` 1) and +24h (`round` 2). chat-service has one subscriber for it
(`AccountDeletionConsumer`, queue `<prefix>.chat-service.user.deleted`); `AccountDeletionService` validates the event
(zod, an invalid one throws) and removes the user's data in bounded batches. A repeat finds nothing and succeeds.

**What is deleted (hard delete, in this order)**

| Step | Rows or keys                                                                                                                           | Scope                                                  |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| 1    | Share-owned image copies in file-service (`DELETE published-copy/:id`, best effort, never blocks)                                      | `ChatShare.ownerUserId`                                |
| 2    | `chat_share_message_assets`, `chat_share_messages`, `chat_shares` (the public page and its link stop resolving)                        | `ownerUserId` (500 shares per round)                   |
| 3    | Per 200 threads: `message_attachments`, `file_delivery_records`, `chat_message_context_receipts`, `chat_turn_charges`, `chat_messages` | messages of the user's threads (500 per page)          |
| 4    | Redis, per thread: `claw:chat:seq:`, `replay:`, `narration:`, `run:`, `stop-carry:` + thread id                                        | thread ids found in step 3, deleted before the threads |
| 5    | `chat_background_runs`, leftover receipts and delivery records of those threads, then `chat_threads`                                   | `userId`                                               |
| 6    | Leftover `chat_message_context_receipts`, `file_delivery_records` (no thread any more), `prompt_templates`                             | `userId`, 500 per round                                |
| 7    | `chat_daily_usage` (the daily chat and message counters)                                                                               | `userId`                                               |
| 8    | Redis, per user: `claw:chat:gen-concurrency:<userId>`, `claw:chat:abuse:<code>:<userId>`                                               | the event's user id                                    |

- **Nothing is kept.** No row is anonymised or retained. `chat_turn_charges` rows are matched by `<message id>:`
  prefix of the deleted messages (their key is `<user message id>:<timestamp>`; they hold no user id).
- **Coding-agent chats, quotes, branches, edits and versions** are `chat_threads` / `chat_messages` rows (origin,
  lineage ids, `original_content`, `metadata.quotes`), so step 3 and 5 remove them. Branch lineage ids are plain
  strings, so deleting a thread never blocks on a branch.
- **Retry behaviour:** a failure in any step throws. The broker retries 3 times (5, 10, 15 s) then dead-letters; auth's
  +1h and +24h re-publish is the second net. Each batch removes children before parents, so a half-finished run leaves
  threads that are still listed and the next delivery finishes them. A loop that does not drain in 10,000 rounds throws.
- **Not done here, by design.** Speech audio, attachment bytes and generated files live in file-service, which deletes
  them by user id on the same event (share copies carry the owner's id, so they go too). chat holds no file on disk
  (only the TLS certificate it reads at boot) and no other object store. Runtime V2 run state in Redis is keyed by run id
  with a 1-hour lifetime, and the 24-hour id-only markers (`chat:turn-client:`, `chat:zero-retention:`, speech job
  keys) are keyed by message id; none is listable by user, so they expire on their own (the +24h round of the event
  lands after them).
- **Other services:** `chat_threads.contextPackIds` points at memory-service context packs, message `metadata` carries
  file-service file ids, image-service generation ids and research-service run ids as plain strings. chat does not call
  those services; each owns its rows and consumes the same event.
- Code: `src/modules/account-deletion/` (consumer, service, repository, cache store, zod schema, module).
  Specs: `__tests__` folders beside each, including a module spec that boots the Nest providers and checks the single
  `user.deleted` subscription.

## Admin-tunable settings (rule 76, ADR-295, ADR-298)

chat-service hosts a settings registry for the `chat.*` keys (`modules/tunable-settings/`, scope `chat`); the design is auth's
([auth guide](service-guide-auth.md#admin-tunable-settings-rule-76-adr-295)) and payment's ([payment guide](service-guide-payment.md#admin-tunable-settings-rule-76-adr-295-adr-297)).

**Keys** (each default is the old constant, pinned by `chat.settings.spec.ts`; every key fails to its default):

| Key                                      | Default | Bounds (step)                | Danger    | Applies  | Replaces                                               |
| ---------------------------------------- | ------- | ---------------------------- | --------- | -------- | ------------------------------------------------------ |
| `chat.generationConcurrencyMaxPerUser`   | 10      | 1 to 50 (1)                  | dangerous | live     | env `MAX_CONCURRENT_GENERATIONS_PER_USER` (default 10) |
| `chat.generationConcurrencySlotTtlMs`    | 600,000 | 60,000 to 1,800,000 (60,000) | caution   | live     | `GENERATION_CONCURRENCY_SLOT_TTL_MS`                   |
| `chat.webSearchesPerAnswer`              | 4       | 1 to 20 (1)                  | caution   | next run | `MODEL_TOOL_MAX_WEB_SEARCHES_PER_ANSWER`               |
| `chat.webFetchesPerAnswer`               | 8       | 1 to 30 (1)                  | caution   | next run | `MODEL_TOOL_MAX_WEB_FETCHES_PER_ANSWER`                |
| `chat.mediaToolTurnBudget`               | 3       | 1 to 10 (1)                  | caution   | next run | `MEDIA_TOOL_TURN_BUDGET`                               |
| `chat.maxPromptTemplatesPerUser`         | 200     | 10 to 2,000 (10)             | none      | live     | `MAX_TEMPLATES_PER_USER`                               |
| `chat.runtimeV2TransientProviderRetries` | 3       | 0 to 6 (1)                   | caution   | next run | `RUNTIME_V2_TRANSIENT_PROVIDER_RETRIES`                |
| `chat.runtimeV2EmptyResponseRetries`     | 2       | 0 to 2 (1)                   | caution   | next run | `RUNTIME_V2_EMPTY_RESPONSE_RETRIES`                    |
| `chat.runtimeV2WorkspaceContextMaxBytes` | 262,144 | 1,024 to 1,048,576 (1,024)   | caution   | next run | new, ADR-328 (workspace context of an agent run start) |
| `chat.agentOtherChatsMaxTokens`          | 1,500   | 0 to 20,000 (100)            | caution   | next run | new, ADR-325                                           |
| `chat.agentToolResultMaxChars`           | 16,384  | 4,096 to 65,536 (1,024)      | caution   | next run | `RUNTIME_V2_TRANSCRIPT_RESULT_CHARACTERS`, ADR-325     |
| `chat.agentToolResultsWindowPercent`     | 40      | 5 to 70 (5)                  | caution   | next run | new, ADR-325 amendment 2                               |
| `chat.agentToolResultsMaxTokens`         | 40,000  | 2,000 to 64,000 (1,000)      | caution   | next run | new, ADR-325 amendment 2                               |
| `chat.agentRequestHelperEnabled`         | true    | on/off                       | caution   | next run | request helper                                         |
| `chat.agentRequestHelperMaxInputChars`   | 4,000   | 500 to 20,000 (500)          | caution   | next run | request helper                                         |
| `chat.agentRequestHelperTimeoutMs`       | 4,000   | 1,000 to 15,000 (500)        | caution   | next run | request helper                                         |
| `chat.agentHistoryMessages`              | 60      | 20 to 200 (10)               | caution   | next run | new, ADR-325 amendment                                 |
| `chat.modelResearchSearchesPerRun`       | 4       | 0 to 20 (1)                  | caution   | live     | `MODEL_RESEARCH_MAX_SEARCHES_PER_RUN`                  |
| `chat.pluginCallCorrectionsPerTurn`      | 2       | 0 to 5 (1)                   | caution   | live     | `PLUGIN_CALL_CORRECTIONS_MAX`                          |
| `chat.pluginCallsPerTurn`                | 6       | 1 to 20 (1)                  | caution   | live     | `PLUGIN_DEFAULT_MAX_CALLS_PER_TURN`                    |
| `chat.mediaToolCallsPerAnswer`           | 2       | 0 to 10 (1)                  | caution   | live     | `MEDIA_TOOL_MAX_CALLS_PER_ANSWER`                      |
| `chat.researchPlannerMaxPages`           | 12      | 1 to 200 (1)                 | caution   | live     | `RESEARCH_PLANNER_DEFAULT_MAX_PAGES`                   |
| `chat.providerBreakerOpenMs`             | 600,000 | 60,000 to 3,600,000 (60,000) | caution   | live     | `PROVIDER_BREAKER_OPEN_MS`                             |
| `chat.platformToolsPerTurn`              | 40      | 1 to 64 (1)                  | caution   | live     | none (new, ADR-324)                                    |
| `chat.platformCandidatesCacheSeconds`    | 30      | 0 to 300 (5)                 | none      | live     | none (new, ADR-324)                                    |
| `chat.platformConnectMaxWaitMinutes`     | 12      | 1 to 65 (1)                  | caution   | next run | none (new, ADR-324)                                    |

Where each is read: `GenerationConcurrencyService` (the first two, on every acquire, at the one chokepoint of rule 59), `OllamaToolLoopManager`
(searches and fetches), `MediaToolLoopManager` (media budget, shared by every Compare lane of a message), `PromptLibraryService` (the limit;
lowering it never deletes a saved prompt, it only refuses new saves), `RuntimeV2LoopManager` (the two retry counts).
The five later keys: `SurfacePromisedSearchManager` (`modelResearchSearchesPerRun`, the searches models of one Compare, Consensus, Escalation or lab run may
ask for, checked when a search would start), `PluginInvokeClient.resolve` (`pluginCallsPerTurn`, used only when plugin-service names no
limit; the hard cap of 20, `PLUGIN_HARD_MAX_CALLS_PER_TURN`, stays a constant marked `invariant(security)` and always wins),
`MediaToolLoopManager` (`mediaToolCallsPerAnswer`, one lane's generations; `mediaToolTurnBudget` still caps every lane of a message),
`ResearchGateService.plan` and `ResearchOrchestratorManager` self-crawl (`researchPlannerMaxPages`, the pages read when the planner names none; the 200-page
crawl ceiling `RESEARCH_PLANNER_MAX_PAGES` stays an `invariant(security)` constant), and `ProviderCircuitBreakerManager` with `ProviderBreakerStore`
(`providerBreakerOpenMs`: the skip window, the half-open probe key and the shared state key are all derived from it, probe = 1 x window, state = 3 x window, so the
three can never disagree; read at each trip, admission and listing).

**Made media is never thrown away (2026-12-25).** A model round that fails or returns nothing after the media loop made something does not fail
the turn: the reply keeps the cards and says so (the planned-video sentence, or `MEDIA_MADE_TEXT`). Failing it over would answer again on another model,
lose the card and leave a paid video the user never sees. Nothing made (or only failures) still fails over. A reply that carries made media is also never
escalated or quality-checked (it is short by nature), and a plan refusal of a later call never replaces it.

**A backup without media tools makes the media itself (2026-12-25).** When a turn falls back to a model that gets no media tools (Ollama) and the
user clearly asked for a picture, a video, speech or a song, the platform makes it (`MediaToolLoopManager.answerWithoutTools`): the same plan gate,
budget and Stop, and a video goes through the same project dispatch as a picked video model, so the price, Start and Free rules hold. A refusal is
said in the user's language. Only single-lane chat; a local-only conversation makes nothing.

The backup still writes the text of the request beside the cards (a plan with a picture keeps its plan); a plan or content refusal is the
whole answer. A turn with an attached app or a running tool step is left to the model.

**No tools, no card lost (2026-12-25).** A model that takes the request only without its tools writes the rest of it, and the platform makes the
media beside that text (same gates). A Compare lane that runs out of time after its media was made keeps the card, stored as "Generation stopped
at your request." instead of an error; its text hold is still released as a timeout and the media is charged once.

**Media is made at most once per turn.** A turn that is run again (fallback) attaches what it already made; a restarted service does not make a
picture or a sound again (`TurnChargeKind.MEDIA`); a video turn makes no separate voice-over. A regenerate is a new turn.

**Trade-off (2026-12-12, the five later keys).** A higher plugin, media or search number lets one prompt act or spend more, so all five are
`caution`, bounded by the real limit (the hard caps above) and not by the default plus a margin. A lower number only refuses sooner. A breaker window changed
while a breaker is open leaves that breaker's own `openUntil` as it was stored; the new window applies to the next trip, and the probe and state
lifetimes follow the current value. `RESEARCH_REQUEST_TIMEOUT_MS` was **not** converted: it is the sum of the search and fetch budgets
(24 s + 36 s), each of which must stay larger than research-service's own phase bound (20 s and 30 s), so one editable number could be set below the
other service's bound and make chat give up before research-service answers. It stays a baselined constant.

**Env var removed.** `MAX_CONCURRENT_GENERATIONS_PER_USER` was read straight from `process.env`, never listed in an env file, compose file
or installer, so no file changed. The cap is the key `chat.generationConcurrencyMaxPerUser`; the variable is now ignored.

**Why every key fails to its default.** None moves money, and a chat that refused a turn because a settings table blinked would be a worse
outage than the number it guards. Every read goes through `readChatSetting(reader, definition)` (`utilities/chat-setting-reader.utility.ts`),
which returns the default if no reader is wired (a hand-built spec) or the read throws, and never throws itself. Call it where the number is
used, never in a constructor or at module load.

**Tables** (migration `20261212140000_tunable_settings`, additive, idempotent, no seeded rows): `tunable_settings` and the append-only
`tunable_setting_history`. The actor columns are opaque auth user ids with no foreign key.

**Routes** (`/api/v1/admin/chat/tunable-settings`; nginx has a `/api/v1/admin/chat` location for this service, the bare `/api/v1/admin`
prefix is auth's):

| Route                                                 | Permission              | Notes                                                                                                                        |
| ----------------------------------------------------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `GET /admin/chat/tunable-settings`                    | `ADMIN_SYSTEM_VIEW`     | `{ scope: 'chat', items }` with bounds, default, value, version, source, danger, canEdit                                     |
| `GET /admin/chat/tunable-settings/:key/history?limit` | `ADMIN_SYSTEM_VIEW`     | newest first                                                                                                                 |
| `PUT /admin/chat/tunable-settings/:key`               | `ADMIN_SETTINGS_MANAGE` | body `{ value, reason, expectedVersion }`; 400 out of bounds or wrong type (with `min`, `max`), 409 stale (`currentVersion`) |
| `DELETE /admin/chat/tunable-settings/:key`            | `ADMIN_SETTINGS_MANAGE` | body `{ reason, expectedVersion? }`; resets to the default                                                                   |

The admin page is the generic one at `/admin/settings/chat` (frontend maps scope `chat` to this base).

**Observability.** The series `claw_chat_settings_*` (same nine as the other services) are one more section of `ChatMediaMetricsService`
(`registerSection`), so they ride the existing `claw-chat-media` scrape on `GET /api/v1/metrics`. They are per replica (DNS discovery):
compare replicas by the loaded fingerprint (`claw_chat_settings_loaded_info`). A setting's value is never a label, sample or log field. No
alert rules exist for them yet.

**Runbook.** A bad edit: `DELETE` the key (the default returns, audited). Release rollback: an older image ignores the two tables and
reads its constants.

## Update 2026-12-16 - research rounds are settings, and chat leaves the result count to research-service

- `chat.researchMaxRounds` (3, 1 to 5) and `chat.researchRoundsBudgetMs` (60000) replace the two research-round constants in
  `research-gate.constants.ts` and `research-client.constants.ts`; both are read per turn from the registry (rule 76).
- chat-service no longer sends `maxResults` to research-service unless the caller named one. research-service picks the count per
  mode from its own settings and clamps it to each provider's real ceiling
  ([research guide](service-guide-research.md), "Deeper research").

## Update 2026-12-16 - a recording can name a topic, never an address

When nothing was typed, research uses the transcript of the voice or video note as its query. A transcript is derived text, so
`spokenResearchIntent` drops every word that is or carries a web address before it is used. A recording therefore never
becomes a link to open, a media link to transcribe or a crawl target. To research a page, type or paste its address.

A spoken word with a dot before two or more letters, or a dotted number group, is dropped too, whatever its suffix: it can never prove an address for a fetch. Decimals and versions such as 4.1 stay.

### Deep research: Auto, fallback, retries, deleted chats, regenerate (2026-12-17)

1. Auto and fallback: the writer is the first usable model of the admin list `DEEP_RESEARCH_WRITER` (routing-service), filtered by plan and exposure. Used when the thread has no picked model and when the picked model fails. Empty list: `DEEP_RESEARCH_MODEL_REQUIRED`.
2. Double submit: the send DTO takes `clientRequestId` (UUID); the job key is `chat:<userId>:<clientRequestId>` and the message ids derive from it, so a retry returns the same job and messages.
3. A start whose messages cannot be stored calls `POST /internal/research/deep/jobs/:id/cancel`.
4. A deleted chat does not fail the job: the report is written without a message and written back.
5. Regenerate on a finished report rewrites it from the same job (`DeepResearchChatService.rewrite`, ordinary token spend, old report restored on failure). Edit and resend starts a new job after the usual checks.
6. Edge: `/api/v1/deep-research` goes to chat-service in both nginx configs.
7. Deploy safety: the writer lock lasts about 2 minutes (`chat.deepResearchWriterLockTtlMs`) and a heartbeat renews it every third of that while a section is written; a writer that finds the lock gone stops without writing back. A BUSY answer is never acked as done: `DeepResearchReportConsumer` waits (`chat.deepResearchBusyRetryDelayMs`) and asks again up to `chat.deepResearchBusyRetries` times, then throws so the broker retry path keeps the event. A repeated event for a finished job is a no-op.
   **Restarts and releases (2026-12-30).** (a) Each finished section is kept in Redis (`chat:deep-research:parts:<jobId>`,
   for the done-marker lifetime) and the next writer goes on from it. (b) A replica that is stopping writes nothing final
   and releases the lock. (c) The writer reports progress to research-service every third of the lock time; research-service
   asks again when it falls silent. (d) The message is held for at most `chat.deepResearchDeliveryHoldMs` (10 minutes),
   because the broker closes a consumer that holds one for 30 minutes. (e) A failed section waits
   `chat.deepResearchSectionRetryDelayMs` (30 s, growing) between its `chat.deepResearchSectionRetries` (3) tries.
   **Use in a new chat.** `POST /api/v1/deep-research/threads/:threadId/jobs/:jobId` (own thread and own job only,
   repeat-safe) stores the job's question and the whole report (up to `DEEP_RESEARCH_REPORT_CHARS_CEILING`) as the first turn (`DeepResearchThreadSeedService`), so
   `DeepResearchFollowUpManager` gives every later turn the job's sources. It tells the model to answer from them first and
   never to cite a memory or another chat as a source. No model is called and no daily message is counted.
8. Start body: exactly the contract fields (the research schema is strict); the job key is `chat:<userMessageId>` and a retried send derives the same message ids from `clientRequestId`. A timeout on start says it could not confirm the start; pressing again never charges twice.
9. Fallback continues, never rewrites: when the chosen model fails a section (after its retries) the fallback writer always keeps the finished sections (they own the sources they were written from) and re-splits only the sources they did not read, for the fallback's own window (a smaller window gives more, smaller sections, numbered after the finished ones), with the outline and a short context of the finished sections in its prompt. If the first section fails it writes everything. A failed call has no output and is not charged, so the charged calls equal the parts in the report. The message metadata names both models (`firstProvider`/`firstModel` and `provider`/`model`).

### Deep research: report fallback, language, length, smaller report, narration (2026-12-17, ADR-307 addendum)

1. Both models fail: with no written section the writer stores an organised source list in the chat message (state PARTIAL, `partialReason: 'sources-only'`): grouped by source type, each with link, label and a short plain note. The write-back is `FAILED`, so `settlementOf` RELEASES the count and the price; the list is NOT saved as `reportMarkdown` (that would CONSUME). With written sections the partial report is delivered as `WRITTEN` + `partial` (consumed).
2. Language: the job language is the user's message language (script plus Latin stopwords, last 3 user turns when the message is a link only); an explicit "answer in English" wins. It is sent at start and kept in the card metadata (`deepResearch.language`), which beats the planner's language at write time.
3. No model picked: picked, then the thread's preferred or last model if usable, then the admin writer list.
4. Preflight reply adds `size`, `reportWords`, `reportLength`, `smallerReport {reportWords, estimatedTokens, fits}|null`, `options {otherModels[]}|null` and the warning `SLOW_STREAMING` (measured tokens per second of the model's recent long answers, never from model text). The AUTO suggestion embeds `deepResearchSuggestion: {suggested, preflight}`. The 429 `DEEP_RESEARCH_ALLOWANCE_TOO_SMALL` carries the same options.
5. Send fields: `smallerReport?: boolean`, `focus?: string` (300 chars max), on chat and every surface; focus goes to the research start body, the smaller report to the writer (fewer sections, `deepResearchReducedReportWords`).
6. Length per plan size: `deepResearchReportWords` (Standard) and `deepResearchReportWordsLarge` (Large), 2,000 to 6,000 words.
7. Narration: card metadata `deepResearch.narration {key, params?}` with keys `deepResearch.stage.planning|searching|reading|noting|writing`; set at start and while writing (no progress events exist during research).
8. Job without a model (page start or chat): `model` is optional end to end in research-service (`startDeepJobSchema`, internal start, job row, evidence `model: null`). The writer then uses the thread's usual model if still usable, then the admin writer list. The sources-only message is written in the report language from a 13-language table (`deep-research-sources-only-text.constants.ts`, English fallback). The job page already lists its sources with `reportMarkdown` null, so nothing is saved for a sources-only job.
9. Fixed text in the report language: every sentence code writes into a Deep research message (part headings, coverage line, partial note, "address removed", read-how and ownership words, failed text, sources-only notice) lives in one 13-language table, `DEEP_RESEARCH_REPORT_TEXT` (`deep-research-sources-only-text.constants.ts`), English fallback; a guard test checks every language holds every key. Nothing parses these words back (the card and job page use job fields and `partialReason`), and the export adds no headings.
10. Sources-only is never counted (2026-12-18): every path that ends a job with the organised source list and no model result writes back `FAILED`, so research-service RELEASES the count and any paid dollar (auth-service refunds once, idempotent on the request key). That is the report writer (both models failed) and the surface card of Compare and the lab when a gate refused the run (`RUN_REFUSED`: a spent model allowance, a changed plan). The card keeps its sources as a PARTIAL message with `partialReason: 'sources-only'` and a redelivered event re-sends `FAILED` from that marker, never a written report. Before this fix the refused surface card wrote back a partial `WRITTEN` result and the job's count stayed used. The sources-only notice and the refused card text end with `notCounted` in all 13 languages (not counted against the allowance, any payment refunded). A real partial report (some sections written) still counts.

## Update 2026-12-17 - Deep research writer checks the allowance

`DeepResearchModelRunnerManager` asks `AccessControlService.hasTokenQuotaRoom` before every report writer call (prompt estimated at 3 characters per token plus the output cap). With no room it throws the 429 `DEEP_RESEARCH_ALLOWANCE_TOO_SMALL`, which the writer already turns into a partial report, so a Free job stops at its daily limit instead of passing it (rule 46).

Research-service checks the report allowance for page and API starts through the service-token route `POST internal/chat/deep-research/preflight` (`ChatInternalController`, the same `DeepResearchPreflightManager.assertCanWrite` a chat start runs).

## Update 2026-12-18 - budget on the Deep research send (ADR-311)

`budgetMicroUsd` is forwarded on every Deep research surface; the CONSENT answer returns the budget terms for the picker (the range only: a `marginBps` an older release sends is removed). See [ADR-311](../13-adr/adr-311-a-deep-research-is-bought-with-a-budget-and-stops-at-its-money-cap.md).

2026-12-31: every Deep research body also takes `deepResearchOptions` (the quoted option lines, shape checked only) and
forwards them as `options` with the budget; auth-service refuses a line that is not offered at that price.

## Update 2026-12-18 - The writer's credit allowance is checked before any search

Production job (Free plan): the search ran (153 sources, vendor money spent) and the report was then refused with `PAYG_FREE_ALLOWANCE_EXHAUSTED` because the free credit-model requests were used up. The writer is the user's chosen model and counts against the user's own limits (owner decisions 5 and 7), so the start now refuses what the write would refuse.

- `DeepResearchPreflightManager.assertCanWrite` (chat starts, surface starts and the research-service page and API start all run it) calls `assertAllowanceOpen` after the model and plan check and before the token estimate. It reads the user's wallet from auth-service (`GET /api/v1/internal/credit/wallet/:userId`, service token, `DeepResearchWalletClient`) and asks `writerCreditRefusal` (a pure rule that mirrors auth's reservation order, ADR-142: a capped plan with no purchased credit is counted first, otherwise the wallet and then the free requests). The read holds, counts and deducts nothing; the token chokepoint is untouched.
- A definite refusal is 429 `DEEP_RESEARCH_WRITER_ALLOWANCE_EXHAUSTED` (message key `deepResearch.writerAllowanceExhausted`, `details.reason` the billing code, `PAYG_FREE_ALLOWANCE_EXHAUSTED` or `PAYG_CREDIT_EXHAUSTED`). It comes before research-service is asked, so no job row, no count and no search spend.
- Never refused: an included (exempt) model, an administrator, a plan with no credit metering and no cap. A wallet that cannot be read (auth-service down, odd reply) is logged and the start goes through: the reservation at the write step stays the one gate, and its refusal still ends the report as before. Known limit: the check needs at least one free request or some credit, not enough for a whole report, and it uses chat's list of credit connectors (`isCreditSpendingProvider`) rather than auth's live connector policy.
- No new setting: the wallet read reuses `chat.deepResearchStartTimeoutMs`.

## Files from chat (ADR-318, 2026-12-22)

`modules/file-turn` turns `turnIntent.file` into work. The end-to-end picture is in
[file-studio-architecture](../03-architecture/file-studio-architecture.md); this is chat's part. Not deployed.

**Order inside `FileTurnManager`**

1. An answer to what chat asked last: yes or no to a delete, the right to use a video, a password, a missing format.
2. Without a file intent, the older archive (ADR-312) and link (ADR-315) steps, as before.
3. The sources: named, attached now, newest file, newest link, last answer. Text pasted in the message counts too.
4. Refuse, ask one question, find, delete, send, or hand each format to its lane.

| Class                    | Does                                                                                                   |
| ------------------------ | ------------------------------------------------------------------------------------------------------ |
| `FileRefsManager`        | Gives every file, link and answer a handle; builds the manifest routing sees (names and types only)    |
| `FileDispatchManager`    | Plans each format with `routesFor`, asks or refuses in words, hands the rest to the maker              |
| `FileMakerManager`       | Makes the planned files and names every one that is left; gives a writer its order                     |
| `FileChainManager`       | Makes one file in several steps under one slot, and removes what was made on the way                   |
| `WrittenFileManager`     | Turns a writer's text into the file, then has the worker put on the lock, the pages or the size        |
| `OfficeEditPlanManager`  | Asks a model for the list of changes to a Word, Excel or PowerPoint file; the worker applies them      |
| `PlatformFileManager`    | Asks for the right to use the media, gets every link in every asked type, adds a short summary         |
| `FileHelperModelManager` | The model calls of a file step (edit plan, video summary), charged to the user like an answer          |
| `FileLibraryManager`     | Search, delete card, send card                                                                         |
| `SurfaceFileTurnManager` | Decides if a send on Compare, Consensus, Escalation or a lab is file work and queues it as a chat turn |

**How a change to an Office file is planned (`office-edit-plan.utility.ts`)**

- The model is told today's date, so "next month" has a meaning, and that a new row or column needs no values. An empty
  plan is only for what the program cannot do or what the file does not hold.
- A workbook is shown by address (`B2="1500"`), with the first free column and row of each sheet, from
  `AttachmentInfoClient.cells`. When that read fails the plain text is used, as before.
- Rows and columns are deleted, never overwritten with "removed". The plan says what stands in each one (`was`) and whether it
  is the thing named (`same`). Then a second question that shows only the request and the lines about to go must say yes to
  every one (`removalQuestion`): asked for coffee, a planner took the tea row. No clear yes, no file. The reply names what went.
- Each `set_cell` says what the cell holds now (`was`). A plan that is wrong about it is refused and the next writer is
  asked: a miscounted address never overwrites another cell. So is an amount alone in an empty row that nothing names,
  unless the person named that cell, and a formula in an appended row, which would stand there as text. A total whose range
  holds its own cell is refused as well (`countsItself`): a new row goes above the total or below everything.
- A new amount right under the rows a total counts goes into that total (`withGrownTotals`), as Excel does it by itself: a model
  forgets it about one time in three, and the sum would be wrong in silence. Rows that already held something stay left out.
- An edit that writes what is there already is dropped (`isIdleEdit`). When nothing is left ("make the total bold" in a workbook,
  which the engine cannot do), the reply says that nothing was changed; the same file never comes back as if it were done.
- The reply names the changed cells, at most 6: ``Changes: `B7 = 250`, `B8 = SUM(B4:B7)`.`` (`changedCells`). They are shown as code,
  so nothing in a cell can become a link in the chat.
- When the file does not hold the place the request names ("change travel to 90"), the reply asks which text or cell to change.
  It does not say "try again", because that would not help.
- Before the plan goes to the worker, null becomes an empty cell, a plain sum written as a value becomes a formula, and
  keys the worker does not know are left out.

**How a file is made (`file-route.utility.ts`)**

- One rule: a way is taken only when every asked operation has a place in it and every source is read by it. What one
  engine cannot do alone is chained: a job before (pages, columns, unlock), the lane, a job after (merge, watermark,
  smaller size, password last). An operation or a source with no place is named in the answer, in 13 languages, with the
  types in which the whole request works.
- PDFs and pictures "made" into one PDF with a merge are joined as they are (`joinsPages`), never written again.
- Several sources: one job if the engine takes them together; for a merge each is brought to the type and joined there;
  otherwise each is made. Files only a writer can make come one at a time and the others are named.
- CREATE from a source is written by a model from its text. Only joined photos, a comparison and letters are made by a program.
- A table is changed by data operations or by replacing exact values that occur once, never typed again. A translated
  table goes through a workbook so every cell stays.
- A translation is sent the first of the admin's writers that is available; with none it is refused before a slot is taken.
- A writer that stops for length goes on where it stopped, like a long answer (ADR-231). A file that is still cut,
  or a new version of a source longer than a model is given, is refused and says why.
- Every job of a turn has its own `operationIndex`, the second try with OCR too, so a repeat finds the right job. The
  allowance slot goes with the last job (`holdId`).
- A change of the wording beside a type or an operation ("change the tenant and lock it") is done first, then the rest.
  Routing says so with `changesWords`. With `mayChangeWords`, or a verb of change in the message, one small question
  to the helper model settles it. The answer names every operation done, the wording change included. A file sent in
  its own type and in another ("change 12 to 15, pdf and word") is the edited file in both, never the original. A pack
  ("add eggs and zip it") says `changesWords` too; a text file that only a writer can change is packed as it is and the
  answer says the text was not changed.
- An edited file keeps its name. Subtitles added to a video are a soft track, and the answer says that.
- "Make the text selectable" on a scan makes a searchable PDF with OCR; the pages keep their picture.
- A file still inside an archive ("take out the csv and make it excel") is taken out first (`archived-source.utility.ts`):
  the named one, else the ones of the wanted type's kind, else the only one that can become it. Several that fit are asked about.

**Rules**

- A password is masked before any model reads the message and sent as `secrets` beside the operation. It is never stored.
- Short numbers, plain words and values given without a label count as passwords too, for every file type and language.
  A password the user wants to read in the file (a Wi-Fi sign) is content: the writer gets it as written. A lock that
  routing missed is added, and a new password that could be a remark is asked for in quotes.
  The words beside a lock ("lock with abc 123") are read as the password (`bare-lock-value.utility.ts`). The comma or full
  stop of the sentence is never part of it. After "lock with" a value of letters and digits is a password from 4
  characters ("xl-91"), from 6 when no lock word stands before it; beside a file a number right after a lock word
  ("pdf مقفول 3131") is one too.
- Files of one name in a list to choose from ("which one?", found files, the delete question) get the day, then the size, then
  the age, only as far as needed to tell them apart (`fileLabels`, 13 languages).
- A cut names the part that is left ("0:10–…"). A place or an object after "password" ("on the file", "protect it") is
  never taken as the password.
- Only a plain agreement is a yes. A condition, a denial, a question, another type or an unknown word is not, so no
  right is recorded and nothing is deleted on doubt. A message that does not answer the open question replaces it.
- Pasted text goes into the file as pasted; only a sentence at its start or end that is recognised as the request is left
  out. With nothing pasted the earlier message that is plainly material is used, else chat asks for the content.
- Platform links: all links and types are handed back up to `chat.platformMediaMaxFiles`, the rest is named. A trim or a
  type live-service does not make is done on the fetched file, and is checked before anything is fetched.
- A lane that is switched off is known from `GET files/transform/capabilities`, kept for 60 seconds. An unknown answer means on.
- A pair the matrix does not have is refused by name, with up to six formats that work.
- A scanned PDF that has no text is tried again with OCR.
- Regenerate raises a counter that is part of the allowance key, so it counts as a new file; a redelivered event does not.
- The delete token stays in Redis and is taken once. Chat never prepares or confirms a delivery: the browser does.
- Repair, the judge and critic, and the lanes of a Deep research run do not run the file turn.
- **A connected platform comes first.** When the user has a platform connected and the turn is that platform's job, the file turn steps aside
  (`PlatformFirstManager`, called once from `FileTurnManager.handle`, so every surface and `claims` agree, rule 59). It does so when the message
  has no attachment, link or stored file of its own and wishes no document (a made or converted file in a format the document maker supports;
  "js" is none, a PDF is one), and any of these holds: the message names the platform, the latest answered turn used its tools
  (`metadata.pluginCalls`, language-neutral), or it carries a platform action or object word (commit, push, branch, repo, issue and their
  Arabic, Spanish, French, German, Portuguese, Italian, Turkish, Russian, Chinese, Japanese, Korean and Hindi forms, in
  `chat-messages/constants/platform-first.constants.ts`). A wish for a plain text file is left to the platform only for an action word.
  The turn then goes on as a text turn: the file reading is dropped, a routed document maker is replaced by the first admin chat writer,
  and the platform tools and approval card answer it. No model call of its own: it reads routing's existing reading and the cached platform
  list (one plugin-service call per cache window, only for a file turn that would act with no source of its own).
- **A short follow-up keeps the platform.** "Try again" or "yes, do it" names no platform, so `PlatformNeedManager` also asks its planner when the
  answer before used a connected platform (`TurnTexts.previousPlatforms`, from `metadata.pluginCalls`) and tells it which. The planner still decides.

**A surface send, a restart, Stop**

- A surface asks `FileTurnManager.claims`, which runs the turn and stops where the work would start (`startFileWork`).
  File work is stored as a user message, published as `message.routed` with `fileTurnOnly`, and the send answers
  `fileAnswer: true` at once. If the broker refuses, the message gets an honest answer in the same request.
- The surface waits `chat.surfaceFileReadWaitMs` for routing's reading. Routing gives up after 2.5 seconds. Without a
  reading only a message with a link or a file asks the older planner. Words alone never decide that a message is not
  file work.
- A turn delivered again after a restart looks up the job of its reservation and hands over that file. If the first run
  may still be alive it waits (`chat.fileRepeatMaxWaitMs`), then makes the file or says it could not be finished.
- The last converter step of a turn carries the number its slot was taken under, steps before it the next numbers. When
  the counted file exists but its answer was lost with the process, `GET files/transform/finished` gives it back.
- A file that cannot be looked up because file-service is away stays in the list (`away`): the turn says the service is not
  available. It is never asked for again and never replaced by a new file.
- Stop aborts the service call that is running and gives the slot back as `CANCELLED`. Formats that were ready are kept.
- A Stop pressed before the turn reaches chat-service is carried for 120 s (`STREAM_CANCEL_CARRY_TTL_SECONDS`); routing's
  reading takes up to 25 s, and the old 20 s let the turn run on. A Stop that arrives as a job ends gives the finished file
  (`FileTransformClient` asks `files/transform/finished` first). A kept file beside a stopped format says "stopped" in the
  reply (`stoppedPart`).
- Names: a joined file is `merged`, a pack of several files `archive` (both in the chat's language), a translation
  `<name>-<language>`; any name the plan already carries wins.
- Progress: `reading`, `making`, `checking` are stages `file-turn:<step>` of the runtime progress stream (13 languages); no
  new event type. Starting file work clears the narration log; a `FILE` turn says "back to the model" only when a writer runs.
- Doubtful cells (`numbersToCheck`) are in the reply text only. The text is stored; the card does not repeat them.
- Each output format is one call to file-service, so a slow format never loses a finished one. All of them share
  `chat.fileTurnMaxWaitMs`.
- file-service counts the files it makes: chat sends the slot as `reservation`, or `null` when the bytes only feed a
  later step. A refusal comes back as `planLimit`; `window: HOUR` means too many failures, not a used-up day.

**Metadata on the reply**: `fileTurn`, `fileTransform.results`, `fileDelete` (`NEEDS_CONFIRM`, `DELETED`, `PARTIAL`, `FAILED`,
`EXPIRED`, `CANCELLED`), `fileSend` (`fileId`, `channel`, and `filename` to show before the first click) and
`deliveredFileIds`.

A picture, video or sound the chat generated is a source like an upload: `file-candidates.utility.ts` reads it from the
message and `GeneratedAssetClient` asks image-service for its stored file (`/internal/{images,videos,audio}/:id/stored-file`).

| Setting                            | Default | Bounds            | What                                          |
| ---------------------------------- | ------- | ----------------- | --------------------------------------------- |
| `chat.fileTurnMaxWaitMs`           | 540,000 | 30,000 to 590,000 | One turn's wait for its files, all formats    |
| `chat.fileRepeatMaxWaitMs`         | 300,000 | 10,000 to 590,000 | A repeated turn's wait for the first run      |
| `chat.surfaceFileReadWaitMs`       | 4,000   | 1,000 to 25,000   | A surface's wait for routing's reading        |
| `chat.fileTurnMaxItems`            | 12      | 1 to 60           | Files and links of the chat shown to routing  |
| `chat.platformMediaTimeoutMs`      | 200,000 | 30,000 to 290,000 | Wait for audio or video of a platform link    |
| `chat.platformMediaMaxFiles`       | 4       | 1 to 10           | Files fetched from platform links per message |
| `chat.fileEditPlanMaxChars`        | 20,000  | 1,000 to 200,000  | Text of an Office file the edit planner reads |
| `chat.fileEditPlanMinOutputTokens` | 1,500   | 200 to 8,000      | Room for the planner's answer                 |
| `chat.projectWriterMaxRounds`      | 6       | 1 to 20           | Calls to the writer for one project ZIP       |

## Linked and attached files (ADR-315)

This step is one lane of the file turn above, and still runs by itself when routing sends no file intent. A message with a link or a file, or a short follow-up to an earlier one ("png please"), asks a planner model whether
the user wants that file back. If so chat-service calls file-service `POST /internal/files/deliver` (and file-generation-service when the type
must be rendered) and replies from the result, with `metadata.deliveredFileIds`. Timeouts and the fallback size are
`chat.linkFile*` settings.

## Platform connections in every chat mode (2026-12-23, ADR-324)

A message that needs a platform no longer needs an `@`. `PlatformNeedManager.prepare` runs where the context is built (normal chat in `ChatMessagesService.assembleRoutedContext`, every other mode in `ChatContextGatewayManager.build`), so every surface decides once per message (rule 59).

- **Decision.** Candidates come from plugin-service (`PluginConnectPort.candidates`, cached `chat.platformCandidatesCacheSeconds`). No candidates, a message too short, or no cue (a multilingual recall net in `platform-need.constants.ts`, never the decision) means no extra model call. Otherwise `ResearchGateService.askPlanner` (the admin planner chain) answers `{use, connect}`; `guardPlatformVerdict` drops any slug it was not offered. The decision is cached per user, thread and message so Escalation tiers and Compare lanes do not ask again. The planner chain skips non on-prem models on a local-only turn, and a local-only turn reaches no tool and no card.
- **Connected platforms** become `pluginRefs` with `platformAuto: true`; the tool lists offered are capped by `chat.platformToolsPerTurn` (READ first). An `@` mention still wins and skips the step.
- **The pause.** One not-connected platform: `PlatformConnectManager.connect` creates the card (`PluginConnectPort.create`), emits `PLUGIN_CONNECT_REQUESTED` (field `pluginConnect` of the stream payload), then polls `wait` in 20 s slices up to `chat.platformConnectMaxWaitMinutes` (or the request's own deadline). Nothing is held while it waits: it runs before any paid call, so no credit hold or generation slot is open. Stop ends the wait (`openCallStop`); three failed waits in a row end it as unavailable. One shared wait per user, thread and platform serves every lane. `PLUGIN_CONNECT_RESOLVED` closes the card.
- **Outcome.** CONNECTED: the platform is added to the turn's tools in the SAME turn, with a notice. DECLINED, EXPIRED or unavailable: the model answers without the tool, is told plainly not to claim it read or changed anything, and the answer carries a `pluginNotices` entry (stored on the message metadata, so a reload shows it). Stopped: the turn starts stopped. plugin-service down: the turn is exactly what it was.
- **Surfaces.** Tools and the card on `PLUGIN_TOOL_SURFACES` (chat, Compare, Consensus, Escalation, Decompose, Best-of-N, Pipeline, Cost-Ensemble, Role Pack). Repair, Verify, the judge, the critic, the coding agent and Deep research get none. A WRITE asks the consent card as before and runs once per run through the existing `pendingKey` and call id.
- **Settings.** `chat.platformToolsPerTurn` (40, 1 to 64), `chat.platformCandidatesCacheSeconds` (30, 0 to 300), `chat.platformConnectMaxWaitMinutes` (12, 1 to 65). The master switch and the request lifetime are plugin-service's `connections.*`.
- **Known gaps.** A turn with only a notice (declined) answers through the buffered path, so it does not stream. A model that cannot call tools gets the platform's data only through the existing `@` fallback; the answer does not yet say which model replied.

## Run id, cards flag, pause limit (2026-12-23, K-FIX worker KA)

- **`runId` (B1):** every plugin invoke carries one run id for the whole user request. Normal chat uses
  `routedRunIdOf(payload)` = `runIdOf(messageId, requestedAt ?? timestamp)`: `requestedAt` is the moment the sender published the
  request (routing copies it from `message.created` onto `message.routed`), so Regenerate and edit (a new event) get a new
  run and a redelivered `message.created` (same event, routed again with a new `timestamp`) keeps the same one; an older
  routing-service sends no `requestedAt` and `timestamp` stands in; the lab gateway uses
  `runIdOf(latest user message id)`. Each `PluginToolLoopManager.run` has its own owner id and counts an ordinal per
  tool; the resume after a yes reuses the same ordinal. Without any id there is no run tag and the call's own approval
  stands. Details: [service guide: plugin](service-guide-plugin.md) "The run ledger".
- **`platformCards` (M3):** an optional boolean on the send body. Only `true` lets a turn wait on a connect or approval
  card; a client that never sent it gets its answer at once with the notice (connect: `PLUGIN_CONNECT_UNAVAILABLE`,
  approval: the change is not made). The flag is stored in the user message metadata, so Edit and Regenerate (which send
  no such field) read it back from the stored message.
- **Taint from the start (H5):** a turn that already holds outside text (research evidence, files, attachments, link
  transcripts, workspace citations, cross-thread selections, an earlier answer that used plugins or research) starts
  tainted, so every change asks again.
- **Decision cache (M2):** the connect decision is cached per user, thread, message id and a hash of the words; an edit is
  decided again, and a Stop, a missing list or planner, or an outage is never remembered.
- **Stop (L1):** Stop ends the card wait at once, and a yes that arrives after the Stop runs nothing.
- **Pause limit (M9):** `PlatformPauseLimiter` caps answers waiting on a card: `chat.platformPausesPerUser` (default 3, 1-20)
  and `chat.platformPausesPerReplica` (20, 1-45). Over the limit a connect card is not raised and an approval is refused
  with `PLUGIN_CONSENT_UNAVAILABLE`.

## Outside text never reaches an "Always" write without a card (2026-12-23, K-FIX KD)

- **One shared flag (N1).** `AssembledContext.pluginTaint = {tainted, calls}` is a shared box built once in
  `ContextAssemblyManager` and in `ChatContextGatewayManager.build`; it survives every `{...context}` spread. Helpers in
  `utilities/plugin-taint.utility.ts`: `raiseTaint`, `markTainted`, `taintedByResponse`, `recordPluginCalls`,
  `startsTainted`, `taintMetaPart`. The flag is only raised, never cleared, within a run. Every non-READ call asks for a
  card again once it is raised.
- **Where it is raised:** search-first web results (`SearchFirstManager.injectIntoSystemPrompt`), research evidence, any
  earlier loop that ran a tool (`PluginToolLoopManager`), a step whose answer used a tool or search (every orchestration
  step goes through `ModeExecutionGatewayManager.call`, so Pipeline, Decompose, Escalation, Role pack, Verifier, Repair,
  Consensus, Best-of-N and Cost ensemble pass it on), and a long-answer continuation of a tainted answer.
- **Per source decision.** Text the user typed is clean. Retrieved memories, context-pack items and remembered image
  descriptions start tainted: chat-service cannot tell their provenance (the memory item carries no `source`), and unknown
  provenance counts as tainted. Product effect: an account with a retrieved memory or pack item gets a card for an
  "Always" write. Follow-up: memory-service returns `source` so user-authored memories can count as clean.
- **Next turn.** Every lab stores `pluginCalls` and `outsideTextUsed` in its message metadata (`labToolMetaPart`, which
  adds `taintMetaPart`); Compare lanes store their own `pluginCalls`. `startsTainted` reads these, and `searchFirst.applied`.
  Normal answers built from outside text carry the marker too (F2): `buildStoredContextMetadata` sets `outsideTextUsed`
  whenever `startsTainted(context)` (files, links, web evidence, memories), a Deep research report and its summary carry it
  (`deepResearchMetadata`), an archive reply carries it, and `usedOutsideText` also reads an assistant message with
  non-empty `fileIds`, a `deepResearch` job or `type: deep_research_summary` (rows written before the marker). A file past
  the 12 an earlier-files turn re-reads, or one that was not delivered, therefore still taints the next turn.
  A chat question answered on the agent engine follows the same rule (`outsideTextMetaPart`; agent TOOL rows by the client's rule,
  [Runtime V2 cases](service-guide-chat-runtime-v2-cases.md)).
- **Unknown outcome (N4, chat half).** A `PLUGIN_RUN_OUTCOME_UNKNOWN` answer, or a thrown call, timeout or cut connection on
  a non-READ tool, is told to the model as: the result is not known, it may have happened, it was not repeated, check on the
  platform, never say it was done. A READ keeps `PLUGIN_SERVICE_UNAVAILABLE`. Never "The tool did not run" for these.
  The same words for a change when plugin-service answers with no status and no code that is not a 4xx (`PLUGIN_SERVICE_ERROR`,
  F4); a 4xx with no code is `PLUGIN_SERVICE_REFUSED` and is a known "did not run".
- **Shared card (N6).** A lane that lost a card whose sibling ran, and a spent resume, get `PLUGIN_CONSENT_USED`, not
  "not approved". A failed wait is `FAILED` ("did not answer in time").
- **Run id in labs (N7).** `labRunIdOf(messageId)` = `runIdOf(messageId, labRun.startedAt)`: a deliberate re-run is a new
  run, a redelivery of one event keeps its run.
- **Stop with a card waiting (L1).** The plugin-loop branch of `routeProviderCall` runs under `underLabStop` when the call has
  no Stop signal of its own, so Stop ends the wait in every lab and a later yes runs nothing.
- Specs: `plugin-taint.spec.ts`, `plugin-tool-loop.unknown-outcome.spec.ts`, `lab-plugin-card-stop.chokepoint.spec.ts`,
  `managers/__tests__/chat-context-gateway-run-id.spec.ts`.

## Prompt budget and the plan's input limit (2026-12-25)

The prompt is sized to the smaller of the model's input window and the plan's `maxInputTokensPerCall` (ADR-197), less
`OUTPUT_BOUNDS_SAFETY_MARGIN`. `ContextAssemblyManager.withPlanLimit` applies it, so chat, regenerate, Compare, the labs
and the agent continuation share it (`utilities/plan-input-room.utility.ts`).

- History may use the whole room. Files (25%), research evidence (45%), context packs (10%), memories (5%) and media are
  shares of the room **less the fixed text and the user's own message**, so they shrink first. A lane's own refit, long-input
  parts and search-first results use the same room.
- The own message is never cut to meet the plan. If it and the fixed text alone do not fit, nothing is applied and
  auth-service refuses as before. A limit of 0 is refused as before. The model's own window still protects itself: a
  typed message too long for it is shortened with a notice, as before (long-input reading covers files only).
- A vendor tool that is left out is only logged (`withinPlanInput: ... off`); the user is not told.
- No limit: administrators, local providers, a plan with none, or unreadable entitlements (auth-service still enforces).
  A call paid from the user's credit cannot be told apart here (auth decides per connector), so its prompt is sized too.
- Before (live on 1.336.0): the credit hold counted a vendor tool's fee as prompt tokens, so OpenAI's 30,000 micro-USD
  code container was 150,000 tokens on a 200,000 micro-USD-per-million model, over Pro's 128,000 by itself. Now the fee
  is held as money (`toolCostMicroUsd`) and only the tool's result text counts against the limit, so such a plan gets
  code execution back when the money allows it. `VendorToolsManager` still leaves out a tool whose results do not fit.
- Not covered: a fallback from a local model to a cloud one keeps the unlimited prompt. Evidence added after assembly
  (Compare research, search-first) is not taken back out of history.

## Vendor tools: web search and code execution run by the vendor (2026-12-24)

Claude, OpenAI, Grok and Gemini can run a web search and code on their own side. One policy decides per call;
the money goes through the same hold and settle as the model call. Files: `modules/vendor-tools/` (pure policy, price, report),
`chat-messages/managers/vendor-tools.manager.ts` (reads settings, plan, wallet; fail-safe: any error = no tool),
`utilities/vendor-tools-turn.utility.ts` (the provider fields), `clients/vendor-tool-rates.client.ts` (the model's price row).

- **Where it runs.** Normal chat (send, regenerate, edit, buffered and streaming) and the lanes of Compare. Never: labs and
  their steps, judge, critic, ORCHESTRATION, Deep research, the coding agent, any local-only or privacy-mode turn, the media and
  plugin tool loops (`vendorToolsOffer: false` there), and a turn that is not an answer. Only `resolveExecutionOptions` sets
  `vendorToolsOffer: true`; `tools/__tests__/vendor-tools-never-in-research.test.mjs` guards both.
- **Who gets it.** ON for any paid plan, Free only if `chat.vendorToolsFreePlanEnabled`. A non-admin wallet that cannot cover the
  held tool money gets no tool (the answer still runs).
- **One search per question.** No vendor web search when our own research ran or was asked for, or when search-first
  asked the providers (`ownSearchRan`, a timeout included). Code execution is independent.
- **Research off means nothing searches** ("No web research. The model answers from its training only"). The web app
  omits `researchMode` for it, so absent and `NONE` are the same: no search-first, no vendor search. A link the user
  pasted or a "crawl <url>" command is still read. A Compare run stores the research
  choice on its user message too: with research on, lanes follow "one search per question" (shared research ran: no
  lane searches again; AUTO that searched nothing: each lane may, within its own hold).
- **Connected-app turns** (`pluginRefs` or platform notices; the words name private things): no vendor search ever, and
  no automatic search-first. Only a search mode the user picked by hand runs, without quoted or code spans, paths,
  file names, ticket keys and numbered slugs; a private name that is a plain word cannot be recognised.
- **Honesty note.** A routed answer on Claude, OpenAI, Grok or Gemini is told to claim a tool only when its result is
  part of the reply, that without a code tool it cannot run code, and, with research off, that it cannot search.
  Code: `utilities/turn-web-search.utility.ts`.
- **Price.** The model's own row in routing, read through the internal costs endpoint: `searchCallPerUnitMicroUsd` for search
  and `codeRunPerUnitMicroUsd` for code (its own column, apart from `toolCallPerUnitMicroUsd`, which prices plugin tool turns).
  No row, an unpriced or fallback row, or an unreachable routing = the tool is NOT sent. A rate of 0 is a KNOWN zero (priced,
  sent); null is "no price" (refused). Seeded in v22 (`model-cost-seed-tool-rates.constants.ts`), micro-USD per use. Search:
  Claude 10000, OpenAI 10000, Grok 5000, Gemini 3.x 14000. Code: Claude 4167 ($0.05 per container hour, 5-minute minimum,
  rounded up, monthly free hours ignored), OpenAI 30000 (1 GB container, $0.03 per 20-minute session; the notes conflict on the
  5-minute minimum, so the full session is held and settled), Grok 5000 ($5 per 1,000 calls), Gemini 0 (tokens only). No
  chat-side margin: auth settles at the row rate.
- **Code billing.** Per use (Claude alone, Grok, Gemini), per container session (OpenAI: one session per answer, however many
  runs, and the container size `memory_limit: "1g"` is named in the request), or free (Claude when its web search or fetch,
  20260209 or later, rides in the same request: held 0, settled 0). `VendorToolBilling` is carried in `vendorToolsPlan.codeBilling`
  and remembered per hold (`codeBillingByHold`) so `finalizePaygHold` counts the vendor's report that way.
- **Hold and settle.** `reservePaygHold` adds `vendorToolsHoldTokens` (the result text the uses may add) to the prompt
  side and sends the fees (price x max uses, searches and code runs together) as money in `toolCostMicroUsd`; auth holds
  model cost plus fees, so a full-length answer with two searches keeps both fees. `finalizePaygHold` sends no tool money, only `searchCalls` and `codeRuns` (never inside
  `toolCalls`, which stays plugin function turns) from the vendor's real report (Claude `server_tool_use`, OpenAI/Grok `server_tool_usage`, Gemini grounding evidence). Compare lanes size the
  caller-supplied lane hold the same way (`reserveCompareLane`).
- **Vendor refuses a tool.** HTTP 400/403/404/422 naming a vendor tool = `ProviderVendorToolRejectedException`; the one retry
  (`providerRetryPlan` -> `dropVendorTools`) runs the call again with `vendorToolsOff: true` and a new hold.
- **Sources and trust.** Vendor sources are sanitised (http/https only, bounded, control characters removed, deduped, capped by
  `chat.vendorToolMaxSources`) and stored in `metadata.vendorTools`. Page text the vendor fetched is outside text: the message
  gets `outsideTextUsed: true` and `vendorTools` is in `PLUGIN_OUTSIDE_TEXT_KEYS`, so the next turn starts tainted (no "Always" write).
- **A hold that takes no money** (charging off, or a connector not billed in credit). After the answer the vendor's fee for the calls it reported is sent to auth
  `platform-cost` and counts toward the monthly money limit. With a metered hold only the settlement counts it.
- **Settings** (group "Vendor tools"): `chat.vendorToolsEnabled`, `vendorToolsFreePlanEnabled`, `vendorWebSearchEnabled`,
  `vendorCodeExecutionEnabled`, `vendorWebSearchesPerAnswer` (3), `vendorCodeRunsPerAnswer` (2), `vendorToolResultTokensPerUse`,
  `vendorToolMaxSources`, `vendorWebFetchMaxContentTokens`.
- **Per vendor.** Claude: web search + web fetch (fetch follows the search switch; tokens only) and code on the native cached body
  only (`anthropicPromptCache`), else not sent. OpenAI and Grok: Responses API server tools. Gemini: `google_search` and
  `code_execution`, both when both are allowed (Google documents the pair; a model that refuses it gets the one retry
  without tools; no live call made). `url_context` left out, unverified. Not resumed: Claude `pause_turn`. Code-run output files are not fetched (rule 73).
- **Settlement dependency.** `codeRuns` on the finalize call and `codeRunPerUnitMicroUsd` in auth's rate read must exist in
  `@claw/shared-entitlements` (`PaygFinalizeCalls`, `PaygMeter.finalize`) and auth-service credit settlement; until they do, chat
  carries the field as `VendorFinalizeCalls`, and `tools/__tests__/vendor-tools-code-run-settlement.test.mjs` fails so code never
  ships unbilled.
- **Specs.** `vendor-tools/utilities/__tests__/*`, `vendor-tools-turn.utility.spec.ts`, `__tests__/vendor-tools-chokepoint.spec.ts`
  (buffered wiring, hold sizing, settle, retry, Compare lane), `provider-http-failure.utility.spec.ts` (rejection),
  `chat.settings.spec.ts`; routing `model-cost-seed-tool-rates.spec.ts`.

## What a single clip request passes on (2026-12-24)

`VideoGenerationManager.buildRequest` sends image-service the length, shape and size exactly as the user wrote them
(`readVideoRequest`: "480p", "1080p", "4k", "1280x720" in any script become `heightPixels`), and the `generate_video` tool takes
`heightPixels` 480, 720 or 1080. Before v1.335 the size was read and dropped, so "480p" was filmed and priced at 720p. A size no model
offers is refused in words by image-service. The planner prompt carries `RESEARCH_PLANNER_MEDIA_RULE`, because its shown thinking
said "I cannot generate video files" while the clip was being filmed.

## Video projects from chat (2026-12-24)

"Make a video about X" becomes a project when routing marks the turn VIDEO with `turnIntent.media` and the admin switch
`media.video.projectsEnabled` is on (seeded OFF; projects off or image-service down means the single-clip path runs).
`VideoGenerationManager.makeVideo` decides which path runs. Built and type-checked, run only in unit specs.

- **One clip or a project.** One filmed scene that fits one vendor clip is one clip of exactly the asked seconds, size and
  shape (the text reader first, else the router's `media`). `VideoProjectDispatchManager.dispatch` is called only when:
  `media` names a voice over, music or a drawn look (`asksBeyondOneClip`); the shot planner answers `"scenes": "several"`
  (no answer or an odd one means one); or image-service refuses the clip length and it is above 3 s (`isTooLongForOneClip`,
  so the model's own limit and the admin's decide, with no copy of the numbers in chat).
- **The `generate_video` tool** (a chat model calling it, also the direct final-step path). The clip takes the user's own
  seconds, size and shape (text reader, else router `media`), because the model may omit them and its schema only carries
  4 to 8 seconds. `fromToolCall` turns the call into a project for voice over, music, a drawn look, `scenes: "several"`
  (the calling model says so) or more than 15 s; the model is handed the planned or refusal sentence, one project per
  answer. When the user picked the calling model by hand (manual mode, their own Compare lane, or a lab's final step), that
  model writes the storyboard (`toolDirectorModel`, held and settled like an answer; a Compare lane has its own request id). In
  Auto, or when a substitute answers for a failed pick, the admin planner chain writes it. Projects off means the clip.
- **A refused request charges nothing.** Before the storyboard (and before the paid vision read of a picture edit) chat asks
  image-service `POST /api/v1/internal/content-check` about the user's own words and pictures (`readContentPrecheckRefusal`).
  A refusal is the same translated notice and no paid step runs. If the route cannot be reached the turn goes on: the media
  route still checks the final prompt or storyboard.
- **Length of a project.** A writer told "about 5 s" can give two shots of 3. With a length named, the writer is allowed at
  most `floor(seconds / 3)` shots and `fitStoryboardSeconds` moves seconds until the total is exact, never below 3 s or the
  time a spoken line needs. When that still misses, the reply says the real length (`VIDEO_LENGTH_NOTES`, 13 languages).

- **Who writes the storyboard.** `video-director` builds the prompt and checks the reply; the model is the user's own chat model
  (`buildDirectorModel`: the model picked for the thread in manual mode, `pickedModelPart`, from the first message on; else the thread's last
  chat answer, which is Auto's pick) through `ChatExecutionManager.callProvider`,
  the same chokepoint and hold as a chat answer, one hold per call (`video-director:<uuid>:<n>`, one per routed turn and Compare lane, so a regenerate is
  billed as its own; a redelivered turn names the same hold and is not billed twice, the turn's charge claims see to it).
  Any provider (Claude, GPT, Gemini, Ollama) goes through the same call. An Auto thread with no chat answer yet, or a model that gives nothing
  usable, falls back to the admin planner chain (`ResearchGateService.askPlanner`). The director rules allow a real person but never sexual
  content, never anyone under 18 in a sexual or harmful way.
- **Price and permission before the user's model writes (2026-12-25).** With a director, chat first asks
  `POST internal/video-projects/preflight` for each look. A refusal (plan, credit for the clips alone, the free video's limits) is
  answered at once: no storyboard, no charge. `ownWriter: false` (the longest video that could come out, with voice and music, is
  not surely covered) or no answer (an image-service without the route) hands the story to the admin planner, so a user never pays
  for the plan of a video they do not get. Without a director nothing is asked.
- **A story that comes to nothing (2026-12-25).** The platform pays when the fault is ours: the reply could not be read
  (`INVALID`, `UNAVAILABLE`), image-service refused the story by its schema, rules or limits (invalid storyboard, too long, a
  wallet that moved), it failed, or the content check could not answer. Chat then asks `POST internal/credit/job-refund`
  (reason `NO_FILE`) for the director's holds and never counts those calls on the plan (`director-charges.utility.ts`; plan
  tokens are counted only after the outcome). The user pays, as for a refused chat answer, when the writer itself declines
  (`REFUSED`) or the content check refuses the words (`CONTENT_NOT_ALLOWED`).
- **The hourly limit on lost stories.** At most `chat.videoStoryRefundsPerHour` (default 3) lost stories per user are given
  back in an hour, counted under one database lock per user (`video_story_refunds`). Past it, or when the count cannot be
  read, nothing is refunded: the story is counted like an answer and the reply says so, with no single clip after it.
- **A refund that gets no answer** stays `PENDING` in `video_story_refunds` and is sent again with the same hold ids every
  `chat.videoStoryRefundRetryIntervalMs`, at most `chat.videoStoryRefundMaxAttempts` times; then it is `FAILED`, logged, and
  settled by hand. auth-service books a hold once, so a repeat moves no money twice.
- **A process that dies while writing.** The ids are written to `video_story_refunds` as `OPEN` before each paid
  director call. A kept story deletes the row; a lost one turns it into `PENDING` under the limit's lock. A row still
  `OPEN` after `chat.videoStoryRefundAbandonedAfterMs` (default 15 minutes) is taken up by the same sweep, counted
  against the limit like any lost story.
- **A create that gets no answer.** The project may exist, so no single clip is made. Chat asks
  `GET internal/video-projects/by-key?userId=&idempotencyKey=` and shows that card; if none is found the reply says it could
  not confirm the video and the story is treated as lost. The create call names `startBy`, so a project saved after
  chat stopped waiting never starts by itself.
- **The writing is outside the card price.** When the user's own model wrote the story, the reply says it is charged like a
  chat message on top of the video price.
- **What the drawn-video prompt asks for.** Show the subject: name the concrete thing in each heading (the worker picks a picture from those
  words), use `steps`, `list`, `compare` and `quote` where they fit, a different `move` each scene, and, when the caller sent the default style,
  a style that fits the subject, and one emoji (`icon`) for what each scene is about, different for different subjects. With a voice
  asked, every scene has `say`.
- **Only a missing voice buys a second call** (`storyboard-gaps.utility.ts`). A valid storyboard with no spoken line while a voice was
  asked is sent back once with the reason; `betterStoryboard` then keeps the answer with more spoken lines, then more pictures. Two
  subjects sharing an `icon` cost nothing: the first keeps it, the later scene is left without one. A missing `icon` is never re-asked.
- **A plan without a voice (2026-12-25).** `director-limits?userId=` answers `voiceIncluded: false` for a Free account: no spoken lines
  are asked for and no repair is paid, while create still receives `voice: true` so image-service can say so.
- **Refusals.** image-service creates the project (`POST internal/video-projects`, key
  `chat:<turn key or message id>[:<lane>]:<look>`: a redelivery finds its project, a regenerate and each Compare lane make
  their own; a lane also sends `confirmFirst`, so its card shows the price and waits for Start); a Free plan that may not
  film gets one drawn retry; refusals answer one sentence in the user's language (`video-project-replies.constants.ts`, 13 locales).
  `CONTENT_NOT_ALLOWED` and `CONTENT_CHECK_UNAVAILABLE` from the shared content gate are shown as the picture-refusal notices.
- **Card.** `mediaGenerations: [{ kind: 'videoProject', id, ... }]`; the message is linked through `/api/v1/internal/video-projects/:id/assistant-message`.
  `MediaKind.VIDEO_PROJECT` is not in the tool catalog (`MEDIA_TOOL_KINDS`): only a turn intent starts a project.
- **Not built.** Attached images or files are not passed to the director as assets; `LAST_VIDEO` is ignored.

## Unconfirmed settles are kept in the database (2026-12-24)

- **Settles survive a restart (2026-12-24).** The service passes a database `PaygFinalizeStore` (`src/infrastructure/payg/payg-finalize.store.ts`, table `payg_pending_finalizes`, migration `..._payg_pending_finalizes`) to `EntitlementsModule.forRootAsync`: a settle auth-service has not confirmed is saved, reloaded at boot (`PaygMeter.onApplicationBootstrap`) and sent again, then deleted. Several replicas may replay one row; auth books a hold once. The `<service>.paygFinalizeRetry*` settings set the waits.
- **A settle never waits for a restart (2026-12-24).** `PaygMeter.onApplicationBootstrap` also starts a periodic sweep of `payg_pending_finalizes`: every `<service>.paygFinalizeReplayIntervalMs` (default 60 s) it sends up to `<service>.paygFinalizeReplayBatchSize` (default 50) settles, oldest first, that no process of this service is retrying (the ones past `paygFinalizeRetryMaxPending`, or left by another replica). A sweep never overlaps itself and stops at shutdown. A booked or refused settle leaves the table; a refused one is not sent again. Replicas that sweep the same row both send it and auth books it once.

## Use of the old engine is counted (2026-12-25)

A send, regenerate, edit or comparison from the coding agent on the old chat path adds to
`claw_chat_old_engine_agent_turns_total` or `claw_chat_old_engine_agent_compare_total`, by app and client version.
The web app is not counted: it keeps this path. A new way into the old engine must be added to
`tools/old-engine-entries.mjs`, or its test fails. How to read the counters:
[metrics and dashboards](../08-runtime-devops/metrics-and-dashboards.md).

## A plan refusal of chat media (2026-12-25)

The hint the model gets says that this kind of media needs a paid plan, that filmed video needs one even with bought
credit, and that other media may still work. It never says that no media can be made.

## Ended trial on bought credit (2026-12-25)

With charging on and bought credit left, an ended trial may send or regenerate a plain message, on AUTO or a picked model. The send
and its answer are held from bought credit; every plan feature is off for that turn (research, modes, judge), a local
model and the other routing modes stay refused (also when the thread or the first answer sets the mode), and so do the labs, the coding agent and deep research. Auth is asked on
every read, so the turn stops once the credit is spent. With charging off nothing changes. Pictures and transcription
outside chat follow the same rule: nothing on our own servers for an ended trial. Known limit: content-safety and
needs-web checks run before the hold.

Opening or branching a chat asks auth the same way (`DailyLimitService`): a thread is a free row, and each paid call in it is held on its own.

## Request helper (coding-agent runs)

On the first turn of a coding-agent run, `RuntimeV2RequestHelperManager` asks a small model what is being asked
(language, goal, deliverables, web and file needs, one open question) and adds the answer to the system prompt tail
as a labelled DATA block. The user's own words win.

- Models: the research gate's admin list (`askPlanner`). The platform pays; the user's credit is not charged.
- A local-only run stays local, and archive passwords are redacted before the request is sent.
- It is given the typed words (`metadata.clientIntent`); without them, the end of the composed prompt.
- Each field of its reply is put on one line. The wait time is also the planner's budget: the request is aborted then.
- Chat questions, messages with no words, the setting off, a timeout, an error or an unreadable reply: the run goes
  on unchanged. The helper never touches tools or permissions.

## History of a coding-agent run

The stored user row keeps the composed prompt, because the model reads it. `GET` of a thread's messages shows the
words the user typed instead (`metadata.clientIntent`, when the row is a run's and the value is under 20,000
characters), and marks each run's tool request and result rows `metadata.transcriptHidden: true`. It is applied on
read, so older threads are covered too. A client decides whether to hide the marked rows. The web transcript hides
them (`isVisibleTranscriptMessage`, applied once in `useVirtualizedMessages`, so the thread page, the in-thread Compare
panel and the Markdown export agree). A loaded page holding only hidden rows fetches the next one by itself, and a
newest row that is hidden does not re-open the waiting state after a reload. Public shares publish only user and
assistant rows, so they never carried tool rows.

## The picked reply of a comparison (2026-12-30)

With `chat.replyChoiceEnabled` on (default off), the user can pick one lane of an in-thread Compare
([ADR-351](../13-adr/adr-351-a-comparison-in-a-chat-goes-on-with-the-reply-the-user-picks.md)).

- Stored on the lanes: `metadata.replyChoice` is `CHOSEN` or `NOT_CHOSEN` (`ReplyChoiceRepository.choose`, one statement
  under the user's send lock).
- `withoutUnusedReplies` drops the `NOT_CHOSEN` rows from `findRecentByThreadId`, `findAllByThreadIdAscending`, the thread
  snapshot and cross-thread retrieval. `findByThreadId`, the user's transcript, keeps them.
- `GET` of a thread's messages adds `metadata.canPickReply: true` to the finished lanes while nothing follows them. This
  is computed on read and never stored.
- Refusals: 404 for another user's thread or a message of another thread, 403 `REPLY_CHOICE_OFF`, 409
  `REPLY_CHOICE_CLOSED` (a later message exists), 409 `REPLY_NOT_PICKABLE` (not a finished lane, or a lane alone).
- No model call and no charge.

## Picture cards (ADR-359, switched off)

`AnswerPicturesService.open` ([ADR-359](../13-adr/adr-359-picture-cards-are-our-own-checked-copies.md)) serves `POST /chat-messages/:messageId/pictures`.

- Refuses another user's message with 404. Answers `NONE`, at no cost, when the switch is off, the chat or turn is local
  only, the answer is older than `chat.answerPictures.windowMinutes` or used no pages, the plan has no helper vision, or
  no `VISION_HELPER` model can see.
- `AnswerPicturesRepository.claim` is one `UPDATE`: one tab or replica does the work, and a run older than
  `workMaxSeconds` may be taken over. `finish` writes only for the run that holds the token.
- `AnswerPicturesManager.build` runs after the reply: research-service names the pictures, file-service copies them,
  research-service says whether an address a redirect led to is allowed (`page-pictures/allowed`, no answer = dropped),
  `PictureCheckManager` has one model look at all of them, file-service keeps the allowed ones. Any failure ends as `NONE`.
- Money: `generateOnce` on `PaygSurface.VISION_HELPER`, workflow `picture-check`: held, settled on measured use, token
  quota checked and counted. The next model is tried only after a failed call, not after a slow one.
- Settings: `chat.answerPictures.*` (switch, cards, pictures checked, window, call timeout, work limit).

## Picker cost mark from the price (2026-12-30)

`listModelAccess` shows routing's `priceBand` (the model's own published price), not the stored plan class; `allowed`
and the send gate still read the class. A stand-in price shows no mark.

## Deep research: one heading per sub-question (2026-12-30)

A sub-question with many sources is still written in several passes ("X (continued)" internally);
`joinContinuedSections` shows them as one section in the stored message, the stream and the final report.

## Retired model names

A request or stored chat that names a retired Ollama Cloud model is answered by its successor from the retirement date
(ADR-338, `model-retirement.constants.ts`). The redirect reads the model fields of a request body, including repair and
manual-selection fields. A tool result (`structured`) is passed as sent, because its receipt hashes it. Two Compare lanes
are never turned into one model: the second keeps its old name and its lane reports the model as gone.

## Live text and card order of a multi-model run

Every lane streams on the thread's one channel with a `laneId`. The single chat bubble keeps each lane's words under its
own model name (`lane-live-text.utility.ts`); it never appends one lane to another, and closes a code block a lane has not finished so the next lane is not drawn
inside it. A Compare lane card shows a cost only when a price or an estimate is known, never "Cost unavailable", and
model names on lane cards and the judge ranking wrap instead of being cut. Stored lane rows carry
`metadata.parallelLaneIndex`, the pick order, because the rows are written together and their timestamps cannot keep it.

## Effort reaches the model (2026-12-30, ADR-340)

Off until an admin turns on the registry setting `chat.effortEnabled` (default off, no restart). Off: the web app hides
the choice and a level any client sends is ignored.

**When nobody picked** (2026-12-31, [ADR-358](../13-adr/adr-358-a-call-nobody-picked-an-effort-for-gets-the-lowest.md)):
every call is resolved as Instant, on every surface and in the coding agent, also while `chat.effortEnabled` is off.
Clients send no header for it. It is not stored on the message and leaves no notice. If the model refuses the word, the
answer is retried (see the Retried row) and default calls to that model leave that word out for a day. The registry setting
`chat.lowestEffortByDefault` (default on, live) turns this off; the provider's own default then applies.

Six levels can be picked: Instant (`MINIMAL`), `LOW`,
`MEDIUM`, `HIGH`, Ultra (`XHIGH`) and `MAX`.

| Step    | Where                                                            | What happens                                                                                                    |
| ------- | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Offered | `GET /chat-messages/effort-options?provider&model`               | `{ enabled, levels, applied, defaultLevel }`: what the model takes and what each pick really sends it.          |
| Carried | `X-Claw-Effort` header, `app/interceptors/effort.interceptor.ts` | The one transport for the web app and the coding agent. An unknown value counts as not sent.                    |
| Stored  | `ChatMessagesRepository` create paths                            | `metadata.effortProfile` on the USER message; regenerate and edit take the picker's current value.              |
| Scoped  | routed turns, Deep Research surfaces, Runtime V2 loop entry      | The stored value of the turn applies to every model call made for it.                                           |
| Applied | `ChatExecutionManager.withTurnEffortOptions`                     | `resolveEffort` against the connector model's `effortValues`, stepping down, never up.                          |
| Told    | `metadata.effortNotice` on the ASSISTANT message                 | `{ requested, applied }`, only when they differ; `applied: null` means the model or path has no effort setting. |
| Retried | `ProviderRecoveryManager`                                        | A refused level: one retry one level lower, then one without the field. Three attempts at most, one billed.     |

**What counts as a refusal** (`isEffortRejection`): a 400 or 422 whose readable message names reasoning, effort or
thinking; or whose redacted body names the request field (`reasoning_effort`, `output_config`, `thinkingLevel` and the
like) or the refused word itself (``unknown variant `high` ``), which covers error arrays and `detail` lists. Other 400s
are not retried. A level below the model's lowest is never made up: with nothing lower, the field is dropped.

`applied` maps each pick to the level sent (`null` = none) and `defaultLevel` is what goes out with no pick, both by
the same `appliedEffort` rule as the call itself, so the menu ticks what is billed. With no model (Auto, Compare,
labs) neither is returned and all six levels are offered.

**In the web picker** the chat composer and the nine lab pages grey the levels the picked model lacks. Compare runs
several models at once, so it offers every level and each answer card says when its model ran another one. The
Escalation lab leaves out a step that repeats the primary model or an earlier step, which the server would refuse.

**Instant** asks for thinking off where the catalog lists `none` or `minimal`. Elsewhere it takes the lowest listed
level. For Ollama nothing is sent. Instant with no effort setting on the model leaves no notice. A picked `LOW` or
higher on a model whose lowest level is above it (for example only `medium` and up) is sent that lowest level.

**Always at the default, whatever was picked:** the judge, the verify lab's grader, the long-input reader, the vision prompt
helper, the vision helper that describes a picture, the cost-ensemble classifier, the office edit plan and the platform
summary of a file turn. A pick is for the answer, not for the platform's own helpers.

**Calls for another service** (`internal/generate`, `generate-stream`): unless the caller asks to think, the model's
lowest level is sent. A refusal is asked once more without it, under its own hold (`<requestId>:no-effort`). Left alone:
caller-settled picks (Highlight), the Ollama connector (`think: false` already) and surfaces with their own Gemini
level.

The Gemini native body (files, video, audio, server tools) carries it as `generationConfig.thinkingConfig`: a level word,
or for Gemini 2.5 a token budget (`GEMINI_THINKING_BUDGET_BY_EFFORT`, from Google's mapping; not probed live).

One path cannot carry a level, so the user is told after a pick and the provider's default applies: Anthropic outside the
native Messages transport (which needs prompt caching on).

A higher level costs more tokens and can use more of the answer budget on thinking. The user pays for
that thinking on every provider; on Grok, thinking past the held room is ClawAI's cost
([ADR-357](../13-adr/adr-357-the-user-pays-for-thinking-once-on-every-provider.md).

### A tool call cut by the output limit never runs (2026-12-30)

An Anthropic reply that stopped at `max_tokens` while asking for a tool is read without its call (`toolCallCut`), so an
empty or partial input is never executed; its usage is settled. The agent loop refuses any call of a cut turn and asks
for a shorter request.

## Models a plan cannot afford (2026-12-30)

Every `message.created` and Runtime V2 AUTO start carries `deniedModels` from the entitlements `hiddenModels`
([ADR-350](../13-adr/adr-350-a-plan-shows-the-models-its-credit-can-afford.md)). The send gate and the picker refuse them through the shared access check.
The list also holds the models switched off on the plan (auth puts them on `hiddenModels`) and, added here by
`creditModelAccessFields`, the plan rows that are not for primary use, under every provider name (2027-01-01).

## Deep research: copied sources (2026-12-30)

The "Same origin as [n]" line in a section prompt is written by code from the evidence field `sameOriginAs`
(research-service). It is never read from the page's own text.

`creditUnlockedModels` travels next to it: models open only because of the user's bought credit. A routed agent run,
the automatic critic and the Deep research fallback writer refuse them.
Send, compare, judge, Deep research and the agent start accept them through the same check, and routing needs the list
so it does not swap the picked model for a cheaper one.

A platform-paid Highlight pick never uses a model only bought credit opens (ADR-350).

**Models chat-service picks itself are checked too (2026-12-31).** Routing's plan gate cannot see them, so
`AccessControlService.allowedAutomaticModels` drops those the plan hides, that are outside its classes or that only
bought credit opens. An unreadable plan refuses. At every main-model check a plan row that refuses the model under any
of its provider names (`GEMINI`, `IMAGE_GEMINI`) refuses it.

- **Who writes a file.** `FILE_GENERATION/auto` names no model. The admin's `FILE_WRITER` list and the local writers are
  filtered per user, for the file, the steps of a file turn and the reader of a long file. The user's own pick stays:
  the send gate checked it. When no writer is on the plan the turn ends with `MODEL_NOT_ALLOWED_FOR_PLAN`, no model is
  called and the file place is given back. Keep at least one writer in a class every plan has.
- **A follow-up moved to a picture model** ("another one", an edit of an attached picture). When the plan does not have
  that model, the turn keeps what routing decided.

## Thinking time on the stored answer (2026-12-30)

`metadata.reasoningDurationMs` sits next to `metadata.reasoning`, written by `buildReasoningMetaPart`. It is the wall
clock from the first provider text fragment to the first answer text, measured only on a real provider stream. A
simulated replay (a provider that answers in one piece, a mock, a stopped replay) is never timed. An unknown or zero
value is left out. The web shows "Thought for N seconds" on the collapsed reasoning panel, else "Model reasoning".

## Charts in answers (2026-12-30)

Registry setting `chat.richAnswersChartsEnabled` (default off, next run). On: `buildPlatformIdentityBlock` appends
`PLATFORM_CHART_LINE` for every surface, the coding agent included, and `ContextAssemblyManager` counts it in the
overhead and plan-input estimates (`AssembledContext.chartsOffered`). Off: the block is byte-for-byte as before. The
video planner never gets the line. The server does not parse chart blocks: they are stored and exported as written.

## Deep research report prompt (2026-12-31)

The report writer prompt now asks who said what and when, and how sure it is (ADR-356). It has no switch: it applies to
every new report.

Word numbers in these prompts are a maximum, never a target ("at most N words, and fewer when the answer is short"):
"about N words" made a one-number question a 2,000-word report. Each fact is said once, a claim has at most three
citations, and sources that agree get one sentence. This is prompt text: the code does not cut a report that ignores it.

## Update 2026-12-31 - second review of a Deep research report (dark)

When the job bought it and the report is whole, `DeepResearchSecondReviewManager` asks one model other than the writer
to check the sections against the sources they cite, granted on the option's price line. The answer is placed before the
sources. No other writer model, no money or no usable answer: the report goes out without it. A rewrite does not include it.

## Deep research report: languages with no result (2026-12-31)

chat-service keeps `coverage.languageOutcomes` from research-service, and the report's last line names the languages
with no result, a failed search or no search, in the 13 report languages.

## Deep research language and source date choices (2026-12-31)

Every send surface may carry a language and source date choice; chat validates it and passes it to research.
The evidence client accepts up to 200 searched languages and a bad language list never rejects the evidence.

## Public chat shares and the owner's standing

Every public read of a chat share (page, image, RSS, sitemap) asks auth-service `POST /internal/users/blocked`
for the owner. A blocked owner's share is a 404 and is left out of the feeds; nothing is revoked, so lifting a
suspension brings it back. No answer from auth-service is a 503. `sitemap-count` does not filter owners.

## Chats, search and attached files: what is refused (2026-12-31)

- **Attached files must be the caller's.** `AttachmentOwnerGuard` (on `ChatMessagesController` and the runtime v2 run
  controller) asks file-service about every file id a POST names, the mask included. A missing or foreign file is one
  answer, 404 `ATTACHMENT_NOT_FOUND`. A file-service that is down does not block the send.
- **Search text is literal.** `escapeLikePattern` (`common/utilities/like-pattern.utility.ts`) escapes `%`, `_` and a backslash
  before every Prisma `contains`; Prisma does not. The web inputs stop at the server's limits (255 for the chat list, 200
  inside a chat).
- **NUL bytes are dropped** by `ZodValidationPipe` before validation: PostgreSQL refuses them and the request was a 500.
- **Titles are trimmed.** A blank title is a 400 on update and "no title" on create.
- **Deleting a chat closes its public link:** see [public chat shares](../03-architecture/public-chat-shares.md).
