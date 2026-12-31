# Live Service

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../rules/65-akinator-runs-on-every-change.md)).**

Owns Live Intelligence: shared analysis of a live stream (captions, summaries, highlights, translations), the per-viewer
sessions and coverage, the hybrid usage billing and the versioned admin policy. Port 4022, database `claw_live`, route
`/api/v1/live`. It does not own chat, auth or payment data; it calls those services over HTTP and never crosses a
database boundary.

Contract: [live-intelligence-architecture](../../docs/03-architecture/live-intelligence-architecture.md) (when code and
this file disagree, fix one in the same change) - decision:
[ADR-221](../../docs/13-adr/adr-221-live-intelligence-shared-live-stream-analysis.md) - product:
[live-intelligence-spec](../../docs/02-business-product/live-intelligence-spec.md) - guide:
[service-guide-live](../../docs/04-backend/service-guide-live.md).

> **Migrations, VERY STRICT:** `deprecated-prisma7-migrations/` is REFERENCE ONLY: never used, run, edited, added to,
> copied or named by a script (old migration names below are that history). Change `prisma/contract.prisma`, then
> `npm run migrate:dev -- --name x` (`prisma/migrations/app`). [Rule 52](../../rules/52-every-schema-ships-a-migration.md), [ADR-360](../../docs/13-adr/adr-360-every-service-runs-on-prisma-8.md).

## What it owns (built, dev-stack verified 2026-11-22, not deployed)

- **Foundation.** `GET /api/v1/health` (public); Zod `AppConfig` (`LIVE_DATABASE_URL`, `REDIS_URL`, `RABBITMQ_URL`, the AUTH,
  CHAT, CONNECTOR, FILE and FILE_GENERATION URLs, `INTER_SERVICE_AUTH_TOKEN`, `JWT_SECRET`, `LIVE_ALLOW_HTTP_SOURCES`,
  `LIVE_WORKER_MAX_CONCURRENCY`, `LIVE_TWITCH_CLIENT_ID` (empty = Twitch server pull off), `LIVE_ROLE` (see the next section), optional `ENCRYPTION_KEY`); global `AuthGuard`, `SessionRevocationGuard` (ADR-112), `RolesGuard`, `ThrottlerGuard`;
  `PrismaService` and the global ioredis client (`LIVE_REDIS_CLIENT`). Migrations `20261122000000_live_init` and `20261122120000_live_platforms_capture` (platforms, capture) and the
  idempotent seeder `prisma/seeders/live-policy.seeder.cjs` (policy version 1 only when the table is empty).
- **sources** - `POST /live/sources/resolve` (the platform registry: `constants/platform-registry.constants.ts` plus one
  parser per platform, 15 platforms plus 24 host-matched ones in `constants/video-platforms.constants.ts`, parsing
  only except the server-pull and recorded-video probes and the one Facebook share-link redirect `ShareLinkService` follows), the HLS proxy (`GET /live/streams/:streamId/hls/p` and `/hls/:file`), the
  SSRF guard (`source-url-guard.service.ts`), the fetcher and the fixture broadcaster (a looped recording served as a
  local HLS window; real source, nothing mocked).
- **A run never stays alive with nothing to do it.** The reconciler ends a run whose worker cannot be built
  (`RunLifecycleManager.abandon`: FAILED with a safe reason, STOPPED if already stopping) and stops a live run older
  than 60 s that no open session holds (`stopViewerless`). A new way to create a run keeps both true.
- **processing** - `BROWSER_CAPTURE` runs read the viewer's tab audio from the Redis list `live:capture:<runId>`
  (`workers/capture-chunk-source.ts`), never the source; `SERVER_PULL` runs pull the resolved playlist (Twitch token or yt-dlp URL,
  re-resolved after a failed playlist fetch, at most once per 30 s); every other run pulls HLS. One run per processing key with a DB lease and generation fence (`run-coordinator`,
  `fenced-run-writer`), `run-reconciler` (recovers stale leases), `run-worker` (chunked STT through file-service),
  and the `transcript`, `summary`, `translation` and `vision` managers. Model calls go through connector-service.
  Caption latency is recorded on STT `LiveProviderCost` rows as speech end to speech reply (`latencyMs`).
- **realtime** - SSE `GET /live/sessions/:sessionId/stream` with `Last-Event-ID` replay over the Redis event bus.
- **sessions** - `POST/PATCH/DELETE /live/sessions`, the browser-capture audio route `POST /live/sessions/:id/audio`
  (`live-capture.controller/service/manager/repository`; raw `audio/wav` parser mounted in `main.ts` for that path only; every chunk is scanned through file-service before it is queued, see "Every byte path is scanned"), heartbeat, approve-credits, presence, coverage, the reaper (detaches
  a session whose heartbeats stop) and the `sendBeacon` close (`POST /live/sessions/:id/close`, `@Public()`, signed close
  token); `GET /live/usage`.
- **billing** - 60 s blocks: free seconds first, then paid only after approval. Paid blocks are priced by the policy
  and sent to auth-service as `fixedCostMicroUsd` (auth `FIXED_PRICE_SURFACES`, zero tokens and units); one 60 s grace per
  exhaustion episode. **Waiting is free (2026-12-10):** bill only while `lastWorkAt` is fresh and the lease live, from
  `workingSince`; never from `lastCommitAt` (it moves on every renewal). A new worker path that delivers results calls
  `FencedRunWriter.recordWork`. **Delivered usage is never dropped:** every paid fixed-price charge writes a
  `live_owed_charges` row in the same transaction as its ledger row, closed when auth confirms; the collector retries it
  until collected. **After 30 days it is forgiven** (owner 2026-12-11): kept as `FORGIVEN`, never collected, logged as a
  count only; every write to a row must require `settledAt: null`. A new path that stops, closes or switches a session
  never zeroes `pendingSeconds` it could not settle for an outage. Service guide "Waiting is free, and delivered usage is
  always collected".
- **history** - `GET /live/history`, `/history/:id/events`, `/events/:id/versions`, `POST /history/:id/export` (PDF, Markdown,
  TXT). PDF is rendered by file-generation `POST /api/v1/internal/file-generations/render-pdf`. The download header is built with `contentDispositionHeader` from `@claw/shared-utilities` (rules/07 §8), never by hand.
- **enhance** - `POST /live/events/:eventId/enhance` (estimate first, then `confirm=true`, user-picked model, idempotent).
  The model call goes to chat `internal/chat/generate` under `PaygSurface.LIVE_ENHANCE` (token-priced). Never send it
  as `LIVE_INTELLIGENCE`: that surface is fixed-price and refuses token calls, so Enhance never worked until
  2026-11-29. chat applies the plan's send gate to `LIVE_ENHANCE`. An answer with no `costMicroUsd` (chat did not
  confirm the charge) is stored with a token-priced `live_owed_charges` row; the collector reads the wallet record before
  it takes anything. A new token-priced call that delivers before its charge is confirmed does the same.
- **deletion** - `DELETE /live/history` and `/history/:sessionId`, the `user.deleted` consumer, and the orphan-run
  sweeper (every 300 s, Redis lock, 20 runs a pass: tombstones finished runs that no session or coverage references).
- **admin and policy** - `GET /live/admin/overview`, `POST /live/admin/runs/:runId/stop`, `GET/PUT /live/admin/policy`,
  `POST /live/admin/policy/rollback` (every change is a new immutable `LivePolicyVersion`).

## Highlight Studio contracts and LIVE_ROLE (2026-11-29, work package 1)

Highlight Studio lives in `src/modules/highlights/` (16 `@Global()` sub-modules that talk through `contracts/` and the
ports each provides; `highlights/shared/` holds what several of them use: the error filter and its HTTP codes, the
upload view and the caller's plan lookup). A contract change is a deliberate integration step. Tables are `highlight_*`
in `claw_live` (migrations `20261129200000_highlight_studio`, `20261129210000_highlight_contract_fixes`,
`20261129220000_highlight_spend_reservations`, `20261130000000_highlight_tombstone_failure_code` and, for the judge fallback, `20261202120000_highlight_pick_replacements`). Decision:
[ADR-237](../../docs/13-adr/adr-237-highlight-studio.md).

- **`LIVE_ROLE`** = `api` (default) | `highlight-worker` | `all` (dev). `api` and `all` run Live's background work (run
  reconciler, session reaper, orphan sweeper, the `user.deleted` consumer); `highlight-worker` runs none of it. The
  Highlight engine and the work-volume sweeper run for `highlight-worker` and `all` only; YouTube OAuth, the uploader and
  the retention row sweeper for `api` and `all` only. `api` and `all` boot `AppModule`; `highlight-worker` boots its own
  root module (`app/highlight-worker.module.ts`: no HTTP server, no RabbitMQ, no Redis, no class that holds a key). The
  predicates are in `common/utilities/live-role.utility.ts`, the table in `common/enums/live-role.enum.ts`. A container
  with no `LIVE_ROLE` is `api`, never the engine.
- **The worker holds no platform secret** (it runs untrusted decoders). Its only secret is `HIGHLIGHT_WORKER_TOKEN`; it
  refuses to boot with any name in `HIGHLIGHT_WORKER_FORBIDDEN_ENV` or with the database owner URL. Every paid or
  keyed call goes through the gateway in the API role (`highlights/gateway`, adapters in `highlights/worker`); the API
  supplies user, price, surface, models, prompts and policy, and checks the running job and its lease. The worker
  connects to Postgres as `claw_highlight_worker`: **a worker query on a new table or column fails until it is added to
  `gateway/constants/highlight-worker-grants.constants.ts`**. A new worker provider also goes into
  `highlights/worker/highlight-worker-pipeline.module.ts`. Full text: service guide "Worker isolation".
- **The worker has no route out (production, 2026-11-30).** It is on two internal Docker networks only and reaches
  `live-service`, `highlight-db-relay` (bytes to `pg-live:5432`) and `highlight-egress` (the public-only proxy,
  `HIGHLIGHT_EGRESS_URL`, required), and on a third internal network, `claw-highlight-scan`, whose only other member is
  the upload scanner `highlight-clamav` (below). **A new outbound call from a worker provider must go through the injected
  `EGRESS_UPSTREAM`** (see `EgressProxyService` and `ShareLinkService`): a plain `fetch` or DNS lookup fails there
  and works in development, which is not isolated. A new network, or anything added to one of the
  `claw-highlight-*` networks, is a security change: `tools/__tests__/highlight-worker-network.test.mjs` pins the
  members, and `scripts/qa/highlight-worker-network-proof.mjs` proves it with real containers (highlight worker
  runbook, "Network boundary").
- **Shutdown.** `main.ts` uses `forceCloseConnections: true` and `enableShutdownHooks(['SIGTERM', 'SIGINT'])`: open SSE
  streams no longer hold the HTTP close. Release leases in `onModuleDestroy` or `beforeApplicationShutdown`, never in
  `onApplicationShutdown`.
- **A link's length (ADR-273).** Only `HIGHLIGHT_MEASURED_DURATION_HOSTS` are measured when the page states none (finished
  HLS playlist through the run's egress guard, or Instagram's media link); everywhere else no length means refused.
  ACQUIRE holds the file to a measured figure before any charge. Never measure by reading media bytes (rule 73).
- **Stages run in phases.** `UnitSpec.phase` (stored in `highlight_work_units.phase`): phase k+1 starts only after every
  phase-k unit ended; `planPhase` plans later waves from earlier results (RESEARCH: identify, query:N, brief; CANDIDATES:
  window:N, merge). JUDGE has `maxFailedUnitRatio` 1; its handler enforces at least `minJudgeModels` picks that each
  finished 90% of their own batches or lost at most one of them (a pick that judged nothing never counts), so one
  provider error does not fail a paid job. FINALIZE belongs to the jobs package. A duplicate stage fails boot; a missing stage only disables
  the engine (`GET /health` reports `highlights: "degraded"`).
- **Money.** Every priced call first `ChargePort.reserveSpend` (atomic per job, checks `charged + open reservations + next`),
  then `settleSpend`; an undisclosed cost counts at its reserved maximum. A picked-model call is stored in
  `highlight_model_calls` under its request id before it returns, and a repeated request id returns that record without
  calling chat. Analysis charge keys name the source range (`hl:<job>:analysis:<start>-<end>`); one OBSERVE unit is one block.
