# Thread Generation Service

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../rules/65-akinator-runs-on-every-change.md)).**

Owns isolated generation jobs, durable checkpoints, attempts, cancellation,
progress, and the dedicated queue. Chat snapshots and research evidence come
from their owning services; never read another service's database.

The service runs on port 4020. It persists generation jobs and checkpoints in
its owned PostgreSQL database and consumes `claw.threads.generation`. Internal
enqueue and cancellation routes require a service token. Research and model
calls go through their owning services. The publication read/approval handoff
is pending; generated drafts remain private. Follow the [service guide](../../docs/04-backend/service-guide-thread-generation.md),
[Threads architecture](../../docs/03-architecture/clawai-threads-architecture.md),
and [product spec](../../docs/02-business-product/clawai-threads-product-spec.md).

> **Migrations, VERY STRICT:** `deprecated-prisma7-migrations/` is REFERENCE ONLY: never used, run, edited, added to,
> copied or named by a script (old migration names below are that history). Change `prisma/contract.prisma`, then
> `npm run migrate:dev -- --name x` (`prisma/migrations/app`). [Rule 52](../../rules/52-every-schema-ships-a-migration.md), [ADR-360](../../docs/13-adr/adr-360-every-service-runs-on-prisma-8.md).

## Owner step log, progress, retry, delete

Table `thread_generation_steps` records every step of a job (owner-only, bounded excerpt).
`StepRecorder` must never throw into the pipeline. Internal routes `:jobId/progress`,
`:jobId/retry`, `:jobId/delete` are owner-scoped by body `ownerId`; non-owners get 404. Retry
builds a new job from the pinned snapshot (no fresh snapshot, new idempotency key); delete waits
for the budget close and removes the whole retry chain. `retriedFromJobId` is unique, so a job has at
most one retry: a second retry returns the existing retry child before any budget is reserved, and a lost race releases its
reservation. Error codes come from `parseStepError`; never log excerpts.

## Model window and retries (ADR-173)

