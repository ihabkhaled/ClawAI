# End-to-End Data Flow

> How a single chat message travels through ClawAI. Use this to trace bugs
> across service boundaries — each numbered step names the service, the
> transport (HTTP / RabbitMQ / SSE), and where state lands.

## The transports

- **HTTP (sync)** — frontend → nginx → service; and service → service internal calls.
- **RabbitMQ (async)** — topic exchange `claw.events`, durable, DLQ + 3 retries with backoff. Used for fire-and-forget domain events.
- **SSE (stream)** — chat service → browser, for live progress while the model runs. Uses `fetch()` + `ReadableStream` (never `EventSource`, which can't set the `Authorization` header).

## Standard chat message

```
Browser ──POST /api/v1/chat-messages──► nginx :4000 ──► chat :4002
   ▲                                                        │
   │ SSE progress (RoutingTransparency, ThinkingIndicator)  │ publish message.created
   │                                                        ▼
   │                                              routing :4004  (RabbitMQ consumer)
   │                                                        │ Ollama router (temp=0) or heuristic
   │                                                        │ publish message.routed
   │                                                        ▼
   └──────────────────────────────────────────────  chat :4002  assembles context:
                                                       ├─HTTP─► memory :4005   (memories + context packs)
                                                       └─HTTP─► file :4006     (file chunks)
                                                              builds prompt, then executes:
                                                       └─────► connector :4003 → cloud provider
                                                               or Ollama runtime :11434 (local)
                                                              store ASSISTANT message
                                                              publish message.completed
                                                                        │
                                            ┌───────────────────────────┴───────────────┐
                                            ▼                                            ▼
                                     audit :4007 (Mongo)                          memory :4005
                                     usage ledger + audit log              extract FACT/PREF/INSTRUCTION
```

### Step by step

1. **Frontend → chat.** `POST /api/v1/chat-messages {content, provider?, model?, fileIds?, quotes?}` (quotes: ADR-131). Chat creates the USER `ChatMessage`, opens the SSE stream, and **publishes `message.created`**.
2. **routing consumes `message.created`.** Runs the 5-stage AUTO pipeline (privacy → image → file → category → Ollama/heuristic) or honors a forced provider/model. **Publishes `message.routed {selectedProvider, selectedModel, fallback}`.**
3. **chat consumes `message.routed`** → `ContextAssemblyManager.assemble()`:
   - HTTP GET memories from **memory** (user-scoped, top-K).
   - HTTP GET context-pack items from **memory** (per attached pack).
   - HTTP GET file chunks from **file** (per attached file).
   - Build prompt: system → memories → packs → files → thread history, with token-budget truncation. Writes a `ChatMessageContextReceipt` ("why was this used?").
4. **chat executes** via `ChatExecutionManager`: calls **connector** (cloud provider) or the **Ollama runtime** with a fallback chain. SSE emits progress (`PROVIDER_SELECTED`, `FALLBACK_ATTEMPT`, `DONE`, `ERROR`).
5. **chat stores** the ASSISTANT `ChatMessage`, updates `thread.lastProvider/Model`, SSE-emits completion, and **publishes `message.completed`** (includes content).
6. **audit consumes `message.completed`** → writes `AuditLog` + `UsageLedger` (MongoDB). **memory consumes `message.completed`** → extracts FACT/PREFERENCE/INSTRUCTION/SUMMARY via Ollama (with dedup) and may enqueue a `MemorySuggestion`.

### Failure path (important)

If **all providers fail**, chat MUST still store an ASSISTANT message with
`metadata: { error: true }` and SSE-emit an error event. Otherwise the
frontend's polling condition (`lastMessage.role === ASSISTANT`) never trips and
"AI is thinking…" spins forever. See
[../11-runbooks/runbook-service-crash.md](../11-runbooks/runbook-service-crash.md)
and the SSE/error-handling lessons in the root [../../CLAUDE.md](../../CLAUDE.md).

## Parallel / orchestration flows

`POST /chat-messages/parallel {models[]}` assembles the prompt **once**, then
`ParallelExecutionManager` fans out 2–5 LLM calls via `Promise.allSettled()`,
storing each result as its own ASSISTANT message. The same pattern underlies
consensus, escalation chains, repair, best-of-n, verifier, and pipeline modes
(see [../02-business-product/](../02-business-product/)).

**Research evidence for these modes is a second, parallel merge — not the
single-chat research path.** Compare, consensus and escalation call
`ResearchEnricherManager.enrich`/`enrichForOrchestration` **once**, before
fan-out, and merge the result into `context.systemPrompt` as prose via
`injectResearchEvidenceIntoContext`
(`utilities/research-prompt.utility.ts`) — never per-lane, so every lane and
(for consensus) the synthesis row see identical evidence. That merge also
sets `AssembledContext.researchGroundingInjected`, the signal that makes
`ContextAssemblyManager`'s final-user-turn grounding reminder fire for these
three modes even though they never populate `researchEvidence`/
`researchRequested` (ADR-118). The 7 lab-mode orchestration managers
(repair, decompose, best-of-n, cost-ensemble, verify, pipeline, role-pack)
now route through the same `AssembledContext` path via
`ChatContextGatewayManager.build()` + `ModeExecutionGatewayManager.run()` →
`ChatExecutionManager.callProvider` — the same chokepoint chat, compare,
consensus and escalation use. Each passes its enricher's evidence to
`build()` as `researchEvidenceInstruction`, which `build()` itself routes
through `injectResearchEvidenceIntoContext`, so these 7 get the identical
`researchGroundingInjected` signal (ADR-118, 2026-09-24 update).

## Media flows: voice, clip, video project, vendor tools (2026-12-24)

Voice, pictures, single clips, music and (since 2026-12-24) multi-scene videos are live. These flows use HTTP and the owning service's database; the only
event change is a new `media` field on the `message.routed` turn intent.

1. **Voice and music.** Chat (the `generate_audio` tool) or the audio routes call image-service. `AUDIO_AUTO` walks the four
   `media.speech.voice*Model` slots; each try puts its own hold on the credit wallet (a `weighted_usage_records` row), settles or
   releases it, and is skipped if no connector or price row exists. Music tries `media.music.firstModel`, then `backupModel`.
2. **Reading speech.** file-service runs `file.stt.providerOrder` over providers that have a connector and a price row.
3. **Single clip.** Chat's video manager calls image-service `video-generation`; the picture height now travels with the job
   (`video_generations.height_pixels`) and picks the sized price row.
4. **Video project (switch `media.video.projectsEnabled`, on in production).** Routing marks the turn as VIDEO and adds `turnIntent.media` (seconds, shape, height, style, look,
   voice, music, source) to `message.routed`. Chat's `VideoProjectDispatchManager` asks image-service for the limits
   (`director-limits`), has the user's own chat model write the storyboard (the thread's last chat answer, charged once through the
   normal chat call; the admin planner chain only when the thread has none or the model gives no usable answer), and creates the project (`video_projects`, `video_shots`).
   The card polls `GET /video-projects/:id`. On Start the image-service worker (lease plus tick) runs one scene at a time: a
   filmed scene calls the vendor through connector-service; every scene is then composed by file-service
   (`POST /api/v1/internal/files/compose`, kinds `motion` and `assemble`), which sends the job to the convert worker; the result
   is stored through `store-generated-video-stream`. Before any price or vendor call image-service passes the story through the shared content
   gate and checks the plan. Voice and music are made through the audio-generation module and captions come from the spoken text. If projects are off or image-service cannot be reached, chat falls back
   to the single-clip path.
