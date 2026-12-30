# 57 — Memory and context packs are stored whole and retrieved by relevance

**Status:** active · **Owner:** memory-service + chat-service · **Added:** 2026-09-29

**Applies to**: `apps/claw-memory-service` (memory + context-pack writes,
retrieval, internal routes) and `apps/claw-chat-service`
(`ContextAssemblyManager`: fetching, fitting and rendering memories and packs).

**Related**: [ADR-127](../docs/13-adr/adr-127-memory-and-packs-stored-whole-retrieved-by-relevance.md) ·
[rules/51](51-router-candidates-and-model-window-fit.md) (window fit) ·
[rules/16](16-authentication-and-authorization.md) (owner scoping) ·
[service guide](../docs/04-backend/service-guide-memory.md).

## The rule

1. **A write never shortens user content.** A memory or pack item is stored
   exactly as sent, up to `MEMORY_CONTENT_MAX_CHARS` /
   `CONTEXT_PACK_ITEM_CONTENT_MAX_CHARS` (250,000). Secret masking
   (`maskSecrets`) is length-preserving and runs over the WHOLE text; it never
   returns a "preview". The old `redact()` returned `slice(0, 256)` and the
   create path stored it — a 45K-char spec became a stub ending "…Use".
2. **The four limits move together:** memory-service Zod DTOs, memory-service
   JSON body limit (`MEMORY_SERVICE_BODY_LIMIT`, Express defaults to 100 KB),
   frontend Zod schemas (`@/constants` `MEMORY_CONTENT_MAX_CHARS`), and nginx
   `client_max_body_size` (75m). Raising one alone is not a raise.
3. **Every field the edit dialog sends is in the update DTO.** Zod strips
   unknown keys silently; `type` was stripped for months. A DTO test asserts
   each editable field round-trips.
4. **A pattern that also matches prose needs an `accept` check.** 40 chars of
   `[A-Za-z0-9/+]` is any URL path; 13–19 digits is any order number. Luhn for
   cards, mixed-case-plus-digit for secret tokens.
5. **A REDACTED memory reaches the prompt masked, never as `null`.** An empty
   body is the "INSTRUCTION with empty body" in "Why this answer".
6. **Packs reach chat through `POST /internal/context-packs/for-chat` only.**
   It returns the thread's attached packs plus every enabled, un-paused pack
   whose scope is USER (all chats) or THREAD with `scopeRef = threadId`, with
   `userId` in the WHERE clause of every branch. Service token required.
7. **The thread's `useMemory` / `useContext` switches are honoured** by
   generation, not only by the preview.
8. **Large memories and pack items are fitted by relevance, not head-cut.**
   `fitTextsByRelevance` splits on markdown headings → blank lines → size,
   keeps each text's preamble, then adds chunks best-first by rarity-weighted
   overlap with the question, in document order, inside the rule-51 share.
9. **The pack block says it is reference material**, not a request — a pack
   that contains "do not generate an image" must not read as a task.
10. **Generation intent reads only the request, never the material.** Image
    (`detectImageGenerationSignals`) and file (`detectFileIntent`) detection
    both scan `generationRequestText(message)` from `@claw/shared-utilities`:
    negated clauses removed in the 13 locales, a pasted document reduced to
    its instruction envelope (first paragraph; last only if it says "above"),
    and a "save this as memory/context" command yields nothing. Add a new
    generation keyword table → it must go through this filter too.