`ModelContextClient.getWindow` returns `{ tokens, source: 'known' | 'assumed' }`. An unknown
window is assumed to be `THREADS_ASSUMED_WINDOW_TOKENS` (32,768), never an error, and the prompt is
still checked against it and never truncated. Lookups are cached (5 min TTL, 200 entries). Source order: connector catalog
(`ConnectorCatalogWindowClient`, the picker's `public-catalog` route, fails open) -> router
registry -> shared table -> assumed. Failure
codes are separate: `MODEL_CATALOG_UNREACHABLE` (retryable), `MODEL_CATALOG_REJECTED`,
`CONTEXT_WINDOW_EXCEEDED`, `CONTEXT_WINDOW_ASSUMED`. Throw `DeterministicGenerationError` for
anything a retry cannot fix; the job then fails on attempt 1 (`retryOrFail(..., false)`). A new
code needs the frontend `THREAD_GENERATION_CODE_KEYS` entry and all 13 locales. See the
[service guide](../../docs/04-backend/service-guide-thread-generation.md#owner-step-log-progress-retry-and-delete).

## Model output parsing and job spend (ADR-173 addendum)

Every role reply is read with `parseModelJson(content, schema)` (`utilities/parse-model-json.utility.ts`), never
`JSON.parse`: bare JSON, one code fence, or the first balanced object inside prose, string-aware, the
first object the role's schema accepts. A reply whose object never closes (cut off) yields nothing and
fails `OUTPUT_INVALID`. Spend: `ChatModelResponse.costMicroUsd` is the chat gateway's settled integer
micro-USD for the call; the pipeline adds it with `GenerationJobsRepository.addSpend` right after the call,
before the cancel check and before parsing, so cancelled, superseded and unparseable calls still count.
`ChatModelIncompleteError` carries the cost of a reply that was charged but unusable. Never compute a
price here; the cost is only what the gateway reports. `spentMicroCredits` holds micro-USD.

## Review language and foreign source threads (ADR-174)

The Judge and Critic system prompt comes from `buildReviewSystemPrompt(reviewer, contentLocale)`
(`utilities/review-prompt.utility.ts`, text in `constants/review-prompt.constants.ts`), never an
inline string: the requested article language is correct even when the topic or evidence is in
another language; reviewers do not penalise, block or ask for a rewrite or translation over it, and
write findings and `revisionBrief` in that language. Keep the rest of the contract (JSON keys in
English, no chain-of-thought). Changing the prompt changes the stored prompt hash, so in-flight jobs
replay their review once. `ChatSnapshotClient` answers 404 (never 503) when chat reports the source
thread missing or owned by someone else.

## Model calls time out on silence, not on the clock (ADR-175)

`ChatModelClient.generate` calls chat-service's `POST /internal/chat/generate-stream` and reads
`application/x-ndjson` frames incrementally (`utilities/ndjson-lines.utility.ts`; a line may be split
across chunks). Frames (mirrored zod schema in `schemas/chat-generate-stream.schema.ts`, no shared
package): `{"type":"activity"}` only when upstream bytes really arrived, then exactly one terminal
`{"type":"result","data":<the /generate JSON>}` or `{"type":"error","status","code","message"}`. An unknown
frame type is ignored; the `message` text is never read or forwarded, only the machine `code`.

- **One guard per call** (`utilities/model-call-guard.utility.ts`): silence limit `MODEL_CALL_IDLE_TIMEOUT_MS`
  330 s, restarted on every chunk of bytes; absolute `MODEL_CALL_MAX_TOTAL_MS` 630 s that nothing restarts; and
  the job's `AbortSignal`. The limits sit 30 s above chat-service's own (300 s idle, 600 s ceiling) so its coded
  error frame arrives first and this hop's limits are only a backstop. Constants live in
  `models/constants/model-call.constants.ts`; there are no env vars.
- **Codes.** `MODEL_IDLE_TIMEOUT` (retryable, falls to the next fallback candidate), `MODEL_REASONED_NO_ANSWER`
  (same), `MODEL_HARD_CEILING` -> `ModelCallCeilingError`, a `DeterministicGenerationError`: the same model is
  not retried, the next candidate is tried, and the job fails on attempt 1 only if every candidate ended that
  way. An error frame becomes `Chat model request failed (<status>: <CODE>)`, so `parseStepError` keeps status
  and code; a stream that ends with no terminal frame is `PROVIDER_UNAVAILABLE` (transient).
- **Cancel stops the call in flight.** `GenerationJobsService.startLeaseMonitor` owns an `AbortController` per
  job and polls `isCancellationRequested` every `CANCEL_POLL_INTERVAL_MS` (2 s); cancel or lease loss aborts it.
  The signal rides `GenerationPipelineInput.signal` -> `callRole` -> `ChatModelRequest.signal`, so parallel
  author votes stop together and the socket closes (chat-service then releases the hold). Never poll cancel only
  between steps again.
- **Attempt ceiling.** `GenerationPipelineManager.withAttemptCeiling` gives one attempt
  `GENERATION_ATTEMPT_MAX_MS` (25 min, under the broker's 30 min consumer timeout) and joins that to the job
  signal. Expiry fails the attempt with `GENERATION_ATTEMPT_TIMEOUT` (`GenerationAttemptTimeoutError`), no
  fallback is tried, and the retry resumes from saved checkpoints.
- **One release of fallback.** A 404 from the stream route (a chat-service replica not yet upgraded) calls the old
  `/internal/chat/generate` instead, with only the ceiling (no activity exists to watch). Delete
  `callBuffered` and `CHAT_GENERATE_PATH` once every chat-service replica serves the stream route.
- A new code needs the frontend `THREAD_GENERATION_CODE_KEYS` entry and all 13 locales (done for the four codes
  above in `docs/05-frontend/threads-progress-codes.md`). Research calls are not yet cancellable in flight.

## Concurrency, fairness and failure causes (ADR-176)

- **Jobs run in parallel.** `app.module.ts` sets the RabbitMQ `prefetchCount` to `GENERATION_REPLICA_CONCURRENCY`
  (3); each delivery is handled on its own and holds its message until the job ends, so a replica runs at most
  three jobs. `GENERATION_WORKER_SLOT_COUNT` (6, one `thread_generation_worker_slots` row each, seeded by
  migrations) caps all replicas together; raise it only with a migration that inserts the rows, and keep it at
  least replicas x 3. The setting `thread-generation.ownerMaxRunning` (2) caps one user.
- **`claim` may answer null and that is not an error.** It takes `pg_advisory_xact_lock(hashtext(ownerId))`,
  counts that owner's RUNNING jobs, and refuses at the cap; a refused or slotless claim leaves the job QUEUED with
  no attempt used, the message is acked, and the sweep re-publishes it after the 30 s dispatch lease. Never throw
  or nack for it.
- **`findDispatchable` is fair by SQL**, not by ordering in code: `ROW_NUMBER() OVER (PARTITION BY owner_id)`,
  one job per owner per round, owners at the cap skipped. Do not go back to `findMany` oldest-first.
- **A failed role ends in `CandidatesExhaustedError`** (`utilities/candidates-exhausted.error.ts`): per-candidate
  `CandidateOutcome`s (machine codes only), a primary cause (most repeated code, earliest on a tie), and a summary
  line. `parseStepError` returns the primary cause and stops there; `handleFailedAttempt` records it as the final
  step's code with the summary as the owner-visible excerpt, and `describeFailure` uses the same summary for
  `failureSummary`. Never report the last fallback's error as the job's cause. Constructing it with a
  deterministic cause keeps the job's fail-on-attempt-1 behaviour.
- **`OUTPUT_INVALID` steps carry a classified reason** from `describeOutputFailure` (`EMPTY`, `TRUNCATED`,
  `PROSE`, `INVALID_JSON`, `WRONG_SHAPE` plus the invalid field names, length, start and end), not a blind cut
  of the reply. The code stays `OUTPUT_INVALID`.
- **Budget close is bounded.** All closes go through `GenerationBudgetCloser`; a failure is counted on the job
  (`budget_close_attempts`, `budget_close_next_at`), the sweep honours the back-off (15 s doubling to 30 min),
  and after 8 tries the job is marked `CLOSE_ABANDONED` and closed locally. One warning with the reason on the
  first failure, one error when it gives up, nothing between. `ThreadBudgetClient.close` throws
  `ThreadBudgetCloseRefusedError` when auth answers null/false (a call is still reserved) and a plain
  `ServiceUnavailableException` for an outage. Do not add a log or a retry outside the closer.
- **Abandoned jobs.** `recoverExpiredLeases` also takes RUNNING rows with no lease untouched for lease + grace;
  `expireStaleQueuedJobs` fails QUEUED rows older than `GENERATION_QUEUE_MAX_AGE_MS` (3 h) with
  `QUEUE_EXPIRED`. Both are bounded, guarded by status and age, and idempotent; the budget is released through
  the closer. This service cannot see publications, so a job whose publication was never attached is not
  detected earlier than the age bound.
- **A job that could not be stored releases its reservation** only when no job holds the idempotency key
  (reserve is idempotent per owner and key, so a concurrent request shares the budget).
- A new code (`QUEUE_EXPIRED`) needs the frontend `THREAD_GENERATION_CODE_KEYS` entry and all 13 locales.
- `spentMicroCredits` is the sum of the `costMicroUsd` chat-service reports (PAYG only), raised monotonically to the
  budget row's `settledMicroUsd` (auth `POST /internal/threads/budgets/summary`, `ThreadBudgetClient.spentMicroUsd`, the larger of `settledMicroUsd` and `freeAllowanceMicroUsd`; an absent field means 0)
  by `GenerationBudgetCloser` right before every close, and also while the job runs: `GenerationSpendSyncService`
  (called from the pipeline's `recordSpend` after each model call settles) syncs it at most once per 5 s per job,
  best effort. Progress reads the persisted value, never auth per poll.
  A Free job settles 0 by design (its cost sits in the free-allowance meter), so its spend is read from the summary's
  `freeAllowanceMicroUsd` and shows the real money.
- **Free generation policy.** A job that ends FAILED (or lease/queue-expired) with no draft closes its budget as
  `PLATFORM_FAILED` when the code is platform-caused (`PLATFORM_FAILURE_STEP_CODES` plus the `CLOUD_PROVIDER_*` and
  `MODEL_CATALOG_*` prefixes in `step-recorder.constants.ts`, classified by `budgetCloseStatusForFailure`); auth then
  refunds the Free meter money and the lifetime Thread hold. `PAYG_FREE_ALLOWANCE_EXHAUSTED` is the one owner-looking code
  that ALSO closes `PLATFORM_FAILED` (`PLATFORM_ACCOUNTING_STEP_CODES`): a Thread takes no request slot, so that code is the
  platform's own accounting (D-P5-01, ADR-162 addendum). `REVIEW_NOT_PASSED`, every other `NON_RETRYABLE_STEP_CODES`
  code, an owner cancel and any unknown code close `RELEASED` (allowance stays spent). A retried close (sweep) reads
  the job's last failed step code (`findLastFailureCode`) so it keeps the verdict. Progress exposes
  `allowanceRefunded` (`budget_close_status = PLATFORM_FAILED`). A new platform code goes in the set AND the
  classification spec table. "Retry on us" needs no code here: the refund frees the allowance the retry reserves.
- `NON_RETRYABLE_STEP_CODES` (PAYG cap too low, price unavailable, unpriced model, credit and allowance exhausted)
  fail the job on the first attempt; a retry would be refused the same way (ADR-173 addendum). The progress
  `failure.retryable` is false for them too (`isRetryable` in `build-progress.utility.ts`), so the UI offers no Retry.
  When parallel authors fail with mixed codes, `requireFulfilled` lets such an owner/billing code win over a
  transient one (a sibling `PROVIDER_ERROR`), so the attempt fails as final instead of retrying and re-spending.

## Round-2 output hardening (2026-10-14, ADR-173 addendum)

The model is never asked to echo the draft hash: the vote schema is `{ agrees }`, the hash comes from the
request, and a stray echo is ignored. Reviewer `blockers`/`findings`/`revisionBrief` are shortened after
parsing (280 characters, five findings), never rejected; the prompt states the limit. Author markdown goes
through `sanitizeDraftMarkup` (strips `<sup>`/`<sub>`, flattens `[[id1], [id2]]`). A provider outage the chat
service sends as a 400 with `CLOUD_PROVIDER_UNAVAILABLE` is stored as `PROVIDER_UNAVAILABLE` with HTTP 503.
`PAYG_CAP_TOO_LOW`, `PAYG_CREDIT_EXHAUSTED`, `PAYG_PRICE_UNAVAILABLE` pass through as their own codes. A
fallback identical to its primary is dropped at call time with a SKIPPED step `FALLBACK_SKIPPED_SAME_PROVIDER` (ADR-181: a different model of the same provider is kept).

## Non-English and reasoning-model author output (2026-10-14)

Production: `ar` and `de` drafts ended `OUTPUT_INVALID` where `en` passed, and Ollama glm-5.3 failed every author call.
There is no language or length check in the author schema; the causes were three tolerance gaps.

- **Citation ids mangled by the language.** Evidence ids are hex (`922197023defa567`). An Arabic or Persian answer
  renders the digits Arabic-Indic and wraps the id in direction marks or full-width brackets, so the evidence rule
  refused a fine draft. `normalizeAuthorOutput` now resolves ids through `resolveEvidenceId`
  (`utilities/citation-id.utility.ts`: invisible marks removed, NFKC, local digits folded, CJK brackets and quotes
  trimmed, case-insensitive, or the evidence url given instead of the id) and rewrites resolvable body markers to ASCII
  `[id]`. A real unknown id is still refused. The author prompt (`buildAuthorSystemPrompt`) tells the model to keep
  keys, ids, urls and markers ASCII; changing it replays in-flight jobs' author calls once.
- **Reasoning models.** `stripReasoningBlocks` drops `<think>`, `<thinking>`, `<thought>`, `<reasoning>`,
  `<reflection>` blocks (also an orphan closing tag) before JSON is looked for; an opening tag that never closes is
  classified `TRUNCATED` (the model ran out of output while thinking). `repairJsonText` fixes raw line breaks/tabs in
  strings and trailing commas only.
- **Truncation.** A `TRUNCATED` reply is asked again with `escalatedOutputTokens`: x1.5, or the language factor
  (`LOCALE_TOKEN_FACTOR`, ar 2, hi 2.2, ...) if larger, capped at 32768, plus `TRUNCATION_NOTE`.
- **Bounded roles.** `ROLE_MAX_MS` (3 min): no new candidate or format retry starts after it. Two bad replies from one
  model already fail over to the next fallback (`FORMAT_ATTEMPTS_PER_MODEL`). A role with no fallback still retries per
  job attempt (`MAX_GENERATION_ATTEMPTS`, owned by `GenerationJobsService`).

## Allowance refusal pass-through (2026-10-14)

`ThreadBudgetClient.reserve` keeps the body of auth-service's 403 `THREAD_ALLOWANCE_UNAVAILABLE` (`feature`, `reason`, `used`, `limit`, `window`, parsed by `threadAllowanceRefusalSchema`) so threads-service can tell the owner how much is used and when it frees up. Since ADR-242 it also keeps the role or plan refusal (`FEATURE_NOT_PERMITTED`, `FEATURE_NOT_IN_PLAN`, `FEATURE_PLATFORM_CLOSED`, parsed by `threadFeatureAccessRefusalSchema`) and every `FEATURE_DISABLED` allowance body: a mode the plan switches off (a plan made in the admin editor has no research rule) and a monthly Thread allowance of 0. Any other 403 stays the plain "not permitted" 403. Only fields the schemas list travel on. Do not drop the body again.

## Self-healing and resume at the failed phase (ADR-181, 2026-10-14)

- **Classifier.** `classifyFailure` (`utilities/classify-failure.utility.ts`, table in `constants/failure-class.constants.ts`) maps every step failure to `{ phase, failureClass, healable, ownerOnly, retryable, remedies }`. The enums (`ThreadFailurePhase`, `ThreadFailureClass`, `ThreadHealingStrategy`, `ThreadFailureRemedy`, `ThreadArticleLength`) live in `@claw/shared-types`. A new code goes in `FAILURE_CLASS_BY_CODE`, the frontend `THREAD_GENERATION_CODE_KEYS` and all 13 locales. `ownerOnly` classes (spent credit, entitlement, safety refusal) stop the ladder and are never retried as a whole attempt.
- **Ladder.** `managers/role-healer.ts` (`RoleHealer`, plain class, fakes in specs) replaces the old `callRole`/`tryCandidate`. Per class, `nextOnModelStep` picks the next unused rung for the same model (backoff + jitter + Retry-After, stricter prompt, JSON repair pass, more or less output room, shorter source); when the rungs are spent the role swaps model: owner backups, then the pool (`input.healing`, ranked by the last hour's success rate in the step log), then the safe default. After a provider-wide failure other providers go first. Same-provider fallbacks are allowed; only a fallback identical to the primary is dropped with a SKIPPED step. The gateway has no temperature or response_format parameter, so none is varied.
- **Bounds.** 6 healing attempts per role (`MAX_HEAL_ATTEMPTS_PER_ROLE`), 24 per job attempt, 6 minutes per role, and no healing attempt once spend reaches 85 percent of the cap (`HealingBudget`, built per attempt by `createHealingBudget`). Backoff waits (at most 30 s) stop on cancel (`waitBeforeRetry`).
- **Step log.** A healing step is a `RETRY`/`FALLBACK` row whose code is the strategy (`HEAL_*`, or `FALLBACK_USED`) and whose excerpt is the failure class it answered; `HEAL_STOPPED_*` SKIPPED rows say why healing stopped. `buildHealingSummary` derives `progress.healing` from the log; there is no extra table. `progress.failure` also carries `phase`, `failureClass`, `remedies` and `suggestedModel`.
- **Resume.** `retry` calls `GenerationJobsRepository.inheritCheckpoints`: research evidence and every saved reply except the roles whose model changed are copied into the unstarted child (skip duplicates, best effort). A changed topic inherits nothing. `articleLength: SHORT` (the Shorter article remedy) changes the author prompt, so authors regenerate. When all three review rounds are rejected, the exhausted job is terminal because replaying its unchanged checkpoints cannot improve it; an owner retry retains research but invalidates all cached model replies so the new draft is fresh.
- **Successful model preference.** Within an attempt, a role's accepted model is tried first on later calls. On a new attempt, `findLastSuccessfulModel` looks up the latest saved success for that role (including inherited author draft/vote checkpoints); it only moves the model earlier when it is already allowed by the current candidate queue and is not demoted. Author distinctness, plan eligibility, spend and review gates still apply.
- **Oversized gateway requests.** Before calling chat-service, `RoleHealer` shrinks only the shared source material when the user prompt exceeds its 200,000-character gateway limit. It preserves the prompt's evidence table and appended candidate drafts. Consensus prompts include candidate drafts once, not in both shared and per-vote material. The bounded source shrink is not permission to drop evidence or bypass model-window checks. A `SHRINK_SOURCE` rung after a 413 goes below the level that already fit (fit level plus the rung's level), so it never re-sends the same prompt. The 50-scenario local replay is `generation-pipeline.reliability-replay.spec.ts`.
- **Checkpoint refresh.** A checkpoint with changed input/evidence hashes is replaced by the new accepted output. Matching hashes remain idempotent, and stale attempts are rejected by the job lease guard before writes.
- **Request.** `enqueueGenerationSchema` accepts optional `healing` (pool of at most 12, safe default) and `articleLength`. `healing` is ignored when two requests are compared for idempotency (`isSameRequest`).
- **Citations.** `normalizeAuthorOutput` also resolves a url written with a trailing slash, tracking parameters, another scheme or `www`, and a number only when the entry gives that item's url; unresolved listed entries are dropped when another citation is real. The author user prompt ends with an id/url table. A `revisionBrief` left out by a reviewer is empty.
- **Gateway detail.** An error frame's redacted `message` and `retryAfterSeconds` are kept on `ChatUpstreamError`; the message becomes the failed step's excerpt.
- **Owner state.** `getOwnerState` adds `terminal`; `safeErrorCode` can hold the last attempt's code while the job is queued or running.
- Not done: best-draft acceptance or a tie-break judge after repeated no-consensus, sectioned authoring, dropping a failed author, a cross-job provider breaker, the slot count was raised to 12 and the prefetch to 6 in ADR-183. See the [runbook](../../docs/11-runbooks/runbook-thread-generation-failed.md).

## Production bug batch (ADR-183, 2026-10-14)

- **Concurrency.** Production has one replica, so `GENERATION_REPLICA_CONCURRENCY` (prefetch) is the whole service: now 6, with 12 worker slots (migration `20261014180000_threads_generation_more_slots`). No new env var (this service has no settings table). A job-level retry already frees its slot (QUEUED + `nextAttemptAt`); in-attempt healing waits (<= 30 s) keep it because the slot row is anchored to the lease heartbeat.
- **Queue state.** `GenerationProgressService` adds `queue { state: WAITING_FOR_WORKER | BACKOFF, ahead, retryAt }` for a QUEUED job (`countQueuedAhead`: runnable QUEUED jobs created before it; approximate, the claim is fair per owner). `null` once it runs.
- **Model health.** `GET internal/threads/generations/model-health` (service token) returns `{ windowMs, models[{ provider, model, ok, failed }] }` from `StepRecorder.recentModelHealth` (the healing ranking's own last-hour counts). Counts only.
- **Distinct authors.** `RoleHealer` tracks the model each author runs per job attempt (a `WeakMap` on the input) and `preferDistinctModels` moves a fallback another author uses behind the unused ones at every swap. A role's own pick keeps its place; taken models stay as a last resort.

## Article format stage (ADR-189, 2026-10-16)

- After the Critic passes, `ArticleFormatter` retypesets the reviewed article with ONE cheap model call (cheapest `costRank` in the healing pool, else the safe default, else the Judge's model) and `validateFormatted` proves only layout changed: every `[id]` marker kept and no new id, every number and date (digits of every script folded), no new url, no new raw HTML, tables kept, exactly one H1, no English heading word in a non-English article, word count within 15 percent. Any refusal keeps the reviewed text and writes a SKIPPED step `stage FORMAT` with a `FORMAT_*` code. Never throw for it; only cancel, lease loss and the attempt ceiling propagate.
- Bounds are ADR-181's: one call plus one retry (`jobAttemptsLeft: 1`, no fallbacks, no pool), cost counted by the healer, skipped at 85 percent of the spend cap and for an article `isFormattedArticle` already accepts (that is what makes it idempotent). It runs only when `GenerationPipelineInput.formatStage` is true (`generate`, not `reviewRevision`). The result `draftHash` is the formatted text's hash.
- `AUTHOR_STRUCTURE_NOTE` (author prompt) asks the authors for the same structure; changing it replays in-flight author calls once. There is no merge stage: the first author's draft is the candidate and the others vote on it.
- Owner preview: `POST internal/threads/format-preview` (`FormatPreviewService`): owner-scoped parent job lookup (404), a $0.10 budget under `format:<key>`, closed at once. A new `FORMAT_*` code needs the guard spec and the service guide row; the frontend has no translation for it yet.
- Never add a number-, id- or url-tolerant shortcut to the guard: its strictness is the whole point (the Critic reviewed the facts). Specs: `format-guard.utility.spec.ts` (en, de, ar, ja fixtures), `article-formatter.spec.ts`, `format-preview.service.spec.ts`. Decision: [ADR-189](../../docs/13-adr/adr-189-thread-articles-are-typeset-by-a-guarded-format-stage-and-rendered-as-rich-safe-html.md).

## Format preview QA fixes 2026-10-15

- `prepareLegacyDraft` normalises `[address, id]` markers and a missing H1 before a preview pass; the normalised text is the guard's baseline. Skip codes `FORMAT_REPLY_INVALID` (bad JSON reply) and `FORMAT_MODEL_ERROR` (every call failed) replace most `FORMAT_FAILED`, which stays as the generic fallback.

## Failed reviews, the evidence-gap pass and "Research more" (ADR-193, 2026-10-27)

- Never weaken the pass rule (score at least the minimum AND no blockers). A review that fails writes a verdict into its RETRY step (`serializeVerdict`): code `*_BLOCKED` when the score met the minimum, `*_SCORE_LOW` otherwise, excerpt `{score, minScore, blockers}`. Do not put the revision brief back into that excerpt: the frontend parses it.
- `classify-blocker.utility.ts` is a keyword list (`EVIDENCE_GAP_TERMS` in `constants/evidence-gap.constants.ts`). A new language or phrasing is a new term plus a case in `classify-blocker.utility.spec.ts`; Latin terms match at a word start only ("resources" is not "source").
- A review pass (`researchMore`, was `fillEvidenceGap`) runs at most twice per job attempt (ADR-244), only when another round follows, never fails the job (cancel still propagates), costs one healing attempt and is skipped at 85 percent of the cap. `mergeEvidenceBundles` must keep existing ids and order: the citation rule compares `evidenceId` to `url` against the bundle, and a saved draft cites those ids.
- `refreshResearch` is part of the stored request (`enqueueGenerationSchema`), so `isSameRequest` sees it; `buildRetryInput` drops an inherited value. `inheritCheckpoints(from, to, changed, refreshResearch)` copies nothing when it is true.
- The step codes of the pass and of a blocked review are listed in `evidence-gap.constants.ts`; the frontend maps them in `constants/thread-evidence.constants.ts` (not scanned by the code-key contract test, so keep both in step by hand).
- Decision: [ADR-193](../../docs/13-adr/adr-193-a-failed-thread-review-names-its-real-cause-and-fills-evidence-gaps-once.md).

## Model-requested research (ADR-244, 2026-12-01)

- Authors (one pass, then redraft) and a failed Judge or Critic review (two passes, with its sourcing blockers) may
  reopen research on the job's ONE bundle. All bounds live in `utilities/research-workspace.ts` and
  `constants/research-requests.constants.ts`; never add a research call that skips the workspace.
- **Never send research-service a query that did not pass `sendableQueries`.** It opens every link in an intent, so a
  link a model wrote would be fetched and could carry conversation text out. Only the owner's own links survive.
- `fillEvidenceGap` is now `researchMore`; it never fails the job, and a failed or empty pass closes the workspace.
- The authors' second writing goes through `redraft`: its failure keeps the first drafts. A new kind of untrusted text
  the roles read must join `sharedSourceTexts` or `evidenceItemTexts`.
- Check a model-written query AFTER cleaning it too, and give private attached text to the proof's `privateTexts`: one
  added word or a stripped link used to get a copied line through (ADR-244 amendment, 2026-12-01).
- The first pass must pass `reserveFollowUpRoom` to `combineQueryResults`, or no later pass can add a source.
- Quote check (`checkQuotes`, ADR-243): never fail a job over it. Anything that cannot be checked changes nothing,
  and the last round records `CITATION_QUOTE_UNVERIFIED` instead of retrying.
- Decision: [ADR-244](../../docs/13-adr/adr-244-model-requested-research-is-bounded-and-vetted-by-code.md).

## Owner-accepted evidence gaps (ADR-194, 2026-10-27)

- `acceptedEvidenceGaps` (at most 8 strings of at most 300 characters) is on the retry body and on the stored request (`enqueueGenerationSchema`), so `isSameRequest` sees it. `buildRetryInput` normalises it (`normalizeAcceptedGaps`: trimmed, sorted, deduplicated) and drops an inherited value: never inherited by a retry of a retry.
- Prompts: `buildAuthorSystemPrompt` and `buildReviewSystemPrompt` take the gaps as a last argument only to know whether any were accepted; the fixed notes live in `accepted-gaps-prompt.utility.ts` (texts in `accepted-gaps.constants.ts`) and, since ADR-195, never contain the gap texts (those are a quoted data block in the user prompt). Keep the Judge/Critic proviso ("PROVIDED the article states each one clearly in the limitations section") and the list of what still blocks.
- `withoutAcceptedBlockers` (in the pipeline manager) removes a blocker only if `isEvidenceGapBlocker` AND `matchesAcceptedGap` agree; the score is never changed. `hasLimitationsSection` is the deterministic post-check (heading keyword per locale in `LIMITATIONS_HEADING_KEYWORDS`, one item per gap); a miss is the RETRY step `LIMITATIONS_MISSING` and a repair brief, checked before the Judge (no candidate has it) and before the Critic.
- A new language needs a `LIMITATIONS_HEADINGS` entry, keywords and cases in `accepted-gaps.utility.spec.ts`. The matcher is lexical (topic words after removing the sourcing vocabulary): a new filler word goes in `GAP_FILLER_WORDS`.
- A pass writes `gapsDisclosed: true` into the revision content (`saveResult`) and `getOwnerState` returns it on the draft. Progress: `failure.review.evidenceGapBlockers` and the remedy `ACCEPT_GAPS` (`withAcceptGaps`). Steps `ACCEPTED_GAPS`, `ACCEPTED_GAP_WAIVED`, `LIMITATIONS_MISSING` are mapped by the frontend in `constants/thread-evidence.constants.ts`.
- Never relax with it: safety refusals, billing codes, the citation rule, the spend cap, the healing bounds. Decision: [ADR-194](../../docs/13-adr/adr-194-the-owner-can-accept-disclosed-evidence-gaps-and-the-article-says-so.md).

## Short research queries, verified accepted gaps, independent reviewers (ADR-195, 2026-10-27)

- Never send the whole topic as one research query. Both passes go through `collectResearch` with `buildResearchQueries` / `buildEvidenceGapQueries` (at most 6 queries, 160 characters each, 4 at a time, deterministic, no model). Constants live in `research-queries.constants.ts`; a new generic task word goes in `RESEARCH_GENERIC_WORDS`, a new primary-source host in `PRIMARY_SOURCE_HOSTS`, a new "et al." form in `ET_AL_MARKERS`. A failing or skipped query is a SKIPPED step, never FAILED. Every pattern must stay safe for `security/detect-unsafe-regex` (no bounded repeats over groups).
- `acceptedEvidenceGaps` from a request is never trusted: `verifyAcceptedGaps` resolves it (and `acceptedEvidenceGapIndexes`) against the retried job's stored verdict, or the retry is a 400 `ACCEPTED_GAP_NOT_A_BLOCKER`. `buildRetryInput` takes the verified list as its third argument. Gap texts go only in `acceptedGapsDataBlock` in the USER prompt; a system prompt may carry fixed notes, never client text. Sanitise by removing characters, not with a tag-stripping regex.
- The Critic never runs on the model that answered the Judge (`RoleHealer.forbiddenForIndependence`); when nothing else is left the call throws `ReviewersNotIndependentError` (no cause attached on purpose: a cause's code would replace its own) and the SKIPPED step `REVIEWERS_NOT_INDEPENDENT` is written. The failed-review verdict keeps `reviewer` (the third argument of `serializeVerdict`); do not drop it from the excerpt.
- Decision: [ADR-195](../../docs/13-adr/adr-195-research-uses-short-targeted-queries-accepted-gaps-are-verified-and-reviewers-stay-independent.md).

## Huge topics are read in parts (2026-11-28, ADR-231)

The topic box takes up to 1,000,000 characters (`TOPIC_MAX_LENGTH` in `constants/topic-reading.constants.ts`; the same value in threads-service and the frontend `THREAD_TOPIC_MAX_LENGTH`; the three DTOs use it). `main.ts` raises the Express JSON limit to 16 MB (the default 100 KB would refuse a big topic before any DTO runs).

- `TopicReader` (`managers/topic-reader.ts`) runs first in `runGenerate` and `runRevisionReview`. The window is the smallest of the reader model and every author, Judge and Critic (`contextWindowTokens`, unknown = `THREADS_ASSUMED_WINDOW_TOKENS`). A topic up to half of it (in characters, tokens x 4 x 0.5) is untouched and costs nothing. A longer one is split by `splitTopic` (blank line, line end, sentence end, space, never inside a surrogate pair), at most `TOPIC_READING_MAX_PARTS` (400; above that parts are sampled evenly from first to last and the notes say so), 3 parts at a time.
- Each part is ONE call of the cheapest allowed model through `RoleHealer.call` (metered like the brief planner: one retry, no pool, skipped at 85 percent of the cap) with role key `topic-part-<n>` (step stage BRIEF). Reply `{ "notes": string }`; the part's prompt asks for every fact, number, name, link, quote and owner instruction. Each reply is saved as a `thread_model_communications` row (evidence hash `topic-reading`), so an attempt retry does not pay again; a changed topic changes the input hash and rereads.
- The topic every later stage sees (`job.topic`: brief planner, research queries, authors' `authorInstructions`, reviewers) becomes the first 2,000 characters of the raw topic plus the notes. A part that fails or is skipped for the spend cap leaves the line `[Part n of m could not be read.]` / `... was not read to stay under the spend cap.]`; reading never fails the job (cancel, lease loss and the attempt ceiling still propagate).
- Progress: step code `TOPIC_READING` (stage BRIEF, role SYSTEM), excerpt `{done,total}` (SKIPPED rows add `part`). Frontend key `topicReading` in `THREAD_GENERATION_CODE_KEYS` and all 13 locales (code and hint).

## Research in the story's own languages and countries (2026-11-29, ADR-195 addendum)

- The brief planner also returns `localQueries` (at most 6, each with `lang` and `country`), for the countries and
  languages the story involves plus the article language (sent in the planner prompt). Badly formed entries are
  dropped (`localQueriesOf`), never the reply.
- The first pass interleaves English and local queries (so a spend stop keeps both), at most
  `RESEARCH_QUERIES_WITH_LOCAL_MAX` = 12; without local queries it is the old 6. Gap passes are unchanged.
- `ResearchClient.run(..., locale)` sends `filters: { language, country }`; research-service sets Google `hl`/`gl`
  and SearXNG `language`. Brave gets the same country when it is in the research service `BRAVE_SEARCH_COUNTRIES` list, else `us`.
- The bundle keeps up to 45 sources (was 30) in the same 100,000 characters (half the gateway prompt limit).
- QA: `scripts/qa/live-thread-local-research.mjs` (local only; cancels after research).

## Linear text scans for model replies, fetched pages and the topic (2026-11-29)

Model replies (up to about 130,000 characters), fetched research pages and the topic box (up to 1,000,000 characters)
are hostile input. A regex that re-reads a run from every start position (an end-anchored class like `[.,]+$`, a lazy
`[\s\S]*?` before an anchor, `\s*` on both sides of a body, `\s*:?\s+`, `[^"]+` after an opening quote that can repeat)
costs the square of the run: 2 to 18 seconds of blocked worker per 200,000 characters, over a minute for the citation
marker and 147 seconds for quoted titles in the topic. Replaced by loops with the same results (CodeQL js/polynomial-redos):

- `findCitationMarkers` / `replaceCitationMarkers` (`citation-marker-scan.utility.ts`): `[id]`, `[[id]]` and the CJK
  bracket forms, one pass; `splitCitationIds`; `canonicalCitationText` and `normalizeEvidenceUrl` trim with
  `trim-characters.utility.ts` (`trimStartWhere`, `trimEndWhere`, `trimWhere`).
- `wholeCodeFenceBody` (`whole-code-fence.utility.ts`) behind `stripCodeFence` and `escapeFormatReply`: a fence that
  wraps the whole reply, found from both ends.
- `redactKeyedSecrets` (`name = value` secrets) and `stripUrlQueries` behind `redactSensitiveText` / `toExcerpt`; the
  prefixed key shapes stay regexes (each match ends at its run). The format guard trims a number's trailing dots and commas
  with a loop.
- `findQuotedRuns` (`quoted-run-scan.utility.ts`, quoted titles in the topic) and the repository hint pattern
  `(?:\s+|\s*:\s+)` (`research-queries.constants.ts`): both ran on the whole topic.
- `stripReasoningBlocks` (`reasoning-tag-scan.utility.ts`): `<think>...</think>` blocks, the last closing tag and the
  first opening tag, with the closing tags listed once; an opening tag with no `>` or no closing tag no longer rescans
  the rest of the reply. The `iu` case folding is kept (`ſ` is `s`, the Kelvin sign is `k`).
- A heading line of a model draft is read by `parseHeadingLine` (`format-markdown-scan.utility.ts`), also in
  `limitationsSections` (accepted gaps): the regex it replaced there, `^(#{1,6})\s+(.+?)\s*#*\s*$`, had three overlapping
  blank runs and cost the cube of a line of blanks (5.3 s at 4,000). Never read a heading with a regex.
- A new pattern on such text goes through these helpers or a bounded quantifier. A regex whose tail can fail on the last
  character (`\s*$`, `#*$`, a closing bracket) must be tried on a long run WITH a failing last character; a run that
  ends the text matches at once and hides the cost. Every scan has a spec that runs the old
  regex and the new code on thousands of small generated texts (equal results) and times 200,000 hostile characters
  (budget 500 ms): `citation-markup.linear.spec.ts`, `code-fence.linear.spec.ts`, `redact-excerpt.linear.spec.ts`,
  `research-hints.linear.spec.ts`, `reasoning-blocks.linear.spec.ts`, `accepted-gaps.linear.spec.ts`.
- QA: `docs/qa-evidence/2026-11-29-threads-linear-text.md`.

## A model is picked from the chat dropdown, never typed (rules/71)

A setting here that names a model is chosen in the UI with the chat dropdown (`ModelPicker`), never a text box or a
list built by the screen, and the route that saves it checks the model against the connector catalogue, not only its
shape. Steps: [`skills/pick-a-model-with-the-chat-dropdown.md`](../../skills/pick-a-model-with-the-chat-dropdown.md).

## Account deletion (2026-12-12)

`AccountDeletionRepository.applyDeletion` records the tombstone first, then deletes the owner's jobs in batches of 20 (500
batches at most; jobs left fail the event). It always erases, also when the tombstone already exists: auth re-publishes the
same `user.deleted` event at +1 h and +24 h (`round`) to catch a job a request still in flight created. Never make a repeat
a no-op again. A new table with an owner id belongs in this repository, with a test.

## Admin-tunable settings live here (rule 76, ADR-295, ADR-300, 2026-12-12)

[Guide](../../docs/04-backend/service-guide-thread-generation.md#admin-tunable-settings-rule-76-adr-295-adr-300). First service on the shared package
`@claw/shared-settings-nest`: `modules/tunable-settings/` holds the registry, the actor resolver, the exception factory and one wrapper module.

- **`thread-generation.ownerMaxRunning`** (2, 1 to 3, dangerous, live, default on failure) replaces `GENERATION_OWNER_MAX_RUNNING`. Read it only through
  `effectiveOwnerMaxRunning(reader)` (`min(setting, GENERATION_OWNER_CAP_CEILING)`, an `invariant(math)` of half a replica): `findDispatchable` binds it
  as a SQL parameter and `claim` compares it, both from the same reader. Never put the number back in a constants file or in the SQL text.
- **Lowering never kills a running job**: only a new claim reads the cap; a deferred claim stays QUEUED, is counted in
  `claw_threadgen_claim_deferred_total` and is re-published by the sweep.
- A scope is lowercase letters, digits and hyphens, so the key is `thread-generation.ownerMaxRunning` and the page `/admin/settings/thread-generation`.
- Routes are `/api/v1/admin/thread-generation/tunable-settings` (ADMIN, `ADMIN_SYSTEM_VIEW` to read, `ADMIN_SETTINGS_MANAGE` to write); nginx needs its own
  location for that prefix. `GET /api/v1/metrics` is internal only (`modules/metrics`).
- Specs that build `GenerationJobsRepository` pass `...repositoryDeps()` (`repositories/__tests__/support/repository-deps.helper.ts`): a real reader over
  the registry and a fresh metrics service.
- Migration `20261212140000_tunable_settings` is additive and idempotent; the actor columns are opaque ids with no foreign key. Rollback: `DELETE` the key.