- **YouTube quota days** are Pacific dates from `highlightQuotaDay` (contracts), one row per project day and one per user
  day (`highlight_youtube_user_quota_days`, no foreign key, so deleting a job never lowers a user's count).
- **`user.deleted`** has one subscriber (`AccountDeletionConsumer`). `DeletionService.handleUserDeleted` deletes Live data,
  then calls the optional `HighlightUserPurgePort` (retention provides it); a missing port changes nothing, a throwing
  port fails the event after Live's work is committed so the broker retries. The same event is delivered again at +1 h and
  +24 h (`round`): every step is idempotent. After the sessions it anonymises metering (`anonymiseAccountRecords`), deletes
  the user's own `PRIVATE:`/`SUMMARY:` streams (`deleteOwnStreams`) and the user-keyed Redis counters (`userRedisKeys`);
  Highlight's purge ends with `anonymiseUserRecords`. A new table with a user id must be added to one of these, with a test.
- **The gate (lead decisions 2026-11-29, binding for the routes).** `HIGHLIGHTS_USE` (every user holds it) never opens the
  feature alone. `featureEnabled: false` or `killSwitch` blocks NEW work (probe, estimate, create, resume, re-render,
  publish) and stops running jobs; a user's OWN job reads, clip downloads (media tokens) and deletes stay allowed so people
  can take their clips. `plans[slug].enabled: false` blocks creating new jobs only. `GET /highlights/config` always
  works. A plan slug with no row is refused.
- **Billing and models (work package 4, built, not run live).** `highlights/billing` provides ChargePort and EstimatePort,
  `highlights/models` the ModelGatewayPort. Rules that must not be broken:
  - auth reuses only an OPEN hold, so `withFixedCharge` reads `highlight_usage_charges` first and writes the ledger row
    BEFORE it finalizes. A replay runs the work, charges nothing and settles a hold a crash left open. Never take a second
    hold because a finalize was not confirmed: only `LiveOwedCollectManager` may, after auth's wallet record says twice,
    10 minutes apart, that nothing was debited.
  - One `highlight_spend_reservations` row per reservation (migration `20261129220000_highlight_spend_reservations`;
    `active_key` unique while open). A new claim (new `generation`) closes the old rows before its next reservation, and a
    sweep (60 s, api and all, because the worker holds no billing route) closes rows of jobs with no lease: a FIXED row releases its hold and counts 0, a MODEL
    row counts its `highlight_model_calls` record, and 0 without one (a pick is charged only after its record exists,
    ADR-250). A holder whose generation moved on cannot write a charge.
  - A hold older than 12 minutes is released and retaken before finalize (auth reclaims at 15).
  - One pricing function (`highlightCallMaxMicroUsd`: 3 characters a token, 2,000 tokens an image) sizes the spend
    check and the estimate. It must stay at or above chat's hold (4 characters, the same image figure), or a charge could
    pass the reserved maximum. The estimate's call plan is the contract `contracts/constants/highlight-model-call.constants.ts`
    (call sizes, shortlist, request id bound, repair instruction); judge and copy calls must stay inside it.
  - `reserveModelSpend` is on `ChargePort`; the model gateway sees billing only through the contract ports
    `HighlightModelSpendPort` and `HighlightCallPricingPort`. A meter that cannot answer is
    `HIGHLIGHT_BILLING_UNAVAILABLE` (503, retried), never `HIGHLIGHT_CAPACITY` and never a pause. A chat `QUOTA_*`
    refusal pauses the job with `TOKENS` ([ADR-257](../../docs/13-adr/adr-257-highlight-jobs-use-the-daily-token-allowance.md)); `CREDITS` is the wallet only.
  - `withFixedCharge(charge, work, dueFor)` reserves and holds the whole price and settles what `dueFor` says is due for
    the work, never more than the hold. auth finalizes `min(stated, held)`.
  - **Free: ClawAI pays the picks (owner 2026-11-30).** The job's pinned plan decides
    (`isHighlightPlatformPaidPlan`): `HighlightPlatformPickManager` calls chat with `platformPaid: true` (no wallet; chat
    reads and counts no token quota, live does it, ADR-257), re-admits the pick on every call, stops at the daily budget and at 3 dials per
    request id, records `highlight_provider_costs` (`pick:<id>#…`), **pauses only on an empty token window (`TOKENS`)** and never touches
    `charged_micro_usd`. Free picks may be any provider the Free plan allows (admission: exposure, own published price,
    plan and cost class; chat re-checks); Free picks are capped at `minPickedModels`; the estimate shows Free nothing.
    Keep paid billing on the chat path.
  - **A user is shown `walletChargeMicroUsd` only** (auth ledger via `POST internal/credit/job-debits`, null when
    unreadable). `chargedMicroUsd` includes reserved maximums: never label it spend.
  - chat's 402 `PAYG_PRICING_UNAVAILABLE` and `PAYG_MODEL_UNPRICED` are OUR faults: retried / refused, never a pause.
  - Picks need the plan (PRIMARY and COMPARE, cost class), exposure and a published price (a stand-in rate is refused).
    The picker asks `POST /highlights/models/eligibility`, which is this same admission.
    An invalid pick reply is asked for once more (`<requestId>:repair`). Platform calls stop at
    `platformDailyBudgetMicroUsd`; a call of unknown cost counts 50,000 micro-USD there, never zero.
  - **A pick that cannot answer is replaced, not failed ([ADR-255](../../docs/13-adr/adr-255-a-failed-judge-is-replaced-not-failed.md), 2026-12-02).**
    `HighlightPickFallbackManager` (API role, in front of `HighlightPickedCallManager`; JUDGE and COPY both go through
    it) swaps the model for the rest of the job when the failure is the pick's own (`HighlightModelFailure.pickFault`:
    chat's provider/model codes in `HIGHLIGHT_CHAT_PICK_FAULT_CODES`, or an unusable reply after the repair). Up to 2
    replacements, each under its own request id (`<id>:f1`, `<id>:f2`; the id bound is 118), recorded in
    `highlight_pick_replacements` (no worker grant). Never swap for a plan refusal, wallet or quota (still a pause), our
    meter, a spent budget or an outage of chat, auth, the catalog or a price: an unreadable fact is TRANSIENT, never
    "no model". Candidates: the pinned policy's text chain (vision chain first for a seeing pick), then other EXPOSED
    chat models of connector-service; each passes `HighlightModelAdmissionManager`; never a model of another pick or
    replacement, never a DOWN connector; a seeing pick gets only a seeing replacement. Free: platform-paid inside the
    existing budgets, cheapest first. Billed: never dearer than the model that failed (`maxCallMicroUsd` at this call's
    size), so the approved estimate holds. Nothing left: the unit ends at once (REFUSED with the failure code), the stage
    fails with `HIGHLIGHT_MODEL_QUORUM` only if too few picks finished. A unit answered by a replacement is DEGRADED, its
    votes carry `details.answeredBy`, and the job view's `models[]` shows the real model with `replacedFrom`. A new
    failure code that means "the pick failed" goes into `HIGHLIGHT_CHAT_PICK_FAULT_CODES` and
    `models/__tests__/highlight-pick-fault.spec.ts`; the chain proof is
    `selection/__tests__/highlight-pick-fallback-chain.spec.ts`.
  - **Highlight jobs use the user's daily token allowance ([ADR-257](../../docs/13-adr/adr-257-highlight-jobs-use-the-daily-token-allowance.md), 2026-12-02).**
    The counter is auth's quota window and live adds none. The rule is chat's: the user's judge and copy picks count
    the provider-reported input plus output, thinking included (ADR-357), usable replies only (an unusable one counts 0);
    platform calls (research, sheets, speech) never. A **billed** pick is checked and counted by chat (`HIGHLIGHT_MODELS` is
    a plan-gated surface, counted at CHARGE): live adds nothing there or it counts twice. A **Free** pick goes through
    `HIGHLIGHT_TOKEN_METER_PORT` (`highlights/tokens`, API role only): hold the call's largest size before each dial
    (auth `reserve`, atomic on the day), `settle` (auth `finalize`) once the reply is recorded and usable, `release`
    otherwise. Auth's three calls have no idempotency key, so `highlight_token_holds` (one row per attempt id, no foreign
    key, no worker grant) is written BEFORE each call and only the winner of a conditional update calls auth: at most once,
    never twice, never free. A meter that cannot answer is `HIGHLIGHT_BILLING_UNAVAILABLE`, never a pause. An empty
    window pauses with `TOKENS`; a new job on an empty window and a resume of a `TOKENS` pause answer 409
    `HIGHLIGHT_DAILY_TOKENS_EXHAUSTED` (administrators and unlimited plans never; `highlightTokenGateError`). The estimate
    carries `dailyTokensEstimate`. A sweep (60 s) settles or gives back abandoned holds; deleting a job gives its holds
    back. Never hold for a billed pick, never add a counter. Size every hold and quote of a
    pick with `highlightPickMaxOutputTokens`: the user pays for thinking (ADR-357).
    **Billed picks of one user run one at a time** (ADR-257 amendment, 2026-12-03): `HIGHLIGHT_PICK_LEASE_PORT`
    (`highlights/tokens`, Redis `highlight:pick-lease:<userId>`, TTL 12 min, wait at most 10 min) is held by
    `HighlightPickedCallManager` around each billed dial and around the charge of a replayed pending reply, so chat's
    window check and its count at CHARGE cannot interleave with another Highlight pick of the user. A turn that cannot be
    had is TRANSIENT (retried), never a pass. A pick re-reads its stored reply after getting the turn. Free picks never take
    it. A chat message of the same user can still pass the same room (as two chat messages can). A call whose job was
    stopped before the send answers `NOT_SENT` (no phantom cost row). Never hold the turn across the unit or the job.
  - **An unusable reply is never charged to the user ([ADR-250](../../docs/13-adr/adr-250-unusable-model-replies-are-the-platforms-cost.md)).**
    Billed picks send chat `settlement: "CALLER"`: chat holds and charges nothing. Usable: record with
    `pending_settlement` FIRST, then `generate/settle` CHARGE, then settle the job reservation
    (`settleRecordedModelSpend`). Never add a path that charges before the record, or that charges a reply live cannot
    use. Unusable (parse or schema fail, empty, blocked, cut off): book it, RELEASE, count 0. A lost or failed call
    counts 0 for the user.
  - **What the platform pays is bounded and kept.** Each billed dial writes `highlight_provider_costs`
    (`absorbed:<chat id>#…`) before it is sent and deletes it once the user paid or nothing was dialled; unpaid rows
    carry `absorbed_user_id` / `unusable_reply` (the worker role may write neither). Limits:
    `models/constants/highlight-absorbed.constants.ts` (a pick stops for a job at 4 more unusable than usable, or 8; 3 unpaid dials a request id).
    **ADR-305:** the user's daily unpaid limit is the policy setting `unpaidDailyLimitMicroUsd` (default 1 USD, admin plan exempt) and never fails a job: over it the call goes to the platform-paid path. A reply cut off by our output limit is asked once more with twice the room and is booked with no strike against the model, still attributed to the user for the books (`HIGHLIGHT_MODEL_REPLY_CUT_OFF`). A failed job stores `failure_reasons` (stage, code, side, pick, count); the side table is `highlightFailureSideOf` in shared-types. `NOT_SENT` and `ENTITLEMENTS_UNAVAILABLE` use up nothing.
    Deploy chat before or with live: an older chat refuses `settlement`.
- **Two production containers, one image** (`live-service` `LIVE_ROLE=api`; `highlight-worker` `LIVE_ROLE=highlight-worker`,
  2 CPUs, 3 GiB, no swap, pids 256, no port). The worker writes its heartbeat file
  (`highlights/work/.heartbeat` under the data root) every 10 s; the healthcheck fails when it is older than 60 s.
  Runbook: the highlight worker runbook (ships with the worker).
- **QA:** the corpus and runner for "more than 10 videos on different platforms" are
  [highlight-studio-test-corpus](../../docs/09-testing/highlight-studio-test-corpus.md) and
  `scripts/qa/live-highlight-studio.mjs` (local stack only; it stops with exit 2 until the routes exist).
- Notifications carry counts only, never a title (the email and bell copy is fixed).
- **Json columns written by a model are read through the schemas in `contracts/schemas`** (research brief, observation
  events, candidate evidence and details, vote details) with `safeParse`; a failure means "absent". Every free-text field
  is built with `highlightPlainText(max)`: the length is checked BEFORE the link and markup scan, because zod runs a
  refinement even after `.max()` failed. `MARKUP_PATTERN` (`common/utilities/plain-text.constants.ts`) bounds its repeats
  like `LINK_PATTERN` (a longer tag or link stays as text); before that, a pump with no closer (`<a<a<a`, `[[[[`) took
  seconds. Still bound text before `carriesLinkOrMarkup` or `withoutLinksOrMarkup` reads it. The brief is also capped at
  `HIGHLIGHT_BRIEF_MAX_BYTES` (UTF-8 bytes of its JSON). The stored clip explanation has its own contract schema
  (`contracts/schemas/highlight-clip-explanation.schema.ts`), read by the clip view and by auto-upload.

## Highlight Studio engine and stream (2026-11-29, work package 2: built, tested on fakes and on a temporary Postgres database; no live boot)

- **Lease.** 60 s lease, a 10 s heartbeat on its own timer, and a reconcile pass every 5 s that fails expired pauses,
  reads the ACTIVE policy and claims jobs (cancels and deletions always, work only while the feature is on, at most
  `workerSlots`). A claim bumps `generation`, the fencing token every worker write names, and **every release bumps it
  again**, so a handler that is still running can write nothing. A lost lease aborts the job; never write around the
  fenced writer.
- **A closed gate holds jobs.** The kill switch, `featureEnabled: false` or an unreadable policy stops running jobs and
  keeps them for later; it does not fail them (reversible by design). Cancel and delete still run.
- **Retries.** A unit that throws a `HighlightError` (a busy reservation's `HIGHLIGHT_INVALID_STATE` included) is retried
  with backoff (10, 60 s, three attempts); `HighlightLeaseLostError` aborts. A retry that means a dependency did not
  answer (`HIGHLIGHT_OUTAGE_ERROR_CODES`, a network failure or an unreachable worker gateway) gets
  `HIGHLIGHT_MAX_UNIT_OUTAGE_ATTEMPTS` (8: then 300 s waits, about 26 minutes), the limit being
  `highlightUnitAttemptLimit(errorCode)`; a stage handler must use it, never a bare 3, to decide a last try for a
  pick (ADR-250). A `FAIL` with `endsStage` fails the stage at once and starts no more of its units. Five claims with no committed write fail
  the job with `HIGHLIGHT_POISON`. A DONE unit that used a fallback is marked `error_code = DEGRADED` and its stage ends
  DEGRADED. A stage's error code is shown to the user only when the stage is FAILED.
- **Shutdown** aborts every run in `onModuleDestroy`, waits at most 20 s and releases the leases.
- **Heartbeat file** for the worker healthcheck: `highlights/work/.heartbeat` under the data root.
- **Stream** (`GET /highlights/jobs/:id/stream`): the caller's own job only (a foreign id is a 404), ten streams a user a
  replica, a 15 s heartbeat and an ownership recheck every 10 s. A `job.snapshot` frame replaces the client's state; the
  published frames after it are replayable from `Last-Event-ID`.

## Highlight Studio control (2026-11-29, work package 3: built, tested on fakes, not run live)

- **Routes** (`highlights/jobs`, `highlights/admin`): `GET config`, `POST estimates`, `POST|GET jobs`,
  `GET|DELETE jobs/:id`, `POST jobs/:id/{cancel,resume,rights}`, `GET jobs/:id/clips`, `PATCH|DELETE clips/:id`, and
  under `admin` (`ADMIN_HIGHLIGHTS_MANAGE`) `overview`, `jobs`, `jobs/:id/stop`, `GET|PUT policy`, `policy/rollback`.
  The stream, probe, media and YouTube routes belong to other packages. Every `/highlights` user route needs
  `HIGHLIGHTS_USE`; every query is owner-scoped and a foreign id is a 404. `GET jobs` also takes optional
  `scope` (`ACTIVE` | `PREVIOUS`, the owner-facing tabs) and `search` (title substring, a link's platform name,
  a status word in any app language, or a word for "uploaded file"); absent scope or search keeps the pre-existing unfiltered list. `HighlightErrorFilter`
  (`highlights/shared`) turns a `HighlightError` into its status and `{ message, errorCode }`; the codes are one table
  (`shared/constants/highlight-http.constants.ts`: conflicts 409, limits 429, outages 503, else 422).
- **Gate as built.** Feature off or kill switch refuses estimates, create, resume and rights. Reads, clip edits, cancel
  and delete stay. A disabled plan refuses create only. `GET config` answers even when the policy or the plan lookup
  fails (nothing available, `refusal` says why). A failed plan lookup refuses.
- **Create** needs `Idempotency-Key`. A repeat returns the first job before any other check; another body is a 409.
  Plan limits (running, per UTC day and month with tombstones counted, stored clip bytes) are read under a per-user
  advisory lock. Disk and `maxActiveJobs` are not checked here.
- **What the monthly limit counts (owner decision 2026-11-30).** Finished, cancelled and deleted jobs count. A job that
  failed because of our error does not. Only the codes in `contracts/constants/highlight-monthly-quota.constants.ts`
  (the chosen video cannot be used, or a pause that was never resumed) count a failed job; **every other code, also one
  nobody classified, counts as ours**. `highlight_tombstones.failure_code` keeps the fact after a delete. The daily limit
  counts every job, which bounds abuse. A new user-caused code goes in that list; leave a doubtful one out.
- **Cancel and delete stop the job's pending uploads** (`PublicationPort.cancelForJob`, best effort; a repeat of a cancel
  that is still stopping does it again). An ended job stops counting against the disk budget by its status: only
  unended jobs reserve (`HIGHLIGHT_RESERVING_STATUSES`), its files still count.
- **Ports of other packages are `@Optional()`.** Without one, the process still boots and new work answers
  `HIGHLIGHT_FEATURE_DISABLED` (`highlight-control-boot.spec.ts`). Keep it that way: Live runs in this process.
- **FINALIZE settles clips only** (a clip with a ready rendition is READY, else FAILED; ready clips take the best
  ranks). It never writes the job status: the engine ends the job from those statuses and sets
  `finishedEventPendingAt`. `HighlightFinishedPublisherService` (api and all) then queues auto-uploads
  (`PublicationPort.enqueueForJob`, so it must be idempotent), publishes `highlight.job_finished` and the notification,
  retries each minute and gives up after a day.
- **Policy** (`highlights/policy`): `highlightPolicySchema` is strict at every level and annotated with
  `HighlightPolicyConfig`. Every number's range is in `HIGHLIGHT_POLICY_BOUNDS`, which builds the schema and is sent
  to the admin editor: change a bound there. The editor mirrors the two-field rules: change both. `defaultPlan` must stay disabled, the `admin` row is required, only `free` may be enabled at
  a zero price, no fixed hold or job approval passes 100 USD. Add a policy key in the type, the schema and the seed
  together. A publish and a rollback each write a new version (the audit record).
- **Deletion and retention** (`highlights/retention`): purge writes the tombstone and deletes rows first (fenced), then
  files and replay. `user.deleted` erases every job at once, then revokes grants; a failed revoke keeps the YouTube
  rows and fails the event. Sweepers run under a Redis lock (rows 300 s, work files 60 s). They remove a job directory
  only when the database says it is dead (tombstone, or ended and past source retention): an unknown directory is
  never removed. Source files are removed only from ended jobs, whatever their `expiresAt` says. Expired pauses are
  the engine's.
- **Results last 4 hours (ADR-249; 2 until 2026-12-02).** `clips_expire_at` = finish + the pinned version's `resultRetentionHours`
  (default 4). From then on every read, link, edit and upload refuses (`isHighlightResultsExpired`; never compare
  dates by hand), and `HighlightResultWipeService` (30 s, at start too) blanks the rows and deletes the files, keeping
  the job, money and audit rows. **A new column or table holding generated text goes into
  `HighlightResultWipeRepository` and the pg spec.** Never reuse a result between jobs: getting one again is a new,
  charged job. Full text: service guide "Results last 4 hours".
- Untrusted text readers have a time-budget spec (`jobs/__tests__/highlight-hostile-input.spec.ts`); the two-user matrix
  runs the real modules over HTTP (`jobs/__tests__/highlight-routes-access.spec.ts`).
- **Plan limits are policy data and public (ADR-256, 2026-12-02).** Jobs a month: Free 10, Starter 20, Plus 40, Pro 80,
  Team 150, Scale 300, trial 10; longest video Free 30 min, Starter 60, Plus 75, trial 30, Pro/Team/Scale unchanged
  (120/240/240). The seeder writes them on a new install; migration `20261202110000_highlight_plan_limits` publishes a
  NEW active version on an existing one (copy of the active config, same lock and version rule as an admin save,
  `created_by` NULL, raise only, no new plan row, idempotent). **A new plan number goes in the seeder AND a new
  migration of the same kind, and the two specs (`highlight-plan-limits-migration*.spec.ts`) keep them in step.**
  `GET /highlights/plans` (`policy/`, `@Public()`, 120 a minute per address, 30 s memory cache, gate `PUBLIC` in
  `route-gates.spec.ts`) lists limits only from the ACTIVE policy and is not behind the feature switch; an unreadable
  policy is a 503 with no numbers, never a cached or stale answer. Add a field to `toHighlightPlanLimits` and the shared
  type together, never a price or a chain. nginx: exact-match location with `Cache-Control: public, max-age=30` on
  success only (restart nginx after editing).

