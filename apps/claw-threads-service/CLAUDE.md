# Threads Service

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../rules/65-akinator-runs-on-every-change.md)).**

Owns publication identity, immutable revisions, owner approval, comments,
reactions, change requests, moderation state, and public reads. It does not own
chat or generation data; use service APIs and never cross database boundaries.

The health-only foundation runs on port 4019. Follow the [Threads architecture](../../docs/03-architecture/clawai-threads-architecture.md)
and [product spec](../../docs/02-business-product/clawai-threads-product-spec.md).

> **Migrations, VERY STRICT:** `deprecated-prisma7-migrations/` is REFERENCE ONLY: never used, run, edited, added to,
> copied or named by a script (old migration names below are that history). Change `prisma/contract.prisma`, then
> `npm run migrate:dev -- --name x` (`prisma/migrations/app`). [Rule 52](../../rules/52-every-schema-ships-a-migration.md), [ADR-360](../../docs/13-adr/adr-360-every-service-runs-on-prisma-8.md).

## Owner generation progress, retry and delete

`PublicationGenerationOwnerService` (owner JWT routes on `PublicationOwnerController`):
`GET generation-progress`, `POST retry-generation`, `DELETE /thread-publications/:id`.
Every route resolves the publication with `findOwnedGeneration(id, ownerId)`; a non-owner,
an unknown id or an upstream 404 all answer `404 Publication not found`. Progress is
fetched live from the generation service (`ThreadsGenerationClient.getProgress`) and is
never stored here. Retry needs a DRAFT publication and a FAILED or CANCELLED job, then
re-points the same publication at the new job (`attachRetryJob`). Delete refuses with 409
when the publication is PUBLISHED or the job is QUEUED or RUNNING (cancel first); it
removes the job upstream and the publication row (revisions cascade). Public discovery,
sitemap and slug reads filter on `status = PUBLISHED`, so a failed or running draft is
never public; repository tests prove it. `GET /thread-publications/public/sitemap` takes `locale` (one content
language, unchanged) or `scope=all` (no locale; every content language, same paging and
`publishedAt desc, slug desc` order, same visibility filter); `locale` without `scope=all` is required (400).

## Owner progress stream (ADR-201)

`GET thread-publications/:publicationId/generation-progress/stream` (`PublicationGenerationStreamController` ->
`GenerationProgressStreamService`) is the SSE twin of `generation-progress`: same owner-only rule (`getOwnedJobId`, then a
404 before any byte), full `progress` snapshots with a content-hash `id:`, `terminal`, `heartbeat` (15 s), `reconnect`
(10-minute lifetime), `gone`, `error`. One `GenerationProgressWatcher` per (owner, publication, job) per replica reads the
generation service every 400 ms (1 s when idle) and fans out to all tabs; it emits only on change, never overlaps reads, backs
off on errors and stops with its last stream. Caps per replica: 3 streams per publication, 6 per user (429). Backpressure keeps
only the newest snapshot. Never read the publication row per tick, never add per-tab upstream work, never send another
user's data. nginx must have the unbuffered regex location (RESTART nginx, do not reload). The generation service emits no
step events yet; a per-step event would replace the polling read inside the watcher.

## Board search projection (ADR-177)

`thread_publication_search_docs` is the only source for the Board list and suggest endpoints. A row exists only while the publication passes the public discovery predicate; every state change that can remove visibility (unpublish, revoke, safety change) must delete or update the row in the same transaction. Use the one shared visibility predicate, parameterised SQL only, and the one pure search normaliser for both index and query (never strip marks for Devanagari or Thai). Counters are denormalised: bump them in the existing write paths and let the reconcile job heal drift. Revoke is `POST thread-publications-moderation/publications/:id/revoke`. Board items carry `owner { username, displayName } | null` (named by auth-service, never an id or email; ADR-180). See [service guide](../../docs/04-backend/service-guide-threads.md) and ADR-177.

## Thread generation access (ADR-242)

Creating can be switched off per role or plan. Reading and taking part never can.

- **One gate:** `ThreadGenerationAccessService.assertCanGenerate(ownerId)` (`modules/generation-access/`) runs the shared
  rule (`resolveEntitlementFeatureAccess`, `THREAD_GENERATION`): administrators always, else the role permission AND the
  plan state `ENABLED`. A missing `featureAccess` (older auth-service) is HIDDEN, so **deploy auth before this service**.
  Entitlements are read on every call (`enforceTrial: false`), never cached. Threads has no platform switch of its own.