11. **"Save this as memory / add this to my context pack" is decided by a model, saved server-side, and confirmed by the answering model** (ADR-134, 2026-09-30): a multilingual pre-filter → the planner model's JSON verdict (memory type + sentence, pack source/name, or both) → owner-scoped memory-service routes → the answering model confirms from a platform note (in the system prompt AND repeated after the final user turn via `saveTurnNote` — a pending pack choice must never be reported as saved), and the answer stores `metadata.contextSave` (the saved card, with deep links). An unnamed pack with existing packs is never guessed: the card asks, and `POST /chat-messages/:id/context-save` saves once (atomic claim). **Amended by ADR-168 (2026-10-13): ASK is the default.** The planner's verdict becomes a `PROPOSED` `metadata.contextSave.proposal` and NOTHING is written; the answering model is told the save is pending (never saved/added/remembered, no link); the user edits and confirms with `POST /chat-messages/:id/context-save/confirm` (owner via thread else 404, atomic PROPOSED to SAVING claim, edited text saved verbatim, a failure puts the card back to PROPOSED with `proposalError`) or dismisses with `.../dismiss` (idempotent). `contextSaveMode: 'AUTO'` (the `contextSaveFields` fragment, on the create-message, edit and regenerate DTOs, where a mode sent with an edit or regenerate is merged into the user message metadata BEFORE the re-run event is published; the other surfaces carry it NOT: the surfaces whose managers never run the save orchestrator — Compare, in-thread Compare, Consensus, Escalation and the seven labs — do not accept or send it, a recorded exception in `context/chat-surface-parity-map.md`) saves at once as before. A confirm that saves only half answers 200 with the record back in PROPOSED: the saved half stays, its proposal side is null, and `proposalError` is one of `PLAN_FEATURE_DISABLED`, `PLAN_CONTEXT_PACK_LIMIT_EXCEEDED`, `CONTEXT_SAVE_UNAVAILABLE` (`memoryFailure`/`packFailure` name the half). A record never stays SAVING: a throw after the claim restores PROPOSED (a half saved by an earlier confirm counts as done, never re-offered or failed), a SAVING claim older than 2 minutes is treated as PROPOSED by the next confirm, and a SAVING claim with no `savingSince` is refused (409) rather than taken over non-atomically; DISMISSED is final, except that dismissing a half-saved record settles it as SAVED. One set of limits (memory text 4,000, pack name 120, pack content 250,000) serves the planner, the confirm and the form. The pre-filter (`SAVE_PREFILTER_WORDS` + `SAVE_PREFILTER_CUES` matched as WORDS, generic words only in pairs via `SAVE_PREFILTER_WEAK_CUES`, anchored openers for unspaced scripts, ZWNJ folded to a space, whole-message imperatives) must keep recall >= 0.95, a negative pass rate <= 0.6 and ZERO benign messages on the 13-locale corpus; add a cue only with its corpus phrase, and a generic word only as a weak cue with a benign message. A save turn's `message.completed` carries no `userContent`. Every save is idempotent, because regenerate re-runs the turn: memory on the user message, a new pack on its `chat:<id>` tag, an existing pack on the same text already in it. **Fallback when no planner answers:** the keyword path below; in ASK mode it PROPOSES the same form from the detector result (whole user text, keyword-guessed type) instead of saving, in AUTO mode it saves as before. chat-service `SaveToContextManager` recognises the command with `detectSaveToContextIntent` (13 locales; must open the message or be its whole last paragraph), saves via memory-service `POST /internal/memories/save-from-chat` or `/internal/context-packs/save-from-chat` (service token, owner = thread owner, idempotent on the user message id), and stores a localized confirmation with type, size and a `/memory` or `/context` link. Zero tokens, no model call. A bare command saves the previous message; nothing to save → a one-line question.

12. **Memories are markdown end to end.** Stored and injected verbatim; the memory card renders them with `MarkdownRenderer` over `memoryCardPreview()` (first 4,000 characters) — never raw text, never a 250K parse per card.

13. **Exact strings are quoted, never translated.** The memory and pack blocks end with `VERBATIM_QUOTE_INSTRUCTION`: an error message, label or code from the material is quoted verbatim in its original language even when the reply is in Arabic (live round R9 translated it). Its tokens are counted in `estimateSystemOverheadTokens` (rule 51).
14. **An enforced-local domain needs a live local runtime.** `handleAuto` honours medical/legal/privacy → local-ollama only when `isRuntimeHealthy('OLLAMA')`; otherwise it goes cloud router → heuristic best-available cloud, skipping the Ollama router and local category models. Production runs no ollama-service; a pasted healthcare pack used to die with "fetch failed".

15. **A chat's switches govern it as a SOURCE, not only as a reader** (SEC-006,
    2026-09-30). `useMemory=false` means nothing said in that chat is LEARNED:
    chat-service puts `useMemory` on `message.completed` and memory-service's
    `handleMessageCompleted` returns before extraction when it is `false`
    (absent = an older publisher = on). A chat with `useMemory=false` or
    `useCrossThreadContext=false` is never a cross-thread candidate for another
    chat (`findCandidateThreads` filters both). Before this, both switches only
    stopped what the chat itself READ.

16. **What the platform tells every model about itself is a hidden layer, never a
    memory** (ADR-136, 2026-09-30). `buildPlatformIdentityBlock` is prepended to the
    system message at assembly time. It is never stored, never in `memories`,
    `contextPackItems` or `threadMessages`, never in a "context used" receipt or an API
    response, and it names no price or limit. The served address is `PUBLIC_SITE_URL`
    read per request, so a new domain needs no edit. Covered by
    `platform-identity.utility.spec.ts` and `context-assembly-save-turn-note.spec.ts`.

17. **A save must never depend on a model understanding the request** (2026-10-03). Every assistant answer carries a "Save as context pack / Save to memory" action (`POST /chat-messages/:id/save-to-context`, owner-only, idempotent on the message id). A request that names no material ("save all info about ClawAI as a context pack") is NOT saved as the command text: the planner answers save=false, the answering model writes the material, and the user saves the answer. The platform identity block tells every model it may not claim saving is impossible.