## Highlight Studio YouTube upload (2026-11-29, work package 9: built, tested on a fake Google, never run against Google)

Owner setup (Google console, redirect address, scopes, where to paste the keys, the live test list):
[runbook-youtube-upload-setup](../../docs/11-runbooks/runbook-youtube-upload-setup.md).

- **Routes** (`highlights/youtube`): `GET youtube/accounts`, `GET youtube/{videos,live-streams}?accountId&cursor` (ADR-260, below),
  `DELETE youtube/accounts/:id`,
  `POST youtube/oauth/{start,complete}`, `POST clips/:id/publications` and `jobs/:id/publications` (`Idempotency-Key`),
  `POST publications/:id/{cancel,retry,visibility}`, `GET|PUT admin/youtube-app`. It provides `PublicationPort`.
- **Off by default.** Publishing needs `featureEnabled`, no kill switch, `uploadsEnabled`, an enabled Google app and
  `ENCRYPTION_KEY`. Listing and disconnecting channels and cancelling uploads always work.
- **Never send a video twice.** `videos.insert` has no idempotency key. `bytes_sent = total_bytes` is stored BEFORE the
  last chunk and means "only YouTube knows": from then on the uploader asks the session first, and a gone session, an
  unreadable success or an unknown refusal ends `OUTCOME_UNKNOWN` (never retried on its own; it keeps `active_key`).
  A new session is allowed only before that point, at most 3 per upload, each counted against the quota. If YouTube
  then says the upload is incomplete, every pre-send check runs again before more bytes go out.
- **Spaced publishing (ADR-313, 2026-12-22).** Both publish routes take an optional
  `schedule: { startAt, gapMinutes, times? }`; a clip's time is its override, else `startAt + index * gapMinutes` in job
  order. `HighlightPublicationScheduleService` refuses the WHOLE request (`HIGHLIGHT_SCHEDULE_*`, 400) unless the upload
  is PUBLIC and the sorted times are 1 minute to `youtubeScheduleMaxGapMinutes` apart (default and ceiling 60, per
  request only), the earliest at least `youtubeScheduleMinLeadMinutes` (15) ahead and the start within
  `youtubeScheduleMaxDaysAhead` (30). The upload goes at once as `private` + `status.publishAt`.
  - **Every write of a time goes through `HighlightScheduleRepository`** (transaction + advisory lock per account):
    create (`HIGHLIGHT_SCHEDULE_TIME_TAKEN` when closer than a minute to a pending time of the channel), late move and
    retry. Never write `publish_at` elsewhere.
  - **Read a row's time only through `highlightActivePublishAt`** (null unless PUBLIC). A hidden row keeps `publish_at`
    and gets it back with PUBLIC. The row keeps PUBLIC while YouTube says private before that time
    (`highlightKeptVisibility`: upload answer, processing poll and 30-day refresh).
  - `schedule_hash` never changes and is part of the replay check. Auto-upload is never scheduled.
  - **Late:** an upload within `youtubeScheduleLateLeadMinutes` (5) of its time, or after it, moves to the later of
    `now + lead` and `latest of the channel + schedule_gap_minutes`, and drops its old session (it holds the old time):
    only while the last chunk is unsent, or after it when YouTube answers 308 for fewer bytes than the file. Never on
    any other answer.
  - Rolling back to a build without this publishes queued scheduled rows at once. Specs:
    `highlight-publish-schedule.spec.ts`, `highlight-youtube-schedule.spec.ts`.
- **Fenced.** A claim bumps `generation` (global advisory lock: 2 uploads on all replicas, 1 per channel); every holder
  write names it and every cancel CAS includes `bytes_sent`, so a cancel and the last-chunk mark never both win.
- **A YouTube-link source goes only to the channel that owns the video (ADR-258)**, checked at queue, retry,
  auto-upload and before sending (`HighlightSourceOwnershipService`). Proof = `videos.list` part=snippet through that
  channel's token, `snippet.channelId` must equal the account's channel id; a definite no is
  `HIGHLIGHT_YOUTUBE_SOURCE_NOT_OWNED`, a failed lookup throws (`OWNERSHIP_UNVERIFIED`, ADR-260, or `REAUTH_REQUIRED` for a
  refused token) and the uploader waits: never a silent allow. The result is stored once in `highlight_jobs.source_channel_id`
  (API writes only); the pre-send checks compare it and re-ask only when it is null or another channel's. A source
  filed under another platform with a YouTube host stays `HIGHLIGHT_YOUTUBE_SOURCE_FORBIDDEN`. The job view answers
  `AVAILABLE` for a YouTube-link job only with an ACTIVE connected channel (`ownJob` in `HighlightAvailabilityQuery`);
  since ADR-260 the probe and the job-creation check ask with the same `ownJob: true` for a YouTube link (a non-YouTube
  source is asked exactly as before), so the wizard's auto-upload checkbox appears, and `highlightAutoUploadError` refuses a
  YouTube link only on `SOURCE_IS_YOUTUBE`. The rights attestation is rechecked the same way. Clip text is sent exactly as approved or not at all
  (YouTube counts two quotes for a tag with a space). The three declarations have no default.
- **Auto-upload** (`enqueueForJob`, repeatable): a clip that ever had an upload to that channel is skipped; a BOTH job
  uploads only the portrait file. For a YouTube-link job the ownership proof runs first; a definite no uploads nothing and
  stores the reason in `highlight_jobs.auto_upload_note` (an error code, written by the API role only, ADR-260; the job
  view's `autoUploadNote` carries it only when it is a known code); a lookup that cannot be made throws and the finished
  delivery tries again.
  - **Only clips that passed every check** (`isHighlightAutoUploadable`): the stored explanation parses, verification
    `PASS`, boundary `SOFT`, and no `NEEDS_CONTEXT`, `MISLEADING_CUT`, `MINOR_AT_RISK`, `PRIVATE_INFO`, `GRAPHIC`,
    `SELF_HARM` or `HATE_OR_HARASSMENT` flag. Anything unknown holds the clip; publishing it by hand is unaffected.
  - **At most 5 per job**, best rank first, counted over every automatic upload the job ever queued: a deleted or
    cancelled clip never lets a sixth in.
  - **The visibility the user chose (ADR-270, owner 2026-12-04):** `job.visibility`, PRIVATE when unreadable, queued
    and sent as stored, changeable while queued like any upload. Jobs from before that release were migrated to
    PRIVATE. The marker of an automatic upload is the idempotency key `auto/<jobId>` (a request header cannot contain
    `/`); the view says `isAutomatic`.
- **Own-uploads picker (ADR-260).** `GET highlights/youtube/videos?accountId&cursor` (`HighlightOwnVideosService`, gate
  NEW_WORK in `route-gates.spec.ts`, throttled 30/min): `HighlightYoutubeApiClient.ownUploads` = `channels.list`
  (`contentDetails`, `mine`) -> `playlistItems.list` (one page of 25, `pageToken` = the cursor, bounded pattern) ->
  `videos.list` (`contentDetails,snippet`): about 3 quota units a page. The playlist always comes from the TOKEN's own
  channel (never the request); a video whose `snippet.channelId` is not that channel is left out; a token whose channel is
  not the stored one fails as `REAUTH_REQUIRED`. A foreign or missing `accountId` is `ACCOUNT_NOT_FOUND` (404), a failing
  Google step `HIGHLIGHT_YOUTUBE_FAILED`. Ids and titles are passed through: never logged, never stored (nothing to age out
  under the 30-day rule). Endpoints are constants; specs fake Google through the DI token (`fake-google.ts` has
  `uploads`, `playlistitems`).
- **Past live streams (ADR-260 amendment).** `GET highlights/youtube/live-streams` (same service, gate, query and
  throttle limit): `ownCompletedBroadcasts` = `channels.list` -> `liveBroadcasts.list` (`part=id`,
  `broadcastStatus=completed`; never add `mine`, Google allows one filter) -> `videos.list` with `fields` (3 units).
  Only a `processed` recording of the stored channel with a length. 403 `liveStreamingNotEnabled` is an empty page with
  `liveStreamingNotEnabled: true`, not an error (`fake-google.ts` has `broadcasts`, `livebroadcasts`).
- **OAuth.** PKCE S256; the state is stored as a hash, one pending per user, spent once and only by its user; redirect
  only `https://<CLAW_HOSTNAME>/highlights/youtube/callback`; the consent version is
  `HIGHLIGHT_YOUTUBE_CONSENT_VERSION` in `@claw/shared-types` (change it with the consent text in every locale). Never
  revoke when another user holds the channel: revocation ends the whole grant. The reconnect notification links to
  `/highlights?panel=youtube`.
- **Scopes** `youtube.upload` (insert) and `youtube.readonly` (own channel AND upload processing status). They cannot
  change a video after upload (`videos.update`), delete one or upload captions.
- **Experimental `youtube.download` (owner 2026-12-02, ADR-237 addendum).** Google's console offers it; its published
  API definition does not list it and no published method accepts it. The optional policy switch
  `youtubeDownloadScopeEnabled` (in `HighlightPolicyAddedSwitches`, absent = OFF, never seeded or migrated) adds it to
  the sign-in request as an OPTIONAL extra (`highlightRequestedScopes`); off, the request is byte-for-byte unchanged.
  `highlightScopesGranted` checks only the two required scopes, so a user who unticks it still connects. The granted
  list is already stored in `highlight_youtube_accounts.scopes` (no migration); the account view carries
  `downloadScopeGranted`. After a connect that granted it with the switch on, `HighlightGoogleOauthClient.tokenScopes`
  makes ONE POST to the token check (`tokenInfoUrl`, token in the body, never an address or a log; failure never fails
  the connect) and only `download permission check verified=<boolean>` is logged. Nothing else calls Google with it:
  never build a download path, never call an unpublished address with it. Specs: `highlight-youtube-download-scope.spec.ts`,
  `highlight-policy-download-scope.spec.ts` (includes "written by no migration").
- **Secrets** are sealed with `encryptWithAad`, each bound to its row; access tokens stay in memory. The one sealer is
  `HighlightSecretSealerService` (`highlights/shared/services/highlight-secret-sealer.service.ts`, moved from the YouTube
  folder in ADR-302); it also seals the paid fetch service's API key (`highlight_source_fetch_config.api_token_cipher`,
  write-only, API role only). Google bodies,
  tokens, codes and session URLs are never logged. Endpoints are constants (specs override the DI token).
- **YouTube data ages out (policy III.E.4, 30 days).** A stored `video_id` is re-read weekly and deleted when YouTube
  no longer lists it or after 25 days unconfirmed (`HighlightYoutubeVideoDataService`); deletion runs also without
  `ENCRYPTION_KEY`. `video_id_removed_at` keeps the upload from ever being resent: test
  `wasHighlightVideoReceived`, never `videoId` alone. Any new column holding YouTube API data needs the same rule.
- **Grant upkeep.** A disconnect deletes the channel's uploads at once; a failed revoke keeps a `REVOKED` row (there
  `last_verified_at` = disconnected at, `refresh_lease_expires_at` = next try) for at most 6 days (deletion is due
  within 7). Channels are checked
  weekly and disconnected after 25 days without a good check. Never throttle that check on `updated_at`: every token
  refresh writes the row.
- **A refusal that only the admin can fix is `HIGHLIGHT_YOUTUBE_NOT_CONFIGURED`** (`invalid_client`, or
  `accessNotConfigured` when the YouTube Data API is not enabled), at the code exchange and at the channel read.
- Specs: `youtube/__tests__` (the real module over HTTP against `support/fake-google.ts`, on a fake database).
  `highlight-youtube-rehearsal.spec.ts` is the whole launch journey; with `HIGHLIGHT_PG_SPEC_OWNER_URL` (a THROWAWAY
  migrated database; it deletes the YouTube rows and refuses `claw_live`) it also runs on real Postgres and proves the
  locks and conditional updates (two tests fail with the advisory locks removed). Run it after any change to a
  repository here. Google is faked only by overriding the DI token in a spec: never add a setting that can move it.

## Highlight Studio TikTok posting (ADR-314, 2026-12-22: live; only "Only me" posts have worked, public posting waits for the audit)

`modules/highlights/tiktok`. Setup: [runbook](../../docs/11-runbooks/runbook-tiktok-publish-setup.md). Off until the
Highlight feature is on AND an administrator enables a configured app (`PUT highlights/admin/tiktok-app`).

- **ClawAI is the scheduler.** The publisher ticks every 15 s in the publishing role: recover dead leases, re-plan,
  check statuses, send at most one due post per account, delete what is finished.
- **`PULL_FROM_URL` only.** TikTok downloads `media/tt.<claims>.<hmac>` (one post, one attempt, expiring) through the
  media route, so the token is redacted like a download token. Never log it.
- **The held file is a hard link** `clips/.tiktok-holds/<postId>.mp4`, inside the clips volume. The row is written
  first, then the file. Held at most `tiktokScheduleMaxHoldHours`; deleted when published, failed, cancelled,
  disconnected, or orphaned. After `PUBLISHED` only the files of the posted rendition go, and only if it still points
  at the held `asset_id`, no other post of it waits and no YouTube upload of it waits or can be retried. Expire the clip
  only when no other rendition is pending or ready and no edit is running.
- **The 60-minute rule is per TikTok account, across requests.** Times are written only under the account's advisory
  lock and only as `planHighlightTiktokTimes` says (gap ceiling, 1 minute apart, daily cap rolls over, an outage moves
  the whole queue later, never a burst). Never write `publish_at` elsewhere.
- **Never twice.** Claim (lease + generation), then `markAsking` BEFORE `init`: one transaction that writes
  `init_started_at` (fenced, clip not deleted, job not deleting) and the send history. Every CAS includes
  `init_started_at`, so a cancel and a send never both win. No answer, 5xx or dead holder is `OUTCOME_UNKNOWN`.
- **Daily cap and spacing read `highlight_tiktok_sends`**, never the posts (they cascade with the job). It holds a hash
  of the TikTok account id and a time, no user or job; pruned after 24 h.
- **Deleting a clip or a job calls `HIGHLIGHT_TIKTOK_PORT`** next to the YouTube cancel. Keep both.
- **Take the time from the tick's clock** at each claim and call, never one `now` for a whole tick.
- **A gate that closes mid-send holds the post** (`QUEUED`, same time); it never fails it.
- **TikTok's audit rules are server-enforced** at queue and again at send: privacy from the creator's own options with
  no default, switches off unless the creator allows them, disclosure, consent version, maximum duration; an app not
  marked audited may only post `SELF_ONLY`. `audited` is TikTok's **Content Posting API audit**, not the app review, and
  stays off until TikTok says it passed. If TikTok still answers a public post with
  `unaudited_client_can_only_post_to_private_accounts`, the sender fails that post as
  `HIGHLIGHT_TIKTOK_UNAUDITED_PRIVATE_ONLY` and turns `audited` off itself (`markUnaudited`); public posts queued earlier
  fail the same way at send time, without asking TikTok.
- TikTok allows one pending sign-in state per user in the shared table, so starting a TikTok sign-in drops a pending
  YouTube one and the other way round.

## Highlight Studio retry and style request (ADR-270, 2026-12-04: tests and throwaway Postgres only)

- `retryable` = `HIGHLIGHT_RETRYABLE_JOB_STATUSES`. `GET jobs/:id/retry-draft` only reads: never let it create, price
  or charge. `settings.styleInstructions` sits OUTSIDE `STREAM_DATA`, so it must pass `cleanHighlightStyle` (no angle
  bracket, one line) wherever it enters a prompt, and the system prompt must limit it to wording.
- **Continue in place (ADR-270 amendment, 2026-12-13).** `POST jobs/:id/continue` (`HighlightJobContinueService`,
  `HighlightJobContinueRepository`) puts the SAME `FAILED` job back to `QUEUED`; the engine resumes it, keeping DONE
  units, the SOURCE asset, charges and `generation`. Owner-scoped (404), new-work gate like resume (in
  `route-gates.spec.ts`); 409 `HIGHLIGHT_INVALID_STATE` unless FAILED, no lease, results not wiped, not deleting and a
  stage still open, and also 409 for a failure the same job would meet again (`HIGHLIGHT_NOT_CONTINUABLE_FAILURE_CODES`:
  the user-caused codes, `POISON`, `UPLOAD_INFECTED`, `SOURCE_UNSUPPORTED`). The plan limits are a new job's, under the
  admission lock (429): running jobs, the day (each continue writes a `highlight_job_continues` row that the daily limit
  counts, also for new jobs, so a job that always fails cannot loop), the month only when finishing would add the job to
  it, stored clips; and the empty-token-window gate. One transaction: FAILED stage runs and
  their FAILED/PENDING units back to PENDING (attempts 0), settled optional failures (RESEARCH, COPY,
  `HIGHLIGHT_OPTIONAL_STAGES`, pinned by a spec) untouched, `started_at` reset for a fresh run budget, the one-time
  `HIGHLIGHT_ASSET_MISSING` rewind mark cleared (a swept source then re-downloads). **Refund row exception:** an
  untouched row (`attempts = 0`, not completed) is deleted in the same transaction with one conditional delete, because the
  enrol trigger skips a job that has a row; any started or finished row refuses the continue with 409. Keep a new
  failure-time write in the reopen list, and keep that delete the only one.