5. **Money.** Each paid step holds its own money through auth-service when it begins; nothing is charged at Start. The price
   shown comes from `POST /api/v1/internal/credit/media-quote`. The 20% margin is added in auth-service only, for filmed
   video, music and pictures. A hold no one settles is released by the credit sweeper after 15 minutes; a settle that comes
   later is booked in `credit_late_settles`. A failed file refunds through `internal/credit/job-refund` (reason NO_FILE).
6. **Vendor tools.** Inside a chat answer, `VendorToolsManager.apply` (policy `decideVendorTool`) may add the vendor's own web
   search or code tool to the provider call, for CHAT and COMPARE only. The hold is the maximum uses times the seeded rate
   (`model_cost_versions`); sources are cleaned and capped before they reach the answer.

Order of the gates for a project: plan feature check in chat, then `media.video.projectsEnabled`, then `file.compose.enabled`
(drawn scenes also need `media.video.motionEnabled`). Settings are edited at `/api/v1/admin/media/tunable-settings`.
Stuck jobs: [runbook](../11-runbooks/runbook-media-job-stuck-or-vendor-down.md). Settings table: [media-tools-settings](../06-data/media-tools-settings.md).

## Tracing a bug across services

1. **Find the request id.** The frontend sends `X-Request-ID`; it propagates through nginx and into every service log (pino) and is the join key in `claw-server-logs`.
2. **Follow the events.** Search logs for `Published event: message.*` (producer) then the consumer service's log for the same pattern.
3. **Verify persistence.** Query the owning service's DB directly (`docker exec claw-pg-chat psql …`). Never assume the API response matches the DB — confirm.
4. **Check the DLQ.** If a consumer threw, the message lands in `<queue>.dlq` after 3 retries.

## See also

- [event-bus.md](event-bus.md) — full event catalog (producers/consumers)
- [message-flow.md](message-flow.md) — message-flow deep dive (if present)
- [routing-engine.md](routing-engine.md) — the 5-stage routing pipeline
- [../02-business-product/video-voice-and-vendor-tools-spec.md](../02-business-product/video-voice-and-vendor-tools-spec.md) — video, voice, music and vendor tools
- [../08-runtime-devops/port-service-map.md](../08-runtime-devops/port-service-map.md)
