# Chat surface parity map

The ten orchestration surfaces and the judge/critic are surfaces over normal chat
([rule 59](../rules/59-chat-surfaces-are-one-pipeline.md), [ADR-155](../docs/13-adr/adr-155-chat-surfaces-are-one-pipeline.md)).
Walk this table before calling a chat change done.

## Shared code (a change here reaches every surface)

| Concern                                                                                                                                                                                                                                                                                                                                                                                             | Shared piece                                                                                                                                                                                                                                                                                                                                                                       |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| What a model sees (history, files, memory, packs, cross-thread, research, window, the plan's input limit)                                                                                                                                                                                                                                                                                           | `ChatContextGatewayManager` -> `ContextAssemblyManager`                                                                                                                                                                                                                                                                                                                            |
| Calling a model (request shape, hold/ceiling/release, ledger, fallback, sampling)                                                                                                                                                                                                                                                                                                                   | `ModeExecutionGatewayManager` -> `ChatExecutionManager.callProvider`                                                                                                                                                                                                                                                                                                               |
| Charts: a ```chart block drawn inside the one `MarkdownRenderer`; the format line of the platform block behind `chat.richAnswersChartsEnabled` (off). Public share pages keep it as code                                                                                                                                                                                                            | `answer-chart-block.tsx`, `buildPlatformIdentityBlock` (every surface and the agent; never the video planner)                                                                                                                                                                                                                                                                      |
| Effort (ADR-340), behind `chat.effortEnabled`: the picker in the + menu, the `X-Claw-Effort` header, the level applied per model, the notice when it differs; with no pick the server applies the lowest (`chat.lowestEffortByDefault`, ADR-358)                                                                                                                                                    | `EffortInterceptor` -> stored turn metadata -> `ChatExecutionManager.withTurnEffortOptions`; web: `ComposerPlusMenuView` (all four composers), `EffortNoticeLine` on chat, Compare, consensus and the lab result cards                                                                                                                                                             |
| Deep research languages and source dates                                                                                                                                                                                                                                                                                                                                                            | chat-service `deepResearchScopeFields` (every DTO) -> the job start; web: `DeepResearchScopeFields` in `ComposerResearchPanel` (all composers) and on the AUTO suggestion card                                                                                                                                                                                                     |
| A used-up or credit-spending model: ASK / FALLBACK (included model answers, with a notice) or STOP (end with the 402); in AUTO also the credit guard                                                                                                                                                                                                                                                | `User.creditFallbackMode` read lazily after the first 402 in `ChatExecutionManager`'s candidate chain (`creditFallbackStops`, ADR-161 amendment 2026-11-02). Only the chain in `ChatExecutionManager` reads it; no other manager reads the mode, so any surface that bypasses that chain does not honour STOP                                                                      |
| The thread (ownership, context packs)                                                                                                                                                                                                                                                                                                                                                               | `resolveOrchestrationThread` (`utilities/orchestration-thread.utility.ts`)                                                                                                                                                                                                                                                                                                         |
| Request fields                                                                                                                                                                                                                                                                                                                                                                                      | Zod fragments: `researchFields`, `attachmentFields`, `contextPackFields` (`dto/`)                                                                                                                                                                                                                                                                                                  |
| Generation-intent guard, named model, platform identity                                                                                                                                                                                                                                                                                                                                             | `generationRequestText` (shared-utilities), `named-model.utility.ts`, `platform-identity` block                                                                                                                                                                                                                                                                                    |
| Research evidence narration (how each page was read, `PAGE_READ`)                                                                                                                                                                                                                                                                                                                                   | `pageReadNarrations` via `ResearchOrchestratorManager` (AUTO + explicit modes) and `ContextAssemblyManager` (gateway path)                                                                                                                                                                                                                                                         |
| Language: work-log lines in the app's, the answer in the newest message's (ADR-323)                                                                                                                                                                                                                                                                                                                 | `AppLanguageInterceptor` around every request; `harnessLanguageRule` and `inHarnessLanguage` in `ResearchGateService`; `linkedLanguageNoteFields` in `ContextAssemblyManager` for the answer                                                                                                                                                                                       |
| Research (search, fetch, run; timeouts; error mapping; which providers searched; wait-before-model)                                                                                                                                                                                                                                                                                                 | ONE gateway: `utilities/research-gateway.utility.ts` (ADR-212). Compare + the nine orchestration managers via `ResearchEnricherManager`, search-first, AUTO, explicit modes, labs/gateway context and the `web_search`/`web_fetch` tools all call it; `research-gateway-parity.spec.ts` fails on any other research client                                                         |
| `@` plugin mentions (`pluginRefs`: stored on the user turn, offered as native tools, tool loop)                                                                                                                                                                                                                                                                                                     | `pluginFields` DTO fragment, `pluginRefsMetadata` on each surface's user message, `ChatContextGatewayManager` -> `AssembledContext.pluginRefs` -> `callProvider` -> `PluginToolLoopManager`                                                                                                                                                                                        |
| Cloud models in a lab: plan, price, quota, run ceilings, Stop (2026-11-29)                                                                                                                                                                                                                                                                                                                          | `assertLabEntry` per request and `AccessControlService.admitLabCall` in both chokepoints; `runAsLabRun` marks the run. A new lab adds its targets (`lab-model-target.utility.ts`) and ledger context (`LAB_LEDGER_CONTEXTS`). Spec: `lab-cloud-models.spec.ts`                                                                                                                     |
| Promised or model-requested search (ADR-227, ADR-244): offer, vet, search once, answer again                                                                                                                                                                                                                                                                                                        | `SurfacePromisedSearchManager` (Compare lanes, Consensus candidates, Escalation tiers; labs through `ModeExecutionGatewayManager` `finishSearch`, one workspace per run via `withRunWorkspace`); normal chat in `ChatMessagesService` with the same `model-research-request.utility.ts`. Graders and planners never. Guard: `orchestration-parity.spec.ts`                         |
| Platform video, post and picture links (ADR-271): read, decide, download, fence. Normal chat in `ChatMessagesService`; the rest through the gateway, and `withSearchLinks` after every later search (research, promised search, search-first, `web_search`). Coding agent excluded                                                                                                                  | `MediaLinkManager`                                                                                                                                                                                                                                                                                                                                                                 |
| What a message asks of a file (ADR-318; the archive and link steps of ADR-312 and ADR-315 are lanes of it): answered once by the platform, no lane runs. Normal chat calls it on `message.routed`; Compare (page and in-thread), Consensus, Escalation, Decompose, Best-of-N, Cost Ensemble, Verify, Pipeline and Role Pack read the intent from routing and call the same manager before any model | `FileTurnManager`, `SurfaceFileTurnManager`; web: `handOver` opens the thread                                                                                                                                                                                                                                                                                                      |
| UI request spread                                                                                                                                                                                                                                                                                                                                                                                   | `useOrchestrationComposer().sharedPayload` (carries `pluginRefs`)                                                                                                                                                                                                                                                                                                                  |
| UI controls                                                                                                                                                                                                                                                                                                                                                                                         | the chat composer's `ComposerPlusMenu` + `RichPromptTextarea` (`@` picker) in `OrchestrationPageShell` (labs), `compare/page.tsx`, `in-thread-compare-panel.tsx`                                                                                                                                                                                                                   |
| Files bigger than a model's window and answers cut by the output limit (ADR-231 amendment)                                                                                                                                                                                                                                                                                                          | One reader and one continuer, `LongInputReaderManager` + `LongOutputManager`, through `SurfaceLongIoManager`: Compare, Consensus and Escalation call it; the labs through `ModeExecutionGatewayManager.run`, where each call declares `longIo` (FULL, NOTES or NONE). Each model is refitted to its own window. Guards: `orchestration-parity.spec.ts`, `long-io-surfaces.spec.ts` |

File memory (2026-12-11, rules/42 item 26): what the vision helper wrote is saved on the final answer of every
surface through `AssembledContext.attachmentMemory` and `attachmentMemoryMetaPart`; a new surface adds it. Runtime V2
(coding agent) is not covered.

Interim bubbles (ADR-289): what a model says before a tool call is `metadata.answerSegments`. Normal chat sends it
live and stores it; a Compare lane stores it (no live frame, lanes share one stream). Consensus, Escalation and the
labs keep only the segments of their final media step. Judge, critic and Runtime V2 are not covered. A new tool loop
calls `keepAnswerSegment`.

Clarifying questions (rich answers, behind `chat.questionsEnabled`): normal web chat only. Only the routed turn in
`ChatMessagesService` sets `AssembledContext.questionsOffered`, so Compare (page and in-thread), Consensus, Escalation,
Repair, Decompose, Best-of-N, Verifier, Pipeline, Cost Ensemble and Role Pack never ask (at most none per run); the judge
and critic clear it (`judge-referee`); coding agent threads, media turns and file work are excluded
(`mayOfferQuestions`). The block is drawn by `AnswerBody`, so any surface that shows such a stored answer draws it; the
docked panel is mounted by the thread page only.

**Hidden history rows.** Rows marked `metadata.transcriptHidden` are dropped in the web's one history hook
(`useVirtualizedMessages`); a new screen that lists a thread's messages reads that hook or calls
`isVisibleTranscriptMessage`.

**Unused comparison replies (ADR-351), behind `chat.replyChoiceEnabled`.** In-thread Compare only: labs store one answer.
Normal chat and every surface get the filter from the shared history reads in `ChatMessagesRepository`. A new query that
feeds a model, a share or an export spreads `withoutUnusedReplies`; the user's transcript never does. The web reads
`isUsedReply` for its export.

Answer drawing (ADR-349): every surface, live lane text included, goes through `AnswerBody` / `AnswerText`
(`apps/claw-frontend/src/components/chat/answer-body/`). Stored files, media, citations and sources are read in one
place, `readAnswerBodyView`. Public share pages and Thread articles keep their own safe renderers. Guard:
`answer-renderer-parity.test.ts`.

**Picture cards (ADR-359), behind `chat.answerPictures.enabled`.** Every surface that draws `AnswerBody` passes its stored
message (`message=`), so normal chat, Compare and the nine lab cards have them; one route, `POST
/chat-messages/:id/pictures`, serves all. Not covered: judge and critic, sub-answers, public shares, Thread articles, the
coding agent. Guard: `answer-renderer-parity.test.ts`.

Source links (ADR-348): every surface stores `researchTranscript` and its numbered `citations` through
`surfaceResearchMetaPart` (chat-service `utilities/stored-citations.utility.ts`). Guard: `orchestration-parity.spec.ts`.

## Surfaces

| Surface             | Backend manager (apps/claw-chat-service/src/modules/chat-messages/managers) | Frontend entry                                                      |
| ------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Compare Models      | `parallel-execution` (+ `compare-judge`)                                    | `app/(portal)/chat/compare/page.tsx`, `in-thread-compare-panel.tsx` |
| Consensus Mode      | `consensus-execution`                                                       | `chat/consensus` (shell)                                            |
| Escalation Chain    | `escalation-chain`                                                          | `chat/escalation` (shell)                                           |
| Repair Lab          | `answer-repair`                                                             | `chat/repair` (shell)                                               |
| Task Decomposer     | `task-decomposition`                                                        | `chat/decompose` (shell)                                            |
| Best-of-N           | `best-of-n`                                                                 | `chat/best-of-n` (shell)                                            |
| Verifier            | `verifier`                                                                  | `chat/verify` (shell)                                               |
| Pipeline Lab        | `pipeline`                                                                  | `chat/pipeline` (shell)                                             |
| Cost-Aware Ensemble | `cost-ensemble`                                                             | `chat/cost-ensemble` (shell)                                        |
| Role Pack           | `role-pack`                                                                 | `chat/role-pack` (shell)                                            |
| Judge / critic      | `judge-referee` (calls `callProvider`)                                      | inside Compare and chat                                             |

Service entry points that create threads for Compare/Consensus/Escalation: `chat-messages.service.ts`
(`resolveCompareThread`, `createConsensusMessage`, `createEscalationChainMessage`).

## Known exceptions (owned, tested for)

- **TD-044** Consensus synthesis posts to the local Ollama route and meters itself (`consensus-execution.manager.ts`).
- **File requests (ADR-318).** Repair, the judge and critic, and the lanes of a Deep research run do not run the file turn: they rewrite or grade
  an answer that exists, or belong to a paid job. A file request there is answered as text and no file is made. An emoji-only send
  makes no routing call for it.
- **TD-045** A lab has no thread before it runs, so its Context button has the pack picker but not the
  "what will be sent" / memory dialogs. Compare in a thread has all three.

- **Read it all, write it all (ADR-231, closed for every surface 2026-11-28).** Remaining, by design or open: graders
  (Compare judge, Verify check, Cost-Ensemble classifier) are `NONE` and see the fitted cut; Consensus synthesis
  (TD-044) is unchanged, so a candidate written in full is kept whole as the final answer; lab pages do not draw the
  work log (Compare lane cards and thread pages do); Runtime V2 is not covered.
- **Final chat batch (2026-11-30).** On every surface: the thread's local-only mode (labs call `checkLabPicks` and run
  in `runInLocalOnlyScope`), the web Stop (Compare lanes included) and pasted-internal-link abuse reports (lab entry
  with research on). A promised or requested search (ADR-227, ADR-244) runs on every answering surface: see the next
  row.

- **Save proposals (ADR-168, rule 57 item 11)** Only normal chat proposes "remember this" saves:
  `contextSaveMode` lives on the create-message DTO alone (edit and regenerate re-run the same
  `handleMessageRouted` from the stored user message). Compare, in-thread Compare, Consensus, Escalation and the
  seven labs run their own managers, which never call `ContextSaveOrchestratorManager`, so a save request typed there is
  answered as plain text, and their DTOs and the frontend do not carry the field. Why: a field the backend never reads
  is a switch wired to nothing. Closing it: route those managers through the pre-filter and orchestrator, then
  restore the `contextSaveFields` fragment on their DTOs, in one change. Guard: `context-save-surfaces.dto.spec.ts`.

- **Plugin mentions (2026-10-14, plugins batch 4).** `pluginRefs` reach Compare, in-thread Compare, Consensus,
  Escalation, Best-of-N, Decompose, Pipeline, Cost-Ensemble and Role Pack through the gateway and `callProvider`;
  **Repair, Verify, the judge and the critic deliberately get no plugin tools** (they rewrite or grade an existing
  answer; `PLUGIN_TOOL_SURFACES`), and their pages show no `@` picker. Compare lanes and normal chat leave the
  streaming path for a mentioned message (tool calls need the whole response). Open: the consent card and
  `PLUGIN_*` stream events, and own MCP servers in `resolve`; the plugin-service `/api/v1/internal/plugins/*` routes now exist. If plugin-service is down a mentioned
  message answers as plain chat with a notice.

- **Platform connections (2026-12-23, [ADR-324](../docs/13-adr/adr-324-a-normal-message-can-ask-to-connect-a-platform-and-then-use-it.md)).**
  A normal message can ask to connect a platform and then use it. One `PlatformNeedManager.prepare` runs in `assembleRoutedContext`
  (normal chat) and in `ChatContextGatewayManager.build` (every other mode), once per message, so the decision is shared. State per
  surface: **CHAT, COMPARE, CONSENSUS, ESCALATION, DECOMPOSE, BEST_OF_N, PIPELINE, COST_ENSEMBLE, ROLE_PACK** get connected-platform
  tools and the connect card (one card and one write per fan-out run); **REPAIR, VERIFY, CRITIC, JUDGE, AGENT (coding agent, Runtime V2)
  and DEEP_RESEARCH** get no tools and no card; a local-only turn gets none on any surface. Each surface shows only the cards of its
  own thread (2026-12-25): `PluginPromptsHost` requires a `conversationId` and asks nothing without one (`plugin-prompts-host.test.tsx`). Guards: `plugin-surfaces.parity.spec.ts`
  (the real loop on every surface), `platform-need.manager.spec.ts` (every `PLUGIN_TOOL_SURFACES` entry and every no-tools surface),
  `chat-context-gateway-platform.spec.ts`. Open: the real-model path is not proven (QA record, lane NOT_RUN); a notice-only turn does not stream.

- **Media tools (2026-10-31, closed for every surface 2026-11-01).** A tool-calling chat model can decide to
  make media: `generate_image`, `generate_video`, `generate_audio` are offered as native tools, the call runs
  through ONE gateway (`utilities/media-gateway.utility.ts`, the only file that knows the image, video and audio
  routes), waits with bounded polling, and the result goes back to the SAME model as the tool result so it writes
  the reply. The cards ride on the answer as `metadata.mediaGenerations` and render under the text. One chokepoint
  (`ChatExecutionManager.callProvider` -> `MediaToolLoopManager`); a media turn is not streamed (tool calls need
  the whole response), and only a turn where the user asks to CREATE media is offered the tools
  (`asksToCreateMedia`). Models without tool calling, Ollama, and every provider outside the shared
  `modelCanCallMediaTools` set keep the router-side redirect. Three families:
  1. **One answer per call (every call may carry the tools):** normal chat, Compare lanes, in-thread Compare.
     Stored through `buildToolMetaPart` / `mediaGenerationsField`.
  2. **Many candidates (final-step rule):** Consensus, Escalation, Best-of-N, Decompose, Pipeline, Cost-Ensemble,
     Role Pack, Verify (it drafts, then checks). Candidates, tiers and sub-steps NEVER get the tools, so N
     candidates cannot each pay for the same picture. The step that produces the ONE user-visible answer calls
     `MediaFinalStepManager.finalize` once: only when the user asked to create media and the answering model can
     call the tools, one extra metered call runs the media loop on that model with the prepared answer as
     background (`context.mediaFinalStep`); the resulting `mediaGenerations` ride on the FINAL message
     (`buildMediaMetaPart(final)`) and are linked to it once saved (`linkSaved`, image, video and audio). If the
     model makes no media the orchestrated answer is kept unchanged. A candidate that says "I generated an image"
     with no tool result is stripped by the claim guard. **When the answering model cannot call tools** (Ollama,
     a local lab pick, or any non-tool provider) the final step generates DIRECTLY
     (`MediaToolLoopManager.generateDirect`): the kind comes from the shared classifiers on the user's request, the
     request is the prompt, and the same plan gate, per-message budget, fallback list and Stop apply; the card
     alone is the output (no new text). Normal chat with a non-tool model is not touched: the router redirect
     already handles it, so it is never generated twice. Answering model: Best-of-N, Cost-Ensemble, Role Pack,
     Pipeline, Decompose and Verify use the run's resolved selection; Escalation the tier that finally answered;
     Consensus the first completed lane whose model can call tools. **Stop:** the whole orchestrated turn
     (candidates and final step) runs under the thread's Stop key (`MediaFinalStepManager.runScoped`), so
     `POST .../stream/:threadId/cancel` returns `cancelled:true`; the final step then saves "Generation stopped at
     your request." and makes no media, and an in-flight media job is cancelled at the media service. Candidate
     model calls already in flight cannot be aborted (no signal reaches `callProvider`); they finish and are
     discarded.
  3. **Rewrite or grade an existing answer:** Repair keeps the `mediaGenerations` of the message it repairs
     (`readStoredMediaGenerations(source.metadata)`), never offers tools and never invents or drops a card; the
     judge and critic are never offered tools (they are not in `MEDIA_TOOL_SURFACES`), and a judge revision keeps
     the answer's `mediaGenerations` (`answer-review.manager.ts`). Verify has no source message (its DTO carries
     text only), so there is nothing to preserve there; it is family 2.
     Budget: 3 generations per user message across the whole orchestration, 2 calls per answer; Compare lanes wait as
     long as normal chat. Stop: single-lane chat and the one final step own the thread's Stop key, abort the wait and
     cancel the job at the media service; Compare lanes (side by side) are bounded by the poll cap. Guards:
     `media-tool-surfaces.spec.ts`, `media-final-step.spec.ts`.
     Remaining, with the reason: **Threads** are published by their own service, not by a chat-service surface, so they
     are outside this loop (not verified here). No lab keeps an exception. The audio card is still skipped in the thread UI. The final step is an
     EXTRA model call on a media turn (the price of one tool-offering call instead of N).
- **Video project card (2026-12-24).** A `videoProject` entry in a message's `mediaGenerations` renders `VideoProjectBubble`
  from the same `MediaGenerationCards` the image and audio cards use, so every surface that mounts those (normal chat,
  Compare lanes, thread messages) shows it with no per-surface code. It reads the project by id (bounded poll while queued or
  running, 600 reads at most) and Start, Stop and Retry go through `useVideoProjectActions`. Server side the chat-service must
  write the entry (`kind: 'videoProject'`, the project id); until it does nothing renders. Public page, plan lines and billing
  notes stay dark behind `VIDEO_IN_CHAT_PUBLIC_PAGE_LAUNCHED`.

- **Loose composer controls (closed 2026-10-14).** Compare, in-thread Compare and the seven labs now render the same
  grouped `ComposerPlusMenu` as normal chat plus the research chip; the loose `FileAttachmentPicker`,
  `PromptLibraryButton`, `ResearchToggle` and `OrchestrationContextButton` are gone from them. A surface with no
  thread yet passes `draftContextPacks` and gets the pack picker (the choice rides with the run); the what-is-sent /
  memory / preview rows stay thread-only (TD-045). Guard: `chat-surface-layout-contract.test.ts`.

- **Turn into public Thread** is a thread-level action in the normal chat header menu (`chat-thread-header-menu.tsx`
  -> `ThreadCreateDialog`), not a message mode: the labs have no saved thread to publish, so they do not carry it.
  The same form (`useThreadGenerationForm`) backs the `/threads` portal, so the two cannot drift.

## Guards

`orchestration-parity.spec.ts` (chat-service; includes `pluginFields` on every DTO and `pluginRefsMetadata` in every
manager), `orchestration-page-shell-recorder.test.tsx`, `compare-page.test.tsx`,
`in-thread-compare-panel.test.tsx`, `chat-surface-layout-contract.test.ts` (frontend). Skill:
[propagate-a-chat-change-to-every-mode](../skills/propagate-a-chat-change-to-every-mode.md).

## Deep research on every surface (ADR-307, 2026-12-17)

The research dropdown's Deep research entry works on every surface that has the dropdown. ONE research job per send,
never one per compared model; every model of the surface is given the same packed sources, writes its own answer, and the
surface then does what it always does. Consent, the monthly count, the one-dollar charge, `clientRequestId`, Stop and
cancel are normal chat's own (`DeepResearchStartManager`). A model, tool or helper never starts a job: outside the run of a
job's sources the enricher answers Deep research with nothing.

| Surface                          | What Deep research means there                                                                                           |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Compare (incl. judge and critic) | One job; every lane answers from the shared sources; the judge and critic score those answers as always.                 |
| In-thread Compare                | Same as Compare, on the open thread.                                                                                     |
| Consensus                        | One job; each model answers from the shared sources, then the merge runs as always.                                      |
| Escalation chain                 | One job (the first step that asks for research names it); each rung answers from the shared sources, climbing as always. |
| Repair                           | One job on the text being repaired; the repair rewrites it from the shared sources.                                      |
| Decompose                        | One job on the task; the plan and its sub-answers use the shared sources.                                                |
| Best of N                        | One job; the N candidates and the picker use the same sources.                                                           |
| Verifier                         | One job; the answer and its verifier use the same sources.                                                               |
| Cost ensemble                    | One job; every cost tier answers from the same sources.                                                                  |
| Role pack                        | One job; every role answers from the same sources.                                                                       |
| Pipeline                         | One job (any stage that asks); every stage sees the same sources.                                                        |

Before the job starts, EVERY model the surface will run is checked (`DeepResearchSurfacePreflightManager`): usable on the plan, each weak model named in the warnings, and the estimates of all runs added up against the allowance (a chain or pipeline counts every step, a compare its judge and critic). A sum the allowance cannot cover is refused with `DEEP_RESEARCH_ALLOWANCE_TOO_SMALL` before anything is stored or paid; `POST deep-research/surfaces/preflight` returns the same check for the interface. A later Deep research step of a chain or pipeline goes through the same full admission as a first one.

How it runs: the send passes the surface's own gates, then admits ONE job (`DeepResearchSurfaceStartManager`) and stores
the question plus the job's card, with the validated request on the card. When `research.deep_job.sources_ready` arrives,
`DeepResearchSurfaceRunManager` packs the sources once (budget from the smallest window among the models), then calls the
surface's own entry point again inside `runWithDeepResearchSources`. The question stored at the send is the one the run
adopts (`ChatMessagesRepository.create` seam), so the daily count stays 1. Regenerate on any answer is a re-run from the
same sources (no new job); editing the question of a surface run is refused (ask again for a new job).

Refused by name (`DEEP_RESEARCH_NOT_AVAILABLE_HERE`): a local-only conversation (the web is off the table) and a message
with no typed text (nothing to research). Not run: the thread-level judge on a normal chat Deep research report (the report
writer does not go through the judge), and a standalone judge has no dropdown. Guards: `deep-research-surfaces.*.spec.ts`
(chat-service), `deep-research-surfaces.spec.tsx` (frontend), `orchestration-parity.spec.ts` (`deepResearchFields` on all
ten DTOs).

## Local-only privacy (2026-11-29)

A local-only message or thread reaches no cloud reviewer or helper (chat-service `CLAUDE.md`, "Local-only turns").

| Surface                           | State                                                                                                     |
| --------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Normal chat, judge, critic        | Applied (turn scope, chokepoint, reviewer check)                                                          |
| Compare and in-thread Compare     | Applied: the named lanes may be cloud, the judge, critic and helpers may not                              |
| Consensus, Escalation, seven labs | NOT applied: their models are the user's picks and they never read the thread's mode. Open owner question |

## Deep research in the research dropdown (ADR-307, 2026-12-17)

Deep research is the sixth and last entry of the research dropdown (`ResearchMode.DEEP` = wire `DEEP_RESEARCH`). It is offered per surface from ONE
table, `DEEP_RESEARCH_SURFACE_SUPPORT` (`apps/claw-frontend/src/constants/deep-research-chat.constants.ts`), and only when the
eligibility answer says the feature is on (switched off: no entry, no request). A surface flips to `true` only after its
backend accepts `researchMode: DEEP_RESEARCH`; never before (rule 59, "no entry a backend refuses"). Since
`dr-chat-surfaces` every surface below accepts it and every flag in the table is `true`.

| Surface                                                                                         | Frontend entry                | Offers Deep research                      | Backend that takes it                                        |
| ----------------------------------------------------------------------------------------------- | ----------------------------- | ----------------------------------------- | ------------------------------------------------------------ |
| Normal chat (thread and new chat)                                                               | `ComposerToolbar`             | yes (`ResearchSurface.CHAT`)              | chat-service `ChatMessagesService` (slice `dr-chat-mode`)    |
| Compare Models                                                                                  | `chat/compare/page.tsx`       | yes (`ResearchSurface.COMPARE`)           | `DeepResearchSurfaceStartManager` (slice `dr-chat-surfaces`) |
| In-thread Compare                                                                               | `in-thread-compare-panel.tsx` | yes (`ResearchSurface.IN_THREAD_COMPARE`) | `DeepResearchSurfaceStartManager` (slice `dr-chat-surfaces`) |
| Consensus, Escalation, Repair, Decompose, Best-of-N, Verify, Pipeline, Cost-Ensemble, Role Pack | `OrchestrationPageShell`      | yes (`ResearchSurface.LAB`)               | `DeepResearchSurfaceStartManager` (slice `dr-chat-surfaces`) |
| Judge / critic                                                                                  | none (no dropdown)            | not applicable                            | not applicable                                               |

The only refusals by name left are `DEEP_RESEARCH_NOT_AVAILABLE_HERE` for a local-only conversation and a message with no typed
text (see the table above). The entry is guarded per surface by `deep-research-surfaces-entry.test.tsx` (offered: the entry
renders; not offered or switched off: it is absent and nothing is requested). The optional "focus" box and the "smaller report"
choice are part of the shared panel and the shared box, so they reach every surface with no code of its own.

Privacy step (ADR-352, switch `research.deepJob.disclosureCheckEnabled`, off): the same shared guard asks before a
flagged question is sent, on every row above and on message edit; `disclosureConsent` is in `deepResearchFields`,
`createMessageSchema` and `editMessageSchema`.

What every surface that offers it gets for free: the caption beside the entry ("3 of 5 left this month", "$1.00 each", or
why it is not available), the box before sending (preflight warnings, allowance warning, paid confirmation every time, the
no-credit refusal with the top-up link), and a single send per confirmation. The message in the thread
(`metadata.type = 'deep_research'`, `metadata.deepResearch.jobId`) renders the progress card and the report on any thread page.
Review fixes (worker KA, 2026-12-23): on every surface above, all lanes of one user message send the same plugin `runId`
(normal chat `runIdOf(messageId, timestamp)`, the gateway `runIdOf(latest user message id)`), so a change is made once
(plugin-service run ledger). Only a send with `platformCards: true` may wait on a card; Edit and Regenerate read the flag from
the stored user message. Specs: `plugin-tool-loop.run-ledger.spec.ts`, `platform-cards.flag.spec.ts`,
`platform-need.manager.decision-cache.spec.ts`; plugin-service `run-ledger/__tests__/run-ledger.invoke.spec.ts`.
Taint review (worker KD, 2026-12-23): one shared `context.pluginTaint` box (raise only) is set by search-first, research
evidence, any earlier tool run, memories, packs and remembered images, and is passed on by every orchestration step through
`ModeExecutionGatewayManager.call` and by long-answer continuation. Every lab stores `pluginCalls` + `outsideTextUsed`
(`labToolMetaPart`) so the next turn starts tainted; labs use `labRunIdOf` (re-run = new run); Stop ends a card wait in every
lab (`underLabStop`); an unknown change outcome is told as "not known, may have happened, do not repeat". Spec:
`plugin-taint.spec.ts` (one case per lab).

## Vendor tools (web search, code) on the surfaces (2026-12-24)

One policy (`VendorToolsManager`) at the provider chokepoint, so a surface gets it by going through `callProvider` /
`streamCandidate` with `vendorToolsOffer: true` (set only in `resolveExecutionOptions`).

| Surface                                                            | Vendor tools                                                    |
| ------------------------------------------------------------------ | --------------------------------------------------------------- |
| Normal chat: send, regenerate, edit, buffered and streaming        | Yes (paid plans; own search ran = no vendor search)             |
| Compare and in-thread Compare lanes                                | Yes (lane hold sized with the tool money, `reserveCompareLane`) |
| Consensus, Escalation, seven labs and their steps                  | No                                                              |
| Judge, critic, helpers (ORCHESTRATION)                             | No                                                              |
| Deep research (chat and surfaces), research pipeline               | No (guard: `vendor-tools-never-in-research.test.mjs`)           |
| Coding agent, local-only and privacy modes, media and plugin loops | No                                                              |

Money: held before the call, settled from the vendor's real count at the model's price row (search and code each have their own
rate column; code is per use, per OpenAI container session, or free next to a Claude search); an unpriced tool is not sent.
Answers that used a tool carry `metadata.vendorTools` and `outsideTextUsed: true`. Details: chat-service `CLAUDE.md`
"Vendor tools".

- **Provider sources (2026-12-24).** What a provider's own search or fetch tool cited (`metadata.vendorTools.sources`) shows in the
  same sources badge as our own research: `MessageBubble` (normal chat, labs, threads) and each `CompareResultCard` lane (Compare and
  in-thread Compare). One reader (`readVendorToolTranscript`), http and https links only. A Compare lane shows it once its stored
  message is attached to the lane result.

Review when: a chat surface is added or its send pipeline changes (rule 59).

## A send receipt is not run state (2026-12-30)

`POST /chat-messages/parallel` only answers "accepted". The in-thread Compare dialog keeps nothing from it: it closes and
the thread shows the run. Never draw "processing" from that answer on any surface
([layout](../docs/05-frontend/chat-surface-layout.md)).