- **Maybe clips (owner decision 8, 2026-12-13).** `GET jobs/:id/maybes` and `POST jobs/:id/maybes/:candidateId/pick`
  (`HighlightMaybesController`, `HighlightMaybeService`, `HighlightMaybeRepository`). A maybe is a `REJECTED` candidate with
  `details.dropReason = LOW_QUALITY`; picking one creates its clip and reopens the SAME finished job (QUEUED, RENDER and
  FINALIZE runs and the FINALIZE unit PENDING, `started_at` reset, COPY not reopened), so the engine renders it and the RENDER
  unit books `priceMicroUsdPerRendition` per aspect through `withFixedCharge`: never add a second money path. The pick
  is idempotent, owner-scoped, in `route-gates.spec.ts` as new work, refused unless the job is COMPLETED/PARTIAL with a kept
  source, and checks `charged + cost <= approvedMaxMicroUsd` (a raise rides in the body, bounded by the plan's
  `maxApprovedMaxMicroUsd`). The repository rejects with `Promise.reject(new HighlightMaybeRaced())` inside the transaction,
  never `throw` (lint). Keep a new job column that finishing writes in the reopen list.

## Highlight Studio understanding (2026-11-29, work package 6: built, tested on fakes, no real model, ffmpeg or Postgres run)

`highlights/analysis` registers TRANSCRIBE and OBSERVE, `highlights/research` registers RESEARCH and provides
`ResearchPort`. SCAN belongs to media. A stage whose ports are missing is not registered (the process still boots).

- **Untrusted text has one door:** `cleanHighlightText` (`research/utilities`). It cuts the length FIRST, then removes
  hidden format characters, links (bare domains and IP paths too, which `withoutLinksOrMarkup` keeps), markup and the
  `<<<`/`>>>` delimiters. Speech, titles, the user note, web text and model text go through it, and in a prompt they sit
  inside `streamDataBlock`. System prompts are fixed constants. No page URL is ever in a prompt; a note's URL is display
  only. New parser of untrusted text: add it to the time-budget specs.
- **RESEARCH** (optional): `identify` (phase 0), `query:N` (phase 1), `brief` (2, or 1 with no query). Identify and the
  brief are platform calls on the TEXT chain. Queries pass `sanitizeHighlightQuery` (no address, e-mail, operator,
  token or 7-digit number) in the planner AND in the client. Search is `SEARCH_ONLY` as `platform:highlight-studio`; at
  most 4/6/8 queries (30 min/60 min/longer). A brief entry survives only when it quotes a cited source word for word,
  its term or name occurs there and its numbers are in the quote. A `BREAKING` fact is `afterUpload` (search results
  carry no trusted date). The corroboration is MULTI (two hosts) or SINGLE, never OFFICIAL.
  **Term list (2026-12-13):** `highlightBriefTerms(brief, maxTerms, maxChars)` (`research/utilities`) is the one reader of
  the stored brief's names and terms for the speech context and the caption correction: entity names, glossary terms,
  their aliases, then the topic, each through `cleanHighlightText`, no duplicate, bounded in count and total length,
  `[]` for a null or invalid brief. Never build a second one.
- **TRANSCRIBE:** `chunk:N`, at most 29 s, cut in SCAN's measured pauses, 1.5 s overlap without one. The unit sends
  its audio in **pieces of at most 12 s** cut at the pauses of that audio (ADR-247, `highlight-speech-piece`), two at
  once, one transcript row each (`seq` = `10000 + chunk * 10 + index`; older rows count from 0, so neighbours are
  found by START TIME, never `seq - 1`). Stitched in `persist`, either finish order. A unit is DONE when every
  piece was heard; a busy piece is asked once more. On the LAST unit attempt at least half heard is enough
  (a provider blocks the same words every time, `RECITATION`). The gateway's speech ceiling counts pieces
  (`HIGHLIGHT_STT_PIECES_PER_CHUNK`). One call per piece attempt to file-service with
  `TranscribeChunkPayer.HIGHLIGHT_STUDIO` (`@claw/shared-types`, `highlight-studio`); 400, 413 and
  422 (except a block, next bullet) fail the chunk, anything else retries. No audio track: no unit. Deploy file-service BEFORE live (an older one
  answers 400 to `payer`, and since 2026-12-13 to `context` and `models`, which would mark every chunk failed).