- **Gated, before the first write:** start (after the idempotent replay, which still answers its job), retry (after the
  owner 404), `editRevision` (so an AI accept of a suggestion is gated too and the suggestion stays `PENDING`), safety
  resolution of a never-reviewed draft (before consents are stored), format preview (before the day's pass is reserved),
  recommended team (before its cache).
- **Never gated:** public reading, comments, reactions, viewer, credits, suggestions, reports, views, the Board; owner
  `mine`, state, progress, stream, review state, cancel, unpublish, delete, export, publishing approved content,
  declining or hand-accepting a suggestion, hiding or consenting on an already-reviewed draft (no model runs);
  moderation. None of these reads entitlements, so they work while auth is down.
- **Refusals** (`{ message, code, statusCode, feature, reason, featureState }`, the fields auth-service sends): 403
  `FEATURE_NOT_PERMITTED` (role, always `HIDDEN`), 403 `FEATURE_NOT_IN_PLAN` (`LOCKED` = offer an upgrade, `HIDDEN` =
  show nothing), 503 `FEATURE_ACCESS_UNAVAILABLE` (never a 403, never an assumed plan).
- **The budget's refusals pass through** both HTTP clients (`budgetRefusalFrom`): the same two 403 codes, and
  `THREAD_GENERATION_ALLOWANCE_UNAVAILABLE` for a used-up allowance, including the monthly Thread allowance of 0
  (`feature: THREAD_GENERATION`, `window` `MONTH` or `LIFETIME`). Only that allowance limits a Thread: never gate or
  explain a Thread from `allowResearchMode`, `allowJudgeMode` or `allowCriticReview`. A 403 that names no cause is
  `THREAD_GENERATION_NOT_IN_PLAN` with a sentence that names no mode. auth-service owns the meter; do not count
  Threads here.
- **A new route** must be added to `app/__tests__/route-access.fixture.ts` with its class, or the inventory spec fails.
  `feature-access-over-gating.spec.ts` then calls it over real HTTP. **Never** put `@RequirePermissions` on a mixed
  controller; only moderation controllers carry it. A new path that makes a model write calls the gate first.
- Specs: `modules/generation-access/__tests__/`, `app/__tests__/`, `budget-refusal.passthrough.spec.ts`.
  Live (local only): `scripts/qa/live-thread-generation-access.mjs`.

## Start checks (ADR-174)

`POST /thread-publications/generations` goes controller -> `PublicationGenerationStartService.start`
-> `ThreadGenerationAccessService.assertCanGenerate` -> `GenerationPreflightService.prepareStart` ->
`PublicationLifecycleService.enqueueGeneration`.
The preflight runs before any job, budget or publication exists and never calls a model:
spend cap >= `MIN_THREAD_SPEND_CAP_MICRO_USD` (10,000, one cent; a retry's `spendCapUsd` has the
same floor), every provider/model (fallbacks too) known to
`ModelCatalogClient` (routing-service `context-window` lookup, `known`), and every seat's primary on
the caller's plan (`isModelAllowedForUsage(..., PRIMARY)`, the chat test). Plan or catalog
unreadable -> 503 (fail closed). Refusals use `codedErrorBody` = `{ message, code, statusCode, ...own
request fields }`; codes live in `ThreadGenerationErrorCode`. Never put another user's data, a
plan list or a secret in a refusal. A missing or foreign source chat thread is `404 Source thread
not found` (same body); a budget 403 from auth-service that names no cause maps to
`THREAD_GENERATION_NOT_IN_PLAN` (see "Thread generation access" for the ones that do).
`CONNECTOR_SERVICE_URL` is the shared `.env` value (default `http://connector-service:4003`); the
catalog check is an exact match against its public picker catalog, never the routing context-window
heuristic. The frontend still shows one generic sentence for any 403 on start; mapping these codes to
the 13 locales is open.

Start and retry bodies go through `ZodValidationPipe(schema, ThreadGenerationErrorCode.REQUEST_INVALID)`: a rule-coded failure keeps its own code (cap 0, author count, locale, publication type), anything else gets `THREAD_REQUEST_INVALID`. `GET mine` titles come from `pickOwnerListTitle` (approved revision wins over a STALE/PENDING newer one, `pendingRevisionStatus` reports it); `generation-state` swaps in the newest publishable revision's draft and hash (`withLatestRevision`); `recommended-team` also returns `excluded[]` with `reasonIfExcluded`.

## Atomic, idempotent, capped start and retry (ADR-174 addendum 2026-10-14)

- **Retry runs the same preflight** (`assertCanRetry`: stored seats plus `models[]` overrides,
  fallbacks included, spend cap), after the access gate. Never add a second path that queues a job without both.
- **One owner request at a time** through `GenerationStartGate` (keyed mutex, 8 queued max, then
  429). It assumes one replica. The gate also lists jobs being attached so the orphan repair skips them.
- **Idempotency is per owner.** Upstream key = `scopedIdempotencyKey(ownerId, key)`; the hash and a
  request fingerprint live on the publication (`start_key_hash`, `start_request_hash`). A repeat returns
  the same job before any preflight or cap; another body is `409 THREAD_IDEMPOTENCY_KEY_REUSED`.
- **Enqueue is compensating.** If the publication write fails after the job exists,
  `enqueueGeneration` cancels the job (budget released upstream) unless a publication owns it. The
  write retries transaction conflicts and unique violations four times (`withSerializationRetry`), then 503, never 500.
- **Cap:** `threads.maxActiveGenerationsPerOwner` (default 3, 1 to 6) queued or running, `429 THREAD_GENERATION_TOO_MANY_ACTIVE`. Keep it at or above thread-generation's owner running cap.
- **Orphans:** `POST thread-publications-moderation/orphan-generations/repair` (moderators) cancels
  unowned QUEUED or RUNNING jobs; idempotent; never touches a job a publication or edit review owns.
- **Cancel** is a 409 with `state` unless the job is QUEUED or RUNNING. **Publish** is idempotent and an
  unpublished approved revision publishes again; nothing publishable is a 409 with a reason.
- **Text:** topic is trimmed and refused when empty, short, or holding NUL or a lone surrogate
  (`THREAD_TOPIC_INVALID`, `THREAD_TEXT_INVALID`); `ZodValidationPipe` returns a refinement's `code`.
- **Budget 403** is split after the fact: plan has all three features means
  `THREAD_GENERATION_ALLOWANCE_UNAVAILABLE`, else `THREAD_GENERATION_NOT_IN_PLAN` naming the features.

## Round-2 owner fixes (ADR-174 addendum 2026-10-14)

- **Same-provider fallback** was refused here (`THREAD_FALLBACK_SAME_PROVIDER`); since ADR-181 it is allowed
  (only a fallback identical to its primary is dropped by the pipeline).
- **Retry cap** below one cent is `400 THREAD_SPEND_CAP_TOO_LOW` (zod only requires a positive number).
- **Publish after progress says WAITING_FOR_REVIEW**: the draft is stored only when the job state is
  read, so `approveAndPublish` reads it once on NOT_READY and publishes; no 25 s 409 window.
- **Unpublish is idempotent**: a second call on an UNPUBLISHED article is 200; a never-published one is
  `409 THREAD_PUBLICATION_NOT_PUBLISHED` with its state; a stranger still gets 404.
- **Owner state** carries `canPublish` (READY_FOR_REVIEW or UNPUBLISHED) and `canRepublish` (UNPUBLISHED).
  The page must use these, not `publicationStatus === 'READY_FOR_REVIEW'`.
- **Edit review is a paid Judge and Critic call** and draws on the Threads allowance like a start, so a
  Free owner whose one lifetime use is spent cannot edit; the refusal is now the plan-aware
  `THREAD_GENERATION_ALLOWANCE_UNAVAILABLE` / `..._NOT_IN_PLAN`, never a blanket "not in plan".
- **An edit never bricks the draft** (round 3, N-1/N-2): creating an edit revision no longer stales the
  approved one. A refused (403) or failed review deletes the unadmitted revision again (coded error to the
  owner, nothing else changed); a Critic failure stales only the new revision; a pass stales the older
  unpublished approvals. `canPublish`/`canRepublish` also need a real approved, index-eligible revision
  (`hasPublishableRevision`). Title = first heading of any level, else first sentence; the first publish
  gives a slug from the title plus 8 id characters (a republish keeps its link). Never a bare route word: `RESERVED_PUBLICATION_SLUGS` (`board`, `discover`, `sitemap`) are the literal segments under `public/`, and a spec derives them from the controllers.
- **Not done**: a start-time refusal for a cap below one call's hold or an unpriced model. No cheap
  price or hold read endpoint exists (the public catalog carries no rate); needs one from connector or chat.

## Board index text format (2026-10-14)

`normalizeSearchText` segments ja/zh/th runs with `Intl.Segmenter`; changing it means bumping `BOARD_DOC_FORMAT_VERSION` so the reconcile job re-indexes old rows. Citation markers (single, doubled, comma lists `[id1, id2]` and nested `[[id1], [id2]]`; format version 3) are stripped before indexing. A page above 100000 answers a coded 400 `BOARD_PAGE_OUT_OF_RANGE`. A view pushes its count through `BoardCountsPort.viewsChanged`. `highlightRanges` (board-index) computes exact and fuzzy highlight offsets. Thai search is proven by `board-thai-search.spec.ts`: a Thai title/body is segmented into words at index time, the query goes through the same `normalizeSearchText`, and the SQL builders bind it as a parameter (plainto_tsquery plus the trigram arms from 3 characters); the 'simple' text-search config is used for `th`. Real Postgres ranking of Thai is covered only by the live Board lane.

## Board search performance (ADR-177 addendum 2026-10-14)

- Searching reads go through `BoardRepository.searching` (transaction + `set_config` thresholds). Never call `similarity(...) >= x` in a WHERE: it defeats the GIN index. Use `%` and `<%`.
- Under 3 characters: prefix + full-text only (suggest), never a trigram arm. Suggest minimum is 2, enforced in the DTO and the service.
- `plainto_tsquery`, never `websearch_to_tsquery`: user text must not act as operators.
- "Did you mean" reads `thread_board_words`; trending sorts on `trending_score`. Both are rebuilt by `BoardMaintenanceService`, not by requests. If a new way to change a title or counters appears, the 2-minute job heals it.
- Search text errors use `BoardErrorCode`; page beyond 500 is an empty page with meta.

## Security review follow-ups (Board)

- The public view endpoint refreshes the Board row in the background and at most once per publication per 30 s (`BOARD_NOTIFY_MIN_INTERVAL_MS`): a public, unauthenticated request never waits for, or multiplies, a database refresh. The reconcile job heals any miss.
- Removing a Board doc (unpublish, revoke, moderation hide) also removes, in the same transaction, the did-you-mean words only that doc contributed, so a taken-down Thread's words are not echoed back before the next dictionary rebuild.
- Board citation markers are stripped by a linear scanner (`stripCitationMarkers`), not one regex over the whole body: a body of unclosed brackets cost the square of its length with the earlier pattern (ReDoS). A spec feeds 200,000 unclosed brackets and must finish in 1.5 s.

## Recommended team (ADR-174 addendum 2026-10-14)

`GET thread-publications/recommended-team` (`PublicationRecommendedTeamController` -> `RecommendedTeamService`) is the one place that decides a default team. It uses `ModelCatalogClient.listModels` (same 30 s cached catalog read as `isKnown`, now also keeping the published window and cost band) and `isModelAllowedForUsage` (the preflight's plan test), caches per owner for 60 s, and fails closed with 503. `classifyModel` order: deny list, plan, window. A model with no published window counts as the assumed 32,768 (ADR-173). `THREAD_MODEL_DENY_LIST` (OPENAI, ANTHROPIC) is a constants list until a settings table exists; it shapes the recommendation and the picker only, never the start. Do not add a second ranking in the frontend.

## Guest Board (ADR-177 addendum 2026-10-14)

`BoardPublicController` (`thread-publications/public/board`, `.../suggest`, `@Public`) calls the same `BoardService.list(null, query)` / `suggest` as `BoardController`. Never copy the query or shape into a second path; `userId = null` drops the reaction join and `viewerReaction` stays `null`. Limits 60 and 40 per minute per address, `Cache-Control: public, s-maxage=...`, `Vary: Accept-Language` (never `Authorization`). `BoardModule` stays before `PublicationsModule` in `AppModule` or `public/board` is read as a slug.

## Allowance refusal pass-through (2026-10-14)

`budgetRefusalFrom` (used by `ThreadsGenerationClient` and `ThreadsFormatClient`) maps a 403 that carries `THREAD_ALLOWANCE_UNAVAILABLE` (`generationAllowanceRefusalSchema`) to `THREAD_GENERATION_ALLOWANCE_UNAVAILABLE` with the auth message plus `feature`, `used`, `limit`, `window`. Any other 403 is still `THREAD_GENERATION_NOT_IN_PLAN`. The frontend already maps the new code (`allowanceUnavailable`); it may read the numbers from the body.

## Community: threads, votes, mentions, notices (ADR-180, 2026-10-14)

- **Names only from auth-service.** `modules/author-identity` (`AuthorIdentityService.resolveMany/resolveOne/resolveByUsername`) is the one way to turn a user id into `{ username, displayName }`. Best effort, 2 s timeout, 60 s bounded cache; a failure is `null`, never an error. Owners (`PublicationPublicReadService`, `BoardService`) and comment authors use it; `ownerId`/`authorId` never leave the service.
- **Comments live in `PublicationCommentsRepository` / `PublicationCommentsService`**, not in `PublicationsRepository`. Storage is flat: `parentId` = direct target, `rootId` = the top-level comment, both derived by `placeReply` in the creating transaction (never from the client). The target must be VISIBLE and in the same publication; the root row is locked `FOR UPDATE` and replies are capped at `MAX_REPLIES_PER_ROOT` (500). Votes and reply counts are computed, not stored.
- **Mentions**: `parseMentionUsernames` (linear regex, code-aware, max 10) then `resolveByUsername`; unknown names and the author are dropped; stored in `thread_publication_comment_mentions`.
- **Notices never fail a request.** `CommunityNotificationService` -> `ThreadNotificationService.dispatchBestEffort`. Matrix and keys are in `community-notification.utility.ts` (reply > comment > mention, one per person, never the actor; reaction keys carry no time). Params contract: `ThreadCommunityNotificationParams` in `@claw/shared-types`.
- **A removed comment is a placeholder only while it has visible replies** (`removed: true`, `[removed]`, no author); never leak its text or author.
- **Account deletion** (`AccountDeletionRepository`, spec checks each step) deletes the user's Threads (public too), reactions, comments, votes, mentions, suggestions and reader traces, anonymises filed reports, and recomputes the Board counts it moved. A comment others answered is tombstoned (`DELETED`, empty), never deleted: the `parentId`/`rootId` cascade would delete their replies. The event repeats at +1 h and +24 h and every run executes every step. A new table with a user id belongs there, with a test.
- Specs run on the swc-free vitest config when Smart App Control blocks `@swc/core`: all new classes are built by hand with mocks, so no Nest DI metadata is needed.

## Healing pool and same-provider fallbacks (ADR-181, 2026-10-14)

- `HealingPoolService.forOwner` builds `{ pool, safeDefault }` (plan-allowed as FALLBACK, not on the deny list, window at least 32k, cheapest band first, spread over providers, at most 8; safe default = a Gemini "flash" model) and `ThreadsGenerationClient.enqueue`/`retry` hand it to the generation service. A failed read means no pool, never a refused start. `PublicationLifecycleService` and `PublicationGenerationOwnerService` take it as an `@Optional()` last constructor argument.
- `THREAD_FALLBACK_SAME_PROVIDER` is gone: a fallback of another model on the primary's provider is accepted by the start and retry preflight.
- Retry body accepts `articleLength: 'SHORT'`. The progress schema passes `failure.phase|failureClass|remedies|suggestedModel` and `healing` through (all optional, an older generation service sends none). `generation-state` carries `terminal`.

## Production bug batch (ADR-183, 2026-10-14)

- **Safety scan = prose only.** `evaluatePublicationSafety(markdown, urls)` / `describePublicationSafety` (`publication-safety.utility.ts`): secrets and e-mails are matched on the whole text; card, SSN and IBAN shapes only on prose (`stripNonProse`: link targets, bare URLs and evidence markers removed). A card needs word edges and a **Luhn** pass (digits of any script folded first). The report adds `findings[{ reason, kind, excerpt }]` (secrets and cards masked). Never revert to `\d{16}`; never log an excerpt.
- **A blocked DRAFT is recoverable.** `createEditedRevision` also accepts a `DRAFT` that holds a stored revision; `completeRevisionReview` moves it to `READY_FOR_REVIEW`. `generation-state` carries `safetyBlock { reasons, findings }` (re-scan of the newest stored revision, via `findLatestRevisionSafety`) and shows that revision's text, so the owner edits their last version.
- **Topic minimum** (`topic-length.utility.ts`, constants in `topic-length.constants.ts`): grapheme-counted letters and numbers; CJK characters weigh 2.5 (4 pass, 10 for other scripts). The frontend copy must keep the same vectors.
- **Slug** (`derivePublicationSlug`): `\p{L}\p{M}\p{N}`, NFKC then NFC, 60 code points cut per grapheme. Stored slugs never change.
- **Recommended team health.** `ModelHealthService` (60 s cache; failure = no demotion) reads generation-service `model-health` through `ThreadsGenerationClient.getModelHealth`. `DEGRADED` (>= 5 calls in the last hour and under 40% success, own or provider-wide) is selectable, never preselected, ranked after healthy models, and not in `excluded[]`. `ModelCatalogClient` drops non-chat names (`THREAD_NON_CHAT_MODEL_PATTERN`) and rows with `kind != CHAT`, `lifecycle REMOVED`, `exposure UNEXPOSED`.
- **Public markers.** `findPublic` runs `resolveCitationMarkers` (known id -> `[n]`, unresolved 16-hex id -> removed, bracketed address -> number or bare URL; ASCII, full-width and CJK brackets, any digit script) and returns only urls in `citations`. Stored revisions stay untouched. Linear scan, spec feeds 200,000 brackets.
- **Progress** passes `queue { state, ahead, retryAt }` from the generation service through unchanged (`queueSchema`, optional).
- Specs on the swc-free vitest config; `ModelHealthService` is `@Optional()` in `RecommendedTeamService`.

## Reader change requests (ADR-188, 2026-10-15)

- **Where the code is.** `PublicationChangeRequestsRepository` (owner list, "mine", viewer ownership, public credit ids, decision context, `markAcceptedApplied`), `PublicationChangeRequestViewsService` (adds names through `AuthorIdentityService`), writes stay in `PublicationsRepository.createPublicChangeRequest` / `resolveOwnedChangeRequest` and `PublicationCommunityService`. The requester id never leaves the service: the owner view carries `requester: { displayName, username }`.
- **Public never leaks.** The only public read is `GET public/:slug/change-requests/credits`: a `status IN (ACCEPTED, APPLIED)` clause and names only. `GET public/:slug/viewer` answers `{ isOwner: false }` to anyone but the owner without querying the count. Keep both under test (`publication-change-requests.repository.spec.ts`).
- **Limits live under the publication row lock.** `createPublicChangeRequest` takes `SELECT ... FOR UPDATE` on the publication, then refuses the owner (403), a 4th pending from one person (429) or a 51st on the Thread (429). Constants in `publication-change-request.constants.ts`.
- **Decisions.** `ACCEPTED` with `revision` starts the paid review (`editRevision`) and stores `acceptedRevisionId`; without it the owner edits by hand. The decision is one conditional `UPDATE ... WHERE status = 'PENDING'`; the winner sends the notice, a repeat of the same decision answers `{ resolved: true }` and sends nothing, the opposite decision is 409.
- **APPLIED.** `approveAndPublish` calls `markAcceptedApplied` after the board sync (best effort, logged on failure) and tells each requester through `CommunityNotificationService.changesApplied`. `APPLIED` was added by migration `20261015210000_threads_change_request_applied` (`ALTER TYPE ... ADD VALUE` plus an index); never use the new value in the same migration.
- **Notification title.** `targetOf` and the decision context use `readablePublicationTitle`: the stored title, or one derived from the article when it is the "Untitled draft" placeholder, or empty. The owner's request notice links to `/threads/review/<publicationId>#change-request-<id>`.
- Specs: swc-free vitest config, as before.

## Format preview (ADR-189, 2026-10-16)

`modules/publication-format/` owns `POST thread-publications/:id/format-preview` ("Improve formatting with AI"). It previews only; the frontend saves an accepted preview through the ordinary `POST revisions`, so the safety scan and the Judge and Critic review it again before anything is published. Owner scope is the repository query (`publication: { ownerId }`, 404 otherwise); the body is strict and carries no owner id. `thread_format_passes` (migration `20261016090000_threads_format_passes`) is the daily limit (3 counted passes per Thread per rolling day, taken under `pg_advisory_xact_lock`), the idempotency record (a replayed key returns the stored text, no model call) and the stored preview; FAILED and `FORMAT_ALREADY_PRETTY` rows are not counted; rows are deleted with the Thread and with the account (`AccountDeletionRepository`). Codes: `THREAD_FORMAT_DAILY_LIMIT` (429), `THREAD_FORMAT_IN_PROGRESS` (409), `THREAD_FORMAT_NOT_FORMATTABLE` (409). Decision: [ADR-189](../../docs/13-adr/adr-189-thread-articles-are-typeset-by-a-guarded-format-stage-and-rendered-as-rich-safe-html.md).

## QA fixes 2026-10-15 (ADR-188 and ADR-189 addenda)

- Format limit counts only `FORMATTED` passes; skipped and failed ones are free but bounded by the `threads.formatAttemptsPerDay` setting (default and maximum 10, minimum 3, per Thread). Never count a skip against the owner.
- ONE title resolver: always call `resolvePublicationTitle` (never read `revision.title` for display). Backfill migration `20261016120000_threads_backfill_untitled_titles` is idempotent and only touches rows equal to the placeholder.
- `resolveCitationMarkers` also resolves the legacy `[address, id]` bracket.
- A repeated change-request decision answers 200 `{ ..., unchanged: true }` with the stored decision; the first reply is kept.

## Retry with fresh research (ADR-193, 2026-10-27)

`retryThreadGenerationSchema` accepts `refreshResearch?: boolean` and the client forwards the body as is; the generation service decides what to inherit. `generationProgressSchema` keeps `failure.review` and the `EVIDENCE_GAP` class and remedies; it must stay in step with `ThreadGenerationFailure` in `packages/shared-types`. Decision: [ADR-193](../../docs/13-adr/adr-193-a-failed-thread-review-names-its-real-cause-and-fills-evidence-gaps-once.md).

## Accepted evidence gaps (ADR-194, 2026-10-27)

`retryThreadGenerationSchema` accepts `acceptedEvidenceGaps` (at most 8 trimmed, storable strings of 1 to 300 characters; owner-only as before) and the client forwards the body as is. `generationProgressSchema` must keep `failure.review.evidenceGapBlockers` and the `ACCEPT_GAPS` remedy. The owner-state `draft.gapsDisclosed` is saved by `savePrivateDraft` into the revision content (only when true, no column), `createEditedRevision` copies it from the revision it edits, and `findPublic` returns `gapsDisclosed` (always a boolean) in the public payload. The publish thresholds and the safety scan do not look at it. Decision: [ADR-194](../../docs/13-adr/adr-194-the-owner-can-accept-disclosed-evidence-gaps-and-the-article-says-so.md).

## Verified accepted gaps (ADR-195, 2026-10-27)

`retryThreadGenerationSchema` also accepts `acceptedEvidenceGapIndexes` (at most 8 integers, 0 to 7, indexes into `failure.review.evidenceGapBlockers`). The generation service checks texts and indexes against the failed job's stored verdict; `ThreadsGenerationClient` passes its coded 400 `ACCEPTED_GAP_NOT_A_BLOCKER` through (`ThreadGenerationErrorCode`) and keeps the generic message for every other upstream 400. `generationProgressSchema` keeps the optional `failure.review.reviewerModel` (a zod object drops unknown keys, so it must be listed). Decision: [ADR-195](../../docs/13-adr/adr-195-research-uses-short-targeted-queries-accepted-gaps-are-verified-and-reviewers-stay-independent.md).

## Cost-class plans (ADR-198, 2026-10-31)

A plan with `ALLOW_COST_CLASSES` refuses every model when `isModelAllowedForUsage` gets no class. `ModelCostClassClient` (`services/model-cost-class.client.ts`) reads the classes from routing-service `POST /internal/router-models/costs/classes` (service token, 300 pairs per call, key `JSON.stringify([provider, model])`, 60 s cache, failures never cached). The recommended team, the healing pool and the start/retry preflight pass the class into the plan checks. Only a cost-class plan calls routing. A model with no answer is refused: the preflight answers 503, the picker shows it as needing a plan and the 60 s team cache is skipped. Any new caller of the helper must pass a class.

## My Threads list (ADR-205)

`GET thread-publications/mine/page` (`PublicationOwnerListService`, `PublicationOwnerPageRepository`, `owner-page-sql.utility.ts`) is the owner's paged, searchable, status-filtered list; `mine` stays as it was. The job state lives upstream, so the row stores `generation_state` and the failure code, step and retryable; the service reads unresolved DRAFT jobs (NULL, or GENERATING older than 30 s) from the generation service before each list, bounded and never fatal, and `attachRetryJob` resets them. Never add a second copy of the publish or delete rules: `canPublish` uses `PUBLISHABLE_REVISION_WHERE` and `canDelete` mirrors `OWNER_DELETABLE_PUBLICATION_STATUSES`; `owner-page-publish-delete.parity.spec.ts` runs the real code. Search is `ILIKE` on a bound, escaped pattern (never a regex, never string-built SQL), always `WHERE owner_id = caller`. `failure.code` is a machine code only (`^[A-Z][A-Z0-9_]{1,63}$`), never provider text.

## Video models are not team members (2026-11-01)

`recommended-team.constants.ts` skips video-output models; `gemini-omni` joined `veo` in that exclusion because Omni replaced Veo as Gemini's video model.

## Translations of published Threads (2026-11-02, ADR-217)

`modules/publication-translations/` keeps a translated copy of every published Thread in every app language (table `thread_publication_translations`). `PublicationTranslationWorkerService` is a reconciler on a 30 s timer: it finds (Thread, language) pairs with no copy for the revision being served, claims each atomically (replica-safe, 15 min lease), translates in chunks through `TranslationModelClient` and stores `READY`. It calls the provider directly with the connector key (platform pays; only credit-free models, fastest first: Ollama cloud `gemma4:31b`, `deepseek-v4.1-flash`, `gpt-oss:120b`, then Gemma on the Gemini API, which takes about 95 s a chunk) and strips `<thought>` blocks. `GET /thread-publications/public/:slug?lang=xx` serves a copy only while `source_revision` is current; the sitemap endpoint takes `scope=translated&locale=xx`. Chunks are cut only at blank lines outside code fences (backtick or tilde) and `$$` maths, and a copy that leaves a block open or has fewer tables than the source is `IMPLAUSIBLE_TRANSLATION`. A link ends at the first non-ASCII URL character, so CJK, Hindi and Arabic punctuation touching a link is not part of it (the `UNEXPECTED_LINK_OR_MARKUP` guard compared those as new links). A link whose host starts with a non-ASCII letter cannot be read by that pattern, so the guard also compares them as whole runs: every such link in a translation must equal one in the source, so swapping one look-alike host for another is rejected. Both texts are NFKC-normalised first, so full-width forms of a link are read as the link. Failure codes are stable (`BAD_TITLE_SHAPE`, `IMPLAUSIBLE_TRANSLATION`, `SOURCE_CHANGED`, `MODEL_HTTP_<n>`, ...); grep the worker's `Translation ... failed` warnings. The worker runs 6 translations at once in a slot pool (a tick fills only the free slots), 2 chunks of one Thread at a time, newest Thread first, and `touch` refreshes the claim after each chunk. Never route this through chat-service: that path meters a user.

## Topic limit 1,000,000 characters (2026-11-28, ADR-231)

`TOPIC_MAX_LENGTH` (`constants/topic-length.constants.ts`) is 1,000,000 for the start and retry DTOs and the progress schema's `selections.topic`; the minimum is unchanged. `isTopicLongEnough` stops counting once the minimum is met, so a million-character topic is not segmented in full. `main.ts` sets the Express JSON limit to 8 MB (default 100 KB). nginx `/api/v1/thread-publications` has no own `client_max_body_size`, so the global 75 MB applies. The topic lives in JSON/text columns only (no length limit). thread-generation-service reads a topic too long for the models in parts (see its CLAUDE.md).

## An edit review is settled by the server (2026-11-29)

- Production: a review passed at 02:25:38 while the owner's page had stopped polling at 02:25:02. The verdict was
  saved only by that poll, so the revision stayed PENDING and every later submit was 409 "already in progress".
- `settlePendingReview` runs in `getGenerationState`, `editRevision` and `approveAndPublish`. A new owner action that
  depends on the newest revision calls it too. Never record a verdict only on a browser request for that revision.
- A review job that answers 404 can never finish: a pending revision is closed as failed, a recorded one answers its
  stored verdict (`closeLostReview`). Any other read error leaves it pending.
- `generation-state.pendingRevisionId` lets the page follow the review after a reload. The refusal while it runs is
  coded `THREAD_REVISION_REVIEW_IN_PROGRESS`.
- QA: `scripts/qa/live-thread-unwatched-review.mjs` (local only).

## A blocked draft can be hidden or consented to (2026-11-29, ADR-236)

- `POST thread-publications/:id/safety-resolution` (`PublicationSafetyResolutionService`): `REDACT` masks only the
  flagged spans; `CONSENT` needs `acknowledged: true` and every open value consentable (IBAN, e-mail, account;
  never secret, card network number or national id).
- Positions come from `findSensitiveSpans` (length-preserving mask; `redactSensitive` must leave a text the scan
  passes). A new scan pattern is added to BOTH `collectFindings` and `findSensitiveSpans`, with its consent class.
- Consents are hashes on the publication; `evaluatePublicationSafety(md, urls, consented)` blanks only consentable
  consented values. Every owner-side scan passes the consents.
- Reviewed drafts (Judge 80+, Critic 75+) get a new approved revision; others go through `editRevision`.
- Never log values; the log line carries the id and a count.
- QA: `scripts/qa/live-thread-safety-resolution.mjs` (local only).

## Linear text scans and grouped IBANs (2026-11-29, ADR-236 addendum)

- **No end-anchored character-class regex on text a user, a model or a fetched page controls.** `/[...]+$/`,
  `/^-+|-+$/`, `/\/+$/` and a `\s*` that crosses lines are retried from every position of a run that does not reach the
  end, so a run of 200,000 characters cost 10 to 28 seconds of blocked event loop (CodeQL js/polynomial-redos). Use
  `common/utilities/trim-characters.utility.ts` (`trimStartWhere`, `trimEndWhere`, `trimWhere`: one code point at a time,
  a loop from the end), `dropLinkTargets` (a Markdown link becomes its text only, board excerpt and title),
  `definitionDestinations` (`[ref]: dest` lines of a translation) and the scans named in their own notes. Never go back
  to the regex; a new trim goes through the same helper.
- **Fixed here:** `translation-output` link and punctuation trims, the translation link-definition regex, base-URL and
  citation-url slash trims (`translation-model.client.ts`, `citation-marker.utility.ts`), the slug dash trims
  (`derivePublicationSlug`), the board excerpt link regex (`publicationExcerpt`). Each has a spec that runs the old regex
  and the new code on 20,000 to 40,000 small generated texts (equal results) and times a 200,000 character hostile
  text (budget 500 ms): `publication-text.linear.spec.ts`, `trim-characters.utility.spec.ts`,
  `definition-destinations.utility.spec.ts`.
- **Grouped IBANs are detected (`publication-iban.utility.ts`, `publication-iban.constants.ts`).** An IBAN written in
  groups (`EG38 0019 0005 0000 0000 2631 8000 2`, `DE89 3704 0044 0532 0130 00`, `GB29-NWBK-6016-1331-9268-19`) is found
  by one linear scan: the country code and check digits, then exactly the country's number of letters and digits
  (`IBAN_LENGTH_BY_COUNTRY`, ISO 13616 plus the IBAN-format African and Middle East countries), groups separated by ONE
  space, no-break or thin space, or hyphen, ending at a word edge, and the mod-97 check must leave 1. A phone number, an
  invoice number, a date or a card-like run never passes both. The unbroken shape is kept as before; where both start at
  the same place the longer, whole number wins (`findIbanRanges`).
- **One span, exactly as written.** `findSensitiveSpans` and `collectFindings` both use `findIbanRanges`, and blank those
  ranges (`blankRanges`) before they read cards and national ids, so a grouped IBAN's digit groups are never also flagged
  as a card. Redaction replaces the whole grouped number (`EG••••0002`) and nothing else; the consent hash ignores
  spacing, dashes and case (`hashSensitiveValue`), so a consent matches the number however it is grouped.
- A lower-case IBAN, two separators in a row, a letter glued in front and a code that is no country are not matched.
- Specs: `publication-iban.utility.spec.ts` (20 countries, false positives, redaction, consent, hostile budget),
  `publication-iban.generated.spec.ts` (every country of the length table, generated numbers with check digits computed
  by an independent BigInt routine, all separators, hidden whole, wrong check digit, wrong length, glued character),
  the grouped case in `publication-safety-resolution.service.spec.ts`. A new country goes in
  `IBAN_LENGTH_BY_COUNTRY` only with its registry length. QA: `docs/qa-evidence/2026-11-29-threads-linear-text.md`.

## A private key is hidden as a whole block (2026-12-03)

- `REDACT` used to replace only the BEGIN line, so the key body was published; encrypted and PGP keys were not detected
  at all. Never put a private key pattern back into `PUBLICATION_SECRET_PATTERNS`.
- `findSensitiveSpans` and `collectFindings` use `findPrivateKeySpans` (`@claw/shared-utilities`). Findings blank every
  block first, so no excerpt shows key material. A secret hit that overlaps an earlier hit is merged, never dropped.
- Not covered: a block whose BEGIN line is already gone, and drafts approved before this are not scanned again on publish
  (production held none on 2026-12-03).
- Spec: `publication-private-key.publish-path.spec.ts`.

## A model is picked from the chat dropdown, never typed (rules/71)

A setting here that names a model is chosen in the UI with the chat dropdown (`ModelPicker`), never a text box or a
list built by the screen, and the route that saves it checks the model against the connector catalogue, not only its
shape. Steps: [`skills/pick-a-model-with-the-chat-dropdown.md`](../../skills/pick-a-model-with-the-chat-dropdown.md).

## Admin-tunable settings live here (rule 76, ADR-295, ADR-300, 2026-12-12)

[Guide](../../docs/04-backend/service-guide-threads.md#admin-tunable-settings-rule-76-adr-295-adr-300). threads-service is the first service on the
shared Nest module `@claw/shared-settings-nest`: `modules/tunable-settings/` is a wrapper that registers it once (`TunableSettingsModule`, re-exported) and owns
the `threads.*` registry, the actor resolver and the exception factory.

- **A number an admin may retune is a key in `settings/threads.settings.ts`, not a constant.** Read it with
  `settings.get(threadsSettingsRegistry.settings.<name>)` from the injected `CachedSettingsReader` (import `TunableSettingsModule`). Today:
  `maxActiveGenerationsPerOwner` (1 to 6, default 3; keep at or above thread-generation's owner running cap), `formatAttemptsPerDay`
  (3 to 10, default and maximum 10: **tighten-only**, counted **per Thread**, minimum is `FORMAT_PASSES_PER_DAY`; ceiling constant
  `FORMAT_ATTEMPTS_CEILING_PER_DAY` is `invariant(security)`) and `commentsPerMinute` (1 to 30, default 5). All Live, caution, fail to their
  default. Old constants are gone; defaults are pinned by `threads.settings.spec.ts`. `ACTIVE_GENERATION_SCAN_LIMIT` and
  `BOARD_LIST_RATE_LIMIT_PER_MINUTE` (a `@Throttle` argument, load-time) stay constants with `invariant(...)`.
- **Routes are `/api/v1/admin/threads/tunable-settings`** (ADMIN only; `ADMIN_SYSTEM_VIEW` reads, `ADMIN_SETTINGS_MANAGE` writes). Out of bounds is a 400 with `min` and
  `max`, never clamped; a stale version is a 409 with `currentVersion` (`toSettingsHttpException`).
- **Metrics:** `modules/metrics` serves `GET /api/v1/metrics` (internal only); the registry adds `claw_threads_settings_*` through
  `ThreadsMetricsService.registerSection`. A spec that builds a service reading a key needs a loaded reader
  (`createLoadedSettingsReader` in `modules/tunable-settings/__tests__/support`). A new route needs an entry in `route-access.fixture.ts`.
- **Tables** `tunable_settings` and `tunable_setting_history` (migration `20261212140000_tunable_settings`, no foreign key); account erasure nulls the
  actor ids (`anonymiseSettingsActor`). The boot seed is `ON CONFLICT DO NOTHING`, never an upsert. Rollback: `DELETE` the key.