18. **Packs and memory are visible in the composer** (2026-10-03). The toolbar carries three fixed-width controls beside the attachment buttons: a pack picker (writes `thread.contextPackIds`, the field `fetchContextPackItems` sends to `for-chat`, so a pick is the real attachment, max 10), a pack view and a memory view (both read the server dry-run `POST /chat-threads/:id/preview-context`, so they show what the next message will carry; `useContext=false` / `useMemory=false` are stated, not hidden). Pinned by `composer-context-controls.test.tsx`.

19. **Generation needs a request addressed to the assistant, not a mention** (2026-10-03). A LinkedIn-post brief ("Say also … create files, documents, pdf, docx … create videos, create images …") produced a txt file ("Generating txt file...") because every detector matched the verbs inside a feature list. `generationRequestText` now also removes mention sentences (opener, ability cue before a verb, verb list, writing-task topic, bullets under them) in en/ar/fr/es/de plus the common verbs of the other locales; `detectImageGenerationSignals`, `detectFileIntent` and `classifyVideoIntent` all read it. A keyword hit is a candidate only; the platform identity block, the cloud-router and Ollama-router prompts tell the model a mention is a text task. Pinned by `generation-mention.spec.ts` (shared-utilities) and `file-intent-inline-mention.spec.ts` (routing). A follow-up phrase ("another thing: …") never repeats the last generation (`follow-up-phrase.utility.ts`).

20. **A save plan with no real material saves nothing, and a named model that cannot answer says so** (2026-10-03). `guardSaveVerdict` drops a pack save whose text is only the command ("save all info about X as a context pack", a bare "save this" with no previous answer) and a memory sentence that repeats the command; with nothing left the turn goes to the answering model, which writes the material and tells the user to press Save. "use grok to …" strips the directive for the target model (`namedModelPrompt`) and an unusable named model produces a notice (`namedModelNotice`) the answer states; see [routing engine](../docs/03-architecture/routing-engine.md). Local exposure of Grok/Claude for testing: [`skills/expose-models-for-local-testing.md`](../skills/expose-models-for-local-testing.md).

21. **No filter stands between a saved memory and the model** ([ADR-226](../docs/13-adr/adr-226-every-turn-sees-the-users-whole-context.md),
    2026-11-28). Retrieval returns up to 50 memories; no relevance threshold, no fast-path cut; relevance orders, only
    the window fit shortens. Any text matching used for context works in every language
    (`context-tokens.utility.ts`): a `[^a-z0-9]` split is prohibited in context, memory and cross-chat code. Pinned by
    `context-assembly.manager.spec.ts` (an Arabic secret is selected for an Arabic question) and
    `context-tokens.utility.spec.ts`.

22. **A file is never answered from a silent cut** ([ADR-231](../docs/13-adr/adr-231-read-it-all-write-it-all.md)).
    A file larger than the answering model's window is read in parts and the model answers from complete notes of
    every part (or each part's result, for whole-document requests); an answer cut by the output limit is continued.
    Pinned by `long-input-reader.manager.spec.ts` and `long-output.manager.spec.ts`.

23. **The server's sensitivity verdict is a floor** (2026-12-03). Every path that stores memory text classifies that text
    and masks it; a client `sensitivity` or `source` can raise a label, never lower it or skip masking
    (`strictestSensitivity`). A new write path goes through the same two calls. Pinned by
    `memory-sensitivity-floor.spec.ts`.

## How to check

```bash
cd apps/claw-memory-service && npx vitest run src/modules/memory/__tests__/memory-large-content.spec.ts src/modules/context-packs/__tests__/context-packs-for-chat.spec.ts src/modules/memory/__tests__/memory.service.spec.ts
cd apps/claw-chat-service && npx vitest run src/modules/chat-messages/utilities/__tests__/relevant-chunks.utility.spec.ts src/modules/chat-messages/managers/__tests__/context-assembly-packs-for-chat.spec.ts src/modules/chat-messages/repositories/__tests__/cross-thread-branch-family.spec.ts
```

## Enforcement

- Mechanism: `apps/claw-chat-service/src/modules/chat-messages/__tests__/context-assembly.manager.spec.ts` - what enters the context.
- Mechanism: `apps/claw-chat-service/src/modules/chat-messages/managers/__tests__/context-assembly-save-turn-note.spec.ts` - the note on a save turn.
- Mechanism: `apps/claw-memory-service/src/modules/memory/__tests__/memory-sensitivity-floor.spec.ts` - the sensitivity floor.