- **Speech hints (2026-12-13, ADR-247 amendment).** The API role (`HighlightGatewaySourceManager`, `gateway/utilities/highlight-speech-hints.utility.ts`) adds three optional fields to each `transcribe-chunk` call; the worker's client sends none of them and holds no prompt or model choice. `languageHint` is the language of the job TITLE's own script (Arabic letters give `ar`; a Latin title gives nothing, and the user's output language is NEVER used: it is the language clips are written in, not spoken in). `context` is "Title: x. Terms: a, b" (title and terms through `cleanHighlightText` plus angle-bracket removal, at most 600 characters, whole terms only), the terms from `highlightSpeechTermsOfJob` which reads the stored brief through `highlightBriefTerms` (none on a first pass, because RESEARCH runs after TRANSCRIBE; a continued job has them). `models` is the pinned policy version's optional `platformModelChains.speech` (GEMINI and OPENAI entries only, at most 3). `transcribeClip` is the second path (chain `speechClip`, for re-hearing a clip's words): the speech route takes it when the body carries the clip marker (next bullet). A policy that cannot be read, or has no speech chain, sends the hints without `models`. Both chains are optional policy keys: never seeded and written by no migration (an older image refuses a version that names them), so **rolling back to an older live-service needs the policy rolled back to a version without them first**. They are checked on save like every platform chain (`needsAudio`): the model must be in connector-service's catalogue as audio-capable and on GEMINI or OPENAI. **Limit:** a non-audio or other-connector entry is refused as `UNKNOWN_MODEL`, there is no `NOT_AUDIO` problem code (Live policy maps every problem code exhaustively). Admin: the Highlight policy editor shows both chains with `ModelPicker` (rule 71). Build the hints only in the API role.
  Decision: ADR-303. Admin steps: runbook-highlight-speech-chains (docs/11-runbooks/runbook-highlight-speech-chains.md). Deploy file-service, then chat, then live; roll the policy back before an older live image.
- **A refused key or no credit ends the stage (2026-12-11).** file-service's 503 `TRANSCRIBE_CHUNK_PROVIDER_REFUSED`
  (every speech provider answered 401, 402 or 403) is the outcome `PROVIDER_REFUSED`: no second ask, and the unit
  fails with `HIGHLIGHT_MODEL_UNAVAILABLE` and `endsStage: true`, so no other chunk starts and the job fails before
  any analysis charge. It used to be retried like an outage (about 370 calls a minute on a 440-chunk job).
  OBSERVE does the same: the platform chain asks a connector that answered 401, 402 or 403 for nothing more,
  and when all of them did (`isProviderRefused`, also on the gateway reply) the block is not asked again,
  not charged, and the stage ends.
- **A blocked piece is permanent (2026-12-01).** file-service's 422 `TRANSCRIBE_CHUNK_BLOCKED` is the outcome
  `BLOCKED`, not `REJECTED`: that piece is never sent again (also on a later unit try: its cost rows,
  `hl-stt-blocked:<job>:<seq>:…`, are the memory) and the other pieces are kept. When every unheard piece is
  blocked, at least half heard is DONE at once, else FAIL with no retry.
- **A sent speech request is never cut (2026-12-01).** On an aborted unit `HighlightTranscriptionClient` returns
  TRANSIENT at once, keeps the request open and hands the late reply to `onLate`, which books it. The gateway
  (`highlightReplyDelivery`) books it in the API role when the worker never reads its answer. Do not pass a unit or
  job abort signal to the file-service request again: the call is paid for and its cost would be lost.
- **Speech cost is booked when the reply arrives, never only in `persist`.** The platform pays for each call
  whatever becomes of the unit, so `recordSpeechCosts` writes outside the unit's commit: the transcript's cost and
  every `failedAttempts` entry (`succeeded: false`, `hl-stt-failed:` / `hl-stt-blocked:`). `persist` writes the
  transcript's key again as a backstop (once for each key). A failed write is logged and never fails the unit.
  These rows count toward the daily platform caps. The speech-cost contract (`x-caller-timeout-ms`, `estimated`) works with an older peer in either direction, so it sets no order: **file-service always deploys first** (the `payer` field and the scan route need it), and the deployer enforces that.
- **OBSERVE:** `window:N` is one charge block of at most 10 minutes. Minutes are `ceil(end/60) - ceil(start/60)`, so all
  blocks add up to exactly `ceil(source minutes)`. Key `hl:<job>:analysis:<start>-<end>`. SCAN writes the sweep at 2 frames a second
  (4x4 sheets of 16 frames: 8 s a sheet, 38 sheets a 300 s bucket; it was 1 frame a second and 16 s, ADR-237 amendment
  2026-12-13). Up to 8 sweep sheets a
  request on the VISION chain, 2 requests at once, one retry each, everything aborted at 9.5 minutes. Under 80% of the
  sheets viewed: throw inside the hold (no charge) and retry. A missing sheet file rewinds to SCAN before any charge. A
  block with no sheet is done without charge; the stage fails only when no block had any. Sheets over 300 KB cannot be
  sent and count as not viewed.
- **Only the viewed share of a block is charged (owner decision 2026-11-30).** The whole block price is held; what is
  settled is `floor(price x viewed ms / block ms)`, where the viewed time is the union of the viewed sheets' ranges
  (`coveredMs` in the unit result), capped at the part of the block the source has. A failed sheet and a part SCAN missed
  are not charged. Rounding is down and the blocks never add up to more than the estimate. A replay after a charged
  block charges nothing more.
- **Local detectors** (`highlight-signal-detect.utility.ts`) flag loudness spikes, sound onsets, motion and cut bursts
  from SCAN's per-second signals. They are hints in the prompt and also rows with `model_key = 'local:signals'`
  (`unit_key = window:N#local`). Model rows are `window:N#<batch>`. Loudness is not laughter: never claim more.
- Every `persist` is safe to run again (upsert, or delete then insert).

## Highlight Studio render and delivery (2026-11-29, work package 8: built; tested on fakes and with real ffmpeg 5.1.9 on generated media; no real job, Postgres or production image)

- **RENDER** (`highlights/render`): one unit `clip:<clipId>:<aspect>` per live clip and shape, best rank first, one at a
  time. It registers only when every foreign port exists. Order: lock and claim the rendition, open the source, build the
  captions, then render INSIDE `withFixedCharge` (`hl:<renditionId>:1`). `persist` records the assets (`expiresAt` null)
  and marks the rendition READY. **A removed clip is never revived or charged:** every write first locks the clip row with
  a conditional update; a clip removed mid-render drops its files and releases the hold; one removed before `persist`
  gets its assets recorded as already due and nothing else.
- **Picture.** 1080 only when the source's short side is at least 1000 and the plan allows it, else 720. Two layouts:
  PASSTHROUGH (shape matches), FIT_BLUR (whole picture over a blurred fill) or CROP (a re-cut with `FILL`, below).
  Facecam split, HUD inset, title overlay and cut snapping are NOT built: a job's clips are cut exactly at their times.
- **ffmpeg safety.** Argument array through `runBoundedProcess` only. Every outside input has `-protocol_whitelist file`
  and `-format_whitelist mov,matroska,webm,mpegts,flv` before `-i` (a disguised playlist is refused, proven). The filter
  graph holds only enums, numbers and one path checked by `highlightFilterPath`; never `drawtext`. Never log stderr.
  Output is written as `<name>.part-<generation>` in `work/<jobId>/render-<renditionId>-g<generation>/`, verified by
  ffprobe (size, sound, duration within 0.5 s) before the rename; stored names carry the generation too.
- **Captions** are the transcript in the job's output language. All caption text (speech and translation replies) goes
  through `highlightCaptionText`: one line, no control or direction characters, `{ } \` become `( ) /` (full-width
  look-alikes drew as empty boxes), at most 20,000 characters a clip. Never add a second way into the ASS or SRT file.
  Right-to-left: `Encoding -1`, `shaping=complex` and U+200F before every line; Arabic-script size is 1.3 times.
  Translation is platform-paid (policy TEXT chain, 3 tries); if it fails the original speech is burned, the track says
  `translationFailed` and the unit is DEGRADED. The track is stored on `highlight_clips.captions` and reused by the
  second shape.
- **A clip is heard again by `HighlightClipSpeechManager` (2026-12-13, slice S5).** It is the one provider of
  `HIGHLIGHT_CLIP_SPEECH_PORT`: `analysis/` provides it for `LIVE_ROLE=api|all` (`all` calls the speech client in process,
  with no hints, like TRANSCRIBE does there) and `highlights/worker/highlight-worker-pipeline.module.ts` provides it in the
  isolated worker. It cuts the clip's range of the SOURCE with the media tool (`extractAudio`, so `highlightFfmpegInput`;
  never a new ffmpeg path, at most 180 s, one 16 kHz WAV of at most 6 MiB, removed again), cuts it in pieces of at most
  12 s at its measured pauses (`planHighlightPieces`, the TRANSCRIBE cutter), sends them two at once through the speech
  client with the request id `hl:<job>:clip:<clip>:<piece>` and answers pieces in SOURCE milliseconds. The worker's client turns that id
  into the gateway body `{lease, seq: piece, clip: {clipId}, audioBase64}` and **nothing else**: no prompt, model, language
  or term. The gateway (`transcribeClip`, strict DTO, only when `clip` is present; a marker without the clip chain or the
  reverse is refused) checks the running job and lease like every call, that the clip is one of the job's
  (`findClipRange`), that the piece number is below `maxHighlightClipPieces` (clip length / 5 s + 1: at most 37 for 180 s;
  typically 6 to 9 for a 60 s clip) and counts the clip's calls apart (`speech-clip:<clip>`, 4 attempts a piece). Hints are
  built in the API role: `languageHint` is the brief's `eventLanguage ?? sourceLanguage` (base code), else the title's
  script; `context` terms come from `highlightBriefTerms`; `models` is the pinned policy's `speechClip` chain.
  **Cost:** each piece is booked when its reply arrives (stage TRANSCRIBE, so the platform model-call ceiling never counts
  it, free-job and the daily caps as for TRANSCRIBE), key `hl-stt:<job>:clip:<clip>:<piece>:<id>`, failures
  `hl-stt-failed:` (never `hl-stt-blocked:`, whose parser reads a TRANSCRIBE piece number); a sent request is never cut by an
  abort (the client hands the late reply to the booking, the gateway books one the worker never reads, under the same
  keys). **Any piece not heard answers `null`** and no later piece is sent: RENDER captions the stored transcript. A clip
  re-hear is not retried by the unit (the caption track is stored); no word timing (forced alignment) is run on clip pieces.
- **Caption quality (2026-12-13, owner answers 1 to 4 and 11; built and unit-tested, not deployed).** Order in
  `HighlightCaptionManager`: the words (the clip re-heard by an optional `HighlightClipSpeechPort`, else the stored
  transcript; a port that is absent, answers `null` or `[]`, throws or answers an invalid shape is the old behaviour)
  -> **screen** (`highlightScreenPhrases`) -> **correct** (`HighlightCaptionCorrectionManager`) -> translate only what is
  not already in the job's language -> **cut into cues** (`splitHighlightPhrase`). Never add a second way round this order.
  (1) A line whose script is not the clip's spoken script (Latin inside Arabic speech, or the reverse; scripts are
  families: Arabic/Persian/Urdu, Cyrillic, CJK) and an unintelligible line (fewer than 2 letters, or U+FFFD) is dropped
  and **never reaches translation**; the spoken script is the one holding at least 60% of the letters, and when none does
  nothing is dropped for its script. A line already in the job's language (the reported language, or its own script such
  as Arabic letters for `ar`, whatever dialect was reported) makes no translation call. (2) **Correction**: one platform
  TEXT-chain call per clip (60 lines a call, request id `hlk:<clipId>:<attempt>:<offset>`) with the heard lines, 3 lines of
  speech before and after, the job title and the research glossary and entity names. It may only fix misheard words or
  set `drop`. The reply is bounded by `highlightCaptionCorrectionReplySchema` and every item is checked
  (`highlightAcceptedCorrections`): only a line that was asked, once, no link or markup the heard line lacked, a length
  between 0.5x and 1.5x (plus 6 characters), the spoken script; any other item keeps the heard line (or drops it when the
  line was untrusted: reported in another language than the clip's). More items than lines, or more than half dropped, is an invalid reply: one
  retry, then the heard lines stay and the track says `correctionFailed` (DEGRADED, spec `captionCorrectionFailed`). A
  pause counts as a failed pass: the clip still renders. A model reply can never add a line. (3) **Cues** are cut to at
  most 3 s (about 2 to 3 s) at the measured silences of the transcript (`pauses` on the phrase) and otherwise by the
  length of the words; a cue never starts before the words after a silence and never outlasts 3 s. The cuts happen when
  the document is built, so the stored track and a re-cut already carry them; file-time wrapping (2 lines a cue, RTL
  rules, `highlightCaptionText` as the only door) is unchanged. These numbers are `// invariant` constants, not policy
  settings yet (`highlight-caption-cue/correction/script.constants.ts`).
- **Delivery** (`highlights/delivery`): `ClipStorePort` (`clips/<jobId>/<name>`, copy then rename, links never
  followed), `POST /highlights/clips/:id/media-tokens` and the public `GET /highlights/media/:token`. The token is an
  HMAC with a key derived from `JWT_SECRET` (`highlight-media.v1`): one user, clip, file and disposition. A playback
  link lasts 10 minutes, a download link 60, and every answer carries `ETag` (the file's SHA-256) and
  `Last-Modified`; `If-Range` that does not match gets the whole file, so a download resumes and never splices.
  Every request, each Range included, rechecks the owner, a job that is not DELETING, a clip not deleted or expired, a
  READY rendition holding the asset, and an asset not deleted or due. No feature or plan gate.
- **The token is in the path, so it must never be logged.** nginx's media location writes a fixed path (`claw_media`),
  and the service's request log goes through `highlightMediaSafeRequestLog` (`pinoHttp.serializers.req` in
  `app.module.ts`).
- **Real-ffmpeg check** (`render/__tests__/highlight-render-ffmpeg.spec.ts`, skipped unless `HIGHLIGHT_FFMPEG_SPEC=1`;
  `HIGHLIGHT_FFMPEG_OUT` keeps the clips and one golden caption frame per language and shape for a person to read).
  Run it in an image built from the current Dockerfile after any change to a filter, a font or the ASS document.

## Highlight re-cuts, refunds and owed pick charges (ADR-280, 2026-12-11: tests, throwaway Postgres, real ffmpeg; real job, re-cuts, Range download and refund run on the local stack; not deployed)

- **Re-cut.** `POST /highlights/clips/:id/edits` queues a row in `highlight_clip_edits`; the worker's
  `HighlightClipEditLoopService` renders it from the kept source (lease, 3 attempts) and adds a rendition with the
  next `renderVersion`. Free, no model: 1 active per clip, 3 per user, 10 per clip, new range overlaps the clip, 3 to
  180 seconds. A new column the worker writes goes into `HIGHLIGHT_WORKER_CLIP_EDIT_COLUMNS`.
- **FILL crop** (`highlight-crop-focus.utility.ts`): 12 grey 64x36 frames, one position per clip (edges plus movement,
  centre bias). No model.
- **Refunds.** The trigger `highlight_job_refund_enroll` books `highlight_job_refunds` when a job turns `FAILED` with
  no rendition that ever had a video. `HighlightRefundService` (api/all roles) cancels the job's owed charges first,
  then calls auth `internal/credit/job-refund`, and closes the row only after 20 minutes. Never refund from code at
  the failure site, and never delete a refund row (the one exception: `continue` removes a row that was never claimed, see ADR-270 amendment). Cancelled jobs and jobs with one clip are not refunded.
- **Owed picks.** `HighlightModelCallRepository.record(input, owed)` writes the call and its `live_owed_charges` row
  together; confirming the charge ends the row. The collector first asks 20 minutes later.

## Highlight Studio media and the egress guard (2026-11-29, work package 5: built; real ffmpeg and yt-dlp in the dev container; no job, Postgres, production image or browser run)

- **The egress guard is yt-dlp's only route** (`sources/adapters/egress-proxy.adapter.ts`, a forward proxy on
  127.0.0.1, or on the downloader network in `live-service`; `EgressProxyService`). It resolves each CONNECT and plain request itself, refuses the destination when ANY
  answer is non-public by the shared rule (next bullet) or on a subnet this container is
  attached to (the Docker network, whatever its range), connects to the address it checked and follows no redirect.
  Live shares one proxy (ports 80, 443, 8443); each Highlight run opens its own (80, 443, byte cap). Every new yt-dlp
  call takes `--proxy` from it. No direct fallback.
- **One address list** (`common/utilities/network-address.*`), shared by the HLS guard, the source checks and the
  egress proxy. IPv6 passes only inside `2000::/3` and outside `2001::/23`, `2001:db8::/32`, `2002::/16` and
  `3fff::/20`; everything else is refused without being listed. IPv4 is a block list. Never add a second list in a
  consumer: the proxy had its own and the HLS guard missed 20 kinds of address (2026-11-29). Check a new range against
  the IANA special-purpose registries and add it to `network-address-registry.utility.spec.ts`.
- **`NO_PROXY` would open a hole** (proven 2026-11-29: yt-dlp's ffmpeg downloader fetched HLS segments directly from a
  host listed there). `NO_PROXY` and `no_proxy` are not in the child environment allow-list, so a value on the service
  never reaches a tool; if one ever reaches a child again, `EgressProxyService` runs no tool.
- **What the in-process guard does NOT cover:** it steers only clients that use the proxy. Code execution in yt-dlp,
  ffmpeg or node can open its own socket. In the production worker that socket has no route (the network boundary
  above; the same class runs as the `highlight-egress` container). `live-service`'s yt-dlp runs in the
  `video-downloader` container, which has no route either (next section). The YouTube solver runs
  as `node --permission -`, which on Node 26 refuses sockets (checked); Node does not promise that mode against hostile
  code. Live's ffmpeg decodes local files; its server-pull HLS keeps the separate SSRF guard. A public address that is
  this server's own is allowed on the web ports.
- **Every Highlight ffmpeg/ffprobe input** goes through `highlightFfmpegInput` (`-protocol_whitelist file`,
  `-format_whitelist mov,matroska,webm,mpegts,flv,wav`). Never write `-i` anywhere else.
- **yt-dlp traps, all measured:** progress prints on STDOUT (it would fill the 64 KB cap: `--no-progress`, the folder
  is measured against `--print-to-file`'s size); `--postprocessor-args` is silently ignored unless the key is
  `<PostProcessor>+ffmpeg_i`; with `--downloader-args ffmpeg_i:-protocol_whitelist file,crypto,data` its ffmpeg
  downloader can open no network. Check a changed flag on the real command line (`--verbose`), not on the argv.
- **Download:** canonical https URL only, no generic extractor, 1080p preference (`-S res:`), 60 min, free-space,
  folder-size and 180 s stall watchdog; works in `download.part-<generation>/`, keeps only `source.<ext>`.
  A failed download restarts from zero (no resume).
- **Format choice (2026-12-11, `formatSelector`):** first a format whose stated size or bit rate keeps the whole video
  under 90% of the byte cap (so a 2 h video drops a rendition instead of hitting the scan limit), then any format whose
  width is not stated as 0, then anything. The probe has no size tier. A site that states no bit rate is only stopped by
  the cap. The cap and the scan never change.
- **Probe** (`POST /highlights/sources/probe`): feature gate, denied platform before any fetch, caller plan length
  (a disabled plan may probe), one per user and three per replica, 6 a minute and 60 per user per UTC day (counted in
  Redis just before the read, refused probes included; an unavailable counter refuses). The token is
  HMAC-signed with a key derived from `JWT_SECRET` (the worker never signs or reads one).
- **The link path is best effort; our own attempts never go around YouTube's bot check (owner 2026-12-02, ADR-302 2026-12-13).**
  Our own probe and download never use cookies, an account, a proxy or IP pool, a PO token, check-solving or a higher
  request rate, ever; a change that would is refused and reported. After a refusal (`SERVER_BLOCKED`, `RATE_LIMITED`,
  `TIMEOUT`), and only when an admin switched it on (`highlights/source-fetch`, ships OFF), the API role asks the paid fetch
  service of ADR-302 for the length and a temporary link; the worker fetches that link through the egress guard
  (`HighlightFetchDownloadManager`, https on 443, two redirects, byte cap, stall watchdog) and scans it like any download.
  A vendor miss is asked again one quality lower while the run has attempts (`maxAttemptsPerJob`, counted per job id
  plus `startedAt`, so a continued job asks afresh): the vendor refused 720p of a 98-minute video and gave 480p at once.
  The key is sealed, write-only and never leaves the API role; the worker gets no grant on `highlight_source_fetch_*`.
  The runner (`HighlightProbeRunnerManager`) asks again at most twice (about 4 s, then 12 s, jittered, never parallel, 55 s
  in all) after a timeout or YouTube's server block; the API role's `HighlightProbeCacheRepository` keeps facts 10 minutes
  and a failure 2 minutes under the hashed `sourceIdentity` (never a link or raw id). The worker's `inspect` never uses
  the cache. Error codes stay (the UI reads them); log `ytdlpErrorCategory`, never the link. Live's `YtdlpRunnerService`
  does not share this code. yt-dlp is pinned in BOTH Dockerfiles and only moves up (rule 70). Service guide "YouTube link path".
- **Stages** PREFLIGHT (re-probe, reserve disk), ACQUIRE (download, verify, SOURCE asset; reused on replay), SCAN
  (`bucket:N`, 300 s each, signals plus sweep sheets `work/<jobId>/sheets-<N>/sheet-<i>.jpg`; the unit result holds
  each sheet's `startMs`/`endMs`). `speech` is always null; loudness is floored at -70 LUFS.
- **A source is whole only when every stream is (2026-12-13).** The file's length is its longest stream, so ACQUIRE
  also reads each stream's stated length (`videoDurationMs`/`audioDurationMs`: an MP4 track duration or a Matroska
  `DURATION` tag) and a picture or sound that stops early is `HIGHLIGHT_SOURCE_INCOMPLETE` (retried; a fetched file
  leaves a `vendor-incomplete-<height>` marker in the job folder, so the next ask is one quality below it). A vendor's 98-minute file carried 16 minutes of picture and failed SCAN as
  `HIGHLIGHT_TOO_MANY_GAPS`. A SCAN range that does not decode (`HIGHLIGHT_SOURCE_UNREADABLE`) removes the source and
  rewinds once to ACQUIRE instead of failing the unit; scanned buckets keep their results.
- **A video file as the source (ADR-254, 2026-12-02).** `highlights/upload/` (API role only) takes `POST /highlights/uploads`
  (create, then raw 4 MiB chunks, complete, status, cancel), owner-scoped (a foreign or malformed id is a 404), new work
  gated at create and complete (both in `route-gates.spec.ts`). Chunks go into a sparse `upload.part` on the
  `highlight-upload-data` volume (read-write here, **read-only in the worker**), recorded with one `set_bit` per chunk. On
  complete the API only seals the file (`source.bin`) and QUEUES the check (status `VALIDATING` with the caller's limits stored
  on the row; **ADR-259: the API never runs a process on the bytes and the upload module cannot reach the media tool**).
  The isolated worker (`highlights/upload-check/`, one check at a time per replica, lease and fence like a job) reads the
  file read-only and runs, in this order: size and cap, magic bytes (MP4/MOV `ftyp`, Matroska/WebM EBML), ClamAV, and only
  for a clean file ffprobe with the usual whitelists (only MP4/MOV and Matroska/WebM pass), then the plan's length and the
  policy's height; the sha256 comes from the scan pass and becomes `sourceIdentity` in the same signed token a link
  check returns, minted by the API only for a READY row with `scanned_at` (`upload` claim, title null: **a file name is never read, stored or logged**). `sourceKind` and
  `sourceUploadId` are on the job; PREFLIGHT and ACQUIRE branch on them (no download tool, no network: copy, hash,
  compare with the signed identity, register the SOURCE asset; `HighlightUploadSourceService` is an optional last
  constructor argument, and it must stay in the worker pipeline module). `platform` is not nullable, so an upload job
  stores the placeholder `DISCORD` and **every reader checks `sourceKind` first**; views say `UPLOAD` with an empty
  `watchUrl`. The worker never writes, moves or deletes an upload: `HighlightUploadSweeperService` (API roles, 60 s,
  idempotent) removes a partly received upload idle for `partialUploadRetentionHours` (24 by default; one that never received a chunk after 10 minutes, a checked file no job took after 1 hour), the file of a successful or deleted job, the file of an unsuccessful job after its keep window (ADR-270: 24 hours,
  `failedUploadRetentionHours`, `HighlightUploadKeepService`; a retry may take it once), and orphan
  folders; `HighlightJobPurgeService` and `HighlightUserPurgeService` remove them with a job or an account
  (`HIGHLIGHT_UPLOAD_PORT`). One user's open and queued uploads reserve at most `maxOpenUploadBytesPerUser` (default 4 GiB; summed and inserted
  under a per-user advisory lock in `createWithinUserLimit`, the only way to create one; ADR-259 decision 17).
  **Free is tighter (decisions 20 to 22):** one largest file per Free account, and Free creates stop at half of
  `diskBudgetBytes` (summed under one pool lock, never below one largest file); policy keys
  `freeMaxOpenUploadBytesPerUser` and `freeUploadSharePercent`. An upload still receiving after 24 hours (or the partial window, when longer) is dropped.
  Never lower a limit below `highlightUploadMaxBytes`: a single upload is never reduced.
  Optional policy keys `fileSourceEnabled`, `maxUploadBytes` and `maxOpenUploadBytesPerUser` (never required, older images
  refuse a version that names them). A new nginx location caps chunk bodies at 4 MiB (exactly one chunk, ADR-259; it was 5 MiB); every other Highlight route keeps
  256 KB. Service guide: "A video file as the source".
- **Disk budget:** `reserveDisk` takes `pg_advisory_xact_lock`; a job counts the larger of its reservation and its
  files; only unended jobs reserve. `removeJobFiles` succeeds where a volume is absent (the API container).

- **A stored transcript segment is a whole chunk, never a sentence (first real jobs, 2026-11-30).** It has no word
  timing and runs to about 500 characters. Never send or burn its text for a range that does not hold the whole chunk:
  captions showed sentences nobody says in the clip. Cap a speech line in a prompt with
  `HIGHLIGHT_SPEECH_LINE_MAX_CHARS`, never a shorter limit (300 cut the end off most lines).
- **Sentences come from pauses TRANSCRIBE measures (2026-11-30).** file-service returns text only (Gemini gives no
  timestamps), so TRANSCRIBE measures the silences of the same WAV it sends (`analysis/utilities/highlight-speech-pause`:
  20 ms frames, a level relative to each chunk, 240 ms minimum) and stores them in
  `highlight_transcript_segments.pauses` (NULL = not measured). SCAN's `silencedetect` is useless for this: narration
  over music never drops to -35 dB, and per-second flags lose short gaps.
  `highlightSentenceLines` (`contracts/utilities`) cuts each chunk at its punctuation, matches each place to a pause
  (expected second = share of letters over voiced time) and marks an edge `clean` only where both agree. A match is
  clean only when its pause is at least 300 ms, lies within 1.2 s of where the matches on either side put it, and no
  clearly longer unused pause is within 2 s (live speech moved full stops onto hesitations; a slow list put "elves."
  on a comma). **Never trust a full stop by itself:** speech-to-text ends every chunk with one, so overlapping chunks
  are never a clean join; titles and initials ("Dr.", "J.") end nothing. Captions, judges, copy and OBSERVE all read
  these lines; then `highlightSpeechWithin` places the words of a range by their share of the line. **Change a limit
  only with the real transcripts** (`contracts/__tests__/support/`) and a sweep against independent word times.
- **Short pieces anchor the sentences (ADR-247, 2026-12-01).** Placing a full stop by its share of a 29 s chunk was
  the root cause on unscripted talk (far from a chunk edge 37% of clean places were wrong on both sides, near one
  10%). Speech-to-text ends every piece like a whole text, so a join is NOT a sentence end when: the next piece starts
  in lowercase; it has no full stop and the transcript is punctuated (`isPunctuated`, 20% of chunks); or word to word
  is under 300 ms. A pause alone splits speech only in an unpunctuated TRANSCRIPT, never an unpunctuated piece. The
  cutter prefers pauses of 450 ms and more, and a cut that must fall in speech still falls at a measured pause
  (`highlightMeasuredPauses`, `midSpeech`), never at the raw second. **Known limit:** blind-graded on one 31:46 show,
  71% of edges were clean breaks (62% before) and 21% still mid-sentence (25% before): keep the launch label. Judge a
  cutter change by the audio on each side of the edge, never by one speech model's punctuation alone (two models
  disagree on free speech).
