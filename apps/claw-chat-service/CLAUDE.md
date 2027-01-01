# Claw Chat Service - Development Rules

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../rules/65-akinator-runs-on-every-change.md)).**

> **Migrations, VERY STRICT:** `deprecated-prisma7-migrations/` is REFERENCE ONLY: never used, run, edited, added to,
> copied or named by a script (old migration names below are that history). Change `prisma/contract.prisma`, then
> `npm run migrate:dev -- --name x` (`prisma/migrations/app`). [Rule 52](../../rules/52-every-schema-ships-a-migration.md), [ADR-360](../../docs/13-adr/adr-360-every-service-runs-on-prisma-8.md).

## Service Overview

Chat microservice for the Claw platform. Manages chat threads and messages. Runs on port 4002 with its own PostgreSQL database (claw_chat).

## Tech Stack

- **Runtime**: NestJS 10 with TypeScript (strict mode enabled)
- **Database**: PostgreSQL with Prisma ORM (claw_chat database, port 5442)
- **Cache**: Redis (ioredis)
- **Messaging**: RabbitMQ (amqplib)
- **Validation**: Zod (NOT class-validator, NOT class-transformer)
- **Auth**: JWT (jsonwebtoken) for token verification
- **Logging**: nestjs-pino / pino structured logging

## Baseline rules

Baseline rules for every backend service (commands, absolute rules, declarations, library wrapping, Docker rebuild, workflow phases, checklists, output format): [docs/04-backend/backend-service-baseline.md](../../docs/04-backend/backend-service-baseline.md). This file adds only what is specific to `claw-chat-service`.

## A spec that calls a local test server (2026-12-17)

`httpRequest` refuses a host that is not declared, but stands down when no `*_API_URL`, `*_BASE_URL`, `*_SERVICE_URL` or `*_ENDPOINT` variable exists. A developer PC has none; GitHub's runners set `GITHUB_API_URL`, so an undeclared `127.0.0.1` server passes locally and fails there. Declare it: `vi.stubEnv('<NAME>_SERVICE_URL', baseUrl)` then `resetInternalHostAllowlist()`, and undo both in `afterAll` (example: `deep-research.client.spec.ts`). Check with `GITHUB_API_URL=https://api.github.com npx vitest run <file>`.

## Architecture

```
Controller -> Service -> Repository
```

## Owned Tables

- ChatThread
- ChatMessage
- MessageAttachment

## Commands

```bash
npm run dev          # Start with hot reload
npm run build        # Production build
npm run typecheck    # TypeScript type check
npm run validate     # typecheck + lint:strict + format:check
npm run test         # Run unit tests
npm run migrate:dev  # Create and run migration
npm run prisma:generate  # Regenerate Prisma client
```

## The entrypoint is ESM: no `__dirname`, no runtime tsconfig-paths (2026-09-02)

`package.json` is `"type": "module"`, so `dist/main.js` is loaded as an ES
module. CommonJS globals (`__dirname`, `__filename`, `require`) do not exist
there. The 2026-09-02 prod rollout crash-looped every replica with
`ReferenceError: __dirname is not defined in ES module scope` because `main.ts`
still carried a CommonJS-era `tsconfig-paths` register from the tsgo migration.

- **Path aliases are rewritten at build time** by `tsc-alias -f` (last step of
  `npm run build`). There is nothing to resolve at runtime, and `tsconfig-paths`
  only hooks CommonJS `require`, so a runtime register is dead code at best.
- **Need a directory?** Use `import.meta.dirname` / `import.meta.filename`.
  the Oxlint backend config (`tools/lint/oxlint/backend.config.mjs`) bans `__dirname` and `__filename` via
  `no-restricted-globals`; `src/__tests__/main-esm-bootstrap.spec.ts` pins the
  entrypoint.
- **Why only this service broke:** it was the only one that registered
  `tsconfig-paths`. Unit tests never load `main.ts`, and the dev container runs
  the same ESM path, so the first place the bug could surface was the rollout.

## Where the execution code lives