- **Score a cutter change before keeping it:** `scripts/qa/highlight-cut-eval/` (offline, free, five videos; ADR-247
  amendment). Tune on the two `dev` videos only, then run `compare.mjs` once on the three `held-out` ones and keep the
  change only if its interval excludes zero. Pause-preference rules gained 3 points on dev and nothing held-out.
  Today's estimate alone puts **one edge in two** mid-sentence on fast multi-speaker panels; word timing (next
  bullet) brings that to about two in five. `evaluate.mjs --word-stops` scores with it on.
- **Word times from the speech vendor (2026-12-24, media-tools slice, part T1).** `transcribe-chunk` for the Highlight payer carries an optional
  `words: {startMs,endMs,text}[]` (`transcribeReplySchema`, `TranscribeWord`; a list that does not parse is dropped, never the reply) when
  `gemini-transcribe-1` or Groq turbo answered. `HighlightTranscribeManager` turns them into `wordStops` (`highlight-provider-word-stops.utility.ts`:
  words matched to the stored text in order, case and punctuation ignored, look-ahead 3, at least 80% matched) AFTER the clock stamps are
  stripped, only when `wordTimingEnabled` is on; `HighlightWordTimingManager` skips a piece that already has stops. No `words` = the aligner path
  below, unchanged. file-service never fails a chunk for want of word times: with no priced word-time vendor it logs and hears the chunk as before,
  so a 503 there still means only "no vendor at all". The policy's `platformModelChains.speech` picks (GEMINI and OPENAI only) still travel as
  `models`; for Highlights the priced word-time vendors are asked before them.
- **Word timing by forced alignment (ADR-247 second amendment, built 2026-12-01).** After a TRANSCRIBE unit's
  pieces are heard, `HighlightWordTimingManager` places each piece's OWN words on its OWN audio (wav2vec2-base-960h
  int8 ONNX, English only) and stores the inner full stops in `highlight_transcript_segments.word_stops`
  (`tail` = words after the stop, so trimming the front never moves it). `highlightSentenceLines` and
  `highlightMeasuredPauses` split rows there (`splitHighlightRowsAtWordStops`): **a new read of transcript rows for
  cutting or captions must select `wordStops`.** Held-out: mid-sentence edges 40.3% to 31.0%. About 3.3 CPU
  core-minutes per source hour, no provider call. The switch is `wordTimingEnabled` in the policy; absent = on.
  Rules that must not be broken:
  - The model runs only in the forked aligner process, with `env: {}` (no token or key) and its output dropped.
    `onnxruntime-node` is imported only by `analysis/adapters/highlight-ctc-model.adapter.ts`.
  - It never fails a unit: every problem means "no stops". Bounds: one piece at a time, one thread, 30 s a piece,
    60 s a unit, rest after 3 failures, exit after 60 s idle.
  - `child.send()` answers `false` for a large message that IS delivered: only its callback reports a failed write
    (the fake-process tests passed while every real piece failed).
  - The model is baked into both Dockerfiles at `/opt/claw-models/highlight-word-timing/model.onnx`, pinned by
    revision and SHA-256. The worker has no route out: never download it at run time. A host or an old image without
    it logs `word timing model is not in this image` once and cuts as before.
- **Speech-to-text writes fake clocks.** Gemini put "00:00 minutes. 00:01 seconds. …" into 2 of 79 chunks of a real
  job: burned into captions, and each full stop was a false sentence end. `stripHighlightClockStamps` removes
  `00:SS` stamps when a chunk holds two or more, counted over ALL its pieces (`highlight-piece-clock`): one stamp a
  piece is still a clock. A **glued** run ("echt00:0100:02", burned into a real clip's captions) is a clock by itself
  (`HIGHLIGHT_GLUED_CLOCK_PATTERN`). A lone stamp in a whole chunk stays (it was stored on one real job).
- **A clip tag never mixes two non-Latin scripts** (`HIGHLIGHT_COPY_SCRIPT_PATTERNS`; Han and kana count as one,
  Latin mixes with all). A real Arabic job wrote a half-Devanagari tag.

## Every byte path is scanned (owner order 2026-12-03, ADR-259 amendment)

"Every byte anyone can hand us is scanned by ClamAV plus the multi-check pipeline, 100%." Bytes from a user or a third
party reach a parser (ffprobe, ffmpeg) or a disk only after a signature sniff of their own first bytes (never a name or an
extension) and a scan. A scanner with no verdict is a refusal that is retried later, **never a pass**. Nothing here adds a
second scanner or a shell: the worker uses `HighlightClamdClient`, the API role uses file-service's scan endpoint.

| Entry                                                                                                                                   | Sniff                                                                                                       | Scan                                                                                                                                                                                                                                                | Where                                                                                                                                        |
| --------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Highlight video file upload (`POST /highlights/uploads/:id/chunks/:index`, raw 4 MiB)                                                   | MP4/MOV `ftyp`, Matroska/WebM EBML                                                                          | ClamAV INSTREAM, then ffprobe                                                                                                                                                                                                                       | API only stores `upload.part`/`source.bin` and never parses it; the isolated worker checks (ADR-259, `upload-check/`)                        |
| Highlight LINK source (yt-dlp download, ACQUIRE)                                                                                        | MP4/MOV, Matroska/WebM, MPEG-TS (3 sync bytes), FLV (`highlightSourceSniff`)                                | the same ClamAV client (`HighlightSourceScanService`, port `HIGHLIGHT_SOURCE_SCAN_PORT`)                                                                                                                                                            | worker, after the download and before ffprobe/ffmpeg (G3)                                                                                    |
| Highlight vendor link download (paid fetch of a refused YouTube link, ADR-302, ACQUIRE)                                                 | the same `highlightSourceSniff`                                                                             | the same ClamAV client and `HighlightSourceScanService.scanDownloaded`; a file longer than the job's length plus the tolerance is `HIGHLIGHT_SOURCE_UNSUPPORTED`                                                                                    | worker, `HighlightFetchDownloadManager` through the egress guard, then `highlight-acquire-stage.service.ts` scans before ffprobe/ffmpeg (G3) |
| Upload copied into its job (`copyUpload`)                                                                                               | already done by its check                                                                                   | already done; the sha256 must equal the signed identity                                                                                                                                                                                             | worker; **not scanned twice**                                                                                                                |
| A source an earlier run recorded (`existingSource`)                                                                                     | already done                                                                                                | already done                                                                                                                                                                                                                                        | worker; not scanned again                                                                                                                    |
| Highlight audio, sheets and clips the worker derives (gateway `speech`, JPEG sheets, renders)                                           | the gateway checks WAV; the rest is ffmpeg output                                                           | derived from the scanned SOURCE asset only                                                                                                                                                                                                          | worker to API gateway: no new bytes enter, so no scan (G3 audit item "speech")                                                               |
| Live browser tab audio (`POST /live/sessions/:id/audio`, raw `audio/wav`, at most 400 KB)                                               | RIFF/WAVE and the strict PCM16 mono 16 kHz parse                                                            | file-service `POST /api/v1/internal/files/scan` (the whole FileSecurityManager pipeline, stores nothing) BEFORE the chunk is queued (G6)                                                                                                            | API role: `file-scan/` (`LiveMediaGuardService.assertWav`)                                                                                   |
| Live HLS segment (and its init segment)                                                                                                 | MPEG-TS, ISO-BMFF (`ftyp`/`styp`/`moof`), EBML, FLV, Ogg, FLAC, WAV, ID3, ADTS/MP3, AC-3 (`liveMediaSniff`) | the same file-service scan, as `application/octet-stream`, BEFORE the bytes are written to disk (G4)                                                                                                                                                | API/all role: `HlsChunkSource.materialize`                                                                                                   |
| Live recorded video (yt-dlp download of a link)                                                                                         | the same sniff                                                                                              | the same scan, BEFORE ffprobe (G4): up to 15,000,000 bytes the base64 route, above that up to 1,600,000,000 **streamed** to file-service `scan-stream` (never held whole, one in flight per process); above that refused `TOO_LARGE`, never skipped | API/all role: `RecordedChunkSource.ready`                                                                                                    |
| Local fixture broadcaster (`FIXTURE`, admin-enabled demo files in the repo)                                                             | not read from outside                                                                                       | none: platform content, not bytes anyone handed us                                                                                                                                                                                                  | `HlsChunkSource`                                                                                                                             |
| Text and metadata only (yt-dlp probe JSON, HLS playlists with their 4 MB cap, the share-link redirect's headers, Google and model JSON) | zod / the playlist parser                                                                                   | none: no media parser, no disk                                                                                                                                                                                                                      | several                                                                                                                                      |
| HLS proxy (`GET /live/streams/:id/hls/...`)                                                                                             | none                                                                                                        | none: a pass-through to the viewer's own browser, no disk and no media parser here                                                                                                                                                                  | `HlsProxyService`                                                                                                                            |

- **Fail closed, everywhere.** Infected is refused and never named (`infected=true` and a category are all that is
  logged; no file name, link, signature or host). Highlight link: the engine retries the unit (outage class, 8 tries,
  about 26 minutes) with the downloaded file KEPT (the retry scans it, it does not download it again), then fails the job
  with `HIGHLIGHT_UPLOAD_SCAN_UNAVAILABLE`; an infected or unrecognised file is deleted and fails the job with
  `HIGHLIGHT_UPLOAD_INFECTED` / `HIGHLIGHT_SOURCE_UNSUPPORTED`. A build whose ACQUIRE has no scanner retries and never
  proceeds. Browser audio: 422 `LIVE_CAPTURE_AUDIO_INVALID` for a refused chunk (no reason given), 503
  `LIVE_CAPTURE_SCAN_UNAVAILABLE` when file-service gave no verdict; nothing is queued either way. HLS segment: the poll
  fails and the run worker counts it (30 in a row end the run), except an unavailable scan: it waits (10 minutes in a row,
  `WORKER_SCAN_UNAVAILABLE_CEILING_MS`) and an infected input ends the run at once. Recording: yt-dlp skips it above 1500M
  (`--max-filesize`, at or below the 1,600,000,000 stream cap, no merge, no `+` in the selectors), a permanent refusal removes
  the file and ends the run at once (`LiveRunFatalError`), "no verdict" (a busy or absent file-service, `SCAN_BUSY`) is asked
  again after 15 s and counts toward the 10-minute ceiling, and a clean verdict is remembered (path, size, mtime). A file
  above 15,000,000 bytes is declared `video` or `audio` (`FileScanMediaClass`: a sound-only family is audio, the run's mode
  decides an MP4 or WebM). file-service's class check follows `liveMediaSniff` (`tools/__tests__/live-sniff-stream-agree.test.mjs`);
  it refuses only an `ftyp` brand it does not list, another EBML document type or a header that is not sane.
- **A failed run says why (2026-12-03).** `live_processing_runs.failure_code` holds a `LiveRunFailureCode`
  (`LIVE_RECORDED_TOO_LARGE`, `LIVE_MEDIA_REJECTED`, `LIVE_MEDIA_UNUSABLE`, `LIVE_SCAN_UNAVAILABLE`,
  `LIVE_SOURCE_UNREACHABLE`, else `FAILED`), and viewers get status `FAILED` with it (SSE `status` frame
  `data.failureCode` at once, and every heartbeat). A new run-ending error code goes into `RUN_FAILURE_CODE_BY_ERROR`
  (`processing.constants.ts`) or it reads as the plain `FAILED`; a new reason also needs the frontend enum
  and 13 translations. A category only: never a file name, link or signature. Decision and wire shape:
  [live-intelligence-architecture](../../docs/03-architecture/live-intelligence-architecture.md) section 3.
- **What is probed is what was scanned (attack review 2026-12-03).** The upload check reads the API-writable upload ONCE
  into a worker-private 0400 copy (`work/upload-check/`, `HighlightUploadCheckCopyAdapter`, the only file the check writes) and
  sniffs, scans and probes the copy; ACQUIRE copies an upload and checks its hash BEFORE any tool probes it; a link
  download's scan returns the sha256 that ACQUIRE compares with the file it records. The upload probe takes
  `HighlightProbeScope.UPLOAD` (`-format_whitelist mov,matroska,webm`). clamd's `Heuristics.Limits.Exceeded.*` is
  `HIGHLIGHT_SOURCE_SCAN_LIMIT` (a limit WE introduced: never in `HIGHLIGHT_USER_CAUSED_FAILURE_CODES`, so it never burns
  a monthly job; `HIGHLIGHT_SOURCE_TOO_LARGE` stays the user's own), never infected. `highlight_worker_upload_guard` (grants
  constants, applied at boot) allows a worker lease write only as a claim (generation + 1, a free row, a short lease), a
  renewal or a release, a verdict only as a release of a held lease, READY only with a real hash, a length and size within
  the queued limits and a scan time of now, and a statement may change one row; it narrows the gap, a compromised worker
  can still claim and finish an unleased row. Private copies of earlier claims are removed at the next claim and on the
  loop tick. A first atom of `moov`, `mdat`, `free`, `skip`, `wide`, `pnot` or `junk` is a valid MP4/MOV start.
  The fake clamd flags EICAR only as a whole file (real ClamAV does not flag it inside a video): use `fakeVirusMarker`
  for "infected" in specs. Known risk: many accounts can reserve the open-upload budget (ADR-259, decision 16).
- **A file above clamd's stream limit is scanned in windows (ADR-272).** `upload-check` sends 1.5 GiB windows that
  overlap by 256 MiB and cover every byte (`highlightScanWindows`, `HighlightClamdClient.scanFile(..., window)`); the
  first window that is not clean refuses the file, any error or timeout retries or refuses it like a single scan. The
  largest upload is `min(maxUploadBytes ?? 4 GiB, maxSourceBytes, 20 GiB)` (`HIGHLIGHT_UPLOAD_HARD_MAX_BYTES`); the retry
  budget, the stuck-check sweep and the browser's wait grow by one window of time per extra window. Windows cannot see a
  start-of-file signature mid-file (the real-ClamAV spec says so). Link downloads keep the clamd cap.
- **`youtubeDownloadEnabled` (absent = on) is the YouTube video-download switch (ADR-272).** Off refuses a YouTube link
  before any charge in the probe, quote, PREFLIGHT and ACQUIRE (`HIGHLIGHT_YOUTUBE_DOWNLOAD_DISABLED`) and in chat's
  media-link fetch (`MediaLinkFailureCode.DOWNLOAD_DISABLED`, `MediaLinkGateService.assertDownloadAllowed`). A page that
  only embeds YouTube is covered too: while off, the Highlight probe and download and chat's link download give yt-dlp no
  YouTube extractor (`HIGHLIGHT_YTDLP_NO_YOUTUBE_ARGS`); a new yt-dlp media call must pass it. Uploading to YouTube is
  separate; the Live recorded-video path is not covered. Keep the switch server-side only.
- **A link download is capped at what the scanner can take.** `highlightLinkSourceMaxBytes` = the smaller of the policy's
  `maxSourceBytes` and ClamAV's 2,147,483,645 bytes goes to yt-dlp's `--max-filesize`, the wire cap and the watchdog, so a
  bigger file stops early (`HIGHLIGHT_SOURCE_SCAN_LIMIT`) instead of being refused after the download. The format choice
  takes a smaller rendition first, so this happens only when none the site states fits.
- **The scan endpoint is a contract with file-service** (`file-scan/clients/file-scan.client.ts`): body
  `{ filename, mimeType, contentBase64 }` (a fixed generic name, never a user's), `200 { clean: true }` is the only pass,
  422 is a refusal, **everything else (503, 404 from an older file-service, 401, a malformed 200, a timeout of 15 s) is no
  verdict**. Deploy file-service BEFORE live-service, or every browser chunk, segment and recording is refused (503).
- **The worker has no route to file-service**, so the worker path (G3) scans with clamd directly and the API-role paths
  (G4, G6) use the endpoint. A new path that reads outside bytes goes through one of the two and is added to this table
  and to `file-scan/__tests__` or `upload-check/__tests__`. The no-shell spec covers `upload` and `upload-check`.

## Upload scanner health (2026-12-03, ADR-259 amendment)

- Only the worker can reach `highlight-clamav`. `HighlightScannerHealthReporterService` (engine roles, every 60 s) asks
  `zVERSION` and upserts the one row of `highlight_scanner_health`; `/health` (`ScannerHealthService`) reads it. Never
  make the API role, health-service or anything else connect to the scanner.
- Down = unreachable (written only after two misses in a row), or a heartbeat older than 5 minutes or over 1 minute in the
  future (production; development reads `disabled`). `/health` skips the row when its database check failed. Signatures
  older than 48 h are their own `down` key. The row is the one place health reads: no row or a failed read is "not measured" and
  never takes Live down.

## Highlight Studio selection and copy (2026-11-29, work package 7: built, tested on fakes, no real model or Postgres)

`highlights/selection` registers CANDIDATES and JUDGE, `highlights/copy` registers COPY: with them every stage has one
handler. `selection/__tests__/highlight-stage-chain.spec.ts` boots the real module and runs one job to COMPLETED over
fake edges; keep it green when a stage's inputs or ports change.

- **The estimate is the call plan.** Judge and copy sizes are the contract
  `contracts/constants/highlight-model-call.constants.ts` (shortlist `max(clips, min(clips x candidatesPerClip, maxCandidates))` = 5 a clip up to 150 by default, one rule
  `highlightShortlistSize` that the estimate and CANDIDATES both call; 8 a batch, one call per pick and batch, so judge calls
  are picks x `ceil(shortlist / 8)`; one per clip). `candidatesPerClip` and `maxCandidates` are optional Highlight policy
  settings (absent = 5 and 150; bounds 1 to 10 and 1 to 300; it was 3 and 60 before 2026-12-13, ADR-237 amendment). **CANDIDATES calls no model** and there is no proposal, verify or rerank pass: each would be spend the
  user never approved. Add a call only together with the estimate.
- **No double or useless spend.** An INVALID_REPLY or REFUSED unit fails at once (the gateway already repaired it
  and, for the pick's own failures, already tried up to two replacement models, ADR-255); a
  pick that can no longer finish enough of its batches (90%, or all but one), or a job that can no longer reach
  `minJudgeModels`, is not called.
- **CANDIDATES** (`window:N`, `merge`): code owns every timestamp. `cutHighlightClip` picks the start and end TOGETHER
  inside the user's length (`highlight-cut-pair`), only from places outside speech: between two sentences, or a
  measured silence or scene change where nobody speaks (`SOFT`); the aimed second when it is outside speech is `HARD`.
  With no such pair the cut is `midSpeech` and the merge drops it while any clean proposal exists (kept, `HARD`, only
  when the whole video has none). Never lengthen a clip by adding seconds to an edge: that gave every clip exactly the
  minimum, mid-sentence. A judge's suggested edge moves only to a clean place. Clusters compare with their anchor only.
  A detector's English `why` is never shown. No observed moment is `HIGHLIGHT_NO_CLIPS`.
- **Close look** (`look:N`, CANDIDATES phase 2, after `merge`): planned only when a pick sees images and the media tool is
  there, 8 candidates a unit, 2 units at once (CANDIDATES runs 4 otherwise). The worker cuts a 4x2 contact sheet of 8 frames
  from the candidate's start to its end out of the SOURCE asset with the guarded ffmpeg wrapper (`extractSheets`, local files
  only, `.part-<generation>` then rename) into `work/<job>/look-<key>/`, 200 KB at most (320x180 cells, then 224x126). No
  model is called and nothing is charged. It is best effort: a look that cannot be cut or is too large degrades the unit,
  never fails the stage, and that candidate goes to the judges with its sweep sheet alone.
- **No outro, sponsor or call to action** (`highlight-promo.constants`, 13 languages): such a sentence is a part no clip
  may touch, in the last 15% (60 s to 5 min) everything after it too, and a moment peaking there is dropped. The OBSERVE and judge prompts
  say the same, and `AD_OR_SPONSOR` from two judges that are at least half of them drops the candidate (`PROMOTIONAL`).
  New patterns stay bounded and go through the time-budget spec.
- **Ranks follow the score.** `pickHighlightClips` chooses with variety, then ranks the chosen ones by score, because
  the UI's "Best first" sorts by rank.
- **JUDGE** (`model:P:batch:N`, `select` in phase 1): `select` creates the clips WITH template text, so no clip ever
  lacks copy. The quality floor and the overlap rule are never relaxed; the variety caps are. `explanation.proposedBy`
  is the number of judges who would publish it (judges do not propose). A judge's frame claim counts only when it was
  sent an image of that candidate (the sweep sheet or its close look). A seeing pick gets both for every candidate of its
  batch: up to 16 images (`HIGHLIGHT_JUDGE_CALL_MAX_IMAGES`; `HIGHLIGHT_MODEL_MAX_IMAGES` 16, 4 MiB in all), 2,000 tokens
  an image in the estimate. The prompt says which image is which ("a close look" or "a sweep sheet"). `persist` of `select` never writes when the job already has a clip.
- **COPY** (`clip:R`, pick 0): the update is conditional on `editedByUser: false` and a live clip. Only a wallet or cap
  answer pauses. No link, address, @mention or angle bracket survives; tags are one string of at most 500 characters
  counted both as stored and as YouTube counts them.
- **What a judge writes is read by the user.** The prompt keeps the clip's own speech (`SPEECH:`) apart from
  `BEFORE THE CLIP, NOT IN IT:` and `AFTER THE CLIP, NOT IN IT:` (one list let a judge claim words said after the
  clip), and `highlightWhyWithoutIds` cuts any clause naming a candidate id (`c04`) from `why`.
- **COPY researches each clip first (2026-12-13, ADR-237 amendment).** With a web search AND a platform model, EVERY
  selected clip (`highlightClipResearchCount`, no cap of its own) gets `research:R` (phase 0) and their `clip:R` moves to phase 1, planned by
  `planPhase` from the finished research units (the sheet rides in the copy unit's input, read back through
  `highlightClipSheetSchema`; no sheet and no research unit are both today's copy). The unit makes ONE search (query
  from the clip's own words, the brief's names it says and the topic, through `sanitizeHighlightQuery`; never the note,
  the style request or an address) and ONE platform TEXT call (stage COPY, `hlp:<job>:research:R`; the gateway operation `COPY_CLIP_RESEARCH`,
  its request id accepted only for a COPY unit `research:<rank>` of the job, never another COPY unit or stage). A fact survives only when it quotes a cited source word for word, its numbers are in
  the quote, it shares words with the quote and it is not `BREAKING`; a keyword only when the sources, the clip's words or
  the brief names contain it. Every failure ends the unit DONE with no sheet and is never retried (a retry would search
  again); an aborted unit is asked again. The copy call stays inside the estimate's 12,000 characters.
  The research is platform-paid but IS in the estimate (below); the job's search ceiling (`maxSearchesPerJob`, 58 when absent =
  RESEARCH's 8 plus one search for each of up to 50 clips) is shared with RESEARCH.
- **The estimate also holds the platform lines (2026-12-13, ADR-237 amendment).** `highlightPlatformLines` adds clip research,
  caption correction, clip re-hear and the doubled OBSERVE sweep to low and high; counts come from
  `contracts/utilities/highlight-platform-calls.utility.ts`, sizes from the contract constants, each line priced at the first model
  of its platform chain (`HighlightEstimateService.platformRates`) else the lead pick's rate; Free is quoted nothing. A new
  platform call that runs per clip or per source minute gets a line there and a drift-spec row, or the approved cap undercounts.
  They are in the quote, the approved cap AND the wallet charge (ADR-303, owner decision 2026-12-13): see the next bullet.
- **The platform steps are charged at actual use (2026-12-13, ADR-303).** `HighlightPlatformChargeService` (port
  `HIGHLIGHT_PLATFORM_CHARGE_PORT`, API role only, listed in the worker graph's `NEVER_IN_THE_WORKER`) charges the clip re-hear
  (gateway `hear`, `CLIP_REHEAR`), caption correction (`hlk:`), clip research (`hlp:<job>:research:<n>`) and the SWEEP share
  (`highlightSweepShare`) at the provider's reported cost through `HighlightFixedChargeManager.openWithin` (reserve under the job
  lock BEFORE the call, ledger row before finalize, key `hlx:<code>:<request id>`, kind MODEL, workflow `highlight_platform`).
  One call is capped at its quoted maximum, a step at its estimate line (`allowance`, summed under the lock); both read the SAME
  `highlightPlatformQuote` the estimate multiplies, so a new platform call needs a quote line AND a category or it is uncharged.
  A failed, unusable or unknown-cost call is abandoned (hold released, no ledger row, key stays free). A refusal pauses the three
  optional steps and is absorbed (platform pays) for the SWEEP; a meter that cannot answer is `HIGHLIGHT_BILLING_UNAVAILABLE`,
  transient, nothing sent. Free and no-pick jobs are uncharged. Never route a `hlx:` charge outside the reservation path: the
  zero-clip refund finds it by its reservation key.
- **Replay:** the judge and copy reply schemas accept their own output (no transform): the gateway validates a stored
  reply again.
- **Flags, `verification` and `boundary` decide auto-upload** (see "Highlight Studio YouTube upload"). Changing what
  SELECT stores changes what may upload without a person looking.
- **No pick has to see images** (2026-12-01). `minVisionModels` is 0 to 5, seeded 0; migration
  `20261201090000` moved a stored 2 to 0 once. With fewer than 2 seeing judges the engine runs unchanged, the frame
  check is `UNAVAILABLE` (never a drop) and nothing auto-uploads. `highlight-seeing-judges.spec.ts` and the 0/1
  cases of the chain spec hold this; do not lower `HIGHLIGHT_VERIFY_MIN_VIEWERS` to make auto-upload pass.

## Chat link analysis (`modules/media-links`, ADR-271, 2026-12-04)

`POST internal/media-links/{describe,fetch}`, `ServiceTokenGuard` only, called by chat-service. Contract:
`MediaLink*` types in `@claw/shared-types`. Rules that must not be broken:

- A link off the registry is `UNSUPPORTED_LINK` **before** any network request or quota count; chat relies on it.
- No cookies, accounts, logins, outside proxies, PO tokens or higher request rates. Never add one (Highlight's paid fetch
  of ADR-302 does not apply here).
- yt-dlp runs only through `MediaLinkToolManager` (own egress proxy, byte cap), with `HIGHLIGHT_YTDLP_SAFETY_ARGS`, on
  the canonical URL. Captions come from `--load-info-json`, so the page is asked once.
- Every downloaded file is scanned (`LiveMediaGuardService`) before ffmpeg or any parser; picture and sound are two
  files joined only after both are clean. Never add `+` to the format: yt-dlp would merge before the scan.
- The length is checked before the download (live, unknown or too long is refused). Cap 50 MB, 480p, 1800 s.
- A post with no video: `mediaLinkImageUrl` picks one picture, `MediaLinkImageManager` fetches it with `pinnedGet`
  (never a plain `fetch`), each redirect checked again, `assertImageBytes` (content sniff + scan) before the write.
  `durationSeconds: 0` is the contract for "this is a picture".
- `fetch` stores the user's file, which starts the paid video pipeline: never store for a caller that hung up or
  with less than the store timeout left; delete the file if the caller left during the store.
- Captions are scanned (`assertCaptionBytes`) before they are parsed.
- **"No captions" is a money statement** (chat may then pay for a download): say it only when the platform lists no
  track, or the track was read and holds no words (or came only in a format that cannot be read). A listed track that
  could not be read (timeout, refusal, empty run, scan refusal or no verdict) makes the item `ok: false` with its
  code, plus a `description` (probe text only, empty `transcript`) that a caller must never download or charge for.
  Never turn that into `ok: true` with an empty `transcript`. 12 s an attempt, one retry for `TIMEOUT`/`UNAVAILABLE` only,
  all inside the 27 s describe deadline.
- `maxDurationSeconds: 0` is "picture only". Twice a user's slots must stay under the replica's. Stored link bytes
  are capped at 500 MB per user and day.
- Caps, slots and timeouts are constants; the only switch is the optional policy key `chatMediaLinksEnabled`
  (absent = on, never seeded, unreadable policy = off). Keep both timeouts under chat's (30 s, 240 s).
- Never log a link whole or yt-dlp's text. The stored file name never holds the title.

## Platform media hand-back and stored settings (2026-12-22; real image and one real YouTube clip run, file-service stubbed; not deployed)

- `modules/platform-media` hands back the audio or video of a public link. Rules:
  [its CLAUDE.md](src/modules/platform-media/CLAUDE.md). It imports `MediaLinksModule`, so slots, quotas and gates are shared.
- **Plan money limit (2026-12-25).** New work asks `PaygMeter.mayStart` once (`HighlightStartGateManager` in job create,
  `LiveStartGateManager` in session create, and the maybe pick of a finished job); never ask between the steps of running
  work or on Continue (`highlightTokenRoomError`, tokens only). Highlight's finished-job costs
  go to auth through `highlights/billing` `HighlightCostRecordService` (`highlight-cost.*` settings; rules in
  `planHighlightCostRecord`). A new kind of `highlight_provider_costs` row must be classified there. Known open
  points are tracked internally.
- `modules/tunable-settings` hosts scopes `highlight-cost` and `platform-media` (`@claw/shared-settings`, tables `TunableSetting` and
  `TunableSettingHistory`) at `live/admin/tunable-settings`. Live has no global `PermissionGuard`, so the module adds it to
  this route. The highlight worker's database role has no grant on these tables. A new scope adds a file under `settings/`.
- `GET /api/v1/metrics` (public, `claw_live_*`) reports settings health.

## Constraints that bite

- **ffmpeg is a runtime dependency.** Both Dockerfiles install it and fail the build when `ffmpeg`/`ffprobe` are missing.
  Spawn it only through a bounded wrapper (timeout, output cap), never with a shell.
- **SSRF.** Only `https:` sources (plain `http:` only when `LIVE_ALLOW_HTTP_SOURCES=true`, dev and QA), public addresses
  only, DNS resolved once and the connection pinned to that address (`common/utilities/pinned-request.utility.ts`;
  it sets `agent: false`, ADR-245: the default agent reused a pooled socket without calling the pinned lookup), no
  cross-host redirects (architecture section 1).
- **SSRF refusals are reported (ADR-233).** Only `SourcesService.resolveHls` (the user's pasted HLS URL) reports,
  and only when `SourceUnsafeException.internalTarget` is true, through `modules/sources/clients/abuse-signal.client.ts`.
  Never report from the HLS proxy, a worker, a platform link or server pull: those hosts are not the viewer's choice.
- **ffmpeg reads only local files, and only real media.** The worker downloads segments itself, then runs ffmpeg on
  the local file. Every Live input takes `FFMPEG_INPUT_GUARD` (`-protocol_whitelist file` and `-format_whitelist
mov,matroska,webm,mpegts,flv,aac,mp3,ac3,eac3,ogg,wav,flac`) before `-i`; the vision step takes
  `FFMPEG_VISION_INPUT_GUARD`, which adds `image2` for the JPEG a recorded run cut. Without it, an HLS playlist or a
  concat script that arrived as a segment made all three readers return audio and frames of ANOTHER file on the same
  disk (proven 2026-11-29 with ffmpeg 5.1.9). A new container goes into the list and into
  `processing/workers/__tests__/live-ffmpeg-input.spec.ts` (real ffmpeg, `LIVE_FFMPEG_SPEC=1`). The fixture
  broadcaster reads one bundled file and keeps the protocol guard only. Not covered: the ffmpeg that yt-dlp starts to
  merge a recorded download.
- **Server-side reads: every platform except Discord (ADR-221 batches 3-4, owner decisions 2026-11-23).** A live
  stream is `SERVER_PULL`: `services/server-pull-resolver.service.ts` uses Twitch's web-player token (a `forbidden` token
  is honoured) or, for everything else, the pinned `yt-dlp` binary (argv only, `--use-extractors default,-generic`, the
  canonical watch URL we built, only an https HLS result, 30 s, cached 60 s). One `PUBLIC` run serves every viewer; the
  worker's pin is the resolved CDN's registrable domain; policy `serverPullPlatforms: []` turns it off with no network
  call. Never run yt-dlp through a shell or on the raw pasted URL; every Live call goes through `YtdlpRunnerService` (Highlight has its own runners, see the media section) (cap 4,
  a 5th waits up to 30 s; YouTube retried with `player_client=android_vr` only on a bot-check). **Server only (owner
  2026-11-26):** an unreadable link is read once more after 2 s, then it is `LINK_ONLY` with reason
  `SERVER_PULL_UNAVAILABLE`; it NEVER falls back to the viewer's tab audio or microphone (`BROWSER_CAPTURE` is no
  longer chosen; the capture code serves only old sessions). `LINK_ONLY` = session `UNSUPPORTED`, no run, no billing;
  Discord is refused with `LIVE_DISCORD_PRIVATE`. YouTube `@handle` and vanity links are refused with
  `LIVE_YOUTUBE_HANDLE_UNSUPPORTED`.
- **A capture run is private and AUDIO only.** Scope `PRIVATE:<userId>`; mode forced to `AUDIO`; `run.captureSessionId`
  is the only session allowed to push audio (the newest session of the viewer takes it over). No chunk for 20 s →
  `DELAYED`, so accrual stops.
- **Audio is accepted only from a billable, watching session**: state `ACTIVE` or `GRACE` (an allow-list,
  `LIVE_CAPTURE_ACCEPTING_STATES`) and a heartbeat or session start under 20 s old. A PAUSED or silent session gets 409,
  so nobody gets free transcription (security review 2026-11-22). The raw body is proven a `Buffer` with
  `instanceof`, after `Array.isArray`/`typeof` checks (the guards CodeQL recognises), before any `.length` read,
  in the service and again in the WAV parser (CodeQL js/type-confusion).
- **The staff plan slug `admin` must exist in the policy** (`plans.admin`, seed v1 gives 36000 s); a plan without a row
  falls to `defaultPlan` (0 free seconds).
- **Dev frontend needs a restart** (`docker restart claw-frontend`) to see new routes or edits to existing files.
- **Fenced writes.** Every worker commit runs in a transaction that first checks the run's `generation` and status; a stale
  worker or a deleted run writes nothing (architecture section 3).
- **Money rows are immutable.** `LiveUsageCharge` and `LiveProviderCost` carry unique idempotency keys; corrections are
  new compensating rows, and history deletion never deletes them.
- **Policy is data.** Limits, prices, free seconds and the kill switch live in `LivePolicyVersion`, not in env or code.
- **Stream speech is untrusted.** Delimited as data in prompts; model output is schema-validated plain text.
- **Every billed output token of a platform call is counted once (2026-12-01).** Billed output is completion plus
  `unreportedOutputTokens` (Gemini's thinking is only in `total_tokens`); use `highlightBilledOutputTokens`. Both
  platform clients send `geminiThinkingSetting` (`@claw/shared-utilities`, never a second table) and add its room to
  `max_tokens` and, for Highlight, to the reservation. `LiveModelClient` prices each answered attempt and puts the
  sum on `ModelReply.costMicroUsd` or `LiveModelError.costMicroUsd`: a new Live model call records that number.
  Platform books only: no user charge may read them. Service guide "Platform text and vision calls".
- **A speech cost is booked when the reply arrives, never only in a fenced commit (2026-12-01).** A heard chunk's
  key names the reply (`stt:<run>:c<startAt>:<uuid>`); the commit writes it again. Both speech clients send
  `x-caller-timeout-ms` equal to their own timeout, so file-service answers first; `estimated: true` goes into the
  `estimated` column. A new speech call site must do both.
- **Every billed speech call is a cost row (2026-12-01).** `TranscriptionAdapter` returns `{ reply,
failedAttempts }` and never retries a 400, 413 or 422 (`TRANSCRIBE_PERMANENT_STATUSES`).
  `TranscriptManager` books each failed attempt at once (`stt-failed:<run>:<startAt>:…`, `succeeded: false`),
  outside the fence, also when the chunk becomes a GAP. They count in `dailyBudgetMicroUsd` and in the admin
  STT calls and failures.
- **Spoken language and context (2026-11-24, ADR-221 batch 5).** A caption's language comes from file-service's
  `[[lang:xx]]` tag, else `scriptLanguage`, else the run's last Latin language (`resolveSpokenLanguage`); never translate
  a caption into its own language. Cards and highlights are BOTH sent to `translateCard`, tagged by
  `cardLanguage` (their own text, never the last caption's language; 2026-11-24 bug: Arabic highlights for an English
  viewer), and `SummaryManager` translates them (FINAL too) BEFORE publishing the originals. Summaries are written in `OUTPUT_LANGUAGE` (the spoken language) and may ask for one
  web search (`LiveResearchClient`, research-service `SEARCH_ONLY`, `platform:live-intelligence`, 1/min, 20/run). A
  URL never reaches a prompt. YouTube channel links get `live_chat?v=<id>` from yt-dlp's printed video id.
- Prisma client is generated to `src/generated/prisma` (git-ignored); `npm run build` and `npm test` generate it.

## Recorded videos and the one-click summary (2026-11-24, ADR-221 batch 6)

- `RECORDED` capability: resolve tries live (`SERVER_PULL`) first, then `RecordedVideoService.probe`; longer than
  policy `recordedVideoMaxSeconds` (3 h) → `LIVE_RECORDED_TOO_LONG`. Scope `PRIVATE:<userId>`, no chat.
- `RecordedChunkSource` downloads once (yt-dlp, run temp dir, printed path must stay inside it) and plays along in 6 s
  chunks; a summary run (`SUMMARY:<userId>` scope, `summarize: true`, RECORDED only) reads 30 s pieces at full speed
  on media time from the run start. Nothing advances unless a viewer of the run is ACTIVE or GRACE.
- **Summary billing:** the run writes `processedMediaSeconds`; a summary session's heartbeat accrues exactly the new
  processed seconds, fenced on `accruedMediaSeconds`, and NEVER wall time (a fall-through over-billed once). Detach
  folds the media processed since the last heartbeat into the final block, and a summary run waits whenever it is more
  than `SUMMARY_MAX_UNBILLED_SECONDS` (180) ahead of what its viewer was billed (security review 2026-11-25). A
  summary's mode is fixed (a run switch would restart its billed count); `switchRun` also resets `accruedMediaSeconds`.
- Facebook share links: one redirect, guarded, on `facebook.com` only, sent as `ClawAI-LinkCheck/1.0` (no client name
  → `/unsupportedbrowser`). Host-matched paths are kept unescaped (yt-dlp matches `@a:1` and `fid=1:2` literally).
- `HLS_PLAYLIST_MAX_BYTES` is 4 MB: a YouTube news channel's 12 h master playlist exceeds 1 MB.
- QA: `scripts/qa/live-platform-sweep.mjs <cases.json>`, `scripts/qa/live-summary-run.mjs` (LIVE_QA_URL), and
  `live-language-matrix.mjs` (accepts RECORDED). Run at most 2-3 cases at once (yt-dlp cap 4 per replica).
- **End of a run:** `RunWorker.summarizeTheRest` summarizes what was never summarized (and samples the last frame)
  before `summarizeFinal`, which only reads SUMMARY cards: a short video used to end with no report. Resolve returns
  `portrait` (reported frame size, else the link shape).

## Round 2 (2026-11-26, ADR-221 addendum)

- **Translations** are checked for the target script (`isInLanguage`) and asked again up to 3 times; never publish a
  "translation" in the source language.
- **Songs:** file-service marks sung lines with ♪; `lyricResearchQuery` searches the longest sung line + "lyrics"
  when the model asked for no search (max 3 per run). Lyrics are never the singer's real state (every prompt says so).
- **Agents:** `LiveCouncilService.draftThenMerge` runs the policy's `councilModelChain` (1..3) in parallel, then the
  main chain merges. Summaries, highlights, FINAL and the report use it; captions never do. Add a new analysis call
  through it, never through `LiveModelClient` directly.
- **Video report:** `ReportManager.writeReport` runs after `summarizeFinal` on `SUMMARY:` runs only: 5-minute parts →
  moments about every 10 s, then the overview; one `REPORT` event (`eventKey: report`) in the viewer's language.
- **Pulling a stream (round 2):** yt-dlp prints `%(http_headers)j`; only an allow-list (user-agent, accept,
  accept-language, referer, origin, sec-fetch-mode) is forwarded to the CDN by the probe and the worker, never a
  cookie (Roya, RaiPlay, Odysee, VK answer 403 without them). An encrypted playlist (`#EXT-X-KEY` other than
  `METHOD=NONE`) is refused at the probe. A second CDN joins the host pin only through the reviewed
  `SERVER_PULL_EXTRA_CDN_SUFFIXES` (TikTok `realcrius.com`, CBS `cbsivideo.com`). A platform is claimed live only after
  a real session produced captions (`live-language-matrix.mjs`, `LIVE_QA_PARALLEL=2`).
- **Never log a pasted link whole.** A share link is a secret (Google Drive file id, Dropbox `rlkey`, signed CDN
  token, an Imgur id). Log `logSafeUrl(url)` / `logSafeId(match.id)` (host only) and never yt-dlp's error text,
  which echoes the link and id: log `ytdlpErrorCategory(stderr)` (commit security reviews 2026-11-26).

## yt-dlp runs away from this service's secrets (security, 2026-12-10)

- In both compose stacks `live-service` runs yt-dlp in the `video-downloader` container (same image,
  `dist/ytdlp-runner.main.js`): no `env_file`, no certificate, no data volume, one internal network that holds only it
  and `live-service`. Its way out is this service's egress proxy, which then listens on that network
  (`YTDLP_RUNNER_PROXY_HOST`). Before, a bug in yt-dlp could read every platform secret and the TLS private key.
- **Run yt-dlp only through `runYtdlp(this.egress.ytdlpRemote, args, options)`**, never
  `runBoundedProcess(YTDLP_BINARY, ...)`. The one exception is the Highlight download (`highlight-download.manager.ts`),
  which runs only in the engine, already inside the worker's own boundary (and in development's `LIVE_ROLE=all`).
- A run's files travel back over HTTP into the caller's folder: the run's folder is the value after `--paths`, the one
  file it may read is the value after `--load-info-json`. A new argument that names a local file needs the protocol
  extended (`sources/dto/ytdlp-runner.dto.ts`), or it will not exist over there.
- The reply is treated as hostile (plain file names, size caps). No local fallback: downloader down means the read
  fails. Unset `YTDLP_RUNNER_URL` means yt-dlp runs in this process (the worker, a host run, the tests).
- Still here: `ffmpeg`/`ffprobe` decode downloaded media inside `live-service`, next to its secrets (scanned first;
  the Highlight worker is the isolated decoder).
- Guard: `tools/__tests__/egress-isolation-network.test.mjs`. Live proof: `scripts/qa/egress-isolation-proof.mjs`.
- `scraper-egress` and its DNS relay (`src/scraper-egress.main.ts`) are the research sidecars' and the research headless browser's way out (ADR-121, ADR-292). It is always on (no profile) and sits on four internal networks (one per sidecar group and the browser's) with a fixed `.2` address on each, plus its uplink; a new network it joins is a security change (`tools/__tests__/egress-isolation-network.test.mjs`).

## Child tools see no secrets (security, 2026-11-29)

`spawnProcess` gives ffmpeg and yt-dlp only `childEnvironment()`: the names in `CHILD_PROCESS_ENV_ALLOWLIST`
(`process.constants.ts`). They parse untrusted pages and media, so no database URL, token or key may reach them. Never
spawn a tool without it, and add a variable to the list only when a tool provably needs it.

## Researched context and the full export (2026-11-29, ADR-221 addendum)

- **CONTEXT card** (`ContextBriefManager`, one per run, `eventKey: context`, version bumps on rewrite): keywords per
  transcript window, up to `maxQueries` planned searches, one `SEARCH_THEN_FETCH` research run (20 pages read),
  keywords again from those pages, then topic, background, explained terms, **cited** facts, sources and the keyword
  list, written in the viewer's language. A fact without a real source number is dropped (`citedFacts`). Live
  streams: first after 5 min, then every `refreshSeconds`, beside the summary job. Summary runs: once, after the
  report. Limits and on/off: policy `contextBrief`.
- **Web text has one door** (`LiveResearchClient`): every page title and excerpt is stripped of links and markup
  (`withoutLinksOrMarkup`) and hosts lose `www.` before any prompt, card or export. Never feed web text to a
  prompt another way: a planted link would pass the "the source had it" check and turn clickable in a PDF
  (security review 2026-11-29). `LINK_PATTERN` matches anywhere (no word boundary: `_https://` slipped through),
  covers `mailto:` and e-mail addresses (a PDF links them), keeps every repeat bounded, and removal repeats until
  nothing changes. The PDF parser links only scheme URLs and e-mails, not bare domains.
- **The workflow name is research-service's.** `research-workflow.contract.spec.ts` reads its enum: a made-up name is
  a silent 400 and a card with no sources (that happened).
- **The end of a run holds its lease** (`RunWorker.holdingLease`). The report and context are one long loop pass;
  without renewal the 15 s lease expires, another worker claims the run and the work is lost. Put any new end-of-run
  step inside `completeAnalysis`.
- **Export** sections, in order: summary (final + video report, else the summary cards), context and research,
  highlights, timeline, captions (translated when a translation exists, up to 20,000). Headings in 13 languages
  (`export-labels.constants.ts`). A one-click summary prints video positions (`videoStartMs`), never clock times.
  PDF text is cut at 600,000 characters, captions first (they are last).
- QA: `scripts/qa/live-context-export.mjs` (`LIVE_QA_URL`, `LIVE_QA_LANGUAGE`).
- Local trap: a live container image older than the Dockerfile has no `yt-dlp`; every platform then reads
  `SERVER_PULL_UNAVAILABLE`. Rebuild `live-service`.

## History rows say when a summary starts (2026-11-29)

`toSessionView` sends `summary` and `mediaStartAt` (run start in epoch ms, null for live sessions), the same
origin `history-export.service.ts` uses. The frontend turns a summary's card times into video offsets.

## Feature access, limits and platform caps (2026-11-30)

Full contract: [service-guide-live](../../docs/04-backend/service-guide-live.md), "Feature access, per-plan limits and
the platform caps". It replaces the older gate text above wherever they differ (`HIGHLIGHTS_USE` on owner routes,
`plans[slug].enabled` as a switch, Free picks dialled with the platform's key).

- **One rule, new work only** (`resolveEntitlementFeatureAccess`). Live: `modules/access` (`LiveAccessService`).
  Highlight: `highlights/shared/services/highlight-access.service.ts`, called **inside** each new-work service. Never
  put a feature permission on a controller: it also blocks reading one's own content. **A new route must be added to
  `access/__tests__/route-gates.spec.ts` with its gate**, or that spec fails.
- **Unknown is never a default.** An auth that cannot be asked is `FeatureAccessUnavailableException` (503). A running
  Live session keeps the last good answer for at most 5 minutes; billing settles nothing while the plan is unknown.
  Never make a plan lookup return null on failure again (that priced people under `defaultPlan`).
- **Concurrency-safe by advisory lock**, proven on real Postgres by `access/__tests__/live-access-locks.pg.spec.ts`
  (it fails with any of the three locks removed): the Live session limit (`createWithinLimit`), the daily platform
  budget and dial cap (`HighlightPlatformBudgetRepository.claim`) and the Live policy `baseVersion`.
- **Platform spend is reserved, then settled.** Every platform-paid model call goes through
  `HighlightPlatformBudgetService.reserve` first; never write a `highlight_provider_costs` row for a model call any
  other way. `free_job` picks the bucket (the Free cap or the other one). Speech is checked, then recorded.
- **Free picks are chat calls** with `platformPaid: true`. chat keeps no replay for them. A 200 without
  `platformPaid: true` is not used. chat deploys before live.
- **The Highlight policy schema is strict.** `platformFreeDailyBudgetMicroUsd` and `probesPerUserPerDay` are optional
  and written by nothing; do not add them to the seeder (an older image would refuse the version). A new key of this
  kind goes in `HighlightPolicyAddedSettings`, not in `HighlightPolicyConfig` (the frontend maps that type's keys).
- **Dev trap:** a new `@claw/shared-*` symbol needs a rebuild of the `live-service` image, and every source edit makes
  the container regenerate `src/generated/prisma`, so a host test run started at that moment fails to import it.

## Platform model chains are checked on save (2026-12-01, rules/71)

- **Never read `ref.style` to decide how to dial.** Use `platformModelApiStyleFor(ref.connector)`, the stored style
  only as the fallback for a connector the table does not name. Never add a second connector-to-style table.
- Every route that saves a platform model chain goes through `PlatformModelChoiceService` (`modules/model-choice/`)
  with a chain list (`highlightPolicyChains`, `livePolicyChains`). A new chain is added to its builder, with
  `needsVision` set when any model of it is sent an image.
- **Never ask the catalog about an entry the active version already holds.** That is what lets an admin save the
  emergency stop while connector-service is down.
- `HighlightPolicyAdminService` lives in `HighlightAdminModule`. Do not move it, or `ModelChoiceModule`, into a module
  the highlight worker loads: the catalog client sends the service token.
- Adding a platform-paid connector: teach both clients to dial it, then add it to
  `PLATFORM_MODEL_API_STYLE_BY_CONNECTOR`.
- Codes and bodies: [service-guide-live](../../docs/04-backend/service-guide-live.md), "Admins choose platform models".

## A model is picked from the chat dropdown, never typed (rules/71)

A setting here that names a model is chosen in the UI with the chat dropdown (`ModelPicker`), never a text box or a
list built by the screen, and the route that saves it checks the model against the connector catalogue, not only its
shape. Steps: [`skills/pick-a-model-with-the-chat-dropdown.md`](../../skills/pick-a-model-with-the-chat-dropdown.md).

## Models snapshot view

Highlight model choice asks connector-service for `?view=highlight`. A field read from the snapshot must be listed
in that view (connector `SNAPSHOT_VIEWS`), or it arrives empty.

## Paid fetch plan limit (ADR-302 amendment, 2026-12-25)

- A facts answer of only `noResults` items is checked against the actor's newest run: a plan refusal is `PLAN_LIMIT`.
- `HighlightSourceFetchPauseService` stops that call kind until the next UTC day (or an admin Save/Test) and tells the
  admins once. Never add a retry around a paid call: a refused run is billed too.
- `POST highlights/sources/probe` may take up to 200 s; the browser and both nginx edges allow it.