`chat-execution.manager.ts` keeps the billing chokepoint; request bodies, transports, the candidate chain, the tool
loop and the media lanes are separate classes it builds itself. Table:
[service guide](../../docs/04-backend/service-guide-chat.md#where-chatexecutionmanagers-code-lives). Money moves only in
the chokepoint, `generateOnce` and the tool loop's per-turn holds.

## Llamacpp execution dispatch

`ProviderTransportManager.callLlamacpp()` (`src/modules/chat-messages/managers/provider-transport.manager.ts`) handles BOTH `local-llamacpp` (frontend ModelSelector option) and `LLAMACPP` (registered connector) provider strings. POSTs to `${LLAMACPP_SERVICE_URL}/api/v1/v1/chat/completions` (the OpenAI-compatible passthrough). Bypasses `resolveProviderConfig` — no API key needed, but since ADR-146 it MUST send `Authorization: buildInterServiceAuthHeader()` (llamacpp-service refuses an anonymous call with 401). The same applies to every `/api/v1/ollama/generate`, `/api/v1/ollama/chat` and `/api/v1/internal/ollama/*` call (`callOllama`, `callOllamaChat`, consensus synthesis, research gate, local-model selection). Errors with code `LLAMACPP_REQUEST_FAILED` on non-2xx. `LLAMACPP_SERVICE_URL` Zod-required in `app.config.ts` (default `http://llamacpp-service:4017`).

## Universal token deduction chokepoint (do not bypass)

Every model call in this service flows through `ChatExecutionManager.callProvider()`. That wrapper records usage to `AccessControlService.recordUsage` for **every** mode — chat, regenerate, compare (parallel per-model), judge critic/judge/revision, consensus, escalation-chain, repair, verify, best-of-n, cost-ensemble, role-pack, pipeline, task-decomposition. There is **no** per-mode deduction call anywhere else (the old `recordCompletionUsage` / `recordJudgeUsage` are gone, to avoid double-counting).

Rules:

1. New orchestration modes MUST call `executionManager.callProvider(provider, model, prompt, context, tokenContext)` with a `tokenContext: TokenLedgerContext` and a parent `AssembledContext` that carries `userId`. Spread the parent context when building sub-contexts (`{ ...parent, ... }`) so `userId` is preserved.
2. Do NOT call `accessControlService.recordUsage` from a mode manager — the chokepoint owns deduction.
3. Generation responses (image/file-gen) skip deduction via `isGenerationResponse` and stay un-charged.
4. `LlmResponse` carries `tokenEstimated: boolean` and `tokenSource: 'NATIVE' | 'ESTIMATED' | 'MIXED'`. Always go through the per-provider extractors in `@claw/shared-utilities/token-usage` so missing native usage is filled by the `ceil(len/4)` estimator.
5. Cloud judge selection is encoded as `"PROVIDER:model"` (e.g. `"OPENAI:gpt-4o-mini"`). Parse with `parseJudgeModel(raw)` (`src/common/utilities/judge-model-parse.utility.ts`); it checks the leading segment against `KNOWN_JUDGE_PROVIDERS` so local tags like `gemma3:4b` are not mis-parsed.

See `docs/03-architecture/universal-token-accounting.md` for the full picture.

## Deep research report writer (ADR-307)

`DeepResearchReportWriterManager` is a mode manager like any other: it calls models only through `ModeExecutionGatewayManager` (so the chokepoint charges the user) and never `recordUsage`. Its Stop key is `deep-research:<jobId>`. Evidence is hostile text: always `fenceEvidenceSource`, citations only by known number.

**No funding grant, no model call (2026-12-30).** `needsFundingGrant(evidence)` is true for a job of a price rule above 1. Any new code that
reads a job's evidence and then calls a model must ask it first. Do not hand `research.deep_job.priced_sources_ready` to the normal writer.
When chat can write a newer rule, raise `LABEL claw.deep-research.price-rules` in its Dockerfile in the same change
([price floor](../../docs/PRODUCTION_DEPLOYMENT.md#25b-the-price-floor-images-that-may-never-run-again)).

**A report the job pays for (2026-12-30, dark).** The one exception to "every call is billed to the user" in the chokepoint:

- `PaygCallOptions.jobFunding` is accepted only when `issueJobFunding` made that very object from research-service's grant. It carries one
  call (plus the one retry after a refusal that bills nothing), for one model, for a short time. Never build it from a request, never pass it
  to another call, and never fall back to the user's allowance when a grant is refused.
- Such a call takes no credit hold and writes no usage row: `DeepResearchReportFundingManager.close` must book its real tokens on the job,
  however it ended. A new way for a call to end needs its outcome in `callEndOf` or `isUnbilledRefusal`.
- It carries no vendor tool, plugin, media tool or prompt cache: the grant does not hold money for them.
- Rewriting a finished report is ordinary spend of the user, under every rule.
- [Guide](../../docs/04-backend/service-guide-chat.md#a-report-the-job-pays-for-2026-12-30-dark).

## Deep research on every surface (ADR-307)

Compare, consensus, escalation and every lab take `researchMode: DEEP_RESEARCH` (`deepResearchFields` on all ten DTOs, checked by `orchestration-parity.spec.ts`). The service seam is `startDeepSurface` (after the surface's own gates, before its thread and manager): it admits ONE job through `DeepResearchSurfaceRunManager.start` and returns the accepted shape plus `deepResearch: true`. `research.deep_job.sources_ready` reaches `DeepResearchSurfaceRunManager.handle` first (the consumer falls back to the report writer for a card of normal chat), which packs the sources once and calls the same entry point again under `runWithDeepResearchSources` with `DEEP_RESEARCH_SURFACE_EVIDENCE_BEARER` as the bearer. Rules: `ResearchEnricherManager` answers Deep research only from that scope (nothing outside it, so no model, tool or helper can start a job or search); `ChatMessagesRepository.create` hands the first USER message of the run to the one stored at the send (`takeUserMessageSlot`), so the daily count stays 1 and a re-run is not counted; regenerate on a surface answer is `DeepResearchSurfaceRunManager.rerun` (same sources, no new job); editing a surface run's question is refused. New surface: add a `DeepResearchSurfaceKind`, its spec in `deep-research-surface-spec.constants.ts`, the seam call and the runner entry.

## Where the split code lives (2026-12-11)

Moved out of the two largest files with no behaviour change. Paths are under `src/modules/chat-messages/`.

| Concern                                                       | File                                                                              |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Internal generate: plan gate, connector, hold                 | `managers/internal-generate.manager.ts`                                           |
| Internal generate: provider call, buffered and streamed       | `managers/internal-generate-transport.manager.ts`                                 |
| Internal generate: settle, release, count, `/generate/settle` | `managers/internal-generate-settlement.manager.ts`                                |
| Provider reply to `LlmResponse` (all four reply shapes)       | `managers/provider-reply.manager.ts`                                              |
| Native tool catalog and tool-call reverse mapping             | `managers/native-tool-catalog.manager.ts`                                         |
| Stored assistant metadata parts                               | `utilities/assistant-metadata.utility.ts`, `answer-outcome-metadata.utility.ts`   |
| Route roadmap and stored progress steps                       | `utilities/answer-progress.utility.ts`                                            |
| Research record and transcript read off a user turn           | `utilities/research-record.utility.ts`, `research-transcript-metadata.utility.ts` |
| `message.completed` and `message.feedback_set` payloads       | `utilities/message-events.utility.ts`                                             |

- The five managers are built by `ChatExecutionManager`'s constructor, not registered in the module.
- Internal generate bills through `ChokepointLedger` (`types/internal-generate.types.ts`): the finalize and
  `recordChokepointUsage` stay in `ChatExecutionManager`. Never give these managers their own `recordUsage` call.
- `ChatMessagesService.buildAssistantMetadata` still owns the order of the parts; a later spread wins.

## One judgement of a model turn (2026-12-11)

Answered, asks for a tool, empty, cut off, refused or stopped: only `classifyModelTurn`
(`utilities/model-turn.utility.ts`) decides. A new consumer switches on its `ModelTurnKind` and never re-reads
`content`, `toolCalls` or `finishReason`. A stopped turn runs no tool and starts no model call. Table and rules:
[service guide](../../docs/04-backend/service-guide-chat.md#one-judgement-of-a-model-turn-2026-12-11).

## One meter for web and agent (2026-11-30)

Full contract and the refusal tables:
[service guide](../../docs/04-backend/service-guide-chat.md#one-meter-for-the-web-app-and-the-coding-agent-2026-11-30).

- **One gate.** A Runtime V2 call is admitted at the chokepoint by `admitAgentCall`, the lab seam (`takeLabRoom`):
  every window, the whole prompt, the output ceiling, calls in flight. Never write a second quota check for the agent.
  It fails closed. It is recognised by `paygCall.surface === CODING_AGENT`, so every Runtime V2 call must pass it.
- **A refusal is never swallowed.** Any loop `catch` that retries must first rethrow `isRuntimeV2AccessRefusal`.
- **Settle the hold, then record the tokens**, naming the settled hold (`settledHoldIds`). Recording first brings
  back two usage rows per call.
- **A new request id per paid call** (`createRuntimeV2PaidCallId`). auth answers a repeated id with the open hold.
- **The first message uses the web's daily limit insert**; AUTO publishes the plan and the routed pick is checked.
- **`run.paused` is an END.** Nothing resumes a run; do not write a message, comment or doc that says so.

## Which app a turn came from (ADR-238, 2026-11-30)

[Guide](../../docs/04-backend/service-guide-chat.md#which-app-a-turn-came-from-2026-11-30-adr-238). Analytics only.

- **A new `message.created` publisher saves the app first** (`turnClients.remember`), or routed answers lose it.
- **Spend only through `reserveCredit` / `recordUsage`;** they add `clientKind` from the request scope.
- **The agent's `message.completed` never carries `content` or `userContent`** (`buildAgentUsageEvent`): memory
  must learn nothing from it. One event per paid call; never publish it for web chat.

## Cloud models in the routing labs (2026-11-29)

All ten lab surfaces run connector models. Full contract: service guide "Cloud models in the routing labs".

- **Own price only where cloud is new.** The seven newly opened labs refuse a stand-in rate. Compare, Consensus and
  Escalation start with `runAsLabRunKeepingStandInPrices` and pass `requireOwnPrice: false` at entry, because they
  billed such models before (12 live ones on 2026-11-30). Do not tighten them without the owner.
- **Two gates, one chokepoint.** `ChatMessagesService.assertLabEntry` (daily limits, then `assertCanUseLabModel` per
  named model) and, per call, `admitIfLabCall` → `AccessControlService.admitLabCall` in BOTH `callProviderOnce` and
  `streamCandidateOnce`, before the hold. Never add a lab model call outside the chokepoint.
- **A new lab** wraps its manager call in `runAsLabRun`, adds its targets to `lab-model-target.utility.ts`, and adds
  its ledger context to `LAB_LEDGER_CONTEXTS`. Miss one and its models skip the plan, price and quota checks.
- **A lab hop gets provider and model from `resolveLabCallTarget(model, selection)`**, never `parseJudgeModel` plus a
  local default: a cloud pick carries its provider in the selection, and its model id may hold a colon.
- **`models[]` and custom pipeline stages accept `"PROVIDER:model"`.** Until 2026-11-29 they reached connectors with
  no plan, cost-class or published-price check.
- **Judge and critic use the JUDGE ledger chat shares**, so they are lab calls only inside a lab run
  (AsyncLocalStorage, `utilities/lab-run.utility.ts`). Normal chat's judge is not admitted as a lab call; a judge or
  critic the user picked there is checked in `JudgeRefereeManager` (see "Chat billing gaps").
- **Ceilings:** 500 calls and 2,000,000 tokens a run. The in-flight quota hold is per replica: two runs on two
  replicas can each spend the same headroom, as two chat sends can.
- Specs: `lab-cloud-models.spec.ts`, `services/__tests__/access-control.lab.spec.ts`.

## A background run never throws (2026-11-30)

Compare answers 201 and finishes in the background, so nothing awaits it. Deleting the thread mid-run made the write
fail, then the failure path's own write failed too, and the unhandled rejection ended the whole process (old bug,
found live on the dev stack). Every write on a background task's failure path is inside `try/catch`
(`storeRunFailure`, `handleBackgroundFailure` in Repair). Spec: `compare-deleted-thread.spec.ts`.

**A restart ends it, and says so (2026-12-11, ADR-286).** Compare and the nine labs live in memory only. They start from
HTTP, so nothing replays them and nothing is charged twice. Each is started through `runInMediaTurn` or
`trackBackgroundRun`, which also writes a `chat_background_runs` row; a new background run is started the same way.
`InterruptedRunManager` stores one `RUN_INTERRUPTED_MESSAGE` reply per run: on shutdown for its own runs, and after a
kill (SIGKILL, out of memory) when any replica's sweep finds a row with no heartbeat for 2 minutes. Nothing is
resumed: step outputs are not stored. Specs: `interrupted-run.manager.spec.ts`, `killed-background-run.spec.ts`.

## A restart hands back the answers being written (2026-12-24)

An ordinary chat answer being written at a restart ends in exactly one of two ways: another replica answers it (a text
answer, from the start), or the thread gets `RUN_INTERRUPTED_MESSAGE` (a picture, sound, video or file whose generation had
started: only those claim the generation slot). Never silence.

**Why it vanished.** (1) Releases roll the 4 replicas with `remove_replica` in `scripts/deploy-prod.sh`, which was
`docker rm -f`: SIGKILL, no hook, no ack. The broker did redeliver, but only after the dead run's 20 s lease ran out,
and a replica later in the same rollout could be killed with the redelivered turn on it. (2) On SIGTERM
(`docker restart`, any compose recreate) Nest destroys feature modules first and the global ones (Redis, Prisma, then
RabbitMQ) last, and nothing waited for a running turn: it threw on a closed connection, `onMessageRouted` swallowed the
error, the consumer acked, and no reply was stored. Specs: `src/__tests__/shutdown-order.spec.ts` (the order),
`services/__tests__/turn-shutdown.spec.ts`.

**What happens now (`TurnShutdownManager.onModuleDestroy`, in `ChatMessagesModule`, before any connection closes).**

1. `RabbitMQService.stopConsuming()`: no new delivery; one that still arrives is handed back unread.
2. A delivery only waiting for another run's lease is handed back at once.
3. Running turns get `TURN_SHUTDOWN_GRACE_MS` (10 s) and answer normally if they end in it.
4. The rest are abandoned: lease freed, `LiveTurn.abandoned`. An abandoned turn that has not asked for its generation
   slot is refused it (`TurnAbandonedError`) and writes nothing; one already generating may still finish. A failure of
   an abandoned turn writes no error reply (`currentTurnAbandoned()`), and `onMessageRouted` throws
   `DeferDeliveryError`, so the message stays unacked and the broker gives it to another replica when the channel
   closes. There the ADR-286 rules decide: not started is answered once, started gets the one interrupted notice,
   charges are claimed once in `chat_turn_charges`.

- **`stop_grace_period: 20s`** for chat-service in both compose files (the 10 s default would kill the process before the
  connections close), and `remove_replica` runs `docker stop` before `docker rm -f` so a release uses it. Worst case a
  restart is 10 s longer per replica, only when an answer is being written; an idle replica stops as before.
  `TURN_SHUTDOWN_GRACE_MS` is an invariant (it must fit that stop time), not a setting.
- **A hard kill** (SIGKILL, out of memory) runs no hook: the message is redelivered when the connection drops and waits
  for the lease (`TURN_RUN_LEASE_MS`, 20 s), then the same rules apply.
- **A coding-agent run (runtime v2 loop)** handed back before its claim is answered by another replica. After the claim a
  second delivery is refused, so the stop ends the run as failed with `TURN_INTERRUPTED_CODE` (`endInterrupted`), also when
  the stop falls inside the claim. Before 2026-12-24 the client waited up to an hour. No tool or model call runs twice.
  Spec: `runtime-v2-loop.shutdown.spec.ts`. A hard kill (SIGKILL) still leaves such a run waiting.
- The notice text is English (`RUN_INTERRUPTED_MESSAGE`); a handler in another module that fails during a stop is left
  unacked by `@claw/shared-rabbitmq` too (see its `stopConsuming` and `DeferDeliveryError`).

## A routed turn is billed once, however often it is delivered (ADR-286)

A restart before the answer is stored delivers `message.routed` again, and the turn runs again.
`AccessControlService.finalizeCredit` and `recordUsage` claim a `chat_turn_charges` slot first; a settlement an earlier
delivery already made releases its hold instead.

- **Settle and record only through those two methods.** A direct `payg.finalize` or quota call bills a redelivery twice.
- **A new call to a service that bills on its own** asks `mayStartTurnGeneration()` first, as `startMedia` and the
  delegated branch of `reservePaygHold` do.
- Spec: `turn-charged-once.spec.ts`.

## A file try that ends through our fault gives its tokens back (ADR-319, 2026-12-23)

The model that writes a file (`FileGenerationDispatchManager`, ledger context `FILE_GENERATION`) and the model steps of a file turn
(`FileHelperModelManager`: office edit plan, platform summary) are the user's call, charged by the chokepoint above. A try that ends with no file
through our fault gets those tokens back.

- **Every call of a try is named.** Its `requestId` is `filetry:<userMessageId>:<regenerateCounter>:<tag>` (`file-try-charge.utility.ts`: `writerCallId`,
  `fileTryCallId`, `chargeIdOf`; 128 characters at most, no colon inside a part). `settlePaygHold` and `recordChokepointUsage` pass it on as
  `chargeId` to `internal/quota/finalize`, and a credit hold keeps it as its request id. A new model call inside a file try must be given one.
- **Say how a try ended.** `hold.release(reason, code)` carries a code; `file-try-end.utility.ts` (`thrownTryEnd`, `isOurFaultEnd`) maps a thrown error
  (a Stop is `CANCELLED`, never ours). Whether a code is ours is one pure function, `fileTryEndVerdict` in `@claw/shared-types`; do not re-decide it here.
- **Ask for the refund in one place per path.** The writer path calls `withRefundNotice` (`file-try-refund-notice.utility.ts`) after the release; the file-turn
  path calls `withRefundedOutcome` (`file-turn/utilities/file-try-refund-outcome.utility.ts`) once in `FileDispatchManager.run`. Both go through
  `AccessControlService.refundFileTry`, which never throws (a failed ask is `PENDING`: auth-service's sweeper finishes it).
- **The sentence "nothing was charged" (13 languages, `FILE_TRY_REFUNDED_TEXT`) is added only when auth-service answers `REFUNDED`.** Never say it on any
  other answer. A failed file whose reply was already sent (a job that fails later) gets the refund from the sweeper; the file card shows the state.
- Specs: `file-generation-dispatch.refund.spec.ts`, `file-try-refund-notice.utility.spec.ts`, `file-try-end.utility.spec.ts`,
  `file-try-charge.utility.spec.ts`, `file-turn/__tests__/file-try-refund-outcome.utility.spec.ts`.

## Chat billing gaps: quota, deadlines, caller holds, picked reviewers (2026-11-29)

Four rules. Each had a failing spec first. Not run live.

**1. Internal generate counts where it checks.** auth's credit settlement does not move the token-quota windows, so
`generateOnce` / `generateOnceStream` call `recordInternalGenerateUsage`, which ends in the same
`recordChokepointUsage` chat uses.

- Counted: `INTERNAL_GENERATE_PLAN_GATED_SURFACES` (`LIVE_ENHANCE`, `HIGHLIGHT_MODELS`). One list for the check and
  the count, so they cannot drift. `WORKSPACE_ACTION` is checked (quota only) and counted since 2026-11-30
  (`INTERNAL_GENERATE_QUOTA_ONLY_SURFACES`). `THREADS` checks no token quota and moves none. Fixed-price
  surfaces cannot take a hold here; platform-paid calls do not come here.
- Once per settled call: finalize answering `settled: false` means a second call with the same `requestId` shared the
  first one's hold, so it is not counted again. No reply (unmetered, or finalize failed) still counts.
- A failed or released call counts nothing. A cancel after streamed text counts the estimate the credit settled on.

**2. A deadline travels with the call.** `AssembledContext.callAbortSignal` is the caller's clock: a Compare lane that
takes the buffered path (plugins, media tools, a provider that cannot stream) and a Consensus candidate. Set it only
through `withCallDeadline`.

- The chokepoint aborts the cloud, Ollama and llama.cpp request, takes no hold once it fired, never retries or counts
  it against the provider breaker, and releases the aborted call's hold as `TIMEOUT`. Nothing was delivered or
  measured, so that call is not billed and not counted. A round that finished before it stays billed.
- The plugin loop starts no further tool, resumes no approved consent and asks no further model. The media loop
  cancels the running generation. It must not mark the turn stopped: lanes share one turn key.
- Never put the signal on a context shared by lanes: `VisionHelperManager.helperContext` strips it.
- Streaming Compare lanes keep using `StreamContext.abortSignal` (partial text is billed, like Stop). A deadline that
  fires before any text was shown throws in `runExecutor` (`refuseUndeliveredLaneDeadline`), so the hold is released
  as `TIMEOUT` instead of being billed (ADR-291).

**3. A caller's hold is used once or given back.** `callProvider` and `streamCandidate` run inside `withCallerHold`.
A hold passed in `paygCall.hold` is taken by exactly one paid pass (`takeCallerHold`). Anything that ends the call
first (circuit breaker, provider-key pre-flight, lab refusal, plan notice, deadline) releases it at once. A later pass
that still carries a taken hold reserves a new one: the media loop's answer-without-tools retry used to reuse the
released hold and was never charged.

**4. Reviewers follow the plan.** Normal chat's judge (`thread.judgeModel`) and critic
(`criticModel`) pass `AccessControlService.assertCanUsePickedReviewModel` (judge plan access with cost class,
exposure; no price rule and no quota check) inside their own `try`.

- Platform picks: the local default judge (no `judgeModel`) is never refused. The automatic critic
  (`selectCriticModel`, no `criticModel`) is chosen only if `mayPlatformReviewWith` allows it (2026-11-30): judge
  plan access, exposure, own published price, not above the free-credit output price cap; else an installed local
  default; else no critic, with `CRITIC_NO_ALLOWED_MODEL_SUMMARY`. It fails closed.
- A refusal keeps the answer: the judge is `UNAVAILABLE` (never "verified"), the critic shows its failure marker, both
  with a "not available on your plan" summary. No other model is substituted.
- Revision re-calls the generator that already answered, so it is not checked again.
- Compare is unchanged: it checks its judge and critic at lab entry and at the chokepoint.

Specs: `internal-generate-quota.spec.ts`, `lane-timeout-billing.chokepoint.spec.ts`,
`compare-lane-hold-release.chokepoint.spec.ts`, `chat-review-plan-gate.spec.ts`.

## Image generation dispatch contract (batch 10a, 2026-09-25)

`callImageService` → image-service `POST /api/v1/internal/images/generate`
with `Authorization: buildInterServiceAuthHeader()` and an
`ImageGenerateRequest` body (`types/execution.types.ts`):

- `threadId` / `userMessageId` from the turn's last USER message — the
  `ImageGeneration` row's thread/message columns were always null before.
- `referenceFileId` = the attached image's file-service id, sent with the
  base64 so image-service can re-read the same image on a retry (it stores the
  id, never the bytes).
- `assistantMessageId` is **not** sent: the assistant message is stored from
  this call's answer, so it has no id yet. Once `storeAssistantResponse` has
  stored it, `ImageGenerationLinkClient` (fire-and-forget, 5 s,
  never throws) posts `{ userId: thread owner, assistantMessageId }` to
  image-service `POST /api/v1/internal/images/:generationId/assistant-message`.
  The card still reads `metadata.generationId`; the link only fills the image
  row's column (owner-checked, first link wins, successors included).

The contract is asserted on both sides: chat's
`chat-execution.manager.spec.ts` ("image-service generate contract") and
image-service's `dto/__tests__/generate-image.dto.spec.ts`.

## Local-runtime rich-progress wiring (PR1-5 — **IMPLEMENTED** 2026-05-31)

The cloud rich-progress stack in this service (`ChatStreamService` +
`ProviderStreamExecutor` + `@Sse('stream/:threadId')` + `AiStreamStage` +
`AiStreamProtocol`) is the foundation that local-runtime rich-progress now
extends end-to-end. PR1 shipped the contract; PR2 wired text-runtime final
timings + bottleneck through this service. The original "extension point"
stub in this file is now IMPLEMENTED — see the wiring table below.

| Seam                                               | Status / wiring                                                                                                                                                                                                                                                                                                                                                                                     |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ChatStreamService` (RxJS Subject per thread)      | Unchanged. Same Subject; both `StreamEvent` and `ClawRuntimeProgressEvent` envelopes coexist on the SAME SSE channel.                                                                                                                                                                                                                                                                               |
| `ProviderStreamExecutor` (OpenAI-SSE + Ollama)     | **PR2 wired.** `applyFragment()` now reads `fragment.finalTimings` from the terminal frame and stashes it on `LoopState.finalTimings`. `transitionStage()` + `closeStageIfActive()` capture per-stage wall-clock windows into `LoopState.stageTimings`. `finalize()` calls `buildFinalMetrics()` which merges the live tracker snapshot with `computeFinalStreamMetrics()` and adds `stageTimings`. |
| Final `METRICS` event payload (`StreamMetrics`)    | **PR2 enriched.** Now includes `modelLoadMs` / `promptEvalMs` / `generationMs` / `tokensPerSecond` (computed by `final-metrics.utility.ts`) + `bottleneck` (`{ stage: 'modelLoad' \| 'promptEval' \| 'generation', durationMs, percentOfTotal }`) + `stageTimings` (`Record<AiStreamStage, { startedAtMs, endedAtMs }>`).                                                                           |
| `final-metrics.utility.ts` (new, PR2)              | Single source of truth for picking the slowest of (modelLoad, promptEval, generation) when those numbers are available, and for converting Ollama nanosecond timings to ms via `extractOllamaFinalTimings` from `@claw/shared-utilities`. Returns `undefined` bottleneck on cached / zero-duration responses; FE then skips the breakdown bar.                                                      |
| `provider-stream-reader.utility.ts` (PR2 extended) | Terminal-frame Ollama NDJSON `done: true` chunks now populate `NormalizedStreamFragment.finalTimings` instead of being dropped. OpenAI-SSE path unchanged (no native timings block).                                                                                                                                                                                                                |
| `StreamEvent` envelope                             | Coexists with `ClawRuntimeProgressEvent` (`@claw/shared-types/runtime-progress`) on the SAME SSE channel. Frontend consumers (`useChatStream`, the runtime-progress panels including `RuntimeBottleneckBreakdown` and the now-real `RuntimeStageTimeline`) handle both shapes.                                                                                                                      |
| `@Sse('stream/:threadId')` controller              | Unchanged.                                                                                                                                                                                                                                                                                                                                                                                          |

**Do not introduce a parallel SSE channel for local runtimes.** The "extend,
don't parallelize" mindset is the binding rule here. The `finalTimings`
plumbing currently consumes Ollama's NDJSON terminal frame only; the
llama.cpp OpenAI-SSE `timings` block should flow through the same
extractor in a follow-up.

Full architecture: [`docs/03-architecture/runtime-progress.md`](../../docs/03-architecture/runtime-progress.md).

## Branching copies a conversation, it does not move it (2026-08-28)

`POST /chat-threads/:id/branch` with `{ fromMessageId }` creates a new thread
holding every message up to and including that one. The original is untouched —
that is the whole difference from editing, which truncates the thread it belongs
to. Branching needs no warning because nothing is lost.

- **One transaction**, under the same advisory lock and daily chat ceiling as an
  ordinary new thread. A branch is a thread; exempting it would make branching
  the way around the limit. It refuses with `PLAN_DAILY_CHAT_LIMIT_EXCEEDED`,
  the same code, so callers have one refusal to handle.
- **The pivot must belong to the thread.** Otherwise one conversation's history
  could be grafted onto another.
- **Copied messages take fresh ids, and keep everything else** (2026-09-29,
  ADR-130): `metadata` (attachment `fileIds`, reasoning, research panels),
  token/cost/latency, `originalContent`/`editedAt` and the ORIGINAL `createdAt`.
  Two threads must not claim one message id (receipts hang off it), but the
  timestamp is load-bearing — messages order by `createdAt` alone, and a bulk
  insert that let the column default stamped every row identically.
- **Lineage is recorded** — `branchedFromThreadId`, `branchedFromMessageId`,
  `branchRootThreadId` (inherited from the source; `branchLineageFor`). Plain
  ids: deleting the source leaves the branch, and `GET /chat-threads/:id/lineage`
  reports `parentDeleted`.
- **Privacy switches travel** — `useMemory`, `useContext`,
  `useCrossThreadContext` are copied (`copyThreadSettings`). Defaulting them
  back on silently undid a memory-off choice.
- **An opted-out chat is not a source** (SEC-006). `findCandidateThreads`
  requires `useMemory` AND `useCrossThreadContext` on the CANDIDATE thread, and
  `publishMessageCompleted` sends `useMemory` so memory-service learns nothing
  from a memory-off chat.
- **A memory-off chat is not a READER either** (2026-10-01). `useMemory:false` used to
  clear only the memory-service block; other threads still arrived through
  cross-thread retrieval (default on), so an agent run leaked an old chat marker
  1 run in 3. `ContextAssemblyManager.assemble` now enables cross-thread only when
  `useCrossThreadContext === true` AND `useMemory !== false`. Live signature: the
  gateway debug line `memories=0 crossThread=N` with N>0 on a memory-off thread.
- **A branch family never feeds itself.** `CrossThreadRetrievalManager`
  excludes the root and every thread sharing it, or a branch could retrieve what
  its source said AFTER the fork. Any new path that creates a thread from
  another thread must set `branchRootThreadId` via `branchLineageFor`.
- **The branch carries the source title.** It is the same conversation up to
  that point. An untitled source branches untitled and names itself from its own
  first message — which is that same message.

## Quotes are structured metadata, never content (2026-09-30, ADR-131)

`POST /chat-messages` takes `quotes: [{ sourceMessageId, text }]` (at most 3,
text up to 2,000). `resolveQuotes` reads every id under the SAME thread
(`findQuotableInThread`) and refuses a missing one with 404
`QUOTE_SOURCE_NOT_FOUND` before storing anything. Quotes land in the user row's
`metadata.quotes` (with the source role); `content` stays what was typed.

- **The three prompt builders call `withQuotedContext`** (chat, Gemini-native,
  single-string) for every turn in history. A new builder must too.
- **Anything else that hands the user's request to a model uses
  `latestUserTurnText`** (judge, critic, image prompt, file prompt, estimate
  fallback). `quoted-turn-accessor.spec.ts` fails on a raw
  `lastUserMsg?.content` in a manager. Intent detectors ("continue",
  "remember this", edit intent) and the memory `userContent` stay on the raw
  typed text on purpose.
- **A quote is sendable input**, like a file: `requireContentOrAttachments`
  accepts an empty `content` when `quotes` is non-empty.
  `resolveRoutingContent` wraps EVERY quoted turn, so `message.created.content`
  carries the heading and blockquote whenever quotes exist.
- **The research re-write of metadata passes the quotes again**
  (`buildMessageMetadata(dto, run, quotes)`); it replaces the metadata, so
  forgetting them there would erase the quote once research finishes.

## Regenerate: a chosen model, the same plan gate (2026-09-30, ADR-132)

`POST /chat-messages/:id/regenerate` takes an optional
`{ routingMode: AUTO | MANUAL_MODEL, provider, model }`; empty = the old rule
(pinned model, else the original mode), decided in `resolveRegenerateRouting`.
Regenerate AND edit-and-rerun now call `assertCanSendMessage` before
publishing (the edit before it deletes anything) and put `allowedModels` +
`modelAccessMode` on the event — both skipped it, so routing saw a
restricted-to-nothing plan. `message-created-publishers.spec.ts` fails for any
new publisher without the access mode (a pinned Runtime V2 start is the
allowlisted, fail-closed exception; its AUTO start sends the whole plan).
The body is optional: no body = `{}`.

`POST /chat-threads/:id/branch` takes `cut: INCLUDE | BEFORE` (`BranchCut`).
BEFORE copies strictly older messages; the frontend's "Edit in a new branch"
uses it and prefills the edited question without sending it.

## Answers store the evidence the model was shown (2026-09-30, ADR-133)

`runLlmAndStore` writes `metadata.citations = toStoredCitations(context.researchEvidence)`
— `[{ index, title, url, snippet }]`, `index` = the `n` of the `<web_source n="…">` fence
`formatResearchBlock` printed (cited as `[n]`). The frontend links an answer's `[n]` ONLY through this list (rule 41
§16). Change the block's numbering and `toStoredCitations` together
(`context-assembly-citation-numbering.spec.ts` fails otherwise). When
SEARCH_FIRST applied, NO citations are stored — its search list is a second
`[1]..[k]` in the prompt. Lanes, labs, the Runtime V2 continuation and
keyword-fallback save turns store none yet (AI save turns go through `runLlmAndStore` and do).

## Editing a prompt truncates the thread (2026-08-28)

`POST /chat-messages/:id/edit` rewrites a user prompt and re-runs the thread
from that point. It is destructive by design and the frontend warns before
calling it.

Three rules, each with a failure it exists to prevent:

- **Only a `USER` message.** Editing an assistant turn would let the transcript
  claim a model said something it did not, which is the one thing a chat log has
  to be trusted about. Refused with `MESSAGE_NOT_EDITABLE` (409).
- **Everything below is deleted.** Those were answers to a question that no
  longer exists; leaving them attaches an answer to something nobody asked.
  `ChatMessagesRepository.deleteCreatedAfter` compares on `createdAt` — there is
  no ordering column, and an assistant reply is seconds behind its prompt.
- **An unchanged edit is refused** with `MESSAGE_EDIT_UNCHANGED` (400), so a
  stray click cannot delete the rest of the thread and spend tokens re-running
  the same prompt.

`original_content` is written once, on the first edit, and never overwritten.
The context receipt on an assistant answer names the prompt that produced it;
once the prompt can change, keeping the text as first sent is the only way that
claim stays checkable.

The re-run publishes `MESSAGE_CREATED` with `regenerate: true` — the same flag
regeneration uses — so routing does not bill it against the daily message
ceiling. It is the same turn, run again.

## Image moderation gates ads, not the share (2026-08-28)

A published share containing images is **always** readable by link. The scan
decides one thing only: whether it may additionally carry advertising and be
offered to search engines.

`ImageSafetyScannerService` runs **after** publish, never during. Publishing must
not wait on a third-party moderation API and must not fail because that API is
down — the share is the user's, the ad decision is ClawAI's, and only the second
depends on the scan. It is fire-and-forget with the rejection swallowed.

Google Cloud Vision SafeSearch, not a model asked to guess. What hangs on the
answer is ClawAI's own ad account, which is not something to stake on a
heuristic. Only `SAFE_SEARCH_DETECTION` is requested — no labels, no text, no
faces — so a user's image is not incidentally run through a general-purpose
analysis pipeline.

The policy is deliberately strict and fails closed in every direction:

- **POSSIBLE is a rejection**, not a maybe. Wrongly approving one image risks
  the ad account; wrongly withholding ads from one share costs almost nothing.
- `spoof` and `medical` are **not** moderated — a doctored photo or a clinical
  image is not an advertising problem, and rejecting on them would withhold ads
  from legitimate technical conversations.
- A missing annotation, a missing category, or an unrecognised likelihood is
  **never** an approval. A future Cloud Vision level this code has not heard of
  cannot quietly pass.
- `UNAVAILABLE` is not `REJECTED`. "The API was down" is not a verdict about the
  image, and recording it as one would blame the user's picture for an outage.
- With **no key configured**, assets stay `PENDING` rather than being marked
  `UNAVAILABLE`, so they remain eligible for a later scan once a key exists.

`scanReason` carries category names only. It is read by operators and must never
become a pointer back to the content it describes.

## Image generation is a capability, not a deployment (2026-08-28)

`IMAGE_OPENAI`, `IMAGE_GEMINI`, `IMAGE_LOCAL` and `IMAGE_LOCAL_COMFYUI` are not
connector models and have no row in the model-exposure registry. They are
capabilities: image-service resolves the **OpenAI or Google connector's own API
key** at call time, and the local ones talk to Stable Diffusion / ComfyUI in the
opt-in `local-ai` compose profile.

So the exposure gate — "is this deployment offered?" — is unanswerable for them,
and it answered **no**. Selecting any image model in the composer returned
`403 MODEL_NOT_EXPOSED` no matter how the connectors were configured.
`assertModelExposed` now returns early for `isGenerationProvider(provider)`;
availability is enforced downstream, where image-service fails with a specific
error if the borrowed connector has no credentials.

The frontend used to push all three into the picker unconditionally, so a
cloud-only install advertised "SDXL Turbo (Local)" with no local runtime, and an
install with no Google connector advertised "Gemini (Image)". Each capability is
now gated on the connector whose key it borrows (`IMAGE_CAPABILITIES`).

Stable Diffusion and ComfyUI are **already** opt-in in dev and prod compose
(`profiles: ['local-ai']`, same gate as Ollama and llama.cpp). They are not
deployed unless `CLAW_LOCAL_AI=true`.

## A routed run must never fail silently (2026-08-28)

Reported as "sometimes it gets stuck". Two defects, both reproduced.

**Regenerate published the wrong id.** The regenerate button is rendered only on
assistant bubbles, so `POST /chat-messages/:id/regenerate` always received an
ASSISTANT row id. `regenerateMessage` republished that id, and
`resolveRoutedMessageWindow` matches on `role === 'USER'`, so the lookup threw
`ROUTED_MESSAGE_NOT_FOUND` every single time. `resolveRegenerationTarget` now
resolves an assistant row to the question it answered — `metadata.sourceMessageId`
first, then the nearest preceding user turn — and publishes that id **and that
content**. The content mattered too: routing scores the published text, and it
was being handed the model's own previous answer.

**The failure was invisible.** Everything from `emitRequestAccepted` through
context assembly sat OUTSIDE the `try` in `handleMessageRouted`. A throw there
skipped `handleMessageRoutedFailure` — the only code that writes an error row
and emits a terminal stream frame — and `onMessageRouted` then caught it and
returned normally, so the broker ACKed. No answer, no error, no terminal event:
the client spun until it gave up. The guarded region now starts immediately
after `emitRequestAccepted`, with `thread` and `routedMessages` hoisted so the
failure handler still gets whatever was resolved before the throw.

**Every regenerate test used a USER row**, which is the one shape the UI cannot
produce — that is why CI stayed green. Any new test here must cover the
assistant-row case.

## Memory and context-pack injection (2026-08-28)

Reproduced and fixed with a throwaway harness that plants a codeword the model
cannot otherwise know and asks a question only answerable from it. **A count is
not evidence of injection** — that was the bug, so any future check here must
assert on the model's answer, never on a counter.

Four defects, all measured before and after:

1. **Short prompts skipped retrieval entirely.** `shouldSkipExpensiveContext`
   returned true for any prompt of three words or fewer, and
   `fetchAssembledInputs` then returned `[]` for memories, context-pack items
   AND workspace context. "the codename?" got nothing. Only a pleasantry is
   skipped now.

2. **Standing memories were filtered by topic.** Fixed then for standing ones only; since ADR-226 (2026-11-28)
   **no memory is filtered at all**: `selectMemoriesForPrompt` returns standing memories first, then every other one
   ordered by Unicode word overlap, capped at `PROMPT_MEMORY_LIMIT` (50). Only the window fit may shorten them.

3. **The cap was three, across all kinds.** Gone with the topical filter (ADR-226).

4. **The reported count was the fetched count.** `metadata.memoryCount` used
   `context.memories.length` — everything retrieved — while the prompt carried
   the filtered subset. That is literally the reported symptom: "I see it
   written 1 memory but it is not sent to the model". Use
   `ContextAssemblyManager.injectedMemories(context)` for any number shown to a
   user; never `context.memories.length`.

Note that `context-preview.service.ts` retrieves through memory-service's
`/internal/memories/retrieve`, which is a **different** path from the one the
real prompt uses here. The preview and the prompt can still disagree; treat the
preview as indicative, not authoritative.

**2026-09-29 (ADR-127, rules/57):** packs come from memory-service
`POST /internal/context-packs/for-chat` — attached ids PLUS the user's enabled
USER-scope packs and THREAD-scope packs for this thread, owner-scoped, service
token. The thread's `useMemory` / `useContext` switches now gate the fetches
(they were ignored). Memories and pack items are fitted by
`fitTextsByRelevance` (markdown chunks ranked against the question, preamble
always kept) instead of head-truncation, so a fact on page 30 of a 250K pack
reaches the model. The pack block is headed "not a request to create
anything" and grouped under `### <pack name>`; receipt pack items carry real
`id`/`contextPackId`.

## Thread titles are derived, never generated (2026-08-27)

A thread is named after its opening message the first time an assistant answer
lands, in `ChatMessagesService.resolveDerivedTitle`.

**Derived, not model-written.** Every call in this service runs through the
universal token-deduction chokepoint, so asking a model for a title would spend
the user's own allowance on a cosmetic field they never asked to buy. The
opening sentence of a prompt is already what the person would have typed.

`deriveThreadTitle` (`modules/chat-threads/utilities/`) drops fenced blocks,
unwraps inline code, strips heading and emphasis marks, collapses whitespace,
takes the first sentence, and cuts at a word boundary with an ellipsis. It keeps
a question mark and drops a full stop — a title is a name, not a quotation. It
returns `null` when nothing usable survives, and the thread stays unnamed: a
title made of backticks is worse than none.

**It only ever fills a blank.** A title the person typed, or one derived on an
earlier turn, is never overwritten — a thread that renamed itself as the
conversation moved on would be unfindable in the list.

The scan skips past a system or tool row to find the opening user turn, because
a thread can open with a system prompt and a research run writes a placeholder
before the answer.

Before this, titles were whatever the first eighty characters happened to be:
`Create ONE new file. Read NOTHING. No prose before the tool call. Use
"create". ` became `Create ONE new file`.

## Inter-service auth for file-service internal endpoints

`claw-file-service`'s `/api/v1/internal/files/*` routes (`:id/content`, `:id/chunks`, `download/:id`, `store-image`, `upload-internal`, `download-internal`, `metadata-internal`) are guarded by `ServiceTokenGuard`. Every call from this service to those routes MUST send `Authorization: Service <token>` where `<token>` is the value of `INTER_SERVICE_AUTH_TOKEN` (the single shared secret in root `.env` — do NOT introduce a per-service variant).

Use the wrapper:

```ts
import { buildInterServiceAuthHeader, httpRequest } from '../../../common/utilities';

await httpRequest({
  url,
  method: 'GET',
  headers: { Authorization: buildInterServiceAuthHeader() },
  timeoutMs: 10_000,
});
```

The wrapper lives at `src/common/utilities/inter-service-auth.utility.ts` and reads `AppConfig.get().INTER_SERVICE_AUTH_TOKEN`. Mirrors the pattern in `apps/claw-workspace-service/src/common/utilities/file-service-client.utility.ts#buildAuthHeader`. Forgetting the header will manifest as `401 Service token required` from file-service; users will see context-assembly silently skip attached files (caught as non-blocking) and judge/critic compare lanes will run without their attachments.

**The same holds for every sibling's `internal/*` route, and for ours** (security audit 2026-11-27). `ChatInternalController` (`generate`, `generate-stream`, `model-authorization-metrics`) and `ChatThreadsInternalController` (`threads/seeded`) carry a class-level `ServiceTokenGuard`. Outbound, workspace-service's `internal/workspace/search` now requires the token too: `fetchWorkspaceContext` sends it, and a missing header would silently drop workspace context the same way. `tools/__tests__/internal-controllers-guarded.test.mjs` fails any internal controller without a class-level guard.

## chat-service runs 4 replicas (2026-08-28)

**Superseded.** This was a correctness constraint while the stream lived in
process memory. It no longer is: the stream bus and the Stop broadcast moved to
Redis and production runs `CHAT_SERVICE_REPLICAS=4`
([ADR-077](../../docs/13-adr/adr-077-chat-service-horizontal-scaling.md)).

What follows is kept because it explains WHY scaling was unsafe, and the three
things that had to be true before it became safe.

`ChatStreamService` keeps its event bus, its per-thread replay buffer and its
event-id sequence in process memory (`Subject`, and two `Map`s). A client
connected to replica A therefore never sees an event emitted on replica B, and
no amount of polling hides that while a run is in flight — the poll recovers the
finished answer, not the stream.

That is the failure this used to describe, and all three preconditions are now
met: the bus is in Redis, Stop is broadcast, and the compose file no longer
fixes a container name or a host port. Raising `CHAT_SERVICE_REPLICAS` is safe.

**What is still NOT safe to scale** is any service whose in-process state has
not been audited the way this one's was. The compose files keep
`container_name` on every other service deliberately — Docker then refuses to
scale them, which turns an unaudited assumption into an error instead of a
silent, partial outage.

A restart mid-run drops the partial text. That is accepted: the assistant row is
written on completion and the client's two-second poll renders it, so what is
lost is the typing animation, not the answer.

## The chat stream bus is Redis-backed (2026-08-28)

`ChatStreamService` no longer keeps anything about a stream in process memory.
Its event bus, replay buffer and event-id sequence all live in Redis, because
RabbitMQ hands a routed message to exactly ONE replica while the browser's SSE
connection is pinned to whichever replica nginx routed it to. Those are the same
instance only by coincidence.

Four invariants, each with the failure it prevents:

- **`emit()` never touches the local `Subject` directly.** It publishes, and the
  frame comes back through this replica's own subscription like everyone else's.
  One delivery path means one ordering, identical everywhere, and no
  de-duplicating a locally-emitted frame against its own echo.
- **`sequence` and `eventId` are assigned by Redis, not by the service.** They
  must be monotonic per thread across every replica: the browser discards a
  progress stage whose sequence is below one it has already rendered, so a
  per-replica counter would make a retry picked up by a second replica look
  stale and silently vanish from the UI.
- **`emit()` stays synchronous.** It is called from ~30 sites across every
  orchestration mode; making it awaitable would put a Redis round-trip in front
  of each. Ordering still holds because ioredis writes commands to one
  connection in call order and Redis executes them in arrival order — frames are
  sequenced in the order `emit` ran, not the order their promises settle.
- **`resetReplay` clears the buffer and leaves the sequence alone.** Resetting
  the counter would restart numbering at 1 and trip the stale-stage guard above.

The publish is one Lua script so the sequence, the replay record and the fan-out
are atomic. As three round-trips, a client could be handed a replay missing the
frame it had just been shown live. The script deliberately does not
`cjson.decode` the frame: cjson cannot tell an empty array from an empty object
and encodes both as `{}`, so the first array field anyone adds to `StreamEvent`
would corrupt silently, in every frame, with no test that would catch it.

**Replay is now asynchronous**, so replayed frames arrive on a later microtask
rather than during `subscribe()`. `streamEvents` therefore subscribes to live
frames BEFORE reading the replay and de-duplicates by `eventId` — subscribing
afterwards, as it did while the buffer was in memory, drops anything emitted
during the read. The old code got away with it only because there was no gap.

Redis being unreachable degrades to local-only delivery rather than silence, so
a single-replica install behaves exactly as it did before.

This removes the first of the blockers named in
[ADR-076](../../docs/13-adr/adr-076-chat-stream-durability.md). It does **not**
by itself make the service safe to scale — `StreamCancellationService` still
holds its `AbortController`s in memory, so the Stop button would hit a random
replica and silently do nothing. The single-replica rule stands until that is
fixed too.

## A reconnect resumes from `Last-Event-ID`, not from zero (2026-09-11)

`eventId` (`"<threadId>:<sequence>"`) existed on every frame since the Redis
migration above and reached exactly nowhere: Nest's `@Sse()` decorator
auto-assigns the wire `id:` from a **per-connection counter starting at 1**
whenever `MessageEvent.id` is left unset (see `SseStream.writeMessage` in
`@nestjs/core`). Two real identifiers existed side by side and nothing
connected them, so a reconnect's `Last-Event-ID` header — had anything sent
one — would have named a number that meant nothing.

Three small changes, no new state:

- `ChatStreamController` now sets `MessageEvent.id` from the frame's own
  `eventId`, overriding Nest's counter. `extractEventId` reads it defensively —
  HEARTBEAT and the runtime-v2 protocol's own event shape carry no `eventId`,
  and both must pass through with no `id:` line rather than throw.
- `ChatStreamBusService.replay(threadId, afterSequence?)` filters the buffer to
  frames after a known sequence. Omitting the argument is the historical
  behaviour — the whole buffer — which is also the fallback for an id this
  thread's buffer has already rolled past.
- The frontend's `sse.utility.ts` — a `fetch`-based reconnect loop, not a real
  `EventSource`, so nothing does this on the browser's behalf — tracks the last
  `id:` line it parsed and sends it back as `Last-Event-ID` on the next attempt.

**Only the legacy chat path resumes this way.** Runtime v2 (`?protocol=v2`,
the coding-agent's channel) already has its own numeric cursor (`query.after`)
from `RuntimeV2Store`; forwarding `Last-Event-ID` into that path would mean
nothing, so `RuntimeV2StreamService.selectEvents` only threads it to
`chatStream.streamEvents`.

Verified live: a real send showed `id: <threadId>:1` on the wire, matching
`data.eventId` — not a bare Nest counter — with no `Last-Event-ID` on the fresh
connection. See `docs/14-risk-debt/chat-pipeline-audit-2026-09.md` finding D4.

## Stop works across replicas (2026-08-28)

`StreamCancellationService` still keeps its `AbortController`s in process memory
— they cannot leave the process that owns the provider connection. What moved
across replicas is the **decision**: Stop is broadcast on a Redis channel and
whichever replica is actually running the model aborts it.

Without this, Stop posts to whichever replica nginx picked, finds no controller,
and returns quietly while the model keeps generating and keeps being billed. It
is the failure mode that costs money rather than just annoying someone.

- **The `DEL` is the source of truth for "was anything running", not the local
  map.** The replica serving the Stop usually does not hold the run. `DEL`
  reports 1 only to the caller that actually removed the key, so two concurrent
  Stops cannot both claim the same run.
- **The broadcast happens even when the marker was already gone.** A long run
  whose marker aged out is still worth aborting if some replica holds it.
- **The marker has a TTL** for the replica that dies mid-run: `release` never
  happens, and without an expiry the key would advertise a run no process is
  executing for the rest of the deployment's life.
- **`isActive` answers only for this replica.** It is not a cluster-wide check
  and must not be used as one.

With Redis unreachable it aborts locally, so a single-replica install behaves as
it did before.

This clears the second blocker from
[ADR-076](../../docs/13-adr/adr-076-chat-stream-durability.md). The remaining
work before replicas can be switched on is deployment: `container_name` in the
compose file makes Docker refuse to scale the service at all, and
`deploy-prod.sh` would recreate every replica at once.

### Stop on an agent run uses the same registry (2026-11-30)

`runtime/runs/:runId/cancel` writes `run.cancelled`, then broadcasts `runtime-v2:<runId>` on the same channel
(`RuntimeV2RunStopService`). Do not build a second Stop mechanism.

- **A new paid call in the agent loop goes through `RuntimeV2LoopManager.paidCall`.** A direct `callProvider` would
  keep running, and billing, after Stop.
- **Register, then read the journal** (`guard`): that order is what leaves no gap for a Stop between two calls.
- **A request the provider already had is finalized, never released** (`settleStoppedAgentCall`): prompt estimate, 0
  output, quota counted. Releasing it would make start-then-Stop free provider spend. Not yet sent: released as
  `CANCELLED` (not `TIMEOUT`, which stays the Compare lane deadline's reason).
- **A buffered transport added for text must call `markProviderDispatch` just before its request**, or a stopped call
  on it is billed as never sent.
- `RuntimeRunStoppedException` is not a failure: no retry, repair, correction, breaker verdict or terminal event may
  follow it, and it never reaches a client.
- **Write the journal before you store the reply** (`appendModelOutput`, then `messages.create`). The journal
  refuses a cancelled run, which is the only atomic guard against saving a reply after an accepted Stop. A new catch
  in the loop asks `endedByStop` before it terminalizes or rethrows.

Full table and limits: `docs/04-backend/service-guide-chat.md` "Stop on an agent run".

## Stop reaches Ollama; a retried agent start replays (2026-11-30)

Full tables: [service guide](../../docs/04-backend/service-guide-chat.md#stop-reaches-local-ollama-and-ollama-cloud-2026-11-30).

- **Ollama answers whole, so Stop must abort the request.** A new Ollama call goes through the chokepoint or takes a
  scope from `utilities/ollama-stop.utility.ts`. A step that only needs to listen must not `register`: that aborts the
  holder. A Stop is forgotten by the registry once applied, so rounds of one answer carry `userStopSignal`.
- **A stopped Ollama call returns a `cancelled` answer; it does not throw.** The prompt is billed only if the request
  left; a lane deadline still throws and releases as `TIMEOUT`. Anything that calls a model and then uses its text must
  check `finishReason === 'cancelled'` (revision, escalation and the file writer do).
- **A Stop bills the words shown (2026-12-31).** A stopped replay bills shown text plus hidden thinking, a stopped
  continuation keeps its words, and the whole judge review holds one turn Stop (`underTurnStop`).
- **The start fingerprint is the client's input only.** Never hash a server-drawn id into it, and a replay must name
  the stored `messageId` (the Lua needs every key to exist). Test replay against the real store, not a mocked one.
- **A spec with a local fake runtime stubs the `*_URL` variable and calls `resetInternalHostAllowlist()`**, or it
  passes here and fails on CI.

## PAYG credit: the chokepoint reserves, the chokepoint settles (2026-08-29)

The universal token-deduction chokepoint is now also the universal **money**
chokepoint. `ChatExecutionManager.callProvider()` (buffered) and
`streamCandidate()` (streaming) each do the same three things around the
provider call:

```
hold = accessControl.reserveCredit({ userId, requestId, provider, model, surface, workflow, ... })
try   { call the provider with hold.maxOutputTokens }   ← ALWAYS the hold's ceiling
      { accessControl.finalizeCredit(hold, measuredUsage) }
catch { accessControl.releaseCredit(hold, 'PROVIDER_ERROR'); throw }
```

Rules, each with the failure it prevents:

- **The reservation IS the gate.** There is deliberately no
  `assertPaygCreditAvailable` pre-check anywhere. A second gate answers a
  question that is already stale by the time the provider is dialled, and two
  gates disagreeing is how a user gets refused under one code and charged under
  another.
- **Never call `PaygMeter` directly from a manager.** Go through
  `AccessControlService.reserveCredit / finalizeCredit / releaseCredit`. That is
  the one place `PaygCreditExhaustedError` becomes a `BusinessException` with
  `HttpStatus.PAYMENT_REQUIRED`, so every surface answers a refusal with the
  same status and the same machine code.
- **The surface is derived from the `TokenLedgerContext` you already pass**
  (`PAYG_SURFACE_BY_TOKEN_CONTEXT`). A new orchestration mode is therefore
  metered the day it is added. Pass the 10th `paygCall` argument only when the
  ledger context cannot express it — the coding agent and the vision-prompt hop
  both run as `TokenLedgerContext.CHAT`.
- **One reservation per PAID CALL, not per user request.** The Ollama Cloud tool
  loop takes a hold per turn keyed `<run>:turn:<n>` — a ten-turn agentic run is
  ten paid completions, and the later turns are the expensive ones. Runtime V2
  takes one per turn for the same reason.
- **Local Ollama is `LOCAL` at the meter, hosted Ollama is `OLLAMA` (2026-12-25).**
  `normalizePaygProvider` maps `local-ollama` → `LOCAL` and `local-llamacpp` →
  `LLAMACPP`, the two names `PaygMeter` lets through without asking auth. Before,
  both kinds of Ollama were sent as `OLLAMA` and skipped the meter, so a buyer
  past the plan limit used hosted Ollama without being charged. Never send a
  raw tag: the meter would fail closed on the operator's own hardware in an auth
  outage. What a hosted call costs is still auth-service's decision (ADR-082).
  Prices and cost classes are a different lookup: routing's catalog lists a local
  Ollama model under `OLLAMA`, so ask it with `priceProviderOf`, never with the
  meter name, or cost-class plans lose their local models.
- **`IMAGE_*` and `FILE_GENERATION` are NOT reserved here.** They dispatch to
  image-service / file-generation-service, which meter their own provider calls;
  a hold here would debit one generation twice. The text call that writes a
  file's _contents_ is a real provider call and IS metered, at
  `PaygSurface.FILE_GENERATION`.
- **A call with no `userId` fails CLOSED for a paid provider and OPEN for a
  local one.** An unattributable frontier call is unbounded liability; refusing a
  model on the operator's own hardware would take the product down for no gain.
- **`hold.clamped` must reach the user.** It lands on
  `LlmResponse.paygClamped`, on the assistant message metadata, and as a
  `StreamEventType.PAYG_CREDIT_CLAMPED` frame. A silently shortened reply reads
  as the model being bad rather than the wallet being empty.

**Compare is all-or-nothing (E2).** `ParallelExecutionManager.reserveAllLanes`
funds every lane before any provider is called and releases every hold already
taken if one does not fit, raising `PAYG_COMPARE_CREDIT_INSUFFICIENT`. A
comparison with three error columns is not a comparison, and the user has still
paid for the two that ran.

**A credit refusal ends a coding-agent run as `run.paused` (E6).**
`runtimeV2TerminalStatus` returns `'paused'` for a 402 and `'failed'` for
everything else, a used-up quota window included. Both are END states: there is
no resume route and the journal refuses every later command. The separate event
only lets a client say "add credit and start again".

**Cached and reasoning tokens are load-bearing now.** `TokenUsage` carries
`cachedPromptTokens` and `reasoningTokens`, `buildTokenUsageFields` puts both on
every `LlmResponse`, and `ProviderStreamReader` reads them off the SSE usage
frame through the shared `@claw/shared-utilities` guards (including DeepSeek's
top-level `prompt_cache_hit_tokens`). Finalizing them as zero bills a reasoning
model at nothing on its single most expensive component.

**`POST /internal/chat/generate` now REQUIRES `userId` and `surface`.** It is a
deliberate breaking change: workspace-service's AI actions, multi-model review,
chain drafting and implementation handoff all spend real provider money through
`generateOnce`, and every one of those calls used to be anonymous and free
(audit U1, U8–U10, U12). An optional `userId` would have been omitted by exactly
the callers that most need it. The response carries `clamped` so the calling
service can tell its own user why the answer is short.

**Anthropic cache: nothing that changes per turn may sit before the messages (ADR-153 amendment,
2026-11-01).** The Runtime V2 loop puts each turn's tool result in `AssembledContext.systemPromptTail`,
not in `systemPrompt`. On the cached body `splitSystemTail` + `appendTailToConversation`
(`utilities/anthropic-turn-tail.utility.ts`) make it the LAST text block of the last user turn; other
bodies keep it at the end of the one system message. A tail in `system`, even after the breakpoint,
failed live (turn 2 wrote 9,117 tokens, read 0): the system block sits before the messages.

**Anthropic cache hold sizing (ADR-153 amendment, 2026-11-01).** The hold for a cached
tool-carrying call sizes the tool catalog AND the tool-result history (`context.toolTurns`)
at `CACHED_JSON_BYTES_PER_TOKEN` (2.5 bytes per token, JSON), not 4, and adds
`CACHED_TOOL_PROMPT_MARGIN_TOKENS` (400) for Anthropic's hidden tool-use system prompt
(`constants/anthropic-prompt-cache.constants.ts`). Settlement is capped at the hold, so an
undersized hold is margin loss. A reply cut off by `stop_reason` `max_tokens` drops `tool_use`
blocks whose arguments are not complete JSON; complete ones are still released. Caching stays
OFF for every model by default. Fixed 2026-11-02: a stream cut off (no `message_stop`) after
`tool_use` blocks started now ends with usage then `done` with finishReason `length`, never
`tool_calls` or `stop`; the turn counts as unfinished for tools, is warned, and fast-path escalation
treats it as a cut-off answer. Before, `flush()` emitted no `done` and the finish defaulted to `stop`,
so a truncated tool turn looked like a clean answer with the tool dropped. The symptom as first
described (`done` as `tool_calls` with zero calls) was not reachable. Six tests in
`anthropic-stream-protocol.spec.ts`; vitest cannot run on the Windows host (Smart App Control blocks
`@swc/core`), so they were verified with a tsx script and still need a Linux container or CI run.

## Internal generate: silence is the signal, not the clock (ADR-175, 2026-10-13)

**Plan gate (2026-11-29).** Surfaces in `INTERNAL_GENERATE_PLAN_GATED_SURFACES` (`LIVE_ENHANCE`,
`HIGHLIGHT_MODELS`) pass `assertCanSendMessage` before the hold. Workspace actions check their own models and
Threads jobs carry a budget; a new surface with no upstream check belongs in that list. The same list decides whose
tokens count against the token quota (see "Chat billing gaps").

**Highlight Studio picks.** `HIGHLIGHT_MODELS` also requires `requestId` and passes
`AccessControlService.assertCanUseHighlightPick` (compare access, published non-stand-in price, vision when images
are sent). Only it may send `images[]` (JPEG, 16, 300 KB each, 4 MiB together; a seeing judge call sends 8 sweep sheets and 8 close looks). Each image is
`INTERNAL_GENERATE_IMAGE_PROMPT_TOKENS` (2,000) in the hold; live-service reserves with the same figure, so change
both together or a charge can pass its reserved maximum. `chat-body-parser.utility.ts` gives 6 MiB to
`POST /internal/chat/generate` only, after checking the service token itself (it runs before every guard); never
widen it to another path or to anonymous callers. Specs: `internal-generate-highlight.spec.ts`,
`access-control.highlight-pick.spec.ts`, `chat-body-parser-internal-generate.integration.spec.ts`.

**Caller-settled picks ([ADR-250](../../docs/13-adr/adr-250-unusable-model-replies-are-the-platforms-cost.md)).**
`settlement: "CALLER"` (`INTERNAL_GENERATE_CALLER_SETTLED_SURFACES`: `HIGHLIGHT_MODELS` only, never with
`platformPaid`): `generate` takes the hold, charges nothing, counts no quota and answers `settlement`
(reservation id and usage). `POST /internal/chat/generate/settle` (`settleCallerGenerate`) then CHARGEs (finalize and
count once) or RELEASEs; it accepts no amount. A failed or cancelled hop is still released by chat, never charged. An
unanswered CHARGE is 503 `SETTLEMENT_UNCONFIRMED`. Gemini picks that do not ask to think send the shared
`geminiThinkingSetting` (`@claw/shared-utilities`, also used by live-service; surfaces:
`INTERNAL_GENERATE_LOW_THINKING_SURFACES`): hidden thinking shares `max_tokens` and cut every judge reply short. A
Pro model cannot be turned off and gets 2,048 more: held, sent and charged alike (ADR-357). A `platformPaid` reply keeps
`unreportedOutputTokens` when there is any: live adds it to `outputTokens` for the platform's cost.
A new Gemini model must be probed before it gets `minimal` (3.7 and 3.8 Flash refuse it with a 400).

`POST /internal/chat/generate-stream` is `generate` answered as NDJSON, for
callers (thread-generation-service) that must tell a model that is still
working from one that is stuck. `generate` is unchanged for workspace-service.

- **Wire format.** Zero or more `{"type":"activity"}` lines, then exactly one
  terminal line: a `result` line (`data` is the `/generate` JSON plus an optional
  `costMicroUsd`) or an `error` line (`status`, `code`, `message`). Headers are
  flushed before the provider is dialled, so every failure after that is a coded
  line in a 200 body (a 402 credit refusal included). Service-token and body
  validation refusals stay plain HTTP statuses. The controller only delegates:
  `respondWithGenerateStream` owns the body (a controller may not `try/catch`).
- **`activity` is never a timer.** It is written from the provider chunk loop
  (`foldProviderStream`'s `onChunk`, before parsing, so thinking frames and SSE
  comments count), throttled to one a second. A blind ping would make a stuck
  model look alive.
- **Clocks** (`constants/internal-generate.constants.ts`, no env vars): idle 300 s
  (reset by every chunk, also covers the wait for the first byte), ceiling 600 s
  per call, 600 s for a buffered fallback. `httpStream` takes `timeoutMs` (idle)
  and `maxTotalMs` (ceiling) and aborts with `StreamIdleTimeoutError` /
  `StreamCeilingError`; a caller abort passes its own reason. Do not repurpose
  `OLLAMA_GENERATE_TIMEOUT_MS`.
- **Same money flow as `generateOnce`.** Both go through `prepareInternalGenerate`
  (connector, then `reserveCredit`), `settleInternalGenerate` (`finalizeCredit`)
  and release on any failure. Release reason: `TIMEOUT` (idle, ceiling),
  `CANCELLED` (caller went away), `PROVIDER_ERROR` (anything else; `generateOnce`
  keeps this for everything). Never take a hold outside these.
- **Cancel.** The socket closing before the terminal line aborts the provider
  fetch and releases the hold. Streamed chars before a failure are logged: the
  provider billed them and the hold is still released (open owner decision).
- **Codes.** `MODEL_IDLE_TIMEOUT`, `MODEL_HARD_CEILING` (504),
  `MODEL_REASONED_NO_ANSWER` (502, thinking but no answer, both endpoints; an
  empty envelope keeps `CLOUD_PROVIDER_EMPTY_RESPONSE`), `CLIENT_ABORTED` (never
  written). A message with a URL or JSON is replaced whole; a non-HTTP failure is
  `PROVIDER_UNREACHABLE`, never the error text.
- **`think` is off unless asked.** Ollama's `num_predict` covers thinking AND
  the answer, so a model left to think can return an empty answer. The Ollama
  body sends `think: false`, or `thinking: true` from the request (both endpoints).
- **`costMicroUsd`** on both endpoints is the settled outcome through
  `paygDisclosableCost` (PAYG only, `0` is real, never an estimate).
- **A provider that cannot stream.** A connector config with
  `supportsStreaming: false` gets one buffered call under the 600 s ceiling and sends no activity. A
  provider that answered `stream: true` with one JSON document is read as the
  buffered reply it is. connector-service does not send the field yet.
- **`ProviderStreamReader` reads Ollama thinking in both places** (`thinking` for
  `/api/generate`, `message.thinking` for `/api/chat`).
- Specs: `__tests__/internal-generate-stream.spec.ts` (money flow, codes, think),
  `__tests__/internal-generate-idle-timeout.spec.ts` (300 s / 600 s / cancel with
  the real HTTP client, only `fetch` faked), `common/utilities/__tests__/http-stream-timers.spec.ts`,
  `utilities/__tests__/internal-generate-*.spec.ts`.

## Provider base URLs are pinned (2026-12-12, ADR-292, closes TD-047)

Every helper in `common/utilities/http-client.utility.ts` (`httpRequest`, `httpStream`, `httpStreamBinary`,
`httpReadBinaryBase64`, `httpPostBinary`) sends through ONE function, `fetchDeclaredDestination`
(`common/utilities/declared-destination-fetch.utility.ts`), after `assertSafeRequestUrl`:

- A host this deployment chose (`isPlatformChosenHost`: a `*_SERVICE_URL` / `*_BASE_URL` / `*_API_URL` / `*_ENDPOINT`
  variable, so Ollama, llama.cpp, the local speech container and every sibling service, or `EXTERNAL_ENDPOINT_HOSTS`)
  keeps the ordinary `fetch`. A private runtime stays reachable only by being named in the environment.
- Any other host (a connector `baseUrl` an administrator typed, or a provider host written in code, passed through
  `declaredHost(baseUrl)`) goes through `pinnedFetch` with `allowPrivate: false`: resolved once, every answer judged,
  the connection made to a checked address, a private, loopback or metadata address and a redirect refused, no
  environment proxy, a new connection per call.
- **Never call `fetch` on a URL from a connector, a provider or a request in this service**; use a helper above. A new
  provider-facing helper ends in `fetchDeclaredDestination`. A self-hosted OpenAI-compatible server on a private
  address needs a `*_BASE_URL` variable on chat-service (the deployment decides, not an admin screen).
- Unit specs: `src/__tests__/setup/declared-destination-fetch.setup.ts` (a vitest setup file) makes `pinnedFetch`
  use the spec's own `globalThis.fetch`, so a spec that fakes a provider host
  works as before. A spec that tests pinning restores the real module (`declared-destination-fetch.utility.spec.ts`).

## Provider-key credit and provider error text (ADR-124, 2026-09-25)

Production showed a user raw OpenRouter JSON — "can only afford 9063", plus a
key-management URL with the key hash — because we sent `max_tokens≈31,776` and
the streaming hop threw the provider body verbatim.

- **Every provider non-2xx goes through `toProviderHttpFailure`**
  (`utilities/provider-http-failure.utility.ts`): streaming
  (`ProviderStreamExecutor.run`), buffered cloud, tool loop, `generateOnce`,
  ollama/llama.cpp, connector config. Never `new BusinessException(<provider
text>)` again. Credit refusals → `ProviderCreditExhaustedException`
  (`PROVIDER_CREDIT_EXHAUSTED`, **503** so AUTO falls through — a 402 would end
  the chain as a user-credit refusal; `messageKey`
  `chat.errors.providerCreditExhausted`). Other failures keep their code and the
  provider sentence only if it has no URL and ≤300 chars. Log provider text only
  through `redactProviderText`.
- **Exits are guarded too:** `buildChainFailureError` (URL ⇒ chain sentence),
  `emitCandidateFailure` (SSE fallback event), and
  `ChatMessagesService.handleMessageRoutedFailure` (stored reply + emitted
  error) all pass through `sanitizeUserFacingErrorMessage`.
- **Default output budget:** use `computeDefaultMaxTokensForProvider` — hosted
  providers get min(ctx-derived, 16,384); local runtimes keep ctx-derived.
- **Pre-flight (`applyProviderCreditCap`)** runs at the top of
  `callProviderOnce` / `streamCandidateOnce`, BEFORE the PAYG hold, for presets
  with `creditHeadroom` only (OpenRouter). `ProviderCreditHeadroomClient` reads
  the key balance from connector-service and the rate from routing-service
  (`internal/router-models/costs`), BigInt micro-USD, ×0.9. Unknown / unlimited /
  unpriced / fallback rate ⇒ no cap. Below 256 tokens ⇒ refuse, no hold.
- **One reactive retry (`withProviderRecovery`)**: a stated N ⇒ one retry at
  min(cap, 90% N), its own hold `<requestId>:provider-retry`. Attachment delivery
  runs once, outside the retry. Specs:
  `__tests__/provider-credit-chokepoint.spec.ts`.

### Provider caps that look like bad requests (prod 2026-10-14)

- Anthropic's spend cap is a **400** `invalid_request_error` ("reached your specified API usage limits"), Hugging Face's empty balance a 402 "no remaining credits": both match `PROVIDER_ACCOUNT_EXHAUSTED_PATTERN`, so the caller sees `PROVIDER_CREDIT_EXHAUSTED` (503) and the breaker opens, never a generic 400.
- A 413 "Request too large ... Limit N, Requested M" (Groq on_demand tier) becomes `ProviderRequestTooLargeException` (`PROVIDER_REQUEST_TOO_LARGE`, 413, numbers only, never retried).
- `metadata.pickedModelFallback.reasonCode` is the picked model's failure code, so a silent substitution is explainable. The caller of `generate-stream` should read the error frame's `message` (<= 300 chars, URL and JSON bodies already removed).

### Every provider's refusals (ADR-125)

- Small shared windows (ADR-151 addendum): `applyWindowFit` clamps the output cap to `window - prompt - 256` from `knownContextWindow` (gpt-4 = 8,192). `parseContextOverrunOutputRoom` retries the "(N in the messages, M in the completion)" refusal once; the ceiling is prompt-dependent and is not recorded as the model's learned output limit.

- The classifier also returns `ProviderOutputLimitException(maxOutputTokens)`
  (Groq / Ollama / OpenAI / Anthropic / Gemini wordings) and
  `ProviderRateLimitedException` (429, "rate-limited upstream"); both keep the
  caller's code (Runtime V2's transient retry still works) and add a
  translated `messageKey`. Account-wide exhaustion sets
  `ProviderCreditExhaustedException.accountExhausted`. Ollama cloud's 429 "weekly usage limit / add usage credits" counts as account exhaustion (ADR-151).
- `withProviderRecovery` = breaker check, one attempt, at most one retry by
  `providerRetryPlan`: credit N → 90% N; output limit → the stated ceiling
  (+ `ModelOutputLimitClient.record`); rate limit → 1.5 s wait. Own hold
  `<requestId>:provider-retry`.
- `applyProviderLimits` = `applyModelOutputLimit` (snapshot `maxOutputTokens`
  - per-replica learned map) then the key-credit cap, before the PAYG hold.
    `ModelOutputLimitClient` is an `@Optional()` constructor param; hand-built
    specs without it get no pre-clamp.
- `ProviderCircuitBreakerManager`: account exhaustion ⇒ provider refused for
  10 min with no hold/call, then ONE probe fleet-wide. State is in Redis
  (`ProviderBreakerStore`, Lua scripts in `constants/provider-breaker.constants.ts`,
  probe = `SET NX PX`), on the fail-fast connection with a 250 ms deadline; if
  Redis fails the replica uses its in-memory copy. Injected `@Optional()` into
  `ChatExecutionManager` (hand-built specs get in-memory only). Admin:
  `GET/DELETE /chat-messages/admin/provider-breakers[/:provider]` (ADMIN,
  ADR-125 addendum), shown on `/connectors`.
- Compare / consensus lanes store `userFacingErrorText(error)` — never
  `error.message` raw. Spec: `__tests__/provider-recovery-chokepoint.spec.ts`.

## AI-written files: format and writer prompt (ADR-108, 2026-09-19)

- `detectRequestedFileFormat` (utilities/file-format.utility.ts) decides the
  file format by whole words; a format after "as/to/into/in" wins. Never go
  back to substring checks: "password" became a Word file.
- The file writer's system prompt is `fileWriterSystemPrompt(format)`. Rich
  formats are Markdown, which file-generation renders (ADR-107). Never ask the
  writer for raw HTML, because it is escaped there.
- `unwrapWholeCodeFence` removes a fence only when the whole answer is one
  fence, and never for ZIP. The old regex kept only the first code block of
  any file.

## AI-file allowance (ADR-110)

- `callFileGenerationService` reserves `FILE_GENERATION` before the model
  writes anything. It consumes once the file is queued and releases on any
  failure.
- A refusal returns `fileLimitResponse`, which becomes
  `metadata.type='file_limit'` on the message. Never throw it: the send
  already returned 201. File work done without a model (convert, pack, unpack, resize) is another
  allowance (`FILE_TRANSFORM`): its refusal passes `'FILE_TRANSFORM'` and the locale, says "file tasks", and
  stores `fileLimit.feature`, so the card never says "AI-written files".
- A writer that answers with a refusal or an apology (`writer-decline.utility.ts`: short, opens with a refusal to
  help, 13 languages and spoken Arabic) is shown as chat text, makes no file and gives the place back
  (`HANDED_OVER`). A real letter of apology is content and still becomes a file.
- `reserveFeature` fails open when auth-service is unreachable. That is
  deliberate: a plan limit is a business rule, not security.

## Who writes the file, per mode (ADR-119)

- routing-service sends `fileWriter` on a MANUAL_MODEL FILE_GENERATION
  decision. `parseFileWriter` reads it off `message.routed`, and
  `resolveExecutionOptions` turns it into `ExecutionOptions.fileWriters`
  (`fileWriterOptionsFor`).
- Writer order (`toFileContentCandidates`): the user's pick, then the admin
  `FILE_WRITER` list, then local file models. LOCAL_ONLY / PRIVACY_FIRST keep
  local models only; the `FILE_WRITER` list is hosted.
- **Every writer but the user's pick is checked against the plan (2026-12-31)** in `fileWriters(userId, …)`
  (`AccessControlService.allowedAutomaticModels`); none left = `MODEL_NOT_ALLOWED_FOR_PLAN`. A new place where this service
  picks a model for the user filters its list the same way. `mayMoveToPicture` does it for picture follow-ups.
  Specs: `file-writer-plan-access.spec.ts`, `image-reroute-plan-access.spec.ts`.
- "another" / "one more" after a file re-routes in MANUAL_MODEL too and keeps
  the pick as writer (`rerouteFileFollowUp`).

## What a file writer sees (ADR-111)

- CSV and JSON writers get no INSTRUCTION memories (`fileWriterMemories`,
  `DATA_FILE_FORMATS`). A saved "end every reply with X" put X after the data
  in 33 of 37 broken CSVs.
- CSV is asked for as a Markdown table. file-generation quotes the cells.
- Measure any change to `fileWriterSystemPrompt` with
  `skills/run-the-file-model-matrix.md`.

## ThreadOrigin

`ChatThread.origin` separates the VS Code coding agent's runs from the user's
own conversations. Both clients are the same user on the same endpoints, so
without it they were one list.

`WEB` is the default everywhere — on the column, in `createThreadSchema`, and
in `listThreadsQuerySchema`. That last one is load-bearing: a thread list that
did not narrow by origin would show agent runs in the web app again.

Reads for the agent's conversations live in `modules/coding-agent-chats`, which
is read-only by construction — no create, update or delete exists to be called.
Full rationale: `docs/04-backend/service-guide-chat.md`.

`CODING_AGENT_CLI` (F094, migration `20260930120000_thread_origin_coding_agent_cli`)
is the headless CLI. It is part of the coding-agent FAMILY: a list filtered by
`CODING_AGENT` resolves to `{ in: [CODING_AGENT, CODING_AGENT_CLI] }`
(`threadOriginCondition`), and every "is this an agent thread?" check uses
`isCodingAgentOrigin`, never `=== CODING_AGENT`. Both live in
`chat-threads/utilities/thread-origin.utility.ts`. A new check that compares to
`CODING_AGENT` alone silently hides every CLI thread.

`POST /chat-threads` also takes an optional `repositoryRef` `{ name, remoteUrl?, branch? }` (F095,
migration `20261001120000_thread_repository_ref`, nullable `chat_threads.repository_ref` JSONB, NULL for
every older thread). `repositoryRefSchema` normalises the remote with `normalizeRepositoryRemote`
(host, port and path only; credentials, query, fragment and `.git` never survive; `file:`,
`javascript:` and local paths are refused) and drops unknown keys, so a token typed into a remote
cannot reach the database. A branch copies it (`copyThreadSettings`). The field is create-only:
`PATCH` does not change it.

`GET /chat-threads/:id/active-run` (F095) answers `{ active, runId?, startedAt? }`
from the Runtime V2 run store: newest USER message → `metadata.runtimeV2` →
`resolveBinding` → `readEvents` past the end for the terminal flag. Owner-scoped
(404 otherwise), no content, never refreshes a TTL; an expired run is
`active: false`, a store outage is a 503, not "inactive". It lives in
`chat-messages` (`RuntimeV2ThreadActivityController`) because the threads module
must not depend on Runtime V2.

## What a coding-agent run is allowed to know

Runtime V2 runs assemble their context through the same `ContextAssemblyManager`
as ordinary chat, but for a long time they passed it less. Three arguments were
missing, and each was invisible rather than broken:

- **`useCrossThreadContext`.** The loop passed `{ maxTokens }` as its whole
  thread settings, so the flag arrived `undefined` and the assembler's
  `=== true` test made it false. The same account got "use relevant previous
  chats" in chat and silently not in the agent.
- **`fileIds`.** Passed as `undefined`, so an image or document dropped into an
  agent thread was never analysed, while the same file worked in chat.
- **`maxTokens` was the wrong number entirely.** Since ADR-086 it is the ANSWER
  length and feeds `reservedOutputTokens` alone. The loop passed the 96,000
  context budget, which `resolveModelTokenBudget` clamps to its 32,768 ceiling
  — so every turn reserved 32,768 tokens for what is usually a single tool
  call, and on a 32k-window model took half the window from the history and
  attachments the budget exists to protect.

All three now come from `helpers/runtime-thread-context.helper.ts`. If you add
an argument to `assemble`, add it here too: this file is the one place a
coding-agent run differs from a chat turn, and a difference here is a feature
that works in one surface and not the other.

## Two shapes of a silent stop

A run that ends with work undone but reports success is the failure this
service fights hardest, and it arrives in two opposite shapes:

- **An announcement.** "I'll start by listing the workspace." The model says
  what it is _about_ to do and stops. `isUnfulfilledIntent` catches it.
- **A hollow completion.** `DONE`. The model says it has _already_ done it,
  having called no tool. `isHollowCompletion` catches it, and only on the first
  turn — after a tool has run, "done" is ordinary and usually true.

Both route into `nudgeIntoActing`, which asks again and refuses to accept the
same shape twice. The predicate that judged the original turn is passed in, so
the correction loop rejects the shape it was called about rather than a fixed
one.

The hollow-completion test that matters is the false-positive set: "Done. The
file already contained the value." explains itself and must pass through. Only
a claim with nothing after it is hollow.

After a tool has run, use `isUnfulfilledIntentAfterTools`: a reply that opens by reporting finished work is judged
on its last sentence, and an offer ("If you use Express, I will switch it") is never an announcement. Without this a
run that had written its file was failed with "nothing ran". Every new pattern needs a false-positive case beside it.

**Arabic, and "shall I continue?" (2026-12-30).** The announcement patterns are English, so an Arabic run that
said "I will go on" was stored as completed. `RUNTIME_V2_ARABIC_ANNOUNCEMENT_PATTERNS` judges the last two sentences
(diacritics removed, `(?<![\p{L}])` instead of `\b`). A reply ending in a BARE "shall I continue?" (`asksToContinue`)
gets ONE extra turn (`tellToGoOn`). **It fails closed:** that turn is accepted only when its call is on the read
allow-list (`isAutoContinueRead`, `RUNTIME_V2_AUTO_CONTINUE_READ_OPERATIONS`: tool name plus operation, never a
word in the prose); any other call, a repeated question or a failed turn keeps the first reply, with no further
correction, so the user answers it. The gate covers the continued turn; later turns are governed by the client's
permission mode like any run. `waitsForTheUser` returns the reply untouched when its ending asks to go on, or when
the WHOLE reply names a destructive or out-of-scope action (`RUNTIME_V2_RISKY_ACTION_PATTERNS`) and it asks (a
question or "please confirm"). `nudgeIntoActing` applies the same check to a corrected reply before judging it as
narration, and both correction instructions say that being pushed confirms nothing destructive.
The bare questions are whole phrases (`RUNTIME_V2_BARE_CONTINUE_QUESTIONS`), never a
pattern that takes a free object. A read-only (Plan) run may ask. Spec: `utilities/__tests__/runtime-v2-stop-early.spec.ts`. Other
languages are not covered by any pattern; the model instruction is their only guard.

## An agent run can carry attachments

`runtimeStartSchema` accepts an optional `fileIds`, and the run stores them on
the user message it creates, under `metadata.fileIds` — the same place every
other surface looks. That is deliberate: the context assembler already reads
attachments off the latest user message, so there is one lookup path rather
than a second one to keep in step with chat's.

Before this the schema was `.strict()` with no such field, so the extension
could not send attachments at all and fell back to the legacy chat path
whenever a file was present. A user who attached a file silently lost the
agent's tools; a user who asked about the same file conversationally did not,
because that path posts an ordinary chat message.

The ceiling is `RUNTIME_V2_MAX_FILE_IDS`. Each id is looked up and its
extracted text assembled into the prompt, so an unbounded list is an unbounded
context cost chosen by the client.

## One gateway decides what a model sees

`ChatContextGatewayManager.build()` is the only supported way to assemble
context. It takes an options object (`ChatContextRequest`) and returns the
conversation, memories, attachments, cross-thread material, research evidence,
the resolved context window and the thread settings.

It exists because context was a thing each caller remembered to fetch: Compare,
Consensus and Escalation carried a byte-for-byte copy of the same builder, the
seven lab modes sent the user's raw string with no context at all, the judge
replaced the conversation with one synthetic message, and the coding agent
passed `undefined` for attachments because the arguments are positional.

Two rules carry the weight:

- **A persona is appended to the system prompt, never substituted for it.**
  Substituting is how the judge lost the user's own instructions.
- **Pass `provider` and `model`.** Without them the budget falls back to a
  conservative window and throws away history a large model had room for.

Runbook: [`skills/give-a-surface-the-same-context-as-chat.md`](../../skills/give-a-surface-the-same-context-as-chat.md).

## Compare's judge is ONE comparative call, not one per lane (ADR-116, 2026-09-23)

`ParallelExecutionManager` no longer calls `JudgeRefereeManager.evaluate` once
per lane. That referee is designed for single-answer review and reusing it per
lane meant every score was calibrated against nothing but the answer in front
of it — two lanes' numbers were never comparable, and the "best" badge was
whichever per-lane call happened to be more generous.

`CompareJudgeManager.judge()` now makes **exactly one** judge call per Compare
run, ranking every completed lane together:

- Lanes are anonymised A, B, C… in a **seeded shuffle**
  (`buildLaneShuffle(runId, laneIndices)` — SHA-256-driven Fisher-Yates, not
  `Math.random()`), recorded on the verdict so a label unshuffles back to its
  lane. This defends against a judge's documented preference for
  early-presented candidates.
- The judge returns one JSON object — `{ ranking, scores, rationale }` on a
  shared 0-10 scale — parsed by `parseCompareJudgeOutput` against a strict
  schema **and** cross-field invariants (every label exactly once, ranking
  never contradicts scores). A parse failure, a call failure, or fewer than
  two completed lanes all produce `CompareJudgeVerdictStatus.UNAVAILABLE` /
  `SKIPPED` with `winnerLaneIndex: null` — **never** a fake winner.
- A tie for first place leaves `winnerLaneIndex: null` and lists every tied
  lane in `tiedLaneIndices`, with a shared competition rank (`1, 1, 3`).
- Answers are shortened fairly (`fitAnswersFairly` — max-min water-filling, not
  a flat percentage cut) to fit the judge's own context window
  (`computeAnswerBudgetChars`), and the prompt tells the judge exactly which
  candidates were shortened.
- The call goes through `ModeExecutionGatewayManager.run` →
  `ChatExecutionManager.callProvider` — the same chokepoint every mode uses —
  as `TokenLedgerContext.JUDGE` / `PAYG_WORKFLOW_COMPARE_JUDGE`, with
  `requestId = ${runId}:compare-judge`: **one hold per Compare run**, never one
  per lane.
- The single-lane critic still runs once per lane when the user enables it
  (`JudgeRefereeManager.critiqueLane`), and its notes feed the one judge call —
  but its **score is dropped** before reaching the judge, since a per-lane
  score is exactly the uncalibrated number this exists to stop comparing.

The verdict (`CompareJudgeVerdict`) is stamped identically on every
`ParallelModelResponse` of the run, plus that lane's own `compareLaneIndex`.
`CompareJudgeState.RANKED` is the new badge state on the frontend; a lane that
did not complete is always `SKIPPED` regardless of the verdict.

`JudgeRefereeManager.evaluate` is unchanged and keeps serving every other mode
(chat, consensus, escalation). See
[ADR-116](../../docs/13-adr/adr-116-comparative-judge-for-compare.md).

## Orchestration lanes now get the same web-grounding defences as chat (ADR-118, 2026-09-23)

Compare, Consensus and Escalation never call `ContextAssemblyManager.assemble()`
with a research option — they merge `ResearchEnricherManager`'s evidence into
`context.systemPrompt` as prose, once, before fan-out. Until this fix that
merge never told `ContextAssemblyManager` a run had evidence at all, so the
final-user-turn grounding reminder (`RESEARCH_GROUNDING_REMINDER` — proven
necessary for small local models on 2026-09-11, see rule 41 §11) silently
never reached these three modes. A user asked Consensus to crawl a real
pricing page; one lane honestly reported no evidence, another (an Ollama
model with only a system-message evidence block, no reminder) fabricated a
detailed pricing table with fake citation URLs and zero `[n]` markers, and
the synthesis step copied the fabrication verbatim.

- **`injectResearchEvidenceIntoContext`** (`utilities/research-prompt.utility.ts`)
  replaces the three near-identical `applyResearchToContext`/
  `injectResearchIntoContext` copies that used to live in
  `ConsensusExecutionManager`, `EscalationChainManager` and
  `ParallelExecutionManager`. It merges evidence into `systemPrompt` exactly
  as before, and sets `AssembledContext.researchGroundingInjected = true`
  when it did. Use this for any future orchestration mode that shows a model
  web evidence — never write a fourth copy.
- **`ContextAssemblyManager.hasResearchGrounding`** now also fires on
  `researchGroundingInjected`, so the final-user-turn reminder reaches these
  three modes through the exact `buildChatMessages`/`buildGeminiChatMessages`/
  `buildPromptString` path every provider call already goes through. The flag
  deliberately does NOT feed `formatResearchBlock`'s own trigger — that would
  print a second, contradictory "NO usable web evidence" block over real
  prose evidence already sitting in `systemPrompt`.
- **`RESEARCH_GROUNDING_NO_INVENT_INSTRUCTION`** (`constants/research-grounding.constants.ts`)
  is now emitted by both evidence-block builders'
  always-present preamble — `ContextAssemblyManager.formatResearchBlock`
  (single chat) and `ResearchEnricherManager.buildEvidenceBlock` (every
  orchestration mode, including the 7 lab modes) — not only their
  empty-evidence branches.
- **`ConsensusExecutionManager.selectBestResponse`** prefers the completed
  response with the most `[n]` citation markers over the longest response,
  but only when the run actually had research evidence
  (`hasResearchEvidence`, threaded through `synthesize` →
  `runOllamaSynthesis`/`buildHeuristicSynthesis`/`buildSynthesisResult`). An
  uncited run (no web question, or neither lane cited anything) keeps the
  pre-existing longest-response fallback unchanged. The LLM synthesis prompt
  also gets one instruction, added only when evidence existed, telling it not
  to prefer a confident uncited answer over an honest "no evidence" one.

This is a bounded fabrication guard, not fact-checking — a model can still
cite `[n]` next to a wrong number. It stops the specific laundering behaviour
observed: length rewarding invention over honesty. See
[ADR-118](../../docs/13-adr/adr-118-orchestration-lanes-share-grounding-not-just-evidence.md),
[rule 41 §14](../../rules/41-web-evidence-truthfulness.md), and
[the runbook](../../docs/11-runbooks/runbook-fabricated-web-facts.md).

### The 7 lab modes closed the same gap (ADR-118, 2026-09-24 update)

By the time of this update, a separate migration had already moved all 7 lab
modes (repair, decompose, best-of-n, cost-ensemble, verifier, pipeline,
role-pack) off raw-string posts to `/api/v1/ollama/generate` and onto
`ChatContextGatewayManager.build()` + `ModeExecutionGatewayManager.run()` →
`ChatExecutionManager.callProvider` — the same chokepoint chat, compare,
consensus and escalation use. **All 10 orchestration surfaces now share one
prompt-assembly path**, branching only on provider (turn-based messages for a
cloud provider, `buildPromptString` for local Ollama — never on mode).

That migration alone did not close ADR-118's gap: each of the 7 called
`ResearchEnricherManager.enrichForOrchestration` and handed the result to
`ChatContextGatewayManager.build()` as `personaInstruction` — the generic
field that just concatenates into `systemPrompt` with no grounding flag, the
exact pre-fix shape this ADR describes for compare/consensus/escalation.
`hasResearchGrounding` returned `false` for all 7, and the final-user-turn
reminder silently never fired.

- **`ChatContextRequest.researchEvidenceInstruction`** is a new field,
  separate from `personaInstruction`, that `ChatContextGatewayManager.build()`
  routes through `injectResearchEvidenceIntoContext` before applying any
  `personaInstruction` — so evidence is prepended and
  `researchGroundingInjected` is set exactly as it is for the three lanes.
- Each of the 7 managers now passes `researchEvidenceInstruction:
enrichment.systemPrompt` at its one `chatContextGateway.build()` call site.
  Their mode-specific personas (the repair rubric, the planner instruction,
  each role-pack member's persona, each pipeline stage's instruction) are
  unchanged — still applied AFTER the evidence merge, via each manager's own
  local `withPersona`.
- The now-dead `prependResearchEvidence(prompt, evidence)` string helper was
  removed from `research-prompt.utility.ts` along with its test — nothing
  called it once all 7 moved off raw strings.

See rule 41 item 15 and the `## Update — 2026-09-24` section of ADR-118.

## A clip is made in the size the user named (2026-12-24)

Length, shape and size go to image-service exactly as asked, from the router path and from the `generate_video` tool. The planner knows
the platform makes media (`RESEARCH_PLANNER_MEDIA_RULE`). Details: [service guide](../../docs/04-backend/service-guide-chat.md).

**One scene is one clip (`VideoGenerationManager.makeVideo`).** Do not send a VIDEO turn to the project path first again: on
1.334.1 "5 seconds, 480p" became two shots and 6 paid seconds. A project is used only for a voice over, music or a drawn
look (router `media`), several scenes (the shot planner's `"scenes"`, read from meaning, never a word list), or a length
image-service refuses for one clip. When the user named seconds, `fitStoryboardSeconds` makes the storyboard add up to them
and the reply says so when it cannot.

The `generate_video` tool follows the same rule (`MediaToolLoopManager.generate`): `withAskedClipWishes` puts the user's
seconds, size and shape over whatever the calling model sent, and `VideoProjectDispatchManager.fromToolCall` makes a project
for a voice, music, a drawn look, `"scenes":"several"` or more than 15 s, at most one per answer.

## Every lane gets the media its own model can read (ADR-120, 2026-09-25)

The model the user picked is **not** assumed to be the media executor. Per lane
(single chat, each compare lane, judge, critic) chat-service decides how every
attachment reaches THAT model, and the one decision drives both the payload and
the record. Rule: [rules/42](../../rules/42-attachment-understanding.md) item 14.

- **Capability**: `ModelCapabilityClient` (`clients/model-capability.client.ts`)
  reads connector-service `GET /api/v1/internal/connectors/models-snapshot`
  (60 s cache, 10 s negative cache, 2.5 s timeout, **never throws**), keyed by
  `modelMatchKey` from `@claw/shared-utilities` (the same normalizer routing
  uses). Result per modality: `MediaCapabilityState` SUPPORTED / UNSUPPORTED /
  UNKNOWN (`IMAGE_INPUT`, `AUDIO`|`AUDIO_INPUT`, `VIDEO_INPUT`).
- **Unknown policy**: no row for a local runtime (`local-ollama`, `OLLAMA`,
  `local-llamacpp`, `LLAMACPP`) → `isLocalVisionModel` name heuristic; no row
  for a cloud model, or snapshot down → UNKNOWN → the old provider-level
  behaviour (`VISION_CAPABLE_PROVIDERS`, `GEMINI_VIDEO_CAPABLE_MODELS`).
- **Resolver**: pure `resolveAttachmentDelivery(files, capabilities, options)`
  (`utilities/attachment-delivery.utility.ts`) → per file a `FileDeliveryMode`
  and `sendNative`. `buildFileDeliveryEntries` delegates to it (one classifier).
- **Chokepoints**: `AttachmentDeliveryManager.applyToContext` runs at the top of
  `callProvider` and `streamCandidate`, stamps `context.attachmentDelivery`, and
  the response carries `fileDelivery`. Builders read `isSentNatively` /
  `nativeImageContents` — never re-derive vision themselves. Image/file
  generation providers are skipped.
- **Non-vision lane**: no `image_url` part, no Ollama `images[]`; the system
  block carries the OCR text framed as extracted text, or a plain "cannot see
  this image" note; recorded `OMITTED_NO_VISION` (batch 5's helper vision
  upgrades exactly this decision — see the next section).
- **Modes**: `TRANSCRIPT` / `STILL_PROCESSING` / `FAILED_PROCESSING` for audio,
  `NATIVE_VIDEO` only on Gemini's native transport, `TRUNCATED_TEXT` when the
  text exceeded `MAX_FILE_CONTENT_LENGTH` or carries `TEXT_BUDGET_SHORTENED_MARKER`.
- **Provenance**: single chat writes `metadata.fileDelivery` (compare's shape);
  compare records each lane from its own model (`laneDeliveryEntries`); the
  judge summarises `response.fileDelivery` before falling back to the heuristic.
- **Video routing**: `resolveVideoAttachmentCandidates` takes a
  `VideoRoutingCapability` (`AttachmentDeliveryManager.resolveVideoRouting`);
  alternatives are built from the same catalog data and never include the
  rejected model.
- **Placeholders**: `decodeFileContent` checks video BEFORE `extractedText`, so
  file-service's `[Video file: x]` never reaches a model.
- **Compare budget**: `ChatContextRequest.laneTargets` → the gateway budgets
  the shared context for the smallest lane window; any unknown lane keeps the
  conservative 8k.
- **Log line** (content-free): `mediaDelivery {"provider","model","vision","videoInput","files","modes":{…},"fileIds":[…]}`.
  `docker logs claw-chat-service | grep mediaDelivery` answers "did the model get my image?".

## Helper vision: a lane that cannot see gets a description (ADR-120 batch 5, 2026-09-25)

When a lane's model cannot see (`OMITTED_NO_VISION`, reason `no_vision`), the
admin's `VISION_HELPER` models describe the image and the lane receives the
description as **derived observations**. The user's model stays the
conversational model; the message's `provider`/`model` are never replaced.

- **Where**: `ChatExecutionManager.withAttachmentDelivery` runs
  `AttachmentDeliveryManager.applyToContext` then
  `VisionHelperManager.upgradeContext` (`managers/vision-helper.manager.ts`) at
  both chokepoints, so single chat, compare lanes, judge and critic are covered.
- **Candidates**: `VisionHelperCandidatesClient` reads
  `GET /internal/assistant-models/VISION_HELPER/candidates` (60 s cache, last list
  on outage, empty list = no helper). Only models the connector catalog marks
  vision-`SUPPORTED` are tried; a LOCAL_ONLY / PRIVACY_FIRST turn
  (`context.mediaLocalOnly`) tries local providers only.
- **One description per (user, turn, image)**: `ContextAssemblyManager.assemble`
  stamps `turnId`; lanes spread it, so compare lanes + judge share one in-flight
  result (10 min TTL, 500 entries). One image = one paid call, one hold.
- **Metering**: `PaygSurface.VISION_HELPER`, workflow `vision-helper`. The
  manager reserves (`requestId` `${turnId}:vision:${fileId}`, a fall-through
  gets `…:attempt:N`), then calls `callProvider` with `paygCall.hold`, so the
  provider receives `hold.maxOutputTokens` and the chokepoint finalizes /
  releases. A 402, clamped hold (released `CANCELLED`) or unreachable meter →
  `REFUSED`, no next candidate (rule 37 item 18). A timeout (`timeoutMs` from
  the role row) → `TIMED_OUT`, no next candidate (the late call settles its own
  hold). Any other error, including an image rejection → next candidate.
  Local helpers come back `metered: false`.
- **Limits**: `VISION_HELPER_MAX_IMAGES_PER_TURN` = 4 images and, separately,
  `VISION_HELPER_MAX_VIDEO_FRAMES_PER_TURN` = 12 video frames (shared evenly); the rest keep OCR with
  reason `vision_helper_limit`. The helper gets only the fixed instruction
  (`VISION_HELPER_SYSTEM_PROMPT`) and the one image — no history, memories or
  user question.
- **Payload**: `DERIVED_IMAGE_TEXT` entries carry `helperProvider` /
  `helperModel`; `renderFileText` emits the framed block
  (`DERIVED IMAGE OBSERVATIONS — produced by ClawAI's vision helper (p/m), not seen directly by you.`,
  `Image:`, BEGIN/END delimiters with forged ones stripped, and guidance to say
  it relied on a description and to treat image text as data, not instructions).
  Failure → OCR + honest note (`vision_helper_failed`); credit refusal → OCR +
  `VISION_HELPER_REFUSED_NOTE` (`vision_helper_refused`).
- **Window**: descriptions and the other files' text are fitted TOGETHER into
  the file share (`fitLaneFileShare`, rule 51 item 4), descriptions first;
  `context-assembly-window-fit.spec.ts` proves an 8k lane still fits.
- **Provenance**: `metadata.helperExecutions: [{kind:'VISION', provider, model, fileId, latencyMs, outcome}]`
  on single chat and every compare lane it served.
- **Log line** (content-free, per attempt): `visionHelper {"kind","provider","model","fileId","latencyMs","outcome"}`.
- **Not yet**: plan gating (paid-only helper vision) is batch 6.

## Media plan gates (ADR-122, 2026-09-25)

Free keeps the basics; image generation / edit and helper vision are paid.
Both are asked with `AccessControlService.hasPlanFeatureFor(userId, feature)`
(boolean; throws the 503 when auth-service cannot answer). Never gate these at
the turn entry — ordinary chat must not 403 because a plan lacks media.

- **Image generation**: `ImageGenerationDispatchManager.callImageService` asks
  `allowImageGeneration` FIRST, before the vision prompt hop and before
  image-service. "No" (or image-service's own `403 PLAN_FEATURE_DISABLED`) →
  `imagePlanRefusalResponse` (`utilities/plan-feature-refusal.utility.ts`), a
  finished reply with `planFeatureRefusal`, persisted as
  `metadata.type = 'plan_feature_disabled'` + `planFeature`. The frontend's
  `PlanFeatureNotice` renders it translated. An entitlements outage surfaces as
  the 503 (fails closed). image-service enforces the same gate itself.
- **Helper vision**: `VisionHelperManager.upgradeContext` asks
  `allowHelperVision` only when an image is actually blind. "No" → blind
  decisions keep `OMITTED_NO_VISION` (OCR + honest note) with reason
  `file_delivery.reason.helper_vision_plan`; no candidate lookup, no hold, no
  call. Outage → same free path but reason stays `no_vision`.
- Test doubles: `createFakePaygAccessControl({ lockedPlanFeatures: [...] })`.

## Video a lane cannot watch: frames + transcript (multimodal batch 8, 2026-09-25)

A video reaches every lane (single chat, each compare lane, judge, critic) by
the strategy its OWN model allows — rule 42 item 16, ADR-120 addendum
"video strategy + AUTO modality fit". The resolver
(`resolveAttachmentDelivery`, pure) decides; `VideoDeliveryManager`
(`managers/video-delivery.manager.ts`) runs at the chokepoint AFTER
`VisionHelperManager`. Images and video frames have separate helper budgets (2026-11-29:
three images left five videos one described frame).

| Video state / lane                                                                                                                                                                                             | `FileDeliveryMode`            | The lane receives                                                                                                                     |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Gemini transport, `videoInput` ≠ UNSUPPORTED, bytes, processed with a MEASURED duration ≤ 60 min AND ≤ plan `maxVideoSeconds` (`AccessControlService.maxVideoSecondsFor`, per turn; unreadable → never native) | `NATIVE_VIDEO`                | the bytes                                                                                                                             |
| document exists, lane can see                                                                                                                                                                                  | `VIDEO_FRAMES_AND_TRANSCRIPT` | VIDEO block + frames as `image_url` parts, each preceded by `Frame of video "x" at mm:ss:` (`frameDelivery: NATIVE_IMAGES`)           |
| document exists, lane blind, helper on plan                                                                                                                                                                    | `VIDEO_FRAMES_AND_TRANSCRIPT` | VIDEO block + `FRAME AT mm:ss` derived observations (`HELPER_OBSERVATIONS`, `helperProvider/Model`)                                   |
| document exists, no helper / not on plan / frames failed                                                                                                                                                       | `VIDEO_FRAMES_AND_TRANSCRIPT` | VIDEO block + "the video's frames could not be viewed; only its transcript was used" (`NONE` + reason)                                |
| placeholder / PENDING / PROCESSING                                                                                                                                                                             | `STILL_PROCESSING`            | "is still being processed … send again in a moment"                                                                                   |
| FAILED                                                                                                                                                                                                         | `FAILED_PROCESSING`           | file-service's reason; `…video_plan_limit` for a plan refusal; `…video_processing_cancelled` (never native) when the owner stopped it |
| no text and no status at all (pre-batch-7 row)                                                                                                                                                                 | `OMITTED_UNSUPPORTED`         | "video has no text to extract"                                                                                                        |

- **Silent audio** (2026-09-25): a video file-service measured as silent
  (`VideoAudioStatus.NO_SPEECH`) has the document body line "No speech detected
  in the audio track.", which lands verbatim under `TRANSCRIPT (timestamped):`
  — never the generic `VIDEO_BLOCK_NO_TRANSCRIPT`. chat-service reads no
  `audioStatus`; the document is the contract. Test:
  `video-context.utility.spec.ts` "no-speech note".
- **Media facts**: file-service's internal `/content` now carries `media`
  (`durationMs, width, height, hasAudio, failureReason`) for a processed video
  (`FileContentResponse.media`).
- **Frame choice**: `selectVideoFrameTimestamps(durationMs, question, maxFrames)`
  (`utilities/video-frame-selection.utility.ts`, deterministic, case table in
  its spec). Named times (`2:35`, `1:02:03`, `at 95s`, `around 1 minute 30`,
  `minute 4`, Arabic-Indic digits, `الدقيقة ٣`) → clusters t, t-4 s, t+4 s …;
  none → uniform begin/middle/end 0.5 s in from each edge. Ratios (`3:1`,
  `16:9`), decimals, `10:30 am`, and unit numbers without a cue ("a 5 minute
  video") never match. ≤ 6 frames per video, ≤ 16 per turn, shared evenly so every video gets some
  (`allocateTurnFrames`; a blind lane's 12 described frames are shared the same way).
- **Fetch**: `VideoFramesClient` → `POST /internal/files/:id/video-frames`,
  service token, 15 s, never throws. ONE fetch per (user, turn, video) shared
  by every lane, the judge and the critic (`turnId`, 10 min cache).
- **Seeing lane**: frames capped by window — `nativeFrameCap` (half the file
  share at 800 tokens/frame; an 8k model gets 1). `nativeImageContents` adds
  them to Ollama `images[]` too.
- **Blind lane**: `VisionHelperManager.describeVideoFrames` — same plan gate
  (`allowHelperVision`), candidates, PAYG hold (`PaygSurface.VISION_HELPER`,
  requestId `${turnId}:vision:${fileId}@${ms}`), one description per frame per
  turn. Frames are LOADED only after the plan and a candidate allow it.
  `metadata.helperExecutions` gets `{kind:'VIDEO_FRAME', fileId, timestampMs, …}`.
- **Budget**: transcript + frame descriptions + image descriptions + other
  files share the FILE share (rule 51 item 4); per-frame/per-block framing is
  reserved (`VIDEO_FRAME_FRAMING_CHARS`, `VIDEO_BLOCK_FRAMING_CHARS`).
- **Routing**: `resolveVideoAttachmentCandidates` never throws any more and
  never overrides AUTO — a manual video-capable Gemini pick is still sent
  natively, everything else keeps its routed chain.
- **Log line** (content-free): `videoDelivery {"provider","model","fileId","strategy","frameDelivery","frames","latencyMs","reason"}`.
- Runbook: [`skills/debug-a-video-the-model-cannot-read.md`](../../skills/debug-a-video-the-model-cannot-read.md) §8–10.

## Native audio into a chat model (rule 42 item 22, 2026-09-26)

A voice note / audio file reaches a lane as its **bytes AND its transcript**
(`FileDeliveryMode.NATIVE_AUDIO`, HYBRID) only when ALL hold — decided by the
pure resolver (`resolveAudio` in `attachment-delivery.utility.ts`):

1. the transport carries audio: Gemini's native request only
   (`nativeAudioTransport`, set by `AttachmentDeliveryManager` for `GEMINI`;
   `shouldUseGeminiNativeRequest` also switches on `hasNativeAudioDelivery`);
2. the catalog row says `audioInput` **SUPPORTED** — UNKNOWN keeps the
   transcript (connector narrows Gemini audio to the stable flash/pro family,
   so TTS / preview / transcription-only models never qualify);
3. bytes present and ≤ `NATIVE_AUDIO_MAX_BYTES` (15 MB, Gemini inline limit);
4. the estimate (`bytes ÷ 2,000 B/s × 32 tokens/s`, errs long) fits
   `nativeAudioTokenBudget` = half the lane's file share (rule 51 item 4).

Else `TRANSCRIPT` / `STILL_PROCESSING` / `FAILED_PROCESSING` exactly as before.
A transcript still processing or failed does NOT block native audio — the
lane is told the recording alone carries the words, and the entry's reason is
`…native_audio_transcript_pending` / `…_failed`.

**Why both, not native-only:** the transcript is already paid for (metered
`TRANSCRIPTION`), costs ~150 tokens/min against ~1,920 for the audio
(32 tokens/s), gives the model the exact words and keeps compare lanes, the
judge and memory on the same text; the audio adds tone, emotion and emphasis
the text drops. Native-only would make every non-audio lane see different
content from the audio lane.

Payload: `buildMultimodalUserParts` emits a `data:audio/…` part (codec
parameters stripped, `payloadMediaType`) that `buildGeminiRequestBody` turns
into `inline_data`; `isSentNatively` returns true for audio only on the Gemini
transport AND a NATIVE_AUDIO decision, so OpenAI / Anthropic / Ollama bodies
never carry audio. The system block keeps the voice-note frame +
`NATIVE_AUDIO_WITH_TRANSCRIPT_NOTE` + the transcript. The PAYG hold adds
`nativeAudioTokenEstimate`; the charge is the provider's measured usage.
**Record == payload on every Gemini body.** Runtime V2 turns
(`RUNTIME_V2_TURN_EXECUTION_OPTIONS`, no tool catalog) use the native body and
carry the audio / video part. A turn with a native tool catalog is the
OpenAI-compatible body: `withAttachmentDelivery` plans it with
`nativeMediaTransport: false`, so audio resolves `TRANSCRIPT` and video
`VIDEO_FRAMES_AND_TRANSCRIPT`; the plan stores its transport and is never
reused across transports. One predicate, `usesGeminiNativeBody`, now picks the
body, URL, headers AND parser (before, a tool turn with a video built the
compatible body but posted it to `:generateContent`).
**Compare holds.** `reserveCompareLane` resolves the lane's plan first (catalog

- plan limits only, no paid helper) so each lane's hold includes
  `nativeMediaTokenEstimate` — native audio (bytes estimate) + native video
  (measured seconds × `NATIVE_VIDEO_HOLD_TOKENS_PER_SECOND` 300). Tests:
  `chat-execution-native-media-transport.spec.ts`, `context-assembly-native-audio.spec.ts`,
  `attachment-delivery.utility.spec.ts` "native audio", `native-audio.utility.spec.ts`,
  `context-assembly-window-fit.spec.ts` "native audio".

## Media billing decisions (settled 2026-09-26)

- **ffmpeg CPU is not billed.** Probe, thumbnail, frame extraction and audio
  demux are local compute, the same stance as local models: no `PaygSurface`.
  The paid steps inside video processing (transcription, helper frame
  descriptions) are metered on their own surfaces.
- **Frame and audio tokens are budgeted by ESTIMATE but BILLED on measured
  usage.** `VIDEO_FRAME_IMAGE_TOKENS` (800/frame) and the native-audio estimate
  only size the window fit and the hold; finalize settles on the provider's
  reported prompt tokens, so the charge is exact.
- **image-service runs one replica in production** (`container_name`, no
  `replicas`), so the image cancel SSE "same replica" note is moot today —
  see `apps/claw-image-service/CLAUDE.md` for what to change before scaling it.

## Chat → routing: attachment modalities on message.created (batch 8)

`createMessage`, `regenerateMessage` and edit-and-rerun add
`attachmentMimeTypes`, `requiredModalities` (`RequiredModality` from
`@claw/shared-types`: IMAGE_INPUT / VIDEO_INPUT / AUDIO_INPUT) and
`transformableModalities` (audio + video always; image only when the plan has
`allowHelperVision`) — via `AttachmentInfoClient.mimeTypes` (file-service
`ingestion-state`, 2 s, never throws). No attachments → no fields, the event is
unchanged. Routing ranks AUTO candidates by it (rule 51 item 13).

AUTO research (`runAutoResearch`) also hands the planner a SHORT digest of the
attachments' derived text (`buildAttachmentDigest`, ≤ 600 chars/file, ≤ 1 500
total, placeholders skipped) read with `AttachmentInfoClient.textOnly`
(`/content?includeContent=false`, no bytes). Framed as data; links inside it
are never crawled. A video still processing at send time contributes one
honest line, `"<name>" (video/…): video still processing — transcript not yet
available` (`RESEARCH_DIGEST_VIDEO_PROCESSING_NOTE`); a failed video or a voice
note placeholder contributes nothing.

## "Read aloud" — progressive text-to-speech of a reply (batch 9; async since 2026-09-25)

Its own capability, endpoint, player and PAYG surface — never mixed with
transcription (ADR-120 addenda). **Asynchronous and segmented since
2026-09-25**: measured live, Gemini `gemini-2.5-flash-preview-tts` renders
~36 characters/s, so a synchronous reading of any reply over ~1,200
characters could never finish inside nginx's 60 s (4,000 chars: 0/3, every
one a 504). Our own overhead was 82–216 ms.

- **Provider host** (2026-09-29): speech calls go to the connector's configured
  `baseUrl` when set (blank = unset), else the default host — same rule as chat
  completions. A Gemini base on the OpenAI-compat `…/openai` path is trimmed to
  the native API (`speechProviderBaseUrl`, `utilities/speech-provider-url.utility.ts`);
  the SSRF allowlist is declared from that base. `SpeechConnectorClient.resolveCredentials`.
- **Routes** (`ChatSpeechController`, JWT; Zod params, id `^[A-Za-z0-9_-]{1,64}$`):
  - `GET /chat-messages/speech/availability` → `{ available, reason }` (unchanged).
  - `POST /chat-messages/:id/speech` → **200** `{status: READY, …}` when a stored
    reading of the same text exists, else **202** `{status: GENERATING, …}` and a
    background job starts. Never waits on a provider.
  - `GET /chat-messages/:id/speech` → the poll. Owner-only (404 like a missing
    id), free, never locks/reserves.
  - `POST /chat-messages/:id/speech/cancel` → the owner's Stop (see **Cancel**).
  - Body (all three): `{ status: SpeechJobStatus (NONE|GENERATING|READY|PARTIAL|FAILED|CANCELLED),
segments: [{index, fileId, mimeType, characters}], totalSegments, truncated,
errorCode }`. `NONE` = never read, or the stored reading is of other text.
- **Order** (`MessageSpeechService.start`): owner else 404 → `assertTextToSpeechAccess`
  403 before anything paid → speakable text (`speakable-text.utility.ts`, capped at
  **12,000** code points at a sentence end, `truncated`) → READY + same content hash
  - first file still exists → 200 replay (no lock, no hold) → GENERATING and not
    stale → 202 as is (never a second job) → **Redis job lock**
    (`SpeechJobLockStore`, `SET NX PX`, key `claw:chat:speech:job:<messageId>`, TTL
    = job deadline + 30 s, compare-and-delete release) → lost the lock → 202
    GENERATING (a sibling replica owns it) → won → re-read, write GENERATING state
    under a **new generation**, `void SpeechJobManager.run(...)`, 202. Redis
    unreachable → 503 `TTS_FAILED`, nothing paid (prod runs 4 chat replicas; a job
    that cannot prove it is alone does not start).
- **Segments** (`speech-segments.utility.ts`): first ≤ 160 code points (first audio
  in ~4 s), then ≤ 600; cut at the last sentence end / line break, else a clause
  break (`, ; : ، ؛ 、 ，` or a spaced dash), else a space — never mid-word; only a
  break-less run (CJK without marks) is cut at the limit. Deterministic, so a
  resumed job's indices match the stored ones.
- **Job** (`SpeechJobManager`): at most `SPEECH_SEGMENT_CONCURRENCY` = 3 provider
  calls in flight, segment 1 queued first. Per segment: `SpeechSynthesisManager`
  walk → store the WAV/MP3 (`reply-<msg>-<n>.wav`) via file-service
  `POST /internal/files/store-generated-audio` → append to `metadata.speech.segments`
  (index order; writes are chained and re-read the message so other metadata keys
  survive) → **finalize** on the measured units. A store/record failure
  **releases** that hold (CANCELLED, log `reason=STORE_FAILED`). A provider
  failure fails only its segment; a credit refusal / clamp / meter down / no voice
  / deadline stops every worker (rule 37 item 18). End state: READY, **PARTIAL**
  (stored segments play and are charged; failed ones were released — the player
  says so), or FAILED; then the lock is released. The job never throws; a meter
  error in settlement is logged (`outcome=FINALIZE_FAILED|RELEASE_FAILED`).
- **Deadline**: `SPEECH_JOB_DEADLINE_MS` = 180 s from `startedAt`. No attempt starts
  unless it, its store (10 s) and its settlement (5 s) fit. A GENERATING state
  older than the lock TTL is **stale**: GET reports PARTIAL/FAILED with
  `TTS_FAILED`, the next POST resumes (keeps stored segments, new generation).
- **Walk per segment** (`SpeechSynthesisManager.synthesize`): candidates from
  routing `TTS_VOICE` (60 s cache; Gemini `…-tts`, xAI `grok-tts`, OpenRouter
  `vendor/model` and OpenAI `tts-1`/`tts-1-hd` only, OpenAI only until 2027-01-06),
  or the AUDIO_AUTO speech list when that role is empty or holds only OpenAI models
  (section "Read aloud on the AUDIO_AUTO speech list" below). Per-attempt timeout = min(candidate, 12 s + 60 ms/char capped at 40 s,
  job window). A **timeout is retried once on the same candidate**, then the next
  candidate; a rejection moves on at once. A key-less provider is skipped before
  any hold.
- **OpenRouter voice** (2026-12-24): OpenRouter refuses a call with no voice, so `speechVoiceFor`
  sends the pick when the model has it, else the model default (`OPENROUTER_SPEECH_VOICES`, the same
  lists as image-service: change both together). A refusal logs the vendor's words, short and redacted.
- **Rate limits** (2026-09-25; live: Gemini 429 in 339 ms with 3 segments in
  flight, OpenAI fallback out of quota, segment dropped → PARTIAL). A Gemini 429 /
  `RESOURCE_EXHAUSTED` or an OpenAI 429 that is not `insufficient_quota` is
  `RATE_LIMITED` (`SpeechProviderError.rateLimited`): hold **released**
  (`PROVIDER_ERROR`, never charged), then the **same candidate** is retried after
  the provider hint (Gemini `RetryInfo.retryDelay`, OpenAI `Retry-After`) or
  1.5 s / 3 s / 6 s ±20 % jitter, each wait ≤ 45 s (a longer hint, e.g. a spent daily quota, → move on), at
  most `SPEECH_RATE_LIMIT_RETRIES` = 3, never when the attempt would no longer fit
  the job window. Each retry is a new requestId / hold (rule 37 item 15). Only
  then the next candidate; a credit refusal still ends everything (item 18). The
  job's first 429 drops it to **one call in flight** (in-flight calls finish;
  segment order kept). OpenAI `insufficient_quota` is a plain FAILED — waiting
  never fixes a billing quota. Helpers: `speech-rate-limit.utility.ts`. Log:
  `ttsAttempt outcome=RATE_LIMITED … retry=n/3 hintMs=… retryInMs=<ms|none>`,
  `ttsJob … rateLimited concurrency=1`.
- **Metering** (`PaygSurface.TTS`, one hold per attempt, requestId
  `tts:<msg>:<contentHash>:g<generation>:seg<n>:<attempt>`, ≤ 128 chars): OpenAI
  reserves / finalizes the segment's `ttsCharacters`; Gemini reserves text tokens
  - 16 and 4 output tokens per character (≤ admin ceiling), sends
    `hold.maxOutputTokens`, finalizes on `usageMetadata`. A second POST while a job
    runs makes no hold at all.
- **Legacy**: a v1 `metadata.speech` (one `fileId`, before segmenting) reads as a
  READY one-segment state — old readings still replay free.
- **Cancel** (owner's Stop, pack §72, ADR-120 addendum 3): `POST
/chat-messages/:id/speech/cancel` → **200** with the state body (never 201).
  Owner-only (a stranger gets the missing-id 404). Only a live GENERATING job of
  the reply's CURRENT text is stopped: the Redis flag
  `claw:chat:speech:cancel:<messageId>:<generation>` (`SpeechJobCancelStore`,
  TTL = job-lock TTL, per generation so a later job is never hit) is written
  FIRST, then `metadata.speech.status = CANCELLED`. Anything else (NONE, READY,
  PARTIAL, FAILED, already CANCELLED, stale) is a no-op answering the state as
  it is. Redis down → 503 `TTS_FAILED` and the state stays GENERATING — a stop
  that cannot reach the job is never claimed. The job (any replica) reads the
  flag before each segment, right after each provider call, and every
  `SPEECH_JOB_CANCEL_POLL_INTERVAL_MS` = 1 s; once seen: no new segment starts and
  no new attempt is made. A stop is read again after each credit reserve: a part not yet sent is not sent and its
  hold is released. A request already with the provider finishes: its
  audio is stored, becomes playable and is charged on the measured units, never
  more. A segment that yields no audio, or that we could not store, is RELEASED
  (`CANCELLED` / `PROVIDER_ERROR`); a rate-limit wait is cut short. Segments already stored stay stored and charged
  (the user heard them). The job ends CANCELLED (READY if every segment had
  landed), `errorCode: null`. Job writes never replace a newer generation's
  state and never turn CANCELLED back into GENERATING. A POST while the stopped
  job still holds the lock → **409 `TTS_CANCEL_PENDING`**; after it, a POST
  resumes only the missing segments under a new generation. Frontend: Stop
  (player or button) calls `useCancelMessageSpeech` only while GENERATING, and
  its answer replaces the cached state, so polling stops; phase `CANCELLED`
  reads `chat.speech.cancelled`. Tests: `message-speech.service.spec.ts`
  ("MessageSpeechService.cancel"), `chat-speech.controller.spec.ts`,
  `speech-rate-limit.utility.spec.ts` (`waitMs`).
- **Logs**: `speech: job started messageId=… generation=… segments=… kept=…`,
  `ttsAttempt {messageId, segment, provider, model, requestId, outcome, latencyMs}`,
  `ttsSegment … failed code=… stop=…`, `ttsSettlement reservationId=… outcome=…`,
  `ttsJob messageId=… status=… segments=x/y ms=…`. Never a user id or a balance.
- **Frontend**: `useMessageSpeech` (button) POSTs once and seeds the
  `queryKeys.speech.state` cache; a cached READY replays with no request.
  `MessageSpeechPlayer` mounts `MessageSpeechPlayback` only while open;
  `useMessageSpeechPlayer` is the ONLY observer that polls (700 ms, while
  GENERATING, capped at 258 polls = 3 min) and plays segments in index order via
  `useSpeechSegmentBlobs` (authenticated `getSegmentAudio`, current + next
  preloaded, each fetched once, URLs revoked). Tests:
  `message-speech.service.spec.ts`, `speech-segments.utility.spec.ts`,
  `speech-job-state.utility.spec.ts`, `speech-gateway-timeout.spec.ts`,
  frontend `message-speech-player.test.tsx`.

### Voice picker (2026-09-26)

- The user's voice is `User.ttsVoice` on **auth-service** (`PATCH /users/me/preferences`,
  validated against `TTS_VOICES_BY_PROVIDER` in `@claw/shared-constants`; null = defaults).
- `MessageSpeechService.start` reads it ONCE per POST through `SpeechPreferencesClient`
  (`GET auth /internal/users/:id/speech-preferences`, service token, 3 s). GET and
  cancel never look it up. Auth unreachable → the stored reading's voice is kept, so an
  outage never forces a second paid reading.
- **The voice is part of the replay key**: `isSameSpeechReading` = same content hash AND
  same saved voice (`metadata.speech.voice`; absent on old states = null). Another voice
  starts a new job under a new generation; segments of another voice are never kept.
- Each candidate resolves its own voice: `resolveTtsVoice(provider, saved)` — the user's
  voice when it belongs to that provider, else that provider's default (Kore / alloy). A
  Gemini voice never reaches OpenAI. The voice that actually spoke is on each stored
  segment (`segments[].voice`).

### Metrics (pack §67)

`ChatMediaMetricsService` (global `MetricsModule`, `GET /api/v1/metrics`, public,
internal only, `@SkipLogging`): `claw_chat_attachment_delivery_total{mode}`,
`claw_chat_vision_helper_calls_total{outcome}`, `claw_chat_tts_segment_attempts_total{provider,outcome}`
(REFUSED counted when `reserve` throws), `claw_chat_tts_first_segment_seconds{provider}`,
`claw_chat_tts_jobs_total{status}` + `_job_duration_seconds`. One registry per replica;
Prometheus discovers each replica by DNS. See `docs/08-runtime-devops/metrics-and-dashboards.md`.

## Reasoning never reaches the answer (rule 56, 2026-09-25)

Prod, OLLAMA / `glm-5.3`, Direct mode: the stored answer was
`"…Be concise.</think>Same voice note, same problem: …"`. GLM's template
injects `<think>` into the prompt, so its output starts INSIDE the reasoning
and contains only a bare `</think>`. `ThinkingFragmentScanner` looks only for
an opening tag outside a block, and the Ollama Cloud path stored the raw
buffered content; the markdown renderer hid the tag, so the user read the
model's private notes run into its reply.

- `splitBufferedReasoning` (`utilities/buffered-reasoning.utility.ts`) splits a
  COMPLETE response: a closing tag before any opening tag ends a reasoning
  block that began at byte 0; then ordinary `<think>` / `<thinking>` /
  `<reasoning>` / `<thought>` blocks (any case, unterminated included). No
  tag → byte-for-byte unchanged; a tag quoted in inline code is text.
- `parseOllamaChatResponse` applies it and folds `message.thinking` in, so
  every buffered Ollama path (cloud, cloud tool loop, local tool route) returns
  clean `content` plus `reasoning`. `simulateOllamaCloudStream` and
  `simulateOllamaStream` pass `reasoningContent` to `runSimulated` so the live
  panel shows it; `metadata.reasoning` stores it.
- The "reasoned but produced no answer" error now also fires when the only
  thing before a bare `</think>` was reasoning.
- True streams (OpenRouter, OpenAI-compatible presets) use the SAME class:
  `StreamingReasoningSplitter` (`utilities/reasoning-splitter.utility.ts`)
  holds the first ≤512 chars (`THINKING_STREAM_HOLD_MAX_CHARS`) until a tag or
  a reasoning-field delta decides; `splitBufferedReasoning` is that class with
  an unbounded hold. Past the hold, `resplitLeakedReasoning` keeps the STORED
  answer clean. Never add a second splitter (rule 56 §5–7).

## Attached-image edit intent and the reference prompt (pack §10/§79, 2026-09-26)

- `detectImageFromAttachment` (safety net after routing) uses the shared
  `classifyImageIntent` over the attachments' REAL mime types
  (`attachmentInfo.mimeTypes`; an outage reads as "no image"). EDIT goes to the
  first row of `imageEditProviders()` (capability table), never a hard-coded
  provider. `IMAGE_INTENT_PHRASES` is gone: it also fired on "make this
  shorter" with a PDF. `applyFollowUpOverrides` is async for this lookup.
- `callImageService`: `buildReferenceImagePrompt(original, visionDescription)`
  puts the user's instruction first and verbatim, the `VISION_PROMPT_MODEL`
  description after it as context. A failed or empty rewrite sends the
  original prompt alone. When the prompt differs, the body carries
  `originalPrompt` (stored on image-service's row). The old "closely matches the
  reference" header, which turned "remove the background" into "redraw this",
  is removed.
- Tests: `chat-messages.service.spec.ts` (attached-image edit intent),
  `chat-execution.manager.spec.ts` (image-service contract),
  `image-reference-prompt.utility.spec.ts`. Rule 51 item 18.

## Hidden platform self-awareness (2026-09-30, ADR-136)

Every model is told it is inside ClawAI by `buildPlatformIdentityBlock`, the first part of
the system message in `buildSystemMessageParts` / `buildPromptString`. Hidden by
construction: built per request, never stored, never a memory/context item, never in a
receipt or response. Address = `AssembledContext.platformOrigin` from `PUBLIC_SITE_URL`.
Counted in `estimateSystemOverheadTokens`. "What is this app?" / "where are we?" crawls the
platform's own site (`buildSelfInspectIntent`, plan-gated). No prices in the text. Coding-agent
threads are NOT covered yet (own repo).

**Self-crawl on AUTO (2026-10-01).** `runAutoResearch` passes `selfSiteUrl` (PUBLIC_SITE_URL)
to the orchestrator when `buildSelfInspectIntent` matches ("what is this webapp", "crawl
yourself", "what can ClawAI do") AND a model confirms it (`confirmsPlatformQuestion`, 2026-11-30); the orchestrator
crawls it directly, no planner (still behind `hasResearchAccess`), narrating PLANNED + CRAWL_STARTED/DONE. Any crawl/search that READ zero
items (robots Disallow, unreachable private dev host) narrates `RESEARCH_FAILED` and returns
null, so no empty bundle gets cited as "[1]" / "pages you provided". The extra
`crawl_progress` lines come from research-service's progress channel, not from here.

**How a page was read (2026-10-05, ADR-121 addendum 2).** Evidence items carry `fetch`
(`{strategy, attempts[kind,outcome]}`) from research-service. `pageReadNarrations`
(`research-orchestration.utility.ts`) turns each page an ESCALATED tier served (anything but a plain
GET that worked) into one `PAGE_READ` narration line (host, strategy, first blocked tier; capped at
`NARRATION_MAX_PAGE_READ_LINES`, no URL). It runs on every research path: AUTO
(`narrateOutcome`), explicit modes (`runResearchForIntent` -> `narratePagesRead`) and the
context-gateway research Compare/Consensus/Escalation/labs use (`ContextAssemblyManager`, optional
`NarrationService`). `emitResearchCompleted` and the stored progress step name the strategies
("Pages read via CRAWL4AI"); the full `fetch` field persists in the user message's
`metadata.research.bundle`. The frontend renders a chip per source in `EvidenceViewer`
(`research-run-details`) and the line in `NarrationLog`.

**Planner render hint (2026-10-05, ADR-121 addendum 3).** The planner JSON may carry
`"render": "js"|"stealth"|null` (`RESEARCH_PLANNER_SYSTEM_PROMPT` tells it to judge the site, not
match keywords). `parseResearchPlan` keeps only the two values and only on crawl actions;
`ResearchOrchestratorManager.crawl` sends it as `ResearchRequest.render`. It is a tier-ordering
hint in research-service; it can never override robots/SSRF/refusals. The context-gateway URL
crawl (no planner) sends none.

**`web_fetch` tool via research-service (2026-10-05, ADR-121 addendum 4).** In the tool loop,
`dispatchOneToolCall` sends `web_fetch` to `executeResearchWebFetch` (`fetchPageViaResearch` ->
`/internal/research/fetch`, service token) instead of Ollama Cloud's hosted fetch, so robots.txt,
SSRF and the escalation tiers apply. A refusal fails the tool call; there is no fallback to the
hosted fetch. `web_search` goes through the research gateway (ADR-212); both results reach the model
as untrusted `web_source` fences (research engine B1).

## An explicit fetch command runs even with research off (2026-09-30)

"crawl <url>" / "curl <url>" with the research toggle off answered "I have no fetched
evidence" without a page ever being opened. `resolveExplicitFetchMode` (common/utilities)
now turns a message that OPENS with a fetch verb plus a URL into a `SEARCH_FETCH` run
(`classifyResearchWorkflow` upgrades "crawl" to `SITE_CRAWL`), gated by
`hasResearchAccess`. `createMessage` no longer returns early for such a message. A
question about curl or a link inside a question does not trigger it (rule 41 item 3).

## Save to memory / context from chat (owner feature 11, 2026-09-29)

**Since 2026-09-30 (ADR-134) `handleMessageRouted` asks `ContextSaveOrchestratorManager.handle` first**: pre-filter → `ResearchGateService.askPlanner` JSON verdict → `ContextSaveClient` saves (memory, existing/new pack, or both) → `withContextSaveNote` tells the answering model (system prompt + `saveTurnNote`, repeated after the final user turn by `userTurnText`; `threadMessages` untouched so routing/search read the user's words) → `metadata.contextSave` on the answer; an unnamed pack with existing packs becomes a NEEDS_PACK_CHOICE card answered by `POST /chat-messages/:id/context-save` (`ContextSaveChoiceService`, atomic `transitionContextSave`). Save turns publish `message.completed` without `userContent`. **ADR-168 (2026-10-13): ASK is the default.** `contextSaveMode` (`contextSaveFields`, on the create-message DTO ONLY — Compare, in-thread Compare, Consensus, Escalation and the seven labs never run the orchestrator, so their DTOs do not accept it and the frontend does not send it, a recorded exception in context/chat-surface-parity-map.md; stored on the user message metadata, so edit/regenerate reuse it; read by `contextSaveModeOf`) decides: ASK turns the verdict into a `PROPOSED` record (`buildSaveProposal`: memory type + sentence, pack source/text/`packId` or `newPackName`, owner packs as options) and writes nothing; `contextSaveModelNote` then says the save is PENDING. `ContextSaveProposalService.confirm/dismiss` (`POST /chat-messages/:id/context-save/confirm|dismiss`, zod `contextSaveProposalConfirmSchema`) are owner-only (404), claim PROPOSED to SAVING atomically, save the edited text verbatim, and on failure return the card to PROPOSED with `proposalError` (stable codes `PLAN_FEATURE_DISABLED`, `PLAN_CONTEXT_PACK_LIMIT_EXCEEDED`, `CONTEXT_SAVE_UNAVAILABLE`; a half save answers 200 with the saved half kept on the record, its proposal side null, and `memoryFailure`/`packFailure` naming the failed half). A record never stays SAVING: the claim stamps `savingSince`, a throw after the claim restores PROPOSED (NEEDS_PACK_CHOICE for the pack card) and rethrows, a SAVING claim older than `CONTEXT_SAVE_SAVING_STALE_MS` (2 min) is taken over by the next confirm/choice (atomic on the claim time), and DISMISSED/SAVED/FAILED are final (`contextSaveOf`, `isContextSaveSettled` in `context-save-record.utility.ts`). One set of limits (memory text 4,000, pack name 120, pack content 250,000) serves the planner schema, the confirm DTO and the frontend form; a named pack beyond the first 20 is appended to `proposal.options`. The pre-filter gained `SAVE_PREFILTER_CUES` (13 locales), folding (`normalizeForCues`: ZWNJ becomes a space) and anaphoric imperatives; cues match as WORDS (word start, `$` = word end, Arabic prefix letters allowed), generic words (`SAVE_PREFILTER_WEAK_CUES`) count only in pairs, 以后/今後 only anchored at the message start or after punctuation, and `save it/that/this` / keep / store only as the whole message (`save-cue-matcher.utility.ts`); `save-intent-prefilter-recall.spec.ts` (corpus fixture with recall >= 0.95, negative budget and ZERO benign messages per language) is the gate. **The paragraph below is the FALLBACK, used only when no planner answers (AUTO mode; in ASK mode the orchestrator PROPOSES the same form from `detectSaveToContextIntent` via `buildKeywordSaveProposal` — whole user text, keyword-guessed type — and writes nothing):** `handleMessageRouted` asks `SaveToContextManager.trySave` (optional injection). A match saves through memory-service's `save-from-chat` routes and `completeSaveTurn` stores the confirmation (`SAVE_CONFIRMATIONS`, 13 locales, locale from the command's script/words) as the assistant reply with provider `CLAW` / model `save-to-context`, 0 tokens, then `emitCompletion`. The published completion carries no user text so memory extraction does not re-mine the pasted document. No tool-calling: deterministic on every model. rules/57 item 11. **Model-free route (2026-10-03):** `POST /chat-messages/:id/save-to-context` (`MessageSaveToContextService`) saves the text of ONE message the user can see as a new pack, into a chosen pack, or as a SUMMARY memory, keyed on that message id (idempotent) — the frontend "Save" action under every answer. Reason: "save all info about X as a context pack" carries no material, so the planner path had nothing to save and models answered "can't save from chat". The planner prompt now answers save=false for that shape and the platform identity block tells the model to write the material and point at the Save buttons.

## Inpainting mask hop (2026-09-29)

`CreateMessageDto.maskFileId` -> user message metadata (`maskFileId`) -> `callImageService` forwards it to image-service when a reference image exists. A 422 `IMAGE_MASK_INVALID` / `IMAGE_MASK_NOT_SUPPORTED` / `IMAGE_TOO_MANY_REFERENCES` or a 503 `IMAGE_GENERATION_DISABLED` (pictures switched off by `media.enabled` / `media.image.enabled`) is turned by `image-mask-refusal.utility.ts` into an assistant message with metadata `{type:'image_mask_refusal', maskRefusalCode, refusalMax?}` (`refusalMax` is the `max` image-service sends with the too-many-pictures refusal; the frontend names it in the notice) (no retry, no other provider fallback). Only OpenAI supports masks.

## Zero data retention — `X-Claw-Zero-Retention: 1` (F055, 2026-09-30)

The coding agent sends this header on every request while the user has zero
data retention on. Two entry points honour it: `POST /chat-messages` and
`POST /chat-messages/runtime/runs`. `@ZeroRetentionRequested()`
(`src/app/decorators/zero-retention.decorator.ts`) hands the controller a
request-scoped boolean; no global state.

- **Mark, then purge at the end — never mid-turn.** The service writes a Redis
  marker (`ZeroRetentionMarkerStore`, 24 h TTL) before the turn is published.
  A chat turn is purged in `handleChatTurn` after it is answered or fails; a
  Runtime V2 run is purged by `RuntimeV2Store.onTerminal` on `completed`,
  `failed` or `cancelled`. **`paused` keeps everything** — it resumes from its
  transcript, and the loop re-reads the transcript between tool calls.
- **Redact, don't delete.** `ZeroRetentionRepository.redactTurn` sets
  `content` to `[not retained: zero data retention]`, `originalContent` to
  null, and keeps only id/error keys in metadata plus `zeroRetention: true`.
  Token/provider/latency columns stay; billing never reads these rows (usage
  is recorded at the `callProvider` chokepoint), so no balance moves.
- **`message.completed` goes out without `content`/`userContent`** under zero
  retention, so memory-service extracts nothing. Usage fields are unchanged.
- **Fails closed at the start:** a marker that cannot be written refuses the
  request with `ZERO_RETENTION_UNAVAILABLE` (503).
- **Not covered yet:** compare/orchestration routes; the auto-derived thread
  title of an untitled thread; the Runtime V2 Redis journal (text lives until
  the run TTL); a message stored by a loop still mid-provider-call after a
  cancel; a Redis outage at purge time (logged, content kept). A paused run is
  ended and is purged like a failed one (2026-11-30).

## Runtime V2 settled cost in the journal (F108, rule 37 item 23)

- Each paid model call of a run (the ordinary turn AND every repair turn, both in
  `RuntimeV2LoopManager`) publishes ONE `run.usage` event, `{ costMicros }`, integer
  micro-USD, right after the call settles and before the answer or terminal event.
  The coding agent's telemetry already reads `payload.costMicros` off any event and
  exports it as `clawai.cost`; summing the events is the run's whole bill.
- **PAYG only, fail closed.** `PaygMeter.finalize` returns auth-service's
  `{ settled, billingMode, settledCostMicroUsd? }`; `paygDisclosableCost` keeps the
  cost only for `billingMode === 'PAYG'` plus a non-negative safe integer, and
  `settlePaygHold` also requires `hold.metered`. The chokepoint then sets
  `LlmResponse.settledCostMicroUsd`. Subscribers, trials, administrators, unmetered
  calls, an old auth-service (204), an unrecognised mode and a failed finalize all
  leave the field off, so `reportSettledCost` returns before touching the store and
  their journal is unchanged. Zero is a real cost and is published as `0`.
- The event carries `costMicros` and nothing else: no provider, model, rate, ceiling or
  margin (`buildRuntimeV2UsageEvent`, pinned by `runtime-v2.store.spec.ts`). It is a new
  type on purpose: clients validate every known payload `.strict()`, so a key added to
  `model.summary` or `run.completed` would be a rejected event, while an unknown type
  is projected as-is.
- `RuntimeV2Store.appendUsage` reuses the `APPEND_MODEL_OUTPUT` script (active run +
  current claim required). `executeClaimedRun` puts the claim on the binding the model
  calls use (`claimed`) because the claim is taken after the binding is resolved. A
  failed publish is logged with the run id only (never an amount) and never fails the
  turn: the money has already moved.
- Only the buffered `callProvider` chokepoint sets the field; the streaming chokepoint
  and the tool-loop do not (nothing reads it there).
- Tests: `payg-credit-chokepoint.spec.ts` (shown / zero / subscription / unknown /
  unrecognised / float / no reply / unmetered), `payg-cost-disclosure.utility.spec.ts`,
  `runtime-v2-usage.utility.spec.ts`, `runtime-v2.store.spec.ts` (`appendUsage`),
  `runtime-v2-loop.usage-event.spec.ts` (turn, repair, claim, ordering, store failure).

## Runtime V2 run totals on the final answer (2026-12-23)

- **Why.** A coding-agent run is many paid model calls. The stored answer keeps the LAST call's `inputTokens` /
  `outputTokens` (the size of the model's window at the end; context-size code reads it as that and it is unchanged), so the
  web chat read 70,000 where the VS Code extension, which adds every step, read 700,000. The final answer now also carries
  `metadata.runtimeV2.runTotals = { steps, inputTokens, outputTokens, cachedInputTokens? }` for the whole run
  (`runtimeV2RunTotalsMetadataSchema`, strict, counts only; `cachedInputTokens` only when a step reported
  `cachedPromptTokens`). No provider, model, rate or cost, ever (rule 37 item 22).
- **Source.** `RuntimeV2LoopManager.paidCall` (the one way the loop reaches a provider: turn, repair, drift correction,
  retry) calls `recordStep` after the call settles. `RuntimeV2StepUsageStore` writes one record per call, `[in, out, cached]`,
  into the Redis hash `chat:runtime:v2:{runtime-v2}:run:<runId>:steps`, same TTL as the run. Redis, not memory: a run that moves
  between chat-service replicas keeps every step, and the replica that finishes it adds them up (`totalsFromStepRecords`).
- **No double count.** The hash field is `<turn>:<n>`: the turn is `first` or the result's `idempotencyKey`, `n` the call's
  place in that turn (`runWithStepScope`, async context, so no signature grew). A result delivered again writes the same
  fields again. (A replayed result normally never reaches the loop: `submitResult` skips `continueAfterResult`.)
- **One step, no totals.** `runTotalsMetadata` returns nothing below 2 steps (`RUNTIME_V2_TOTALS_MIN_STEPS`, an invariant:
  the last step already is the whole run), so an ordinary answer is stored byte for byte as before. A missing store, a failed
  record or a failed read is logged with the run id and never fails a paid turn or the answer; the answer then carries
  whatever totals could be read, or none.
- **Gap.** A record that failed to write is not marked, so a run that lost one step to a Redis error shows a total one step
  short. Redis is also the run's own state, so such a run is very likely failing anyway.
- Tests: `runtime-v2-loop.run-totals.spec.ts` (several steps on both finish paths, repair as a step, redelivered result,
  one-step run, failing store), `runtime-v2-step-usage.store.spec.ts` (two replicas, redelivery, TTL),
  `runtime-v2-run-totals.utility.spec.ts`.

## Video generation (ADR-137)

`VIDEO_GEMINI` / `VIDEO_GROK` are generation providers, treated like `IMAGE_*` everywhere
(`isGenerationProvider`: no streaming, no fast path, no token metadata).
`VideoGenerationManager` plans the prompt (`video-prompt.utility.ts`, planner via
`ResearchGateService.askPlanner`) and calls image-service. `applyFollowUpOverrides` adds
`detectVideoOutputModel` (a picked veo/grok-video model) and `detectVideoRequest` (AUTO plus
`classifyVideoIntent` from `@claw/shared-utilities`). Video models are never redirected to
chat. OpenAI has no video provider (Sora shut down).

**Image-to-video (2026-10-01):** a video provider plus an attached image is image-to-video.
`firstSourceImageId(context)` sends only the first `image/*` file id as `sourceFileId`;
image-service reads the bytes under an owner check. AUTO: `classifyVideoIntent(text, true)`
also accepts "animate this" / "bring it to life" (the lookup of the attachment mime types
only runs when the words alone did not already ask for a video). `detectImageFromAttachment`
returns early for a `VIDEO_*` provider, so an attached image is never turned into an image
edit. With an image the planner (`VIDEO_IMAGE_PLANNER_SYSTEM_PROMPT`) writes MOTION only,
at most 300 characters, and never re-describes the picture.

- **Prompt library (ADR-138):** `modules/prompt-library`, `chat-prompt-templates` routes; per-user saved prompts with `{{variables}}`, 200 cap, owner-scoped in the repository (foreign id = 404), titles/bodies never logged.

- **Thread memory flags reach every assembler (2026-10-01):** `ChatContextGatewayManager.extractThreadSettings` must pass `useMemory` and `useContext` (as the classic path does at `chat-messages.service`). `ContextAssemblyManager` reads them with `!== false`, so a missing field means ON. It once dropped them, so Runtime V2 runs and every lab mode injected account memories into a `useMemory:false` thread. `runtimeThreadSettings` carries them too. Not live-verified until deployed.

- **Create accepts the privacy switches (2026-10-01):** `POST /chat-threads` takes `useMemory`, `useContext` and `useCrossThreadContext` (validated booleans, same semantics as PATCH). `createThreadSchema` once dropped `useMemory`, so a thread created memory-off was memory-on until PATCHed. Omitted keeps the column default (on). The coding agent can now create a memory-off thread in one call. Not live-verified until deployed.

## Stop must end the run (2026-10-01)

`cancel` aborts the transport, and an aborted `httpStream` surfaces as an ordinary
provider error ("connect failed - This operation was aborted"). `runExecutor`
(`provider-stream-transport.manager.ts`) therefore maps an aborted signal to a
`finishReason: 'cancelled'` response (empty content, 0 tokens). The candidate loop
treats that as success, so no fallback candidate runs and no deltas follow the
cancel; the turn is stored as cancelled, not failed. Any new streaming path must
check the abort signal in its catch before the error is read as a provider failure.
Test: `chat-execution-stop-abort.manager.spec.ts`.

**A stopped turn is published as `cancelled` (2026-12-13).** `message.completed` used to hard-code
`finalStatus: 'completed'`, so routing-service's router education (`router-education.manager.ts`) stored every stopped
answer as a good one. `buildPublishOutcomePart` now reads `finishReason === 'cancelled'`; an explicit outcome override
(a failure) still wins and `executionSuccess` is untouched. Rows written before this date are not backfilled.

**What a stopped call bills (2026-12-12, ADR-291).** A request that left is finalized: the prompt estimate (also when
the stream ended before its first byte) plus the streamed text. A request that never left (`LlmResponse.requestNeverSent`,
set by `runExecutor` and `cancelledCall`) is released as `CANCELLED` by `releaseNeverSent`: no usage, no free-allowance
slot. Native Gemini shares the Ollama replay (`replayBufferedAnswer`), so its Stop returns a cancelled answer; it no
longer throws `STREAM_CANCELLED`. A Compare lane's buffered branch (plugins, media tools) runs under `underTurnStop` +
`withCallDeadline`, so Stop and the lane deadline reach the plugin loop. The hosted and platform `web_search` / `web_fetch`
calls check `throwIfToolStopped` before dispatch and after the reply, pass the signal to research-service, and a stopped
reply is thrown away. Never add a second Stop mechanism for these. Specs: `lane-stop-and-deadline-billing.chokepoint.spec.ts`,
`compare-plugin-lane-stop.chokepoint.spec.ts`, `web-search-stop.chokepoint.spec.ts`, `web-tool-stop.spec.ts`.

## A picked model that fails gets a labelled substitute (2026-10-02, ADR-151)

`MANUAL_MODEL` used to be a one-candidate chain. routing-service now adds
`pickedModelSubstitutes` to `message.routed` (parsed by `pickedModelSubstitutesField`);
`pickedModelCandidateChain` = the pick + at most `PICKED_MODEL_MAX_FALLBACKS` (2).

- **Only a provider failure moves on** (`isSubstitutableFailure`): never after a 402/403/429 of the
  pick or a user stop - those reach the user as themselves (`endsCandidateChain`). A substitute
  refused for credit is skipped. The quality re-route never swaps a pick.
- **Labelled:** a substitute's answer carries `metadata.pickedModelFallback` (`pickedModelFallbackPart`).
- **All failed:** `PickedModelFailedException` (`PICKED_MODEL_FAILED`, key `pickedModel.failedMessage`)
  with up to 3 untried `suggestedModels` on the SSE error and in `metadata.suggestedModels`. Nothing
  tried after the pick and nothing to suggest keeps the pick's own error.
- Tests: `picked-model-fallback-chokepoint.spec.ts`, `picked-model-fallback.utility.spec.ts`.

## Attachments are read whatever the user typed (2026-10-02, ADR-152)

A blind model said "I cannot view images" for screenshots the helper had described: the AUTO
research planner decided with no attachment facts and its `thinking` was shown as the assistant's.

- **Planner:** `buildAttachmentDigest` (one bounded line per file, any wording) +
  `RESEARCH_PLANNER_ATTACHMENT_RULE`; `parseResearchPlan(raw, userUrls, { hasAttachments, provenance })`
  drops "cannot view" reasoning and never crawls a link read out of an attachment (it is no address proof).
- **Final turn:** `withAttachmentPointer` (`attachment-awareness.utility.ts`) appends `[Attachments]` to the last
  real USER turn in `userTurnText` (not for a tool result, not for a typed-nothing turn). Blind lane with a
  description: answer from it, never say you cannot view images. Helper failed / files unreadable: say so plainly.
- **Follow-ups:** `assemble()` carries up to 12 earlier files (`collectEarlierAttachmentIds`, `limitEarlierFile`,
  no video) as `earlierFileIds`; they are not `requestedAttachmentCount` and not "just sent".
- **No second charge:** `VisionHelperManager.earlierDescription` reads `DerivedImageDescriptionStore` (per user +
  file, 6 h, per replica), then `context.rememberedImages`, before any hold.
- **Saved on the answer (2026-12-11, rules/42 item 26):** `metadata.imageObservations` / `videoObservations`. A new
  surface that stores an answer adds `attachmentMemoryMetaPart(context.attachmentMemory)`; spread the context into
  sub-calls so they share the one array. Never put it in `message.completed`. Utility:
  `utilities/attachment-memory.utility.ts`.
- A new prompt, lab stage or plan reads these helpers; it never re-decides from the user's words.
- Tests: `context-assembly-attachment-awareness.spec.ts`, `vision-helper-description-reuse.spec.ts`,
  `research-gate.service.spec.ts` "attachments (ADR-152)". Rule: rules/42 item 23.

## Every file is weighed, not dismissed (2026-11-29, rules/42 item 25)

`ATTACHMENT_ANALYSIS_GUIDANCE` follows the pointer lead on every surface: weigh indirect and thematic links
(themes, dialogue, on-screen text, pictures) before calling a file unrelated, go through each file when there are
several or the user shares them to support a point, and stay detailed unless the user asked for a short answer.
Prod cause: movie scenes about judgement and corruption read as "not directly related" while 4 of 5 videos had no
frames. Keep the length rule tied to the user's own request, never a keyword list (rule 67).

## A blocked reply has no message (2026-11-30)

Gemini's safety filter answers `choices: [{ finish_reason: "content_filter: ..." }]` with no `message`.
`parseCloudResponse` answers `CLOUD_PROVIDER_EMPTY_RESPONSE` for it (hold released, fallback chains apply). Never
read `choice.message.*` without checking it: `OpenAiChatChoice.message` is optional.

## Retired model = substitutable failure (ADR-151 addendum)

- `toProviderHttpFailure` turns a 404/410 (or 400) whose text is about the MODEL (`model_not_found`,
  "has been deprecated/decommissioned", "does not exist", "not found") into
  `ProviderModelUnavailableException` (`PROVIDER_MODEL_UNAVAILABLE`, status 404, messageKey
  `chat.errors.providerModelUnavailable`, 13 locales). Not in `PICKED_MODEL_NON_SUBSTITUTABLE_STATUSES`
  and not provider-wide, so a pinned retired model gets the labelled substitute, not "Provider X
  returned 404".
- `withProviderRecovery` reports it through `ModelUnavailableClient` (best effort) to connector-service,
  which retires the row after 3 reports in 7 days. Tests: `provider-http-failure.utility.spec.ts`
  "retired models", `picked-model-fallback.utility.spec.ts`, `model-unavailable.client.spec.ts`.

## Runtime V2 start: attachments and catalog admission (2026-10)

- `ChatMessagesRepository.updateMetadata` REPLACES the whole metadata object. `RuntimeV2RunService.markPublished`
  now merges the `runtimeV2` mark over the stored metadata (replay) or the request's `fileIds`, so images attached
  at run start still reach the context assembler. Never write `{ runtimeV2 }` alone. Test:
  `runtime-v2-run.file-ids.spec.ts`. Tool results carry up to 4 image `fileIds` (pinned in `runtime-v2-result-files.dto.spec.ts`).
- Tool `description` is NOT trimmed server-side (the client hashes it as sent). A wrong `toolCatalogHash` is a 422
  `RUNTIME_TOOL_CATALOG_HASH_MISMATCH`, not a 500.
- Admission 400s carry a stable `code` (`ZodValidationPipe` lifts the first issue `params.code`; default
  `VALIDATION_FAILED`; `GlobalExceptionFilter` now passes `code` for any HttpException body). Codes live in
  `constants/runtime-v2-admission.constants.ts`: `RUNTIME_TOOL_NAME_COLLISION` (names equal after
  `sanitizeNativeToolName`, both listed), `RUNTIME_TOOL_RISK_CLASS_UNKNOWN` (lists the 13 accepted classes),
  `RUNTIME_TOOL_DUPLICATE_IDENTITY`, `RUNTIME_TOOL_CATALOG_TOO_LARGE`.

## Anthropic prompt caching is per model, default OFF, and sized into the hold (2026-10-01, ADR-153)

- Never join the system parts into one string again when caching is on (2026-12-24, ADR-153 amendment). The coding agent's tool messages are system-role messages. Each part stays its own block, the first and the last block are marked, and at most three of the four marks are used. One joined string changes on every step and is never read from the cache.

- The switch is `connector_models.prompt_caching`, read from the models snapshot via
  `ModelCapabilityClient.resolvePromptCaching`. Never an env var; unknown means OFF.
- `applyPromptCaching` runs in BOTH chokepoints, BEFORE `reservePaygHold`, so the hold carries
  `cacheWritePromptTokens`. Setting `anthropicPromptCache` anywhere else, or after the hold, lets
  the write premium slip past a hold that was sized without it.
- A tool-carrying agent turn IS cached (2026-11-01, ADR-153 amendment): the tools ride the native body
  (`attachAnthropicTools`), the stream reader assembles `tool_use` (`input_json_delta`), and the hold adds
  the catalog's tokens to `cacheWritePromptTokens`. Only a catalog the native body cannot express
  (`toolsUnavailable`) and any caller-supplied hold not sized for the premium stay uncached. A compare
  lane IS cached (2026-11-02): `reserveCompareLane` sizes its hold for the premium and remembers it
  (`holdsCoveringCachePremium`); that hold counted no tool catalog, so a call carrying one stays uncached. Do not widen it without a hold sized for the premium.
- `applyAnthropicPromptCache` is applied ONLY when `promptCache` is true; the legacy
  `ENABLE_ANTHROPIC_NATIVE_PDF` body must not carry breakpoints (its usage is read as OpenAI).

## Promised and model-requested search on every surface (2026-12-01, ADR-244)

Detail: [service guide](../../docs/04-backend/service-guide-chat.md#promised-and-model-requested-search-on-every-surface-adr-244-2026-12-01).

- **A new lab** builds its bundle with `withRunWorkspace` (one workspace per run) and sets `finishSearch: true` on
  calls whose answer the user reads. Never on a planner, classifier or grader.
- **A new surface outside the gateway** calls `SurfacePromisedSearchManager.offer` before its call and `finish` after,
  with a run from `searchRunFor`. Never a second search path.
- **A model's request is untrusted.** Any new path from model text to a search goes through `vettedRequestQuery` and
  the run budget. A new kind of untrusted content on a turn joins `untrustedTextsOf`.
- **A new untrusted fence** is built with `fenceUntrusted` and must keep its body from writing its own closing tag:
  the injection checks read each fence up to exactly that tag. A new tool loop whose results do not reach the
  context must mark its reply (`pluginCalls` or `toolTranscript`), so its model-written query is not trusted.
- Pass only TYPED user text to `vettedRequestQuery` (never `latestUserTurnText`, which carries quotes).
- **Forbidden web stays forbidden:** research off, no plan, or a local-only turn means no offer and no search.

## Research claim statuses (2026-12-01, ADR-243 consumer)

`bundle.validation` is derived from web pages: print it ONLY through `formatResearchValidationBlock` (untrusted fence,
no angle brackets inside). Read it with `researchClaimsOf` (lenient; an older research-service sends none).

## Which addresses may be fetched, and who decides AUTO (2026-11-30, ADR-239, rule 50 §12-13)

- **A model-written URL needs proof** (`utilities/research-url-provenance.utility.ts`): user text, stored research
  items, links in their snippets and citations (`conversationProvenance`), or the `PUBLIC_SITE_URL` host. Never an
  assistant's own text, a saved memory or (for the planner) an attachment. Same address = scheme, `www.`, trailing
  slash and fragment ignored; path and query compared.
- **Planner:** `parseResearchPlan(raw, userUrls, { hasAttachments, provenance })`. Without `provenance` only this
  message's links survive. `ResearchGateService.plan(message, digest, conversation, known)`; a new caller that has
  history passes `known`, or the user's earlier links are dropped too. A drop clears `narration` and `thinking`.
- **`web_fetch` tool:** `assertProvenFetchAddress` runs before usage is recorded, over `toolLoopProvenance` (user and
  system turns, tool results that carry a `web_source` fence, crawled pages, stored research). The refusal never
  repeats the address, or the next call could call it "seen". A new web tool result must be fenced to count.
- **No phrase match overrules a model.** `isExplicitWebRequest` is only the no-model backstop. The self-crawl phrases
  (`asksAboutThisPlatform`) only find a candidate; `confirmsPlatformQuestion` decides (no model answering keeps it).
- **Compare and the labs on AUTO** call `needsWeb` (`ResearchEnricherManager.resolveMode`). The marker lists below
  apply only when the verdict is `unanswered`.
- Specs: `research-plan-provenance.utility.spec.ts`, `research-url-provenance.utility.spec.ts`,
  `research-gate-provenance.spec.ts`, `research-enricher-auto.manager.spec.ts`.

## AUTO checks the chat before the web (2026-12-06, ADR-226 addendum, rule 50 item 8e2)

The council and planner prompts (`harness-council.constants.ts`, `research-gate.constants.ts`) say: check the
conversation first; when it already holds what the answer needs and the user asks to explain, list, shorten or rewrite
it, no research, even for a topic that changes often; an ordered search or refresh, or something the chat does not
cover, still researches. `ResearchGateService.needsWeb(message, conversation)` gives the council the chat (history in the
cache key, `gateCacheKey`), and `ContextAssemblyManager` builds it for AUTO turns only (`autoGateConversation`). The
decision is model-judged, never a keyword or "earlier evidence exists" rule. The single-model fallback gate reads the same
fenced chat (`buildGatePrompt`). Pinned by `harness-council.spec.ts` and `context-assembly-auto-gate-conversation.spec.ts`.

## AUTO research markers (2026-10-03)

`AUTO_RESEARCH_RECENCY_MARKERS` / `AUTO_RESEARCH_REQUEST_MARKERS` now cover the 13 locales and match whole words
(`research-marker-match.utility.ts`; CJK and Thai stay substrings). Since 2026-11-30 they are only the degraded
mode of the lab/parallel lanes: those lanes ask `needsWeb`, and `resolveEffectiveResearchMode`'s markers count only
when no model answered. The main chat turn uses `plan`, and a pasted URL is always crawled when the plan has research
access.

## Chat surfaces are one pipeline (2026-10-03, rule 59)

Compare, Consensus, Escalation, the seven labs and the judge/critic are surfaces over normal chat.
They get context from `ChatContextGatewayManager`, call models through `ModeExecutionGatewayManager`
(`callProvider`), get their thread from `resolveOrchestrationThread` (ownership-checked; new threads
carry `contextPackIds`) and spread the shared DTO fragments (`researchFields`, `attachmentFields`,
`contextPackFields`). `__tests__/orchestration-parity.spec.ts` fails if a manager grows its own
`chatThreadsRepository.create(`, a raw Ollama post (only Consensus synthesis is allowed, TD-044), or a
DTO misses a fragment. Changing normal chat? Walk
[context/chat-surface-parity-map.md](../../context/chat-surface-parity-map.md) and
[skills/propagate-a-chat-change-to-every-mode.md](../../skills/propagate-a-chat-change-to-every-mode.md).

## AUTO keeps going past a credit refusal (2026-10-05)

In AUTO (not a picked model) a PAYG refusal (`402`, e.g. `PAYG_FREE_ALLOWANCE_EXHAUSTED`) is about that credit
model only: `ChatExecutionManager.execute` skips that provider and tries the next candidate (included or local
models need no credit). The first refusal is thrown only if the whole chain fails, so the upgrade notice still
shows. Never end an AUTO chain on a 402 again. A picked model still shows its own refusal.

## Save-cue corpus and `?raw` spec imports

`save-cue-matcher.utility.ts` compiles each cue with `compileCuePattern` (a small, lint-clean regex builder; the 13-language cue corpus is unchanged). The DTO spec reads the cue text files with `?raw` imports, typed by `src/raw-text-imports.d.ts` — keep that declaration when adding a text fixture.

## Stop, short lanes and the save sentence (2026-10-14, round-2 O1 / C06 / D2)

- Stop on a streamed run keeps the partial text and bills it (prompt estimate plus provider count or streamed-character estimate, capped by the hold). Internal `generate-stream` cancels after text settle on `estimateCancelledStreamUsage` instead of releasing (ADR-175 addendum).
- A Compare lane whose reply is at most 5 characters for a prompt of 200+ characters is shown as failed (`LANE_REPLY_IMPLAUSIBLY_SHORT`, `isImplausiblyShortLaneReply`); it was already billed.
- The platform identity block no longer tells the model to mention the Save buttons (ADR-168: the platform proposes saves). A spec asserts it never does.

## @mentioned plugin tools (plugins batch 4, 2026-10-14)

`pluginRefs` (max 5, `dto/plugin-fields.dto.ts`) ride on every chat request DTO and are stored on the USER
message metadata; the context gateway turns them into `AssembledContext.pluginRefs`; `callProvider` runs
`PluginToolLoopManager` when it is non-empty. Full contract: [service-guide-chat](../../docs/04-backend/service-guide-chat.md).

- **Never edit around the chokepoint.** Each tool round re-enters `callProvider` without `pluginRefs` and
  with its own PAYG key (`paygForPluginRound`). A plugin tool call costs nothing here; plugin-service meters it.
- **@mentioned plugins are grounding material.** `hasGroundingMaterial` (`utilities/execution-options.utility.ts`) counts `pluginRefs`, so the AUTO fast path (1k-token context trim, 512-token cap) is never taken for a mention. Without this the model answered "tool not available" in AUTO mode (QA 2026-10-15). The loop also gets `threadId` + `messageId` from `AssembledContext.pluginTurn` (set beside `pluginRefs`) so plugin-service can store them on the consent request.
- **A tool result is untrusted data.** It goes to the model only through `fencePluginResult` (the shared
  untrusted-fence sanitiser web sources use), and into metadata only as a capped plain-text excerpt. Never put arguments or full results in metadata or logs.
- **A new surface that answers the user** goes in `PLUGIN_TOOL_SURFACES`, stores `pluginRefsMetadata` on its
  user message and spreads `pluginFields` on its DTO. `orchestration-parity.spec.ts` checks the last two.
- **plugin-service down is not an error.** The message answers without the tools and records a notice.
- **The consent card parks the turn** ([ADR-185](../../docs/13-adr/adr-185-the-in-chat-consent-card-parks-the-turn-on-a-stored-argument-bound-request.md)).
  When invoke answers `CONSENT_REQUIRED` with a `consent.requestId`, `PluginToolLoopManager` emits the
  `plugin_consent_requested` / `plugin_consent_resolved` frames, waits through `PluginConsentPort` (20 s slices, the
  request deadline, ceiling 150 s) and resumes the SAME `callId` with `consentRequestId` only on `APPROVED`. Deny,
  expiry or a wait failure end as `BLOCKED` (`PLUGIN_CONSENT_DENIED|EXPIRED|UNAVAILABLE`) with a plain result for the
  model. Never resume without the request id, never mint a new call id for the resume, never put the call id or
  argument hash on the frame.
- **Config** is `PLUGIN_SERVICE_URL` (already in `.env`, passed by `env_file`); loop limits are plugin-service's
  `loop.maxRounds` / `loop.maxCallsPerTurn`, returned by `resolve`, never env.

## Gemini 3 tool calls (2026-11-29)

- Gemini's `extra_content` (thought signature) must be replayed, or the next round is a 400.
  Build tool turns with `toToolTurnCall`; render them with
  `buildOpenAiToolTurnMessages(turns, provider)`, which sends `extra_content` to `GEMINI` only.
- Streamed Gemini 3 calls carry no `index`; the reader keys them by `id`.
- A one-operation tool defaults a missing `operation`.
- Detail: [service-guide-chat](../../docs/04-backend/service-guide-chat.md) "Native tool calls on
  Gemini 3".

## Plan model cost-class enforcement

Chat checks priced model classes from routing-service before provider execution. In ALLOW_COST_CLASSES, the allowed class set is a hard limit; a model-specific allow row cannot grant an excluded class. If pricing/class lookup is unavailable, the request is denied. `assertModelAllowed` must pass the looked-up class to `isModelAllowedForUsage(..., costClass)`: the helper answers "no" for any cost-class plan when none is given, which refused every explicit model pick on every such plan from 2026-10-27 to 2026-10-30 (Auto passed it). Tests: `access-control.service.spec.ts` "lets an explicit … pick through". See [plan and quota specification](../../docs/06-data/plan-and-quota-specification.md#5-model-access).

`POST /chat-messages/model-access` (ADR-198, `ModelAccessController`) tells the model picker which of up to 300 `{provider, model}` pairs the signed-in user may choose. It answers from `AccessControlService.isPrimaryModelAllowed`, the same function `assertModelAllowed` uses, with classes from one bulk `ModelExposureClient.getCostClasses` call to routing-service. A model routing could not answer for is not allowed, as on send. It decides nothing; the send path is still the gate.
The cost-class cache key is `costClassKey(provider, model)` (a JSON pair), never `provider/model`: a model id can contain `/`, so a crafted provider name could otherwise overwrite a real model's cached class for everyone. `getCostClasses` (the picker's bulk lookup) only reads the gate's cache; it never writes to it, because its pairs come from the caller.

## Harness council (ADR-223, 2026-11-27)

Each vote is `{needsWeb, depth, languages, subQuestions, platforms, reason}`; platforms are ranked by how many winning
members named them (unknown values dropped). `HarnessCouncilService` asks every `HARNESS_COUNCIL` member (routing assistant models, 60 s cache) in parallel and
decides at the first strict majority of members ASKED (`isCouncilDecided`); a tie researches. It borrows the gate's
`generate` (JSON, thinking off). `ResearchGateService.needsWeb` asks it first; `plan` runs it beside the planner and
`applyCouncilToPlan` applies the majority (never over a user link; since 2026-11-30 a phrase match no longer
protects a "plain order to search" - the prompts tell the members). Null → the single-model
chain. Log: `council: needsWeb=… depth=… answered=x/y majority=[…] languages=[…] ms=…`. Specs:
`services/__tests__/harness-council.spec.ts`.

### Gemini is the research gate's last backup (2026-12-24)

The `RESEARCH_GATE` list may end with a `GEMINI` row (routing-service allows it; `HARNESS_COUNCIL` stays Ollama only).
`ResearchGateService.generate` sends a `GEMINI` candidate to `clients/research-gate-gemini.client.ts`: the `GEMINI`
connector's key as a Bearer header (never in a URL or a log; only the status or the error name is logged), Gemini's
OpenAI-compatible `/chat/completions`, `response_format: json_object`, temperature 0, thinking from the shared
`geminiThinkingSetting` table (`utilities/research-gate-gemini.utility.ts`). Every walk tries the rows in order, so it runs
only after each earlier row failed. **The platform pays, recorded not charged:** no hold, quota or wallet (the gate has no
user and search must work for a user with no credit); one `UnbilledThinkingClient` record per answered call (auth-service
`unbilled_thinking_records`, user `platform:research-gate`, context `RESEARCH_GATE_BACKUP`, billed answer + hidden thinking
tokens, with the price of the prompt included). A local-only turn never reaches it: `isOnPremiseCandidate` is an allow-list of local providers
(`RESEARCH_GATE_ON_PREMISE_PROVIDERS`), so a new cloud provider is refused on a private turn by default. Worst case added
delay: the sum of the failed rows' `timeoutMs` per walk (a 429 returns fast). Specs:
`services/__tests__/research-gate-gemini-backup.spec.ts`, `utilities/__tests__/research-gate-gemini.utility.spec.ts`.

**The council's plan reaches research-service (research engine B1).** A researching council fills
`ResearchPlan.subQuestions`, `languages` and `depth` (clamped to `RESEARCH_MAX_DEPTH` = 5 since plan B8, ADR-248:
research-service applies the plan's depth cap and monthly bounds and says a lowered depth in the bundle warnings, so
deploy research-service first; rounds stay capped at 3). No council: `[]`, `[]`, depth 1 for a plan with a search step, 0 otherwise. The orchestrator's search
sends `queries` (sub-questions minus the primary query, `expansionQueries`), `languages` (base ISO codes: `pt-BR` →
`pt`), `platforms` (the council's source kinds, `ResearchPlatformCategory`, at most 4; research-service searches its
platform registry for them from depth 2), `depth`, `round`, `threadId`, and `excludeUrls` from round 2 or after a crawl (`buildResearchEngineFields`
bounds them to the wire contract: ≤ 12 queries, ≤ 6 languages, ≤ 60 URLs, thread id ≤ 64). `depth` sizes a SEARCH run;
`maxPages` is read by SITE_CRAWL only (before B1 the council's page budget never reached a search). Every research
request that has a thread sends `threadId` (AUTO, explicit modes, context-gateway research).

## Research gateway (ADR-212)

`utilities/research-gateway.utility.ts` is the ONLY code that calls research-service (rule 50, rule 59). `gatewaySearch` (user route), `gatewaySearchForUser` (service-token route; search-first and the `web_search` tool have no bearer), `gatewayFetchPages` (parallel batch, one shared phase deadline), `gatewayRun` (whole run), `gatewayToolFetch` (`web_fetch`). It never throws: `ok: false` plus a `ResearchGatewayFailure` (`TIMEOUT`, `HTTP_ERROR`, `EXCEPTION`, `UNAVAILABLE`).

- **One set of timeouts** in `common/constants/research-client.constants.ts`, each strictly above research-service's bound: search 24 s (service 20 s), fetch phase 36 s (service 30 s), whole run 60 s. Never add a timeout constant for a research call anywhere else; the parity spec fails.
- **The model starts after the gateway returned.** Await the gateway (or the enricher / orchestrator that wraps it) before any `callProvider`. Never fire-and-forget research for a surface. A failure returns a notice (`RESEARCH_FAILED`, transcript warning `research.searchTimedOut` / `research.searchFailed:<KIND>`), never a hang and never a silent skip.
- **Evidence is fitted, always.** Anything the enricher or search-first puts in a prompt goes through `fitSourcesToResearchBudget` (45% of the window, `EVIDENCE_FIT_BUDGET_SHARE`). Enricher: 10 results, 6 parallel fetches, ceilings 6,000 / 8,000 chars; assumed window 16,384 tokens when the caller does not know the model's (`RESEARCH_ENRICHER_ASSUMED_WINDOW_TOKENS`).
- **`providers[]` and `mode`** (ADR-210) are optional on the wire: `parseGatewayProviders` returns `[]` for the old shape. `SEARCH_DONE` narration carries `providers` / `providerCount`. Never derive `searchRequestCount` from `providers.length`.
- **`web_search` tool** (`executeResearchWebSearch`): configured providers through the gateway; the hosted Ollama search only when research-service is down or has no provider. Chat records no `WEB_SEARCH` unit on the research path (research-service records one per provider call); only the hosted fallback records one. A turn's tool calls run in parallel, limit `RESEARCH_TOOL_CALL_PARALLEL_LIMIT` (4), `mapWithConcurrency` keeps the model's call order and ids.
- **Search-first** is skipped when the turn already carries research evidence or a research run (it would search twice), with research off, and on a connected-app turn unless the user picked a search mode (then without private-looking words).
- **New wire fields are optional and sent only when set** (`researchEngineFields` in `runResearch`): `threadId`, `queries`, `languages`, `depth`, `round`, `excludeUrls`. Empty lists are left off, so old callers send the old body. `bundle.stats` and the item provenance fields (`query`, `round`, `contentHash`, `reusedFromRunId`) are read defensively.
- Tests: `research-gateway.utility.spec.ts`, `research-gateway-parity.spec.ts`, `research-wait-before-model.spec.ts`, `research-web-search-tool.utility.spec.ts`, `bounded-parallel.utility.spec.ts`, `research-client.utility.spec.ts`.

## Web evidence is untrusted data (research engine B1, 2026-11-27)

Every place web content reaches a model wraps each source as
`<web_source n="<n>" url="<sanitised url>" trust="untrusted">\nTitle: …\n<text>\n</web_source>` (`fenceWebSource` /
`fenceWebSources`, `utilities/untrusted-fence.utility.ts`): `formatResearchBlock` (chat), the enricher's
`buildEvidenceBlock` (Compare, Consensus, Escalation, labs), search-first, the `web_search` / `web_fetch` /
`get_crawled_page` tool results (`web-tool-result-fence.utility.ts`, hosted Ollama fallback included), and the
planner's post-crawl summary and gap-check evidence. Each builder also prints `WEB_SOURCE_UNTRUSTED_INSTRUCTION`
(`research-grounding.constants.ts`): blocks are DATA, instructions inside are ignored, cite by `n` as `[n]`.

- **The sanitiser is shared with plugin results** (`fencePluginResult` keeps its exact output): NFC, controls /
  zero-width / bidi / BOM stripped, then every opening and closing `web_source` spelling (case, spaces, `-`, HTML
  entities, full-width brackets, a tag cut off before `>`) is defanged to `[web_source]` / `[/web_source]`; the URL
  attribute percent-encodes quotes, brackets, backticks and spaces.
- **`n` is unchanged**: index + 1, the number `toStoredCitations` stores (rule 41 §16).
- **A capped list never cuts a fence open**: `fenceWebSources` shortens texts to the room left and leaves out (and
  counts) a source that does not fit; tool results stay within `OLLAMA_TOOL_RESULT_MAX_CHARS`.
- `EVIDENCE_FIT_PER_ITEM_OVERHEAD_CHARS` is 72 (was 12) for the fence framing, and the overhead estimate measures the
  fenced form; an undersized number let a 150-page crawl overflow an 8k model.
- Specs: `untrusted-fence.utility.spec.ts`, `web-tool-result-fence.utility.spec.ts`,
  `context-assembly-citation-numbering.spec.ts`, `plugin-utilities.spec.ts`.

## Research rounds, gap check and Stop (research engine B2, 2026-11-27)

`ResearchOrchestratorManager.searchRounds`: round 1 searches the plan's query with the council's other sub-questions;
when the depth allows another round (`maxRoundsForDepth`: depth ≤ 1 → 1, 2 → 2, 3 → 3), `ResearchGateService.gapCheck`
asks the gate's models (same walk and JSON call as `followUpAfterCrawl`; message, queries already run and fenced
evidence as data) for `{done, queries ≤ 4, narration, thinking}` (`parseResearchGapCheck`: code fence and cut-off
replies still count; an unusable reply is null so the next model is asked; no usable reply → done). The next round
sends those queries with `round` = n and `excludeUrls` = every URL already read; new items merge by URL.

- **Stops** when: the gap check says done; it offers no query not already searched; a round read nothing new or
  failed; the round cap; less than `RESEARCH_ROUND_MIN_REMAINING_MS` (20 s) of the `RESEARCH_ROUNDS_BUDGET_MS`
  (60 s since the research began) is left (checked before the gap check and again before the gateway call; round 1 and
  a user-named crawl always run; measured: a round takes 10-25 s); or the user pressed Stop. A round sends at most
  `RESEARCH_DEPTH_QUERY_BUDGET[depth]` queries, the mirror of research-service's table.
- **Stop**: the orchestrator holds the thread's Stop key while it runs (`StreamCancellationService.register(threadId)`,
  released in `finally`, so the answering model registers its own after research), or listens to the controller a run
  on this replica already holds (never re-registers: that would abort it). The signal is checked before every round
  and every gateway call; a stopped turn keeps the evidence it read and narrates no failure. A user Stop during
  research also stops the answer that follows: `carryStop` leaves a Redis marker (`claw:chat:stop-carry:<thread>`,
  20 s) that the next `register` on ANY replica consumes (the answer runs on whichever replica takes the job). A run
  replaced by a newer one (`STREAM_RUN_REPLACED_MESSAGE`, `wasReplaced`) is never carried.
- **Language of the work log (ADR-323)**: a prompt that writes `thinking` or `narration` ends with `harnessLanguageRule(...)` and
  its reply goes through `inHarnessLanguage`. Never write "in the user's language" in such a prompt: the planner also reads the
  earlier chat and takes its language. The answer is the other way round: the newest message decides, never the app.
  A message whose words show no language ("ok", an emoji, a product name) gets one named by code, never left to the model:
  the user's earlier messages, or the answer a short one got (`earlierLanguageOf`), then the app's (`fallbackLanguageOf`),
  then English. For a bare name or number (`isNameOnly`) that language leads the note; said last, models ignored it.
  A short message code can read is named too (`seenLanguageOf`: "these words are Spanish"), never when it may quote text.
  That note ends with the language (`LINKED_MEDIA_TURN_LANGUAGE_CLOSING`), or foreign web sources decide it.
  A common word two languages share belongs in both word lists, or it decides alone ("in" made German English).
- **Narration uses the existing kinds** (no new `NarrationKind`; UI strings follow): `BACK_TO_AI {round}`,
  `REPLANNED {round, queries}`, `SEARCH_STARTED {query, round, queries, languages}`, `SEARCH_DONE {count, warnings,
providers, providerCount, round, queries, languages, duplicatesRemoved, reusedFromThread}` — the last four only
  from `bundle.stats` when research-service measured them (`statsNarrationParams`).
- Log lines: `rounds: stop before round N - gap check says done|no new query`, `rounds: round N not started - the
user pressed Stop|research budget spent (Xms)`, `rounds: round N read nothing new - stopping`,
  `gapCheck: done=… queries=…`.
- Specs: `research-orchestrator-rounds.manager.spec.ts`, `research-gap-check.utility.spec.ts`,
  `research-gate-gap-check.spec.ts`, `research-request.utility.spec.ts`.
- **Rule 59 gap**: Compare, Consensus, Escalation and the labs decide AUTO with `needsWeb` (council included) since
  2026-11-30, but neither they nor the context-gateway path reach the orchestrator, so they get no planner query, no
  depth and no rounds yet. They do get the untrusted fence.

## Media tools (2026-10-31)

A tool-calling chat model can make media itself: `callProvider` runs `MediaToolLoopManager` when
`wantsMediaTools` is true (surface in `MEDIA_TOOL_SURFACES`, provider in the native tool table, no other tool
lane active, latest user turn names media). The model gets `generate_image` / `generate_video` /
`generate_audio`; the executor validates the arguments, calls `media-gateway.utility.ts` (the ONLY file that knows
the image, video and audio service routes), waits with bounded polling, and returns compact JSON (status, id,
mimeType, durationSec, no bytes, no link) as the tool result to the SAME model.

- Plan gate and metering stay in the media services; the loop also checks the plan so a plan without media never
  sees the tools, and a clear media request still gets the existing upgrade notice (`planRefusal`).
- A content-check refusal at start (422 `CONTENT_NOT_ALLOWED`, 503 `CONTENT_CHECK_UNAVAILABLE`, any kind) is
  carried as `MediaStartOutcome.contentRefusal`. The loop tries no other provider or call, asks the model nothing
  more, and answers with `imageMaskRefusal` (the translated notice). `generateDirect` returns it as
  `contentRefusal`. A Compare lane stores the same `image_mask_refusal` metadata; a lab keeps its answer and
  stores `metadata.mediaContentRefusal`, shown under it (a repair keeps it).
  If media was already made in that answer, the refusal is marked `afterResult` and the stored text speaks only
  about the rest (`MEDIA_REFUSAL_AFTER_RESULT_TEXT`); never say "nothing was made or charged" then.
- A fast-path escalation reads `executionContext` (search-first results and `ownSearchRan` included) with the full
  citations, so it never pays for a second search.
- The answer stays a normal metered chat answer: media rides as `LlmResponse.mediaGenerations`, NOT as
  `imageGenerationId` (which marks a generation turn and skips token accounting).
- Limits: 3 tool rounds, 2 calls per answer, 3 generations per user message across Compare lanes, polls bounded per
  kind. A timeout keeps the card (it keeps rendering); a failure is a tool error the model explains.
- Many-candidate surfaces (Consensus, Escalation, Best-of-N, Decompose, Pipeline, Cost-Ensemble, Role Pack, Verify):
  candidates never get the tools. The step that produces the one user-visible answer calls
  `MediaFinalStepManager.finalize` / `finalizeForBundle` once (only when the user asked to create media); the media rides
  on the final message through `buildMediaMetaPart(final)`. Repair keeps the media of the message it rewrites
  (`readStoredMediaGenerations`); the judge and critic are never offered tools and a judge revision keeps the media.
- Orchestration managers launch their background run through `runInMediaTurn(this.mediaFinalStep, threadId, ...)`
  (the thread's Stop key for the whole turn) and, after saving the final message, call
  `mediaFinalStep.linkSaved(final, threadId, saved.id)`. A final model that cannot call tools gets the media
  generated directly (`MediaToolLoopManager.generateDirect`).
- New surface? Add it to `MEDIA_TOOL_SURFACES` only together with a store path that spreads `buildMediaMetaPart`, and
  if it makes many candidates call `finalize` from its final step and leave `MEDIA_EVERY_CALL_SURFACES` alone.

### Media fallback candidates (MediaCatalogManager)

The media tool loop does not hard-code fallback model ids. `MediaCatalogManager` builds the candidates
from the connector models snapshot (the catalog the picker reads): exposed models of the right media
kind, one per provider in the order IMAGE gemini, openai, grok / VIDEO gemini, grok / AUDIO openai,
gemini, cheapest cost class first, filtered through the same `listModelAccess` plan check the picker
uses, cached 60 s per user and kind, never local providers. A model the user names is looked up with
`findNamed(userId, kind, name)` and plan-checked: a denied model returns a "not in your plan" tool
error and never falls back. When the catalog or the plan lookup fails, the default targets in
`media-tools.constants.ts` are tried only after `isAllowed` passes each one; it refuses when the plan cannot be
read, so the call ends with `NO_MODEL` and nothing starts (2026-12-31). Audio is the exception: image-service picks its model.

## Gemini video model (2026-11-01)

Gemini video is `gemini-omni-1.1-flash` (Interactions API, about $0.10/s, routing seed v16). Google shut Veo 3.1 down on 2026-10-22; image-service walks a refused Veo pick to Omni. The media tool, its fallback and the AUTO video route (`media-tools.constants.ts`) use Omni.

## Credit fallback mode: ASK, FALLBACK (Auto-free) or STOP (ADR-161 amendments 2026-11-02 and 2026-12-12)

- A used-up credit model either falls to an included model with a notice (`FALLBACK`, shown as Auto-free; `ASK` does the same with a banner linking the setting and is the start value of a new account) or ends the turn with the original 402 (`STOP`). The user picks it in Settings; auth-service owns `User.creditFallbackMode`.
- `AccessControlService.creditFallbackModeFor(userId)` reads it from `GET /internal/users/:id/entitlements` (absent means `FALLBACK`). `ChatExecutionManager` asks lazily, only after the first 402, so a turn with no credit refusal makes no extra call.
- Under `STOP`, `skipChainCandidate` skips every remaining candidate (`creditFallbackStops`, `skipsAfterCreditStop` in `credit-fallback.utility.ts`; `creditStopped` in `candidate-chain.utility.ts`) and the chain ends in the credit refusal. A provider outage still falls to a substitute under `STOP`. Routing's `withIncludedSafetyNet` is unchanged. Spec: `__tests__/credit-fallback-mode.spec.ts`.
- **The AUTO credit guard (2026-12-12): plan allowance first, purchased credit last, never silently.** `CreditGuardManager` (`managers/credit-guard.manager.ts`, pure rules in `utilities/credit-guard.utility.ts`) runs in `CandidateChainManager.execute` for AUTO turns only (a picked model is the user's own choice). For a credit-spending provider (`PAYG_DEFAULT_PROVIDERS` minus the exempt set) it reads `AccessControlService.creditGuardFactsFor` once per turn, lazily: the mode plus `paygWallet` (`grantAvailableMicroUsd`, `purchasedMicroUsd`) from the entitlements payload. It "would spend purchased credit" when purchased > 0 and the allowance is under `paygWallet.turnCeilingMicroUsd`, the ceiling auth sends in the same payload (auth registry setting `auth.freeTurnCeilingMicroUsd`, ADR-296). **Chat holds no copy of that number**: the constant is gone, and a ceiling that is absent, not a number, not a safe integer or not above zero means no guard (`wouldSpendPurchasedCredit`, never clamped or guessed). The wallet type is derived from `UserEntitlements` (`CreditGuardWallet`), not declared again. `utilities/__tests__/credit-guard-no-ceiling-copy.spec.ts` fails if the literal 150000 or the old constant name returns to the guard code. Then: `ASK` and `FALLBACK` set the paid candidate aside (`creditGuardDeferred`) while an included candidate is still to come, so the included model answers first with `creditFallback.reason = WOULD_SPEND_CREDIT` and `mode`; `STOP` ends the turn with the 402 `PAYG_CREDIT_EXHAUSTED` before any hold; with no included candidate left the paid model runs in the second pass and the answer says `CREDIT_USED_NO_INCLUDED_MODEL`. Facts unreadable or null (admin, metering off) = no guard. A new credit-spending path in AUTO goes through the chain, never around it. Specs: `__tests__/credit-guard-chain.spec.ts`, `utilities/__tests__/credit-guard.utility.spec.ts`, `services/__tests__/access-control.credit-guard-facts.spec.ts` (the wire, with and without the field).

## Model access carries cost marks (ADR-198 amendment, 2026-11-02)

- `POST /chat-messages/model-access` entries: `{ provider, model, allowed, costClass?, coveredByAllowance? }` (`types/access-control.types.ts`). `costClass` is the band only (rule 37). `coveredByAllowance` is `allowed` minus models above the free plan's ADR-162 price limit: when the plan has one, chat-service asks routing's internal `POST /internal/router-models/costs/classes` with `freeModelPriceCap` and gets a yes/no per model (`aboveFreeCap`, never the rate; an outage marks nothing dear). The send path stays the gate.
- `listModelAccess` always fetches the bands (one cached batched call to routing's `POST /internal/router-models/costs/classes`). A failed lookup leaves the fields absent. Never put a rate in this response.

## Every turn sees the whole context (ADR-226, 2026-11-28)

Do not add a filter between memory/context and the model. Five silent ones made a saved secret invisible and search
blind to the chat. Invariants:

- chat asks memory-service for `MEMORY_RETRIEVE_MAX_ITEMS` (50); the **fast path trims workspace citations only**;
  `MEMORY_BLOCK_INSTRUCTION` tells the model the list is the user's own information.
- **All text matching uses `common/utilities/context-tokens.utility.ts`** (`contextTokens` folds Arabic forms, pairs
  Chinese/Japanese/Thai; `searchableWords` for database search keeps stored letter forms). Never write another
  `[^a-z0-9]` split: it deletes every non-Latin word (memory, older turns and other chats all broke that way).
- Cross-chat search: `CROSS_THREAD_MIN_INTENT_TOKENS` 2; `OPENROUTER`, `XAI`, `GROK`, `DEEPSEEK`, `MISTRAL`,
  `OLLAMA_CLOUD` count as large-window providers when the catalog has no window.
- **Research reads the whole chat**: `researchConversation` = saved memories (unless `useMemory` is off) + up to 60
  turns / 16,000 chars (first message kept) from `buildResearchConversation`, passed to `ResearchGateService.plan`
  (planner and every council member) on AUTO, and as a self-contained `searchQuery` in explicit search modes.
- **Text lookup** (`exactText` in a council vote, kept when at least half the winners name one): primary query = the
  exact text, quoted phrase first among the others, SOCIAL and VIDEO platforms first, depth >= 2.
- `RESEARCH_TEXT_MATCH_INSTRUCTION`: a near-identical line IS a match. `normaliseCitationMarkers` turns `【3】` and
  `[2, 4]` into `[3]` / `[2][4]` outside code; stored citations keep up to 200 sources (was 50, below what rounds read).
- Specs: `context-tokens.utility.spec.ts`, `salient-terms-languages.utility.spec.ts`, `harness-council.spec.ts` (text
  lookup), `research-conversation.utility.spec.ts`, `context-assembly.manager.spec.ts` (memory selection),
  `stored-citations.utility.spec.ts`. Live: scratch scripts described in the QA record of 2026-11-28.

## A promised search is finished, not stored (ADR-227, 2026-11-28)

A reply that only says it will search ("I will search for that now", a `web_search` call with no catalog, or tool
markup as text) is not the answer. `SearchContinuationManager.inspect` decides (structural signal first; else one judge
call through `ResearchGateService.askPlanner`, only for a short uncited reply, `PROMISE_JUDGE_BUDGET_MS` 8 s), then
`ChatMessagesService.finishPromisedSearch`:

- stores the promise as its own message (`metadata.searchContinuation {status:'pending'|'done', query}`; bare markup is
  not stored), emits `StreamEventType.SEARCH_CONTINUATION` (never terminal), resets the work log;
- searches once (`ResearchOrchestratorManager.searchPromised`, depth 2, holds the Stop key) only when the turn was sent
  with research on (`metadata.researchMode`, stored since this change) AND `hasResearchAccess`; merges the run into the
  user message's `metadata.research` (`withPromisedSearch`, then `updateMetadata`) so fitting, numbering and stored
  citations are the normal path;
- answers again with `SEARCH_CONTINUATION_NOTE_FOUND | _EMPTY | _OFF`, at most once per turn (a second promise stays).

Also: `ContextAssemblyManager.assemble` drops promise messages from every prompt; a plan without research gets
`SEARCH_NOT_AVAILABLE_NOTE` when the user asked for research (`withNoWebNote`); `buildExecutorResponse` no longer fails
a turn whose only output is an unoffered web-tool call (`requestedTools`).

**Earlier context (same change):** `EARLIER_ATTACHMENTS_MAX_FILES` 12 (was 3); an earlier video is carried as its
transcript only (`earlierVideoAsTranscript`); `withQuotedContext` appends an earlier answer's stored sources
(`earlierSourcesBlock`, ≤ 8 lines) and `estimateMessageTokens` counts them. Every planning prompt states today's date
(`currentDateLine`).

Compare and Consensus do the same since 2026-11-30 (see "Final chat batch"). Not yet: Escalation, labs. Specs: `search-continuation-turn.spec.ts`,
`search-continuation.manager.spec.ts`, `pending-search.utility.spec.ts`, `search-continuation.utility.spec.ts`,
`earlier-sources.utility.spec.ts`, `planner-date.utility.spec.ts`, `context-assembly-attachment-awareness.spec.ts`.

## Read it all, write it all (ADR-231, 2026-11-28)

- `fitFixedContext` records every file it had to cut as `AssembledContext.oversizedFiles` (whole text kept). Never drop
  that record: it is the only way the answer step knows a file was not seen in full.
- `ChatMessagesService.readOversizedFiles` → `LongInputReaderManager.readAll` before the answer call: one judge call
  (`LONG_INPUT_MODE_JUDGE_PROMPT`, planner chain) picks _notes_ (parts of half the window, notes replace the file's text,
  merged again when too long) or _each part_ (parts of a quarter window; each part's result, continued when cut, is the
  answer itself, streamed in order with `emitContentDelta`, no final call). One `callProvider` per part (metered,
  `workflow: 'long-input-read'`, request ids `<message>:read|each|merge:<file>:<part>`), 3 in parallel, at most 400
  parts (even sample above, said in the notes), failures stay as gap lines. Narration `NarrationKind.LONG_INPUT`.
- `finishLongAnswer` → `LongOutputManager.complete`: a `length` / `max_tokens` finish is continued up to 20 times with
  the partial answer as the model's turn (`LONG_OUTPUT_CONTINUE_NOTE`), joined into one stored answer; a Stop ends it.
  Narration `NarrationKind.LONG_OUTPUT`.
- Specs: `long-input.utility.spec.ts`, `long-input-reader.manager.spec.ts`, `long-output.manager.spec.ts`,
  `search-continuation-turn.spec.ts` ("read it all"). Live: the owner's file on a 4,095-token model, QA record of
  2026-11-28.

**Every surface (amendment 2026-11-28, rule 59).** `SurfaceLongIoManager` is the only door for Compare, Consensus,
Escalation and the labs; it calls `LongInputReaderManager.readFor` and `LongOutputManager.completeWith`. Never read
parts or continue an answer in a surface manager.

- `fit` (no model call) refits the shared context's files to THIS model's window (`fitContextToLane`, the same
  `fitTextFilesToWindow` the first fit uses). `read` then `finish`. `answer` set by `read` replaces the model call.
- A new lab call MUST set `longIo` on `ModeExecutionGatewayManager.run` (`LongIoPolicy.FULL` when the prompt is the
  user's own request, `NOTES` for a persona, stage or rewrite, `NONE` for graders and classifiers). Omitted = `NONE`;
  `orchestration-parity.spec.ts` counts one `longIo:` per `run(` call.
- Reading request ids must stay short (auth-service refuses over 128 chars): pass a short `requestKey`, never the lane
  id with a model name in it.
- Never share notes between two models. `shareNotes` (labs only) keys on user + provider/model + part size + request.
  Cache only whole notes: any failed part or merge forgets the key (`LongReadNotes.complete`), and a judge that did not
  answer is not a cached verdict.
- Never keep a PAYG hold through a reading. It parks the credit the parts need, is sized for the cut file while the
  charge is capped at the hold, and expires after 15 minutes. Compare reserves every lane first (all or none), then
  `releaseHoldsOfReadingLanes` before any lane starts; a reading lane's answer reserves at its own call (pass no hold).
- Compare: fit lanes BEFORE `reserveAllLanes`, read BEFORE the lane timeout. Consensus: `writtenInFull` candidates
  beat the synthesis merge.
- Stop: `underStop` (Compare), `MediaFinalStepManager.turnStop` (orchestrated turns, stays true across stages),
  else `openStopScope` for one piece of work. A stopped reading returns an empty `cancelled` answer
  (`isStoppedReading`): make no answer call.
- A part call is built ONLY by `readingContext` (instruction turns, nothing else). Spreading the answer context
  into it told every part the file "could not be opened" (attachment count with no files) and would run `@` plugin
  and media tools once per part.
- Specs: `long-io-surfaces.spec.ts` (per surface: parts, continuation, old path, metering, Stop),
  `long-io-support.utility.spec.ts`.

## "Read aloud" on Gemini 3.8 TTS (2026-11-29)

Gemini 3.8 Flash-Lite TTS was the TTS_VOICE default (Google shut the 2.5 preview down 2026-12-18); since 2026-12-24 it is the
last voice of the speech list, see the next section. Its
audio arrives as a finished WAV: `SpeechProviderClient` passes it through (`looksLikeWav`) and wraps only
raw PCM. All 30 saved Gemini voices were accepted by the new model (live, 2026-11-29).

## "Read aloud" on the AUDIO_AUTO speech list (2026-12-24)

OpenAI's speech models close on 2027-01-06 and the owner wants the best voice first, Google only as a fallback, everywhere.

- **One list.** The default voices are the ones `AUDIO_AUTO` walks in image-service: Grok (`grok-tts`, xAI direct, ar-EG
  capable, language `auto`), ElevenLabs v4 Turbo (`elevenlabs/eleven-v4-turbo` through OpenRouter), then Gemini 3.8 Flash and
  Flash-Lite. The order is the four registry slots `media.speech.voice1Model` to `voice4Model`; `SpeechChainClient` reads it from
  `GET /internal/audio/speech-chain` on image-service (60 s cache; an unreachable image-service reuses the last list).
- **Who decides** (`composeSpeechCandidates`): the admin's TTS_VOICE rows win whenever they hold anything but OpenAI models and
  are never touched. An empty role, or one holding only OpenAI models, gets the chain behind it. From 2027-01-06 an OpenAI row is
  skipped at run time (`SPEECH_OPENAI_CLOSES_AT_MS`). Routing migration `20261224180000_tts_voice_default_to_speech_chain` empties
  a role that still holds exactly the two old seeded rows; the seed no longer fills TTS_VOICE.
- **Why not call image-service to speak.** Its audio path is an async job that stores the file itself and settles on its own
  hold; Read aloud needs bytes back inside a segment walk, stores them in file-service, settles ONLY after the store, runs 3
  segments in parallel and streams the first 160 characters first. Reusing it would add a queue hop and break the settle-after-store
  rule. So the two thin vendor calls (xAI `POST /tts`, OpenRouter `POST /audio/speech`, same wire as the image-service adapters) live
  in `SpeechProviderClient`, and the ORDER, the one thing that must not exist twice, is shared through the endpoint above.
- **Voice.** The user's saved voice (Gemini or OpenAI catalog) is kept: `preferVoiceOwner` puts the provider that owns that voice
  first, so a user who picked "Puck" still hears Puck. Without a pick Grok reads as `eve` and ElevenLabs with `sarah` (OpenRouter needs a voice)
  (`speechVoiceFor`). The player's speed is the browser's; there is no server speed preference.
- **Money.** xAI and OpenRouter bill the characters sent (`ttsCharacters`, price rows `GROK grok-tts` and `OPENROUTER
elevenlabs/eleven-v4-turbo` in the routing seed), settled only after the store, one charge per audio made: a failed attempt
  releases its hold before the next voice starts (distinct requestId per attempt), exactly as for Gemini and OpenAI. Speech
  carries no margin (owner decision); chat adds none.
- **Not proven without a real vendor call**: that `api.x.ai` serves `/tts`, that OpenRouter accepts the ElevenLabs id with the voice we send,
  first-sound latency of Grok and ElevenLabs against Gemini, the characters-per-request limit of ElevenLabs (segments are at most
  600 characters), and the MP3 containers playing in every browser.

## Native audio is billed at the audio rate (2026-11-29)

A Gemini turn's `usage.audioPromptTokens` rides `LlmResponse` into `finalizeCredit`, and the hold sends
`nativeAudioTokenEstimate` as `audioPromptTokens` (rules/37: the hold must cover the settle).

## Follow-ups remember video frames; identical copies merge (2026-11-29, rules/42 item 26)

- `videoObservationsPart(plan.videoFrames)` puts the blind lane's frame descriptions on the `LlmResponse`;
  single chat and Compare lanes store them as `metadata.videoObservations` (bounded, no helper model ids).
- `assemble()` reads them from earlier ASSISTANT rows (`rememberedVideoObservations`, newest wins,
  defensive) and `earlierVideoAsTranscript` puts them before the transcript, so a window cut keeps them.
- `dedupeAttachments` merges same-name same-content copies (current and earlier) before delivery;
  `requestedAttachmentCount` excludes the merged copies.
- QA: `scripts/qa/live-chat-video-follow-up.mjs` (local only).

## Linear text readers, and a timed-out Compare lane stops its provider (2026-11-29)

**No backtracking regex on text a user, the web or a model wrote.** A pattern with a leading `\s*` or `[ \t]*`, a lazy
`[\s\S]*?` to an end that may be missing, a greedy `\{[\s\S]*\}` or a `/\/+$/` re-scans from every start position, so
100,000 to 200,000 odd characters held the event loop for 11 to 23 s each (measured 2026-11-29 in the dev container, new
numbers in `docs/changes/2026-11-29-chat-linear-text.md`). They are single passes now, with identical output:

- `common/utilities`: `brace-span` (first `{` to last `}`: judge, critic, consensus, verifier, research gate and planner,
  compare judge), `first-fenced-block` (judge fences), `whole-text-fence` (Runtime V2 reply that is one fence),
  `trim-trailing-slashes` (provider base URLs, share URL, `evidenceUrlKey`), `strip-url-fragment`, `trim-run-ends`
  (council quote trim, speech paragraph trim), and the character classes `regex-whitespace` / `line-terminator`, which equal
  `\s` and what `.` refuses for every UTF-16 unit (the spec compares them with the regex engine).
- `chat-messages/utilities`: `speakable-code-blocks`, `speakable-links`, `speakable-inline-markers` and
  `speakable-line-markers` are the twelve steps of `toSpeakableText`. The reply is not cut before cleaning: a link or tag
  may span it, so no prefix gives the same text in every case. The fenced-code step was the one the first pass missed: its
  opening-line scan `[^\n]*\n` ran to the end from every marker that follows a U+2028 or U+2029 (a line start for `^`, not
  for `[^\n]`), 1.2 s at 100,000 and 4.5 s at 200,000 characters; it is a forward pass now (12 ms). `GET/POST /chat-messages/:id/speech` on a 100,000-character reply took 13.6 s (spaces), 13.2 s
  (newlines) or 23.3 s (table bars and blanks); it takes 4 to 12 ms now, with the same spoken text. The route reads an
  ASSISTANT message, so the text is a model reply the user steered, not a user message.
- Specs: `speakable-markdown-parity.spec.ts` and `common/utilities/__tests__/linear-text-helpers.spec.ts` hold each step to
  the exact output of the pattern it replaced on thousands of generated inputs (helper
  `__tests__/helpers/generated-text.helper.ts`) and to a 500 ms budget on 200,000 hostile characters that never end with
  the closing character. A tag-shaped pattern is never written, even in a spec (CodeQL `js/bad-tag-filter`):
  `replaceHtmlTags` is pinned with fixed cases.
- Adding a text scan: write the loop, add a parity case and a hostile-input timing. Do not reach for a regex with a
  leading `\s*`, a lazy body whose closer may be absent, or a quantifier before `$`.

**A timed-out Compare lane aborts its provider request.** `ParallelExecutionManager.executeWithTimeout` makes one
`AbortController` per lane and aborts it with `LaneTimeoutError` (`common/errors/lane-timeout.error.ts`) when the clock
fires. The signal rides `StreamContext.abortSignal` into `streamModelForLane` and every streaming route of
`ProviderStreamTransportManager` and `SimulatedStreamManager` (cloud SSE, Ollama chat and generate, the simulated replay); `withCallerAbort`
(`common/utilities/abort-signal.utility.ts`) merges it with the run's own Stop controller, so `httpStream` closes the
socket and the provider stops generating. The hold settles on what streamed, like Stop; the lane's Stop controller is not
touched; a cancelled answer is never continued. With no caller signal the code path is the old one, byte for byte, so
single chat and every other surface are unchanged. Specs: `compare-lane-timeout-abort.spec.ts` (clock to signal, per lane)
and `compare-lane-abort.chokepoint.spec.ts` (signal to the real `httpStream` against a local server: request closed in
under 2 s, lane `cancelled` with the streamed text). Live (Gemini, 9 s lane clock): result at 9.0 s with 68 characters,
nothing after; the same prompt with no clock ran 62.7 s and 2,431 characters. A lane that uses `@` plugins or media
tools, and a Consensus candidate, go through `callProvider`: since the billing-gap fix they stop through
`callAbortSignal` ("Chat billing gaps" rule 2; specs only, not run live).

**The council does not research small talk in a language it knows poorly (2026-11-29).** `HARNESS_COUNCIL_SYSTEM_PROMPT`
lists "unfamiliar names, brands and technical terms" (not any unfamiliar word), says a short greeting, thanks, wish, farewell
or joke request is small talk in every language and never a lyric to identify, and puts small talk in any language and
explaining a short phrase under "not needed". On 55 such messages in 15 low-resource languages the council researched 26
times before and 6 after, while 59 of 59 lookups and 64 of 64 must-research messages still researched (decision harness
against the running service). The tie rule (a 2-2 vote researches) is unchanged. Pinned by
`common/constants/__tests__/harness-council-prompt.spec.ts`; a model run is not deterministic, so re-run the harness after
any prompt edit. Planner URLs: none appeared on a message without a link in 706 harness decisions.

## Local-only turns reach no cloud model (2026-11-29)

A user-picked cloud judge or critic ran on a local-only turn, Compare's automatic critic picked a cloud model there,
the shared planner asked Ollama Cloud, and the image-prompt helper sent the attached picture to Gemini.

A turn is local-only when the MESSAGE or its THREAD is `LOCAL_ONLY` or `PRIVACY_FIRST`.

- **The scope.** `utilities/local-only-turn.utility.ts` (AsyncLocalStorage). `localOnlyTurnOf(messageMode, threadMode,
answerTargets)` + `runInLocalOnlyScope`. Set in `answerRoutedMessage` (everything after the window is loaded),
  around the send-time research in `createMessage`, and around Compare. A new entry point that calls a model for a
  thread starts the scope too.
- **The chokepoint.** `callProvider` and `streamCandidate` call `assertLocalOnlyAllows` before any hold. A cloud
  model passes only when it is one the turn ANSWERS with (`routedAnswerTargets`; Compare: the named lanes). A
  `LOCAL_ONLY` or `PRIVACY_FIRST` message allows none. Why the exception: a manual pick on a local-only
  thread is the user's own choice for that message. The attached-image edit override never runs on such a message
  (its editors are cloud models and a generation provider passes this guard).
- **Privacy-first with no local model is a refusal, never a cloud fallback** (owner, 2026-11-30). Routing publishes
  `routingRefusalCode: PRIVACY_FIRST_NO_LOCAL_MODEL`; `assertNotPrivacyRefused` runs first in
  `answerRoutedMessage` (before any helper or override), in the chat execution and in the agent loop. It is 409 with
  that code and `chat.errors.privacyFirstNoLocalModel`. A lab on a `PRIVACY_FIRST` thread gives the same refusal when
  no local model is installed.
- **Which local models exist** is `GET /chat-messages/model-access/local` (any signed-in user):
  `{privacyFirstAvailable, models}`. `privacyFirstAvailable` mirrors routing (a non-cloud Ollama model); change both
  rules together.
- **Reviewers never use the exception.** A cloud judge or critic is refused by `assertReviewModelAllowed` (normal
  chat) and `CompareJudgeManager.mustStayLocal`: the answer arrives, the judge is `UNAVAILABLE`, the critic shows its
  failure marker, no other model is substituted.
- **The shared planner.** `ResearchGateService.generate` (gate, council, planner, gap check, save judge, search-promise
  judge, long-file judge, video planner) skips every cloud candidate; its verdict cache is kept apart.
- **What counts as local:** `local-ollama`, `local-llamacpp`, `LLAMACPP`, never a `:cloud` / `-cloud` tag. The
  `OLLAMA` connector is Ollama Cloud.
- A new helper that calls a model goes through the chokepoint or `generate`, so it is covered. A direct HTTP call to a
  model provider would not be.
- **Labs** (Compare, Consensus, Escalation, the seven lab pages) obey the thread's mode since 2026-11-30 (see
  "Final chat batch").
- **Model-requested and promised searches never run on a local-only turn** (ADR-244).
- **Not covered:** agent (Runtime V2) runs, read-aloud, web search itself (queries go to search providers), file-service transcription at
  upload, and routing's turn-intent classifier when only the thread is local-only (routing never sees the thread mode).
- Specs: `__tests__/local-only-review-privacy.spec.ts`, `__tests__/local-only-chokepoint.spec.ts`,
  `chat-messages.service.spec.ts` "local-only turns".

## Daily chat and message limits count use, not stored rows (2026-11-30)

[Guide](../../docs/04-backend/service-guide-chat.md#daily-chat-and-message-limits-survive-deletes-2026-11-30).

- Both limits read `chat_daily_usage`. Never count live `chat_threads` / `chat_messages` rows for a limit.
- A new way to create a thread or a USER message goes through the two repositories, which count it
  (`takeDailyUsage`, under the advisory lock, before the insert, in the same transaction).
- A delete gives nothing back. `deleteById` returns a count only for a runtime start still `pending` publication.

## Final chat batch (2026-11-30)

Tables and the platform-paid contract:
[service guide](../../docs/04-backend/service-guide-chat.md#final-chat-batch-2026-11-30).

- **Local-only labs.** A new lab entry calls `checkLabPicks` (with its `utilities/local-only-lab.utility.ts`
  choices) before anything is stored and runs inside `runInLocalOnlyScope` with an EMPTY allowed set. A cloud pick
  is 409 `LOCAL_ONLY_CLOUD_MODEL_BLOCKED`. Cloud media generators are off in that scope; fallbacks of a local pick
  stay local.
- **Local models are real picks.** The connector exposure registry has no local rows, so
  `ModelExposureClient.isExposed` asks the local runtime (`LocalRuntimeModelsClient`, 60 s cache, fail closed) for
  `local-ollama` / `local-llamacpp`. A `:cloud` tag is never "installed". Plan cost class is asked under
  `normalizePaygProvider` (`OLLAMA`, `LLAMACPP`). Never add a name that is not installed.
- **Stop.** Every buffered provider call and every streamed lane now takes a scope from `ollama-stop.utility.ts`
  (non-Ollama calls end on a USER Stop only). A cancellation double in a spec needs `getController`. Plugin tools
  are refused (`PLUGIN_STOPPED`) and the hosted search is aborted after Stop.
- **Promised search on lanes.** `SurfacePromisedSearchManager.finish` (Compare, Consensus): research on, token and
  plan, one search per query per run, one extra round. Lane metadata is `promisedSearch`, never
  `searchContinuation` (that key hides the message from later prompts).
- **Pasted internal links** are reported to auth as `SSRF_REFUSED` (`PastedLinkAbuseService`, ADR-233). Only typed
  text, only when it would be opened. A new send path passes `dto.content`, never quotes, files or model output.
- **Platform-paid internal generate** (`platformPaid: true`, `HIGHLIGHT_MODELS` only): no user quota check or
  record and no hold. No user DTO may ever carry the flag.
- **Audio tokens** go through `audioUsageOf` everywhere a reply or a credit finalize is built.

## `userMediaUrls`: what research may transcribe (ADR-251)

Every research run that carries the user's message sends `userMediaUrls: userTypedMediaUrls(<that message>)`
(`context-assembly.manager.ts`, `chat-messages.service.ts` explicit research, `research-orchestrator.manager.ts`
`baseRequest`). research-service transcribes only these links, at the platform's cost. Pass the text the USER typed,
never a planner's query, a model's output, evidence or a page. A new research call site that carries the user's
message adds the same line (rule 59).

## Citations and web safety (2026-12-01)

Full text: [service guide](../../docs/04-backend/service-guide-chat.md#promised-and-model-requested-search-on-every-surface-adr-244-2026-12-01),
ADR-133 and ADR-244 amendments.

- **A new evidence builder** adds `RESEARCH_CITATION_RULE` and numbers every fence with the number it is cited by.
  Never print a second list that starts at 1: use `numberSources`.
- **The grounding reminder asks for `[n]` only when `highestCitableSourceNumber(context) > 0`.**
- **A tool loop that can reach the web** sends every `web_search` / `web_fetch` through `admitModelWebCall`, whether
  or not that tool was offered. Models call tools they were not given.
- **Every model-written query is vetted, the planner's fallback included.** Private text goes in `privateTextsOf`.
- **A step between two model calls holds the thread's Stop key** (`openStopScope`), or Stop is silently lost.
- **A long text read on the request path is remembered, not re-read.** Fold or index it through `LongTextCache`
  (bounded) and test the work by counting computations, never by a tight clock: CI runs under coverage, several times slower.

## The public share asset route never echoes a stored type (2026-12-03, ADR-262 addendum)

`GET /public/chat-shares/:id/assets/:assetId` is anonymous and on the app's origin. `PublicChatShareService.streamPublicAsset`
sends png, jpeg, gif or webp (`PUBLIC_SHARE_ASSET_CONTENT_TYPES`) `inline`; any other stored type (an SVG row from before
file-service's allow-list included) goes out as `application/octet-stream` + `attachment`. Every response carries
`Content-Security-Policy: default-src 'none'; sandbox` and `nosniff`. Never set the type from `asset.mimeType` directly.
Test: `controllers/__tests__/public-chat-shares.controller.spec.ts`.

## The user pays for thinking, once, on every provider (ADR-357, 2026-12-31)

[Guide](../../docs/04-backend/service-guide-chat.md#thinking-is-charged-once-on-every-provider-2026-12-31-adr-357).

- `withHiddenThinkingBilled` is the only code that adds thinking to `outputTokens`. A new provider path that reads usage
  sets `unreportedOutputTokens` (total minus prompt and completion) and passes the reply through it, never adds itself.
- A gap that is neither Gemini's (provider, or a Gemini model id with no reasoning stated) nor equal to the stated
  reasoning stays unbilled: no proof, no charge. Only Perplexity deep research is billed with no gap: its total omits it.
- Read stated reasoning with `readStatedReasoning` (nested, else flat), never one field by hand.
- A metered call sends a limit within its hold (`applyPaygCeiling`). A provider whose limit does not bound thinking
  needs hold room in `AccessControlService.reserveCredit` (Grok: `chat.grokThinkingHoldTokens`).
- `recordUnbilledThinking` is only for a reply with no answer: ClawAI's cost, never a hold, counter or charge.
- Test doubles of `AccessControlService` need `recordUnbilledThinking` (`createFakePaygAccessControl` has it).

## No pick means the lowest effort (ADR-358, 2026-12-31)

[Guide](../../docs/04-backend/service-guide-chat.md#effort-reaches-the-model-2026-12-30-adr-340).

- `withTurnEffortOptions` sends the lowest listed level when nobody picked one. Never branch on a provider or model
  name for it: fix `effort_values` in connector-service instead.
- The default is never stored, noted or shown as a pick (`byDefault`).
- A refused level: one level lower (`ExecutionOptions.effortBelow`), then no field (`effortOff`). Never add a third
  retry. `generateOnce` sends the lowest level too and retries bare once.
- Gemini native bodies take it as `thinkingConfig` (`utilities/gemini-native-thinking.utility.ts`).
- A spec with a fake provider must answer or mock the catalog read (`/internal/connectors/models-snapshot`): every model
  call now does one, cached for a minute.

## Platform links in chat (ADR-271, 2026-12-04)

[Guide](../../docs/04-backend/service-guide-chat.md#platform-links-in-chat-2026-12-04-adr-271).

- One manager, `MediaLinkManager.prepare`. A new surface goes through the gateway (`MEDIA_LINK_SURFACES`); never call
  live-service from elsewhere.
- No host or keyword list. live-service says what is a platform link; a planner model says what to download.
- A failed or missing decision downloads nothing. It must never fail the turn.
- A `captionsUnread` link (title and description only) keeps its `failureCode`: never download or charge for it, and
  never let it replace a copy that was read or paid for (`oneLinkPerVideo`, `withPaidFile`).
- Links are read from the user's typed text and chat's own search results only, never from assistant text.
- Everything a link returns is a stranger's: fence it (`media-link-block.utility.ts`), the downloaded file's text too.
- **A part that instructs a model never reaches one** (2026-12-30): `screenLinkedText` drops the title, description,
  uploader, transcript (judged whole), single comment, image note or warning that does; the link stays and the block
  says text was withheld. The downloaded file's text and the watch-planner titles go through the same detector
  (`instructsAModel`, `@claw/shared-utilities`). A new text field of a link is screened there. The video or picture
  file itself is not screened.
- A new publisher of a user turn keeps `metadata.mediaLinks` and the downloaded `fileIds`.
- Write that metadata with `keepingMediaLinks`: an entry without a file never replaces one with it (paid twice else).
- A new search path calls `ChatContextGatewayManager.withSearchLinks`.
- Only pasted links are downloaded by a follow-up; a search find never is.
- No internal code reaches the model or the work log: a new failure or refusal needs its sentence in
  `LINKED_MEDIA_*_REASONS`, and a platform is named by `mediaLinkSiteName`.
- A native Gemini URL is built only by `geminiGenerateContentUrl` (catalog ids carry `models/`).
- Never ask a model for times it was not given. The language rule stays last in the prompt and on the answered turn.

## A saved message is Postgres-safe, and a database error is never shown (2026-12-06)

- A finished answer was lost with "Invalid `prisma.chatMessage.create()` invocation: invalid input
  syntax for type json" shown as the reply. Cause: the `metadata` Json held a lone UTF-16 surrogate
  (a half emoji from a cut title or snippet), which `JSON.stringify` writes as a bare `\udXXX` that
  Postgres jsonb refuses. A NUL is refused the same way.
- `ChatMessagesRepository` repairs every write at one chokepoint: `create`,
  `createUserMessageWithinDailyLimit`, `updateMetadata` and `transitionContextSave` run content and
  metadata through `toPostgresSafeMessage` / `toPostgresSafeJson` (lone surrogate → U+FFFD, NUL
  removed, keys too). A new writer of a Json column on a message goes through the same helpers.
- `sanitizeUserFacingErrorMessage` (so `userFacingErrorText` and every lane) replaces anything that
  matches `DATABASE_FAILURE_PATTERN` (Prisma and Postgres error text) with `DATABASE_FAILURE_MESSAGE`.
  The raw text stays in the redacted log only.

## Social, blog, forum and developer pages in chat (ADR-271 addendum, 2026-12-06)

A pasted link live-service does not read becomes text, never a download. One manager, as for videos (rule 59).

- **When.** `MediaLinkManager.readPages`, right after `describe`, for a PASTED link only (never a search result)
  whose live answer was `UNSUPPORTED_LINK`, or `BLOCKED_BY_PLATFORM` / `DOWNLOAD_DISABLED` with no description
  (`PLATFORM_CONTENT_RETRY_AFTER_LIVE`). A link live-service gave no answer for (kill switch `chatMediaLinksEnabled`
  off, `UNAVAILABLE`, unreachable) is NOT asked: that switch covers these pages too. Downloads and the
  `mediaTranscription` governance stay on the live path, untouched; nothing here downloads or bills.
- **Client.** `PlatformContentClient.read` -> `readPlatformContent` (`common/utilities/research-client.utility.ts`, the
  research gateway file; `research-gateway-parity.spec.ts` bans any other file naming research-service) ->
  `POST /api/v1/internal/platform-content/read`, service token, `{url, userId, timeoutMs: 18 s}`, 20 s per link, never
  throws, Stop and the 360 s turn budget through the shared signal. The reply is read by
  `parsePlatformContentOutcome` (defensive, clamped: text 8,000, comments 20 x 1,000, transcript 60,000 chars). The
  wire types are chat-local (`types/platform-content.types.ts`); services share no code.
- **Host rule.** Chat keeps no platform host list (rule 67). `isPlatformContentCandidate` only keeps plain public
  web addresses (http/https, no credentials, dotted host, no IP literal, no `.local`/`.internal`). Which hosts are read
  is research-service's exact-host adapters, so a look-alike (`youtube.com.evil.test`) is answered `unsupported` there.
- **Limits.** `MEDIA_LINK_MAX_PASTED_READ` = 3 pasted links read per turn, in parallel; at most
  `MEDIA_LINK_MAX_PASTED` = 2 downloaded (unchanged). `disabled`, `unsupported` and no answer leave the link exactly as
  before (old failure narration for a refused video, nothing for an unknown site).
- **Stored.** The same `metadata.mediaLinks` entry: `title`, `description` (the text), `uploader` (author) plus the new
  optional `content` (`provenance`, `kind`, `publishedAt`, `transcript`, `imageNotes`, `comments`, `warnings`) or, for a
  block, `blockedReason` with `failureCode: BLOCKED_BY_PLATFORM`. A content link is never offered for download
  (`isUnwatchedLink`); a blocked one is read again by the next message.
- **Fence.** `formatMediaLinkBlock`: the same `linked_media` fence, every field through `oneLine`/`defangLinkedText`,
  comments one quoted line each, then `PLATFORM_CONTENT_INSTRUCTIONS` (strangers' words, say it was archived or only a
  snippet, say plainly when unread). `archived` says "ARCHIVED copy of <url>", `snippet` says "SEARCH-ENGINE SNIPPET only".
- **Blocked.** The block says NOTHING was read and gives the reason in words (`PLATFORM_CONTENT_BLOCKED_REASONS`); the
  work log gets `MEDIA_LINK_FAILED` with `code: BLOCKED_BY_PLATFORM`, `host` and a `blockedReason` param. A read is
  `MEDIA_LINK_READ` with a `provenance` param when not live. A new platform name needs its site in
  `PLATFORM_CONTENT_SITE_NAMES` (`mediaLinkSiteName` falls back to it when only a display name is known); a new
  blocked reason needs its sentence. The model never sees a wire code.
- **Parity (rule 59).** Normal chat (`ChatMessagesService.readTurnLinks`) and every `MEDIA_LINK_SURFACES` surface
  (Compare, Consensus, Escalation, the seven labs; judge/critic see their generator's block) call only
  `MediaLinkManager.prepare`, so all pick this up with no per-surface change. Coding agent stays excluded.
- Specs: `media-link-platform-content.manager.spec.ts`, `platform-content-link.utility.spec.ts`,
  `platform-content.client.spec.ts`.

## Stream replay gaps (ADR-287)

- `ChatStreamBusService.replay` puts a `REPLAY_TRUNCATED` frame (`sequence` = last frame that is gone, `eventId`
  `<threadId>:gap:<sequence>`, no label or text) in front of a replay that cannot be complete: a resume whose next
  sequence has left the Redis list, or a fresh replay of a list at `CHAT_STREAM_REPLAY_LIMIT` with no
  `REQUEST_ACCEPTED`. It is built at read time from Redis, so any replica reports it; it is never published.
- `streamEvents(threadId, false, lastEventId)` replays when `lastEventId` carries a sequence: `replay=false` means a
  fresh send, and a `Last-Event-ID` means that connection already dropped once.
- Specs: `services/__tests__/chat-stream-bus.service.spec.ts`, `__tests__/chat-stream.service.spec.ts`.

## Interim bubbles (ADR-289, 2026-12-11)

A tool loop keeps what the model said before each tool call with `keepAnswerSegment`
(`utilities/answer-segment.utility.ts`); it is stored as `metadata.answerSegments` and, in normal chat only, streamed as
`assistant_segment` after that round's content deltas. A new tool loop must do the same. `content` stays the final
answer, and no extra model call, hold or ledger row is involved.

## A model is picked from the chat dropdown, never typed (rules/71)

A setting here that names a model is chosen in the UI with the chat dropdown (`ModelPicker`), never a text box or a
list built by the screen, and the route that saves it checks the model against the connector catalogue, not only its
shape. Steps: [`skills/pick-a-model-with-the-chat-dropdown.md`](../../skills/pick-a-model-with-the-chat-dropdown.md).

## Account deletion wipes everything of the user (2026-12-12)

`modules/account-deletion` is the **only** `user.deleted` subscriber of this service (the broker allows one per
pattern; extend it, never add a second). auth-service publishes the same event (same `eventId`) at once and again at
+1h and +24h (`round` 1 and 2), so the handler is idempotent and one query per phase when nothing is left.
Contract and table list: [service guide](../../docs/04-backend/service-guide-chat.md#account-deletion-2026-12-12).

- **Order:** public shares (file-service copies asked to delete first, best effort) -> per batch of 200 threads: their
  messages in pages of 500 (attachments, delivery records, receipts, billing slots, messages), the thread's Redis keys,
  then the threads -> leftover receipts, delivery records, prompt templates -> daily counters -> the user's Redis keys.
- **Hard delete, nothing kept.** Every clause carries the user id, directly or through the thread or share that user
  owns. No message, receipt, template, share or counter is kept or anonymised.
- **Throw on any failure** (Prisma, Redis, bad event). The broker retries 3 times (5/10/15 s), then dead-letters; the next
  delivery resumes from what is left. A loop that reaches `ACCOUNT_DELETION_MAX_ITERATIONS` throws.
- **A new table or Redis key that holds a user's data** is added to `AccountDeletionRepository` /
  `AccountDeletionCacheStore` and its spec in the same change. Never log the user id; the log has the event id and counts.
- Specs: `modules/account-deletion/**/__tests__`.

## Admin-tunable settings live here (rule 76, ADR-295, ADR-298, 2026-12-12)

[Guide](../../docs/04-backend/service-guide-chat.md#admin-tunable-settings-rule-76-adr-295-adr-298). chat-service is on
`@claw/shared-settings`: `modules/tunable-settings/` owns the `chat.*` keys, mirroring auth's module.

- **A number an admin may retune is a key in `settings/chat.settings.ts`, not a constant.** Read it where it is used with
  `readChatSetting(this.settings, chatSettingsRegistry.settings.<name>)` (`utilities/chat-setting-reader.utility.ts`; the injected reader may
  be undefined in a hand-built spec, and a failed read returns the default), never in a constructor. Today: `generationConcurrencyMaxPerUser`
  (dangerous; replaced env `MAX_CONCURRENT_GENERATIONS_PER_USER`, now ignored), `generationConcurrencySlotTtlMs`, `webSearchesPerAnswer`,
  `webFetchesPerAnswer`, `mediaToolTurnBudget`, `maxPromptTemplatesPerUser`, `runtimeV2TransientProviderRetries`,
  `runtimeV2EmptyResponseRetries`, `agentOtherChatsMaxTokens` (what other chats may add to one agent step, ADR-325),
  `agentHistoryMessages` (how many of the newest rows one agent step reads; the pinned task is always kept, ADR-325 amendment),
  `modelResearchSearchesPerRun`, `pluginCallsPerTurn` (the hard cap of 20 stays a constant),
  `mediaToolCallsPerAnswer`, `researchPlannerMaxPages` (the 200-page crawl ceiling stays a constant), `providerBreakerOpenMs` (the breaker's
  probe and state lifetimes are derived from it: `providerBreakerProbeTtlMs(openMs)` and `providerBreakerStateTtlMs(openMs)`, pass the window
  you read, never a constant). Their old constants are gone; each `default` is the old value, pinned by `chat.settings.spec.ts`.
  **Every key fails to its default**: none moves money, and a turn must never stop because a settings table blinked.
- **Routes are `/api/v1/admin/chat/tunable-settings`** (not `admin/tunable-settings`, which is auth's; nginx has a `/api/v1/admin/chat`
  location): `GET` list and `GET :key/history` need `ADMIN_SYSTEM_VIEW`; `PUT` and `DELETE :key` need `ADMIN_SETTINGS_MANAGE`, a written
  reason and `expectedVersion`. Out of bounds is a 400, never clamped.
- **The boot seeder is `INSERT ... ON CONFLICT DO NOTHING`.** Never turn it into an upsert: a deploy would overwrite what an admin set.
- **A new generation entry point still goes through the one chokepoint** (rule 59); the per-user cap is applied there, not per surface.
- **Metrics:** `claw_chat_settings_*` are a section of `ChatMediaMetricsService` (`registerSection`) on the existing `claw-chat-media`
  scrape, per replica. A value is never a label or a log field.

## Deep research: report fallback, language, length (ADR-307 addendum)

Both models failing delivers a sources-only PARTIAL in the chat message and writes back `FAILED` (released, never `reportMarkdown`). The language, `focus` and `smallerReport` come from the send and reach the job and writer; the card language beats the planner's. Plan-size words and the smaller report are registry settings (`deepResearchReportWordsLarge`, `deepResearchReducedReportWords`); the slow-streaming warning uses measured speed (`ModelSpeedManager`). Narration is stage keys in metadata, never model text. A surface card (Compare, lab) whose run a gate refused keeps the sources as PARTIAL `partialReason: 'sources-only'` and also writes back `FAILED`, so the job's count and price go back; both sources-only texts say it was not counted (`notCounted`, 13 languages).

## Deep research privacy consent on the send routes (ADR-352)

`disclosureConsent { revision, locale }` is in `deepResearchFields`, `createMessageSchema` and `editMessageSchema`, goes
to research-service with `focus`, and is send-only on surfaces (`DEEP_RESEARCH_SURFACE_SEND_ONLY_FIELDS`). chat-service
never judges the text: research-service's `DEEP_DISCLOSURE_*` refusals become `DEEP_RESEARCH_DISCLOSURE_CONSENT` and
`DEEP_RESEARCH_DISCLOSURE_CREDENTIAL` (409).

## Deep research budget on the send routes (ADR-311, 2026-12-18)

`budgetMicroUsd` is a send-only field on every surface that takes Deep research (`DEEP_RESEARCH_SURFACE_SPEC`, rule 59); it is forwarded to research-service untouched and the server checks it. A CONSENT answer carries the budget terms (`budget`) so the browser can draw the picker; bad terms parse to absent (`.catch(undefined)`), never to a failed send. The terms are the range only (2026-12-30): a `marginBps` an older release sends is removed before anything reaches the browser.

## The archive step (ADR-312, 2026-12-22)

`ArchiveTurnManager` runs in `stepBeforeTheModel`, before any answering model, when the thread holds an archive.

- The planner also names the output format (ZIP, 7z or other) and whether Windows Explorer must open it.
- A planner model picks read / extract / re-pack / nothing; `archive-planner.utility.ts` is only the fallback.
- It answers with a fixed reply plus `metadata.archiveResult`. Never let a model write or zip extracted bytes, and
  never announce a file before file-service says it is stored. The reply is in the user's language (13, from
  `archive-replies.constants.ts`; `archiveReplyLocale` takes the routed language, else the newest message with words
  of its own, never a password). `FILES_NOT_ALLOWED` and `PERMISSIONS_UNREAD` have their own sentences.
- Passwords come from the user's messages (`archive-password.utility.ts`). Only `clear` values (by a label, or the reply
  to our question) may protect a new archive. A word taken for its shape is only tried and hidden, and only in a message
  that mentions a password or answers us. Only `kept` values are hidden on other turns; always whole words.
  `archive-password-messages.spec.ts` holds the sentences users really wrote: add to it, never weaken it.
- Every history read for a model or search goes through `redactArchiveHistory`; a single message leaving goes
  through `redactArchivePasswords`. Keep that true for any new sender.
- The reply to the source-password question never locks the new archive, whatever the planner answered
  (`withoutAnswerAsNewPassword`); only the interrupted request can ask for that.
- It runs as one lane of the file turn below, on every chat surface.

## The file turn (ADR-318, 2026-12-22)

`modules/file-turn` is the one place a message becomes file work, on every surface (rules/59). Routing's model
reads the message; `FileTurnManager` finds the sources and hands the job over. Never add a second path beside it.

- Who makes a format comes from the capability matrix (`routesFor`), never from a model. A new engine row in
  `@claw/shared-types` is picked up without a change here.
- **One rule for every lane:** a way is taken only when every asked operation has a place in it and every source is read
  by it. `laneOffers` says what each lane takes, `routesFor` puts the rest in a job before or after it (`FileChainManager`,
  one slot, step files removed), and what fits nowhere comes back in `blocked` or `left` and is said by name. Never pick a
  lane that ignores an operation, and never read `sources[0]` alone.
- A wording change beside an operation or a type (`changesWords`, or `mayChangeWords` settled by the helper) is part of the
  plan (`FilePlan.rewords`): only a lane that rewrites or edits the text may take it. Never drop it for the operation.
- `file-turn.routes-matrix.spec.ts` and `file-turn.property.spec.ts` fail when an operation or a source disappears
  without a word. After a change here run them wide: `FILE_MATRIX_EVERY=1` (three minutes) and `FILE_PROPERTY_EVERY=311`.
- CREATE from a source is always written by a model, never a plain conversion. A table is never typed again by a model:
  the edit plan gives data operations or exact replacements, and a translation goes through a workbook.
- A writer that stopped for length is asked to go on (`written-content.utility.ts`); a file still cut, or a new version of
  a source longer than what a model is given, is refused, never handed over. File names go to a writer as quoted data.
- `NONE` with no source = the turn goes on to the models; `WORK` = one writer model writes it; `REPLY` = answered.
- Never consume an allowance slot here. The service that verified the file does; chat only gives a slot back when no
  job started. The key is message, slot number and `fileRunCounter` (raised by regenerate and edit).
- A question keeps its sources and its request (`metadata.fileTurn.pending`); an exact answer is finished with no
  model (`completePending`), anything else goes back to routing as `pendingQuestion`.
- A password never reaches a model, a log or metadata; a delete token never leaves the server. Deleting needs the
  card's click or a plain yes; sending only ever writes a card.
- Read a yes with `readConfirmation(text, question)` only: an unknown word, a condition or a question is never a yes.
- What a password is for comes from `passwordPurposes`: a lock stays `SECRET_n` everywhere, a Wi-Fi password for a sign is
  printed. `settlePasswords` adds a lock routing missed. Never mask or unmask by yourself.
- A model call of a file step goes through `FileHelperModelManager.ask`, so the user pays for it. Never
  `ResearchGateService.askPlanner`, which charges nobody.
- `file-turn.cases.spec.ts` runs every row of `tools/file-cases` with a scripted planner and with none. Add the
  sentence there first. `NO_FILE` and `NEAREST_TYPE` list what no engine makes: shorten them, never lengthen them
  to pass.
- Call `startFileWork()` before anything is made, fetched or changed. A surface asks `claims()`, which ends there: work
  that starts without it would run inside the send's own request, and twice.
- A surface (Compare, Consensus, Escalation, the labs) never makes the file in its request. It stores the message,
  publishes `message.routed` with `fileTurnOnly` and answers at once. A `fileTurnOnly` turn never reaches a model.
- `message.routed` is delivered again after a restart. A repeat looks up the job of its reservation; while the first run
  holds the lease it throws `FileStillRunningError`, which only `handleChatTurn` catches (it waits and asks again). Never
  turn it into a fallback, an error row or "already handled".
- Service calls take their wait and Stop from `fileCallLimits`. Stop releases the slot as `CANCELLED`; a hold passed on
  (`holdId`) is settled by the service that got it, never here.
- **A Stop carried over routing's reading must outlive it** (2026-12-23). A Stop pressed before the turn reaches
  chat-service finds no run and is carried (`STREAM_CANCEL_CARRY_TTL_SECONDS`, four times `FILE_WORK_LOOK_MAX_MS`, 120 s); the next `register` for the thread
  starts stopped. At 20 s it expired while routing read the message (up to 25 s), the turn ran to the end and the user's
  Stop did nothing. The next send, edit or regenerate forgets a carry (`forgetCarriedStop`). Never shorten it again.
- **A Stop that crosses the end of a job gives the file, not "stopped"**: when the hang-up fails, `FileTransformClient.runOnce`
  asks file-service for the slot's finished result first. A file that was made and stored is handed over; the slot is
  already counted, so "stopped, no file" would charge for a file the user never sees.
- A stopped turn that keeps a finished file says so (`stoppedPart`, 13 languages), so the user is not left to guess why
  one of three formats is missing. The release reason stays `CANCELLED`, which is how a Stop is told from our own fault.
- **Names of files made from several files** (`file-output-name.utility.ts`, words in `FILE_OUTPUT_WORDS`, 13
  languages): a join is `merged.<ext>` (`MERGE` in the ops of a job with two or more sources), a pack of several files
  is `archive.<ext>`, a translation is `<own name>-<language tag>.<ext>` (`stock-table-ar.xlsx`). `workerRequest` sends
  them as `outputName`; `renderBodyOf` as `filename`, kept to 200 characters so the 255 of the renderer holds. A name the
  plan already set (the Office edit keeps the file's own) is never replaced. file-service still sanitises every name.
- **Progress of a file turn** (`FileJob.step`, `fileStepSink`): `reading` when the turn is known to be file work
  (`startFileWork`), `making` and `checking` around each converter call (`FileTransformClient.run`). They go out as
  `RESPONSE_STREAMING` stages `file-turn:<step>`, labels in `FILE_STEP_LABELS` (13 languages); the panel updates a stage by
  its id. After a Stop the last step is left open, the Stop reply closes the panel. When the file step starts it clears the
  narration log, and a `FILE` turn says "back to the model" only after the file step (`narrateAnswering`): a conversion has
  no model to go back to. The planner's "I can answer directly" line is written before routing and is already streamed.
- **Doubtful cells are said once, in the reply text** (`resultNotes`): the text is stored, survives a reload, copy,
  export and speech, and is in the chat's language. `resultsReply` removes `info.ocr.numbersToCheck` from
  `metadata.fileTransform.results`, so the card (`file-result-notes.utility.ts` in the frontend) has nothing to repeat.

## Handing back a linked or attached file (ADR-315, 2026-12-22)

`LinkFileTurnManager` runs in `stepBeforeTheModel`, after the archive step, when the newest message holds a link or a
file, or is short enough to point at an earlier one (`link-file-source.utility.ts`: upload, delivery, generated
picture or document, link). A planner model (`chat.message.routed`, rules/59) answers `DELIVER`, `ASK` or `NONE`.

- Never require a word such as "file" or "convert"; new short phrases go in `link-file-turn.short.spec.ts`.
- The reply is built from file-service's result code, in 13 languages; never announce a file it did not store.
- `fallbackLinkPlan` delivers only a bare type, or a generation turn with at most `chat.linkFileFallbackMaxWords`
  words besides the type (any count for a binary type on a source in the same message). Do not turn it into a word list.
- `decideWriterFormat` runs before the writer: a binary type is refused, another unknown type goes to `.txt` AND says so.
  Everyday words (`EVERYDAY_WORD_FORMATS`) are a type in prose only when dotted or alone. From words alone it refuses
  only the one type named, closing a short request (`chat.writerFormatTargetMaxWords`), never a `*.ext` pattern.
- With no planner, a picture or video turn (`isMediaTurn`) is taken over only by a bare type.
- An archive in the thread does not switch the step off: `askedFile` runs it unless the archive step read files and
  the message brings no link or file of its own.
- Media hosts are matched on every subdomain (`deliverableLink`); add a new short domain to `MEDIA_PLATFORM_HOSTS`.
- A blank, reasoning-only, echoed or `NO_FILE_CONTENT:` writer reply makes no file and releases the allowance.
- Delivered file ids are `metadata.deliveredFileIds`; the result is `metadata.linkFile`.
- Compare, Consensus and Escalation run it through `SurfaceFileTurnManager` (`answerFileSend`); never copy it into a surface.

## Platform connections in every chat mode (2026-12-23, K3)

- `PlatformNeedManager.prepare` (normal chat in `assembleRoutedContext`, every other mode in `ChatContextGatewayManager.build`) decides once per message which connected platforms to offer and whether to raise a connect card; `PlatformConnectManager` is the bounded, Stop-aware pause (runs before any paid call, holds nothing). Failure never fails the turn: it goes on as before. Settings `chat.platformToolsPerTurn`, `chat.platformCandidatesCacheSeconds`, `chat.platformConnectMaxWaitMinutes`. Repair, Verify, the judge, the critic, the coding agent and Deep research get no tools. Guide: "Platform connections in every chat mode".

## Run id, cards flag, pause limit (2026-12-23, K-FIX KA)

Every plugin invoke carries `run {id, owner, ordinal}`; a new surface that builds a plugin turn must pass the user
message's run id (`runIdOf`) and `zeroRetention`. Only `platformCards: true` may pause a turn for a card; edit and
regenerate read it from the stored message metadata. Pause counts are `chat.platformPausesPer*` settings. Guide:
[service guide](../../docs/04-backend/service-guide-chat.md) "Run id, cards flag, pause limit".

## Outside text never reaches an "Always" write (2026-12-23, K-FIX KD)

Any text the user did not type raises `context.pluginTaint` (shared box, raise only, never clear): search-first, research
evidence, earlier tool runs, memories, context packs, remembered images (unknown provenance counts as tainted). A new
orchestration step must call models through `ModeExecutionGatewayManager.call` (it passes the taint on) and store its
message with `labToolMetaPart(final, context)` so `pluginCalls` and `outsideTextUsed` reach the next turn. Use
`labRunIdOf(messageId)` for the run id, never the bare message id. An unknown change outcome (`PLUGIN_RUN_OUTCOME_UNKNOWN`,
timeout, cut connection on a non-READ call) is told as "not known, may have happened, not repeated, check the platform", never
"did not run". A lost shared card is `PLUGIN_CONSENT_USED`, never "not approved". Guide:
[service guide](../../docs/04-backend/service-guide-chat.md) "Outside text never reaches an Always write without a card".

## Vendor tools, video projects and kept settles (2026-12-24): what not to break

The full description is in the [service guide](../../docs/04-backend/service-guide-chat.md), sections "Vendor tools", "Video projects
from chat" and "Unconfirmed settles". When you change code here:

- Research off (`NONE` or absent) means nothing searches, and a connected-app turn gets no automatic search and no vendor search. Ask `utilities/turn-web-search.utility.ts`; never read `researchRequested` alone. It reads the research choice on the USER message, so a surface that
  offers vendor tools must store it (Compare does) and mark `ownSearchRan` when its shared research searched.
- A vendor tool fee is counted once: by the settlement when the hold is metered, else by `recordVendorToolFee`
  (hold reason `METERING_DISABLED` or `NOT_PAYG`).
- Only `resolveExecutionOptions` sets `vendorToolsOffer: true`. Labs, deep research, the coding agent and local-only turns never send one.
- A vendor fee is held as money (`toolCostMicroUsd`, from `vendorToolsHoldMicroUsd`), never as prompt tokens; only result text is tokens.
  Settlement sends the fee through `searchCalls` / `codeRuns` only, never also as money.
- A tool with no price row is not sent. A rate of 0 is a known zero; null means no price.
- Count vendor runs from the vendor's own report, as `searchCalls` and `codeRuns`, never inside `toolCalls`.
- What a vendor fetched is outside text: keep `outsideTextUsed`, or the next turn could write without asking.
- The storyboard is written through `ChatExecutionManager.callProvider`, one hold key per call, so a replay is billed once.
- A settle auth-service has not confirmed stays in `payg_pending_finalizes`. Never delete a row that was neither booked nor refused.

## Media at the monthly plan limit

A media tool call that meets `PROVIDER_COST_BUDGET_EXCEEDED` (at the start or on the failed row) answers the model
`PLAN_LIMIT`, tries no other provider and starts nothing more in that answer. A linked recording shows the plan
limit sentence, never "add credit".

## Models snapshot view

`model-capability.client.ts` asks connector-service for `?view=capability` and `media-catalog.manager.ts` for `?view=media`.
A field read from the snapshot must be listed in that view (connector `SNAPSHOT_VIEWS`), or it arrives empty.

## A retired model name is redirected (ADR-338, 2026-12-30)

`common/constants/model-retirement.constants.ts` holds the dated table. `RetiredModelInterceptor` (global) rewrites
request bodies, and the thread repository rewrites what it reads. A new surface that reads a stored model outside a
request body or `ChatThreadsRepository` must call `currentModelFor`. Runbook:
[vendor shutdowns](../../docs/11-runbooks/vendor-shutdowns.md).

## Live answer preview of the coding agent (2026-12-30, ADR-337): what not to break

- A streamed reply must reach the SAME parser with the same body a buffered call returns
  (`streamed-provider-request.utility.spec.ts` is the money gate). Never settle a finished call from preview text.
  A stopped call charges `sink.shown()`, the text the journal accepted, and nothing the gate held back.
- `model.delta` stays the only answer; `model.preview` is display only and never stored or logged.
- `chat.agentPreviewEnabled` stays off until the security review findings in ADR-337 are closed. A provider joins
  `ANSWER_PREVIEW_PROVIDERS` only after a live check of streamed against buffered usage.

## Refusals every new route keeps (2026-12-31)

- A new POST that takes file ids goes through `AttachmentOwnerGuard`; list its field in `named-file-ids.utility.ts`.
- User text in a Prisma `contains` goes through `escapeLikePattern`.
- `ChatThreadsService.deleteThread` closes the public share first. Keep that order.
