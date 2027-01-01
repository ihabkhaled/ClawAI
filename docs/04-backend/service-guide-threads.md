# Service Guide: claw-threads-service

> Migrations named here with a 14-digit date are Prisma 7 history, in `apps/claw-threads-service/deprecated-prisma7-migrations/`: reference
> only, never run, edit or add to it. The schema is `prisma/contract.prisma` ([ADR-360](../13-adr/adr-360-every-service-runs-on-prisma-8.md)).

## Overview

| Property     | Value                         |
| ------------ | ----------------------------- |
| Port         | 4019                          |
| Database     | `claw_threads` PostgreSQL     |
| Public route | `/api/v1/thread-publications` |

This service owns publication revisions and community state. Authenticated owners can start a generation with an explicit public-intent version and user-selected cap, poll their own job, cancel it, and persist its finished result as a private revision. A bounded secret/PII scan gates owner review; owners can publish, unpublish, and export JSON or Markdown. Public reads resolve only published, owner-approved, safety-approved, index-eligible revisions. `POST /api/v1/thread-publications/:publicationId/revisions` creates an immutable edit using a fresh cap and idempotency key; `GET /api/v1/thread-publications/:publicationId/revisions/:revisionId/revalidation-state` returns owner-scoped review status. Only a passing review of the exact candidate hash becomes eligible for owner approval; the approved revision remains public until replacement approval.

Database migrations run from the container entrypoint. For local schema work,
use `npm run migrate:dev`; for deployment, `npm run migrate` applies committed
migrations.

## Boundaries

- Chat remains the owner of chat threads and messages; `/api/v1/threads` keeps its legacy chat alias.
- Generation jobs and private source snapshots belong to `claw-thread-generation-service`.
- Publication records and revisions belong to this service's isolated PostgreSQL database.
- Research evidence remains owned by `claw-research-service`.
- Cross-service data uses service APIs or RabbitMQ, never another service's database.
- Approval changes publication and revision state atomically and returns only public-safe fields.
- `POST /api/v1/thread-publications/generations` passes the selected cap, explicit public-intent version, and server-derived owner ID to the generation service with a service token. Generation reserves Auth entitlements after snapshot ownership validation.
- `GET /api/v1/thread-publications/:publicationId/generation-state` verifies publication ownership before fetching job state; completed drafts are persisted privately with `PENDING` review status. After a passing edit the answer carries the newest publishable revision's draft and `review.draftHash` (the content hash), not the original generated draft.
- Review JSON carries `authorAgreementPercent` for the authors' plurality preference. The owner screen displays it; a split does not fail the round because the Judge selects among all drafts and the Critic reviews that selection. For an owner edit, author agreement is informational; Judge, Critic and citation checks decide readiness. Exact hashes still bind each review to the reviewed content.
- `GET /api/v1/thread-publications/mine` shows the title the public page shows: a newer STALE or PENDING revision does not replace the approved title, and `pendingRevisionStatus` names that newer revision's state (null otherwise).
- Start and retry validation failures always carry a `THREAD_*` code: `THREAD_SPEND_CAP_TOO_LOW` (cap 0), `THREAD_AUTHOR_COUNT_INVALID`, `THREAD_LOCALE_INVALID`, `THREAD_PUBLICATION_TYPE_INVALID`, else `THREAD_REQUEST_INVALID`.
- `POST /api/v1/thread-publications/:publicationId/cancel-generation` checks ownership before forwarding cancellation.
- `GET /api/v1/thread-publications/:publicationId/generation-progress` returns the owner-only step-by-step record (selections, per-role steps with machine codes, durations, tokens, bounded excerpts, failure) from the generation service. Non-owners and unknown ids get `404 Publication not found`.
- `GET /api/v1/thread-publications/:publicationId/generation-progress/stream` (Server-Sent Events, ADR-201) pushes the same owner-only record: a full `progress` snapshot on connect and within about half a second of every change, `heartbeat` every 15 s, `terminal` then close at a terminal status, `reconnect` after 10 minutes. `Last-Event-ID` resumes (the id is a content hash). Non-owners and unknown ids get `404 Publication not found` before the stream opens; 3 streams per publication and 6 per user per replica, else `429`. One shared watcher per running job reads the generation service (400 ms, 1 s idle), so load does not grow with open tabs. nginx needs the unbuffered regex location; restart nginx, do not reload.
- `POST /api/v1/thread-publications/:publicationId/retry-generation` (body: `idempotencyKey`, optional `topic`, `spendCapUsd`, `models`) starts a new job from the same snapshot and attaches it to the same DRAFT publication. 409 unless the publication is DRAFT and the job FAILED or CANCELLED.
- `DELETE /api/v1/thread-publications/:publicationId` removes a non-published publication and its job. 409 when published or the job is QUEUED or RUNNING.
- `GET /api/v1/thread-publications/public/:slug` is unauthenticated but resolves only published, owner-approved, safety-approved, index-eligible content; it returns citation URLs, not evidence IDs.
- `POST /api/v1/thread-publications/:publicationId/unpublish` requires owner identity and removes the record from public resolution.
- `GET /api/v1/thread-publications/:publicationId/export?format=json|markdown` requires owner identity and exports article content and citation URLs.
- `GET/POST /api/v1/thread-publications/public/:slug/comments` lists visible comments publicly (paged, threaded, with author names and votes) and accepts authenticated comments and replies; `GET .../comments/:rootId/replies` and `PUT/DELETE .../comments/:commentId/reaction` complete the thread. See the community section below (ADR-180).
- `GET/POST/DELETE /api/v1/thread-publications/public/:slug/reactions` reads counts publicly and lets authenticated readers set or remove their own reaction.
- `POST /api/v1/thread-publications/public/:slug/change-requests` and `/reports` accept authenticated suggestions and reports. A suggestion is refused with 403 for the owner, and 429 when the person already has 3 pending on the Thread or the Thread has 50 (ADR-188).
- `GET /api/v1/thread-publications/public/:slug/viewer` (public, optional Bearer) answers `{ isOwner: false }` to everyone but the owner, who gets `{ isOwner: true, publicationId, pendingChangeRequests }`.
- `GET /api/v1/thread-publications/public/:slug/change-requests/credits` returns `[{ displayName, username }]` for ACCEPTED and APPLIED requests only; nothing else about a request is ever public.
- `GET /api/v1/thread-publications/:publicationId/change-requests` (owner, else 404) lists the requests with `requester: { displayName, username }`; `POST .../change-requests/:requestId` decides one: `{ status: 'REJECTED', ownerResponse? }` or `{ status: 'ACCEPTED', ownerResponse?, revision? }` (with `revision` the capped paid review starts; without it the owner edits by hand). A repeat of the same decision returns `{ resolved: true }` and tells nobody twice; the opposite decision is 409. Publishing moves ACCEPTED requests the live revision contains to APPLIED.
- `GET /api/v1/thread-publications/change-requests/mine` is the signed-in person's own suggestions (status, owner reply, Thread slug and title). `GET /thread-publications/mine` items carry `pendingChangeRequests`.
- `/api/v1/thread-publications-moderation/reports` requires `THREAD_PUBLICATIONS_MODERATE`; resolving a report can hide its comment.
- Secret/PII matches store machine-readable reason codes without matched text and keep the revision pending.
- Threads validates `THREAD_GENERATION_SERVICE_URL`, `CONNECTOR_SERVICE_URL` (default `http://connector-service:4003`, already in `.env.example`; the model-existence check reads its public catalog, ADR-174 addendum) and `INTER_SERVICE_AUTH_TOKEN`; generation validates `AUTH_SERVICE_URL` and the same token. These values already exist in `.env.example` and deployment configuration.

## Thread generation access (ADR-242)

Creating a Thread can be switched off for a role or a plan. Public reading and community interaction cannot.
The rule is the shared one: administrators always; everyone else needs the `THREAD_GENERATION_USE` permission **and** a
plan whose `THREAD_GENERATION` state is `ENABLED`. It is read from auth-service on every request. An entitlements reply
with no `featureAccess` reads as hidden, so auth-service is deployed first and rolled back last.

| Route (under `/api/v1/thread-publications`)   | Gated                                                                   |
| --------------------------------------------- | ----------------------------------------------------------------------- |
| `POST generations`                            | Yes. A repeated idempotency key still answers the job it made.          |
| `POST :id/retry-generation`                   | Yes. A stranger still reads 404.                                        |
| `POST :id/revisions`                          | Yes, before any read or write.                                          |
| `POST :id/change-requests/:requestId`         | Only an accept that carries a `revision`; the suggestion stays pending. |
| `POST :id/safety-resolution`                  | Only for a never-reviewed draft, before consents are stored.            |
| `POST :id/format-preview`                     | Yes, before one of the day's passes is reserved.                        |
| `GET recommended-team`                        | Yes, before the cached answer.                                          |
| Public, community, Board and owner-management | Never. They do not read entitlements.                                   |
| `/api/v1/thread-publications-moderation/*`    | No. They keep `THREAD_PUBLICATIONS_MODERATE`.                           |

Refusal body: `{ message, code, statusCode, feature: "THREAD_GENERATION", reason, featureState }` with `reason` one of
`ROLE`, `PLAN_LOCKED`, `PLAN_HIDDEN`. The 503 carries `feature` only. Show an upgrade offer only for
`featureState: "LOCKED"`.

auth-service also checks the same rule when it reserves the job budget, and meters the plan's Thread allowance
(per UTC month and for the life of the account). Those refusals travel through thread-generation-service unchanged in
meaning: the two 403 codes above, or `THREAD_GENERATION_ALLOWANCE_UNAVAILABLE` with `feature: "THREAD_GENERATION"`,
`used`, `limit`, `window` (`MONTH` or `LIFETIME`; `limit: 0` when the plan includes none). Nothing else in the plan
limits a Thread: the research, Judge and Critic allowances are chat's.

Tests: `thread-generation-access.service.spec.ts`, `gated-entries.spec.ts`, `route-access.inventory.spec.ts` (every
route must declare an access class), `feature-access-over-gating.spec.ts` (every route over real HTTP with auth down
and with nothing allowed). Live, local only: `scripts/qa/live-thread-generation-access.mjs`.

## Start checks and error codes (ADR-174)

`POST /api/v1/thread-publications/generations` runs `GenerationPreflightService` before any job, budget or publication exists. It reads the plan (auth-service entitlements) and the model catalog (routing-service `context-window` lookup, `known`); it never calls a model. Refusals carry the shared error body `{ message, code, statusCode, ... }`.

| Status | `code`                                        | When                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------ | --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400    | `THREAD_SPEND_CAP_TOO_LOW`                    | `capMicroUsd` is below 10,000 micro-USD (one US cent, `MIN_THREAD_SPEND_CAP_MICRO_USD`). A retry's `spendCapUsd` has the same floor (zod 400).                                                                                                                                                                                                                                                                 |
| 400    | `THREAD_MODEL_UNKNOWN`                        | A role, or one of its fallbacks, names a provider/model the catalog does not know. Body adds `role`, `roleId`, `provider`, `model`.                                                                                                                                                                                                                                                                            |
| 403    | `FEATURE_NOT_PERMITTED`                       | The role does not allow creating Threads (see Thread generation access below).                                                                                                                                                                                                                                                                                                                                 |
| 403    | `FEATURE_NOT_IN_PLAN`                         | The plan does not include creating Threads. `featureState` is `LOCKED` or `HIDDEN`.                                                                                                                                                                                                                                                                                                                            |
| 503    | `FEATURE_ACCESS_UNAVAILABLE`                  | Access could not be checked because auth-service did not answer.                                                                                                                                                                                                                                                                                                                                               |
| 403    | `MODEL_NOT_ALLOWED_FOR_PLAN`                  | A model of a seat, primary or fallback, is not on the caller's plan (same test chat uses; fallbacks are checked as FALLBACK because nothing downstream re-checks the plan). Message: `Author 2 uses GROQ/x, which your Free plan does not include. Pick a model your plan includes, or upgrade to a plan that lists it.` Body adds `role`, `roleId`, `provider`, `model`, `plan` (the caller's own plan slug). |
| 403    | `THREAD_GENERATION_NOT_IN_PLAN`               | The budget step in auth-service refused without naming a cause (for example an ended trial).                                                                                                                                                                                                                                                                                                                   |
| 400    | `THREAD_TOPIC_INVALID`, `THREAD_TEXT_INVALID` | The topic is empty after trimming or under 10 characters, or a text field holds a NUL byte or a lone surrogate.                                                                                                                                                                                                                                                                                                |
| 403    | `THREAD_GENERATION_ALLOWANCE_UNAVAILABLE`     | The plan's Thread allowance is none, used up, or held by a running generation.                                                                                                                                                                                                                                                                                                                                 |
| 409    | `THREAD_IDEMPOTENCY_KEY_REUSED`               | The owner reused a key for a different request.                                                                                                                                                                                                                                                                                                                                                                |
| 429    | `THREAD_GENERATION_TOO_MANY_ACTIVE`           | The owner already has the maximum generations queued or running (3 by default, the `threads.maxActiveGenerationsPerOwner` setting; `limit`, `active` in the body), or too many of their requests are waiting.                                                                                                                                                                                                  |
| 404    | none                                          | The source chat thread is missing or belongs to another user; the body is `Source thread not found` in both cases.                                                                                                                                                                                                                                                                                             |
| 503    | none                                          | The plan or the catalog could not be read (fail closed).                                                                                                                                                                                                                                                                                                                                                       |

The plan that would allow a model is not named: auth-service exposes the caller's own plan only, and the plan catalog does not list per-plan model access. The frontend currently shows one generic sentence for any 403 on start (`chat.threadPlanRequired`); mapping these codes to translated sentences is a follow-up.

### Start and retry are atomic, idempotent and capped (ADR-174 addendum, 2026-10-14)

- `retry-generation` runs the same preflight as a start, on the stored seats (fallbacks included) with the `models[]` overrides applied.
- The model-existence test is an exact match against connector-service's public picker catalog (cached 30 s), not the routing window heuristic.
- A start or retry runs one at a time per owner. The idempotency key is scoped to the owner; the same owner repeating a key gets the same publication and job, another body gets `409 THREAD_IDEMPOTENCY_KEY_REUSED`.
- If the publication cannot be saved after the job was queued, the job is cancelled so its budget is released. The write retries write conflicts four times, then answers a retryable 503.
- At most 3 generations queued or running per owner (`429 THREAD_GENERATION_TOO_MANY_ACTIVE`).
- `POST /api/v1/thread-publications-moderation/orphan-generations/repair` (`THREAD_PUBLICATIONS_MODERATE`, `{ jobs: [{ jobId, ownerId }] }`, up to 50) cancels queued or running jobs that no publication or edit review owns. Outcomes per job: `CANCELLED`, `IN_USE`, `NOT_FOUND`, `ALREADY_FINISHED`. Safe to repeat.
- Cancel of a job that is not queued or running is `409 THREAD_GENERATION_NOT_CANCELLABLE` with `state`. Publish is idempotent, an unpublished approved revision publishes again, and nothing publishable is a 409 with a reason.

## Board endpoints and search projection (ADR-177)

All behind the normal auth guard, prefix `/api/v1`.

| Method | Path                                                      | Notes                                                                                                                                                           |
| ------ | --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/thread-publications/board`                              | `q`, `sort` (latest, trending, discussed, liked), `lang` (locale or all), `type` (or all), `page`, `limit` (12, 24, 48). Returns `{ items, meta, didYouMean }`. |
| GET    | `/thread-publications/board/suggest`                      | `q`, `lang`. Up to 10 suggestions with highlight offsets, `didYouMean`, `total` capped at 100 (`totalCapped`).                                                  |
| POST   | `/thread-publications-moderation/publications/:id/revoke` | Permission `THREAD_PUBLICATIONS_MODERATE`. Sets REVOKED, deletes the search row, audit-logged.                                                                  |

Throttles: suggest is limited per user well below the global limit (a keystroke endpoint); the list has its own, higher limit. Exact numbers live in the controller decorators. Suggest answers `Cache-Control: private`.

**Public sitemap scope.** `GET /thread-publications/public/sitemap?locale=<l>&page&limit` lists one content language (unchanged). `?scope=all&page&limit` lists every content language with the same ordering, visibility filter and `total`; the frontend uses it for `/sitemaps/<locale>/all-threads-N.xml` ([ADR-182](../13-adr/adr-182-all-threads-sitemaps-list-every-language-under-each-app-locale.md)). A missing locale without `scope=all` is a 400.

**Board freshness (what a guest actually waits).** The API alone is live: a published Thread is in the projection in the same transaction. Three layers sit between publish and the guest HTML: (1) the service header `s-maxage=60, stale-while-revalidate=30`, honoured only by a shared cache in front of the API (nginx has no `proxy_cache_path` for `/api/v1/thread-publications`, so none today; a CDN rule would add up to 90 s); (2) the frontend server fetch `next: { revalidate: 60 }` in `lib/threads/public-board-api.ts`, a Next data-cache entry with stale-while-revalidate semantics: after 60 s the next request still gets the OLD page and only starts the refresh, so on a quiet site the first visitor sees stale data and the one after sees the new Thread (this is the "minutes" seen on 2026-10-14); (3) the sitemap and JSON-LD follow the same fetch. Nothing calls `revalidateTag` on publish. Frontend change needed (not in this service): tag the fetch (`next: { revalidate: 60, tags: ['threads-board'] }`), add a secret-guarded route handler that calls `revalidateTag('threads-board')`, and have threads-service call it after a publish or unpublish commits; or lower the revalidate to 15 s as a cheaper step.

**Did-you-mean.** The dictionary holds title words of visible publications only (`thread_board_words`, rebuilt by the maintenance job). A query word of up to 5 letters also matches when it shares its first letter with the dictionary word and trigram similarity is at least 0.2 (normal floor 0.4), so 'skie' finds 'sky'. Visibility is unchanged because only the dictionary is read.

Projection: table `thread_publication_search_docs` (model `ThreadPublicationSearchDoc`) holds one row per publication that passes the public discovery predicate (PUBLISHED, OWNER_APPROVED, safety APPROVED, index eligible). It is written in the same transaction as publish, unpublish, revoke and approved edits; deleting a publication cascades. Counters are bumped in the comment, reaction and view write paths, and a reconcile job recomputes them to heal drift. One pure normaliser is used for both index and query. The migration is additive (extensions `pg_trgm`, `unaccent`, GIN and btree indexes, backfill). The Board is gated by a database-level setting, default OFF.

Privacy: items carry no author field. Nothing from DRAFT, UNPUBLISHED, REVOKED or unapproved rows reaches list, suggest or "did you mean".

## References

- Account deletion is consumed from Auth's `user.deleted` outbox event. The
  service writes a hashed tombstone and removes everything the account owns
  (changed 2026-12-12, owner decision: public Threads are no longer kept
  anonymously; ADR-160 described the old behaviour). See rule 61.

## Account deletion (2026-12-12)

`AccountDeletionRepository.applyDeletion` runs bounded, idempotent steps (200 rows a batch, 500 batches at most; a step
still not empty fails the event). The same event (same `eventId`) arrives again at +1 h and +24 h (`round`); every run
executes every step, so a repeat erases what a late request left and costs a few empty queries.

| What                                                        | What happens                                                                                                                                                                                                                                                                         |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Own Threads, any status, public ones too                    | deleted in batches of 25; revisions, translations, comments, reactions, readers, views, change requests, reports, format passes and the Board row go by cascade; the Board did-you-mean words only they contributed are removed first                                                |
| Likes and dislikes on other people's Threads                | deleted; the Board row's `like_count` and `dislike_count` are recomputed from the rows                                                                                                                                                                                               |
| Comments on other people's Threads                          | answered by no one: deleted. Answered by others: kept as an empty placeholder (`DELETED`, no text, author, mentions or votes) because the parent link cascades and would delete their replies; readers see "removed" and the replies keep their place. `comment_count` is recomputed |
| Votes on comments, mentions of the account, `replyToUserId` | deleted, deleted, null                                                                                                                                                                                                                                                               |
| Suggestions (change requests) the account made              | deleted, decided or not                                                                                                                                                                                                                                                              |
| Reports filed by the account                                | kept for moderation with `reporter_id` and `details` null (a report about a deleted comment or Thread goes with it); `moderated_by` null where it moderated                                                                                                                          |
| Reader hash and counted views of the account                | deleted; `reader_count` of each Thread it read goes down by one; `view_count` stays                                                                                                                                                                                                  |

Kept: `thread_deleted_accounts` (SHA-256 of the user id, event id, time), which blocks new work for the account. Not
reachable from here: a Thread already made anonymous by the earlier behaviour (its `owner_id` is null), and the
frontend's cached copy of a public page (it stops being served at its next revalidation).

- [Threads product spec](../02-business-product/clawai-threads-product-spec.md)
- [Threads architecture](../03-architecture/clawai-threads-architecture.md)
- [Backend service index](services-index.md)

## Board index: segmentation, versions and view sync (2026-10-14)

CJK and Thai text is word-segmented in the one shared normaliser; `doc_version` marks the index text format and the reconcile job re-indexes older rows in batches of 50. The stale-counter scan only rebuilds rows whose counters drifted. Format version 4 (2026-10-14) also strips citation markers with spaces or newlines inside the bracket (`[ id]`, `[id ]`, `[
id
]`); bumping the version is what makes reconcile clean old rows. Views refresh the Board row through `BoardCountsPort.viewsChanged`. See the ADR-177 addendum.

## Board search performance (2026-10-14)

Search reads run in a short transaction that sets `pg_trgm.similarity_threshold` and `pg_trgm.word_similarity_threshold` locally, so the `%` and `<%` operators use the GIN trigram index. Suggest under 3 characters uses a prefix index only. `BoardMaintenanceService` (module `board`) rebuilds the `thread_board_words` dictionary behind "did you mean" and the stored `trending_score` every 2 minutes; replicas take turns with `pg_try_advisory_xact_lock`. Sort indexes: `board_docs_published_idx`, `_discussed_idx`, `_liked_idx`, `_trending_idx`. Search text errors carry `BOARD_QUERY_INVALID`, `BOARD_QUERY_TOO_LONG`, `BOARD_QUERY_TOO_SHORT`. A trending order can lag a new reaction by up to 2 minutes (the counters themselves are immediate). See the ADR-177 addendum.

## Recommended team (ADR-174 addendum, 2026-10-14)

`GET /api/v1/thread-publications/recommended-team` returns `{ planName, team, models, excluded }` for the caller only. `excluded` lists every model the caller cannot use as `{ provider, model, reasonIfExcluded }` (`NEEDS_PLAN`, `WINDOW_TOO_SMALL`, `UNAVAILABLE`) so the wizard can explain it; the team and its fallbacks are drawn only from usable models. The Free allowance's per-model price limit lives in auth-service and is not visible here, so a Free user can still be refused at run time by the meter. `team` is three authors, a Judge and a Critic (each `{ provider, model, fallbacks[] }`) or null; `models` has one `{ provider, model, status }` per picker-catalog model with `status` of `AVAILABLE`, `NEEDS_PLAN`, `WINDOW_TOO_SMALL` or `UNAVAILABLE`. Code: `RecommendedTeamService` (60 s per-owner cache), `recommended-team.utility.ts` (pure ranking and classification), `ModelCatalogClient.listModels`. The plan test is the preflight's. The deny list (`THREAD_MODEL_DENY_LIST`, OPENAI and ANTHROPIC) is a constants list; lift a provider by deleting its entry. The Threads wizard preselects the team and keeps the pickers under an Advanced fold. See ADR-174.

## Guest Board endpoints (ADR-177 addendum, 2026-10-14)

| Method | Path                                        | Notes                                                                                                                                                                                                                                                                                                                           |
| ------ | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/thread-publications/public/board`         | `@Public`. Same query and response as the signed-in list; `viewerReaction` is always `null`. 60/min per address. `public, s-maxage=60, stale-while-revalidate=30`. A 429 answers `{ statusCode: 429, code: 'BOARD_RATE_LIMITED', message }` with `Retry-After` (`BoardThrottleExceptionFilter`, bound to this controller only). |
| GET    | `/thread-publications/public/board/suggest` | `@Public`. Same as the signed-in suggest. 40/min per address. `public, s-maxage=30`. `Vary: Accept-Language`.                                                                                                                                                                                                                   |

Both controllers call one `BoardService`, so SQL, visibility (only rows in `thread_publication_search_docs`, so unpublished and revoked Threads are absent) and error codes are shared. `BoardModule` must stay imported before `PublicationsModule` so `public/board` is not read as a `public/:slug`.

### Allowance refusal body (2026-10-14)

A start, retry, edit review or format preview refused by the budget step for a used-up or held allowance answers 403 `THREAD_GENERATION_ALLOWANCE_UNAVAILABLE` with the real message and `feature`, `used`, `limit`, `window` (forwarded from auth-service through thread-generation-service) instead of the generic plan sentence. Tests: `threads-generation.client.spec.ts`.

## Threaded comments, comment votes, mentions and community notifications (ADR-180, 2026-10-14)

Who sees whom. The public Thread page (`GET public/:slug`) and every Board item carry `owner: { username, displayName } | null`; every comment carries `author` and `replyTo` in the same shape. A name is `firstName lastName` when either is set, else the username. Names come only from auth-service (`POST /api/v1/internal/users/public-profiles`, `GET /api/v1/internal/users/by-username/:username`, service token) through `modules/author-identity` (`AuthProfileClient`, `AuthorIdentityService`: 2 s timeout, 60 s in-memory cache bounded to 2,000 entries, batches of 100). Any failure, a deleted or anonymised account and a non-active account give `null` (the UI shows "Member"); no id and no email is ever returned.

Comment routes (all under `thread-publications/public/:slug`):

| Route                                                                    | Auth                                          | Result                                                                                                                                                                                                           |
| ------------------------------------------------------------------------ | --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET comments?page=1&pageSize=20`                                        | public (optional Bearer for `viewerReaction`) | `{ items, page, pageSize, total, totalPages }`; `pageSize` max 50; top-level comments newest first; each item carries its first 3 replies (oldest first), `hasMoreReplies`, `nextReplyCursor`                    |
| `GET comments/:rootId/replies?cursor=&limit=20`                          | public                                        | `{ items, nextCursor, hasMore }`; replies of one conversation oldest first; `limit` max 50; bad cursor 400; foreign or unknown root 404                                                                          |
| `GET comments/by-id/:commentId`                                          | public                                        | `{ id, rootId }` of a visible comment so a notification link can load the right reply page; unknown, hidden or foreign id 404. The comments page also carries `commentTotal` (all visible comments and replies). |
| `POST comments` body `{ content, parentId? }`                            | signed in                                     | the new comment (same view). `content` 1-5000, storable text. Shares the comment limit (5 a minute by default, the `threads.commentsPerMinute` setting)                                                          |
| `PUT comments/:commentId/reaction` body `{ value: 'LIKE' \| 'DISLIKE' }` | signed in                                     | `{ likes, dislikes, viewerReaction }`                                                                                                                                                                            |
| `DELETE comments/:commentId/reaction`                                    | signed in                                     | `{ likes, dislikes, viewerReaction: null }`                                                                                                                                                                      |

A comment view is `{ id, parentId, rootId, content, removed, createdAt, author, replyTo, mentions: [{ username }], likes, dislikes, viewerReaction, replyCount, replies, hasMoreReplies, nextReplyCursor }`. `replyCount` counts visible replies of a top-level comment (0 on a reply). Storage is flat: a reply to a reply stores `parentId` = the direct target and `rootId` = the top-level comment; the root is derived by `placeReply` inside the creating transaction and the client's `rootId` is ignored. The target must be a VISIBLE comment of the same publication, otherwise `404 Comment not found` (missing, hidden, deleted and foreign look the same). The conversation root row is locked `FOR UPDATE` before the reply count is read, so concurrent replies hold the cap of 500 per root (`422 THREADS_COMMENT_REPLY_LIMIT`). Likes, dislikes and reply counts are computed from the rows (no stored counters to drift); a vote is one row per user and comment (`thread_publication_comment_reactions`, unique, cascade) written in one transaction with the totals it returns.

Moderation. A hidden or deleted top-level comment is returned only while it still has a visible reply, as `removed: true`, `content: '[removed]'`, `author: null`, no mentions, zero votes. A reply's `replyTo` is `null` when the comment it answered is no longer visible. Hidden comments are excluded from every count; the Board `commentCount` counts replies and is refreshed on every create (`commentsChanged`). `POST reports` works for a reply unchanged.

Mentions. `parseMentionUsernames` finds `@name` (3-32 of letters, digits, `_`, `-`, the register-form rule) with a linear-time regex, never inside backticks or a fenced block, never glued to a letter or `@`, at most 10 distinct. Each is resolved with `GET by-username/:username` (case-insensitive, ACTIVE accounts only); unknown names and the author are dropped. Resolved mentions are stored in `thread_publication_comment_mentions (commentId, userId, username)` and returned as `mentions: [{ username }]`.

Notifications. `CommunityNotificationService` plans payloads with pure functions in `community-notification.utility.ts` and sends them through `ThreadNotificationService.dispatchBestEffort` (RabbitMQ `USER_NOTIFICATION_REQUESTED`). It never throws: a broker or lookup failure is logged without any comment text and the request still succeeds.

| Kind                      | Recipient                        | Fires when                             | `dedupeKey`                                  | Link                                                  |
| ------------------------- | -------------------------------- | -------------------------------------- | -------------------------------------------- | ----------------------------------------------------- |
| `THREAD_COMMENT_REPLIED`  | author of the comment replied to | a reply                                | `comment:<id>:THREAD_COMMENT_REPLIED:<user>` | `/threads/<slug>#comment-<id>`                        |
| `THREAD_COMMENTED`        | publication owner                | any comment or reply                   | `comment:<id>:THREAD_COMMENTED:<user>`       | same                                                  |
| `THREAD_MENTIONED`        | each mentioned user              | a comment with mentions                | `comment:<id>:THREAD_MENTIONED:<user>`       | same                                                  |
| `THREAD_REACTED`          | publication owner                | a LIKE, or the person's first reaction | `thread-reacted:<publicationId>:<actor>`     | `/threads/<slug>`                                     |
| `THREAD_COMMENT_REACTED`  | comment author                   | a LIKE of a comment                    | `comment-reacted:<commentId>:<actor>`        | `/threads/<slug>#comment-<id>`                        |
| `THREAD_CHANGE_REQUESTED` | publication owner                | a change request                       | `change-requested:<requestId>`               | `/threads/review/<publicationId>#change-request-<id>` |
| `THREAD_CHANGE_ACCEPTED`  | the requester                    | the owner accepted it                  | `change-accepted:<requestId>`                | `/threads/my/suggestions#change-request-<id>`         |
| `THREAD_CHANGE_APPLIED`   | the requester                    | the owner published it into the Thread | `change-applied:<requestId>`                 | `/threads/<slug>`                                     |
| `THREAD_CHANGE_DECLINED`  | the requester                    | the owner declined it                  | `change-declined:<requestId>`                | `/threads/my/suggestions#change-request-<id>`         |

The notification `title` is the Thread's real title: a revision stored as "Untitled draft" gets its title derived from the article (`readablePublicationTitle`), and is empty rather than the placeholder when nothing is readable. Never the actor. One notice per person per comment: reply wins over comment, comment wins over mention. Reaction keys have no timestamp, so toggling like/dislike cannot repeat a notice. `params` are `{ actorName, actorUsername, title, excerpt }` (`ThreadCommunityNotificationParams` in `@claw/shared-types`): `actorName` max 100, `title` max 120 (via `notificationTitle`), `excerpt` the first 120 characters on one line, empty for reactions. `actorName` is `''` when auth-service could not be reached. Email text uses only `title`; all 13 locales exist in auth-service.

Account deletion removes the person's comment votes and mentions, nulls `replyToUserId` of replies that answered them, and deletes their comments (a comment others answered stays as an empty `DELETED` placeholder, see "Account deletion (2026-12-12)").

## Healing pool and same-provider fallbacks (ADR-181, 2026-10-14)

- `HealingPoolService.forOwner` builds `{ pool, safeDefault }` (plan-allowed as FALLBACK, not on the deny list, window at least 32k, cheapest band first, spread over providers, at most 8; safe default = a Gemini "flash" model) and `ThreadsGenerationClient.enqueue`/`retry` hand it to the generation service. A failed read means no pool, never a refused start. `PublicationLifecycleService` and `PublicationGenerationOwnerService` take it as an `@Optional()` last constructor argument.
- `THREAD_FALLBACK_SAME_PROVIDER` is gone: a fallback of another model on the primary's provider is accepted by the start and retry preflight.
- Retry body accepts `articleLength: 'SHORT'`. The progress schema passes `failure.phase|failureClass|remedies|suggestedModel` and `healing` through (all optional, an older generation service sends none). `generation-state` carries `terminal`.

## Production bug batch (ADR-183, 2026-10-14)

- **Ways past a block (2026-11-29, ADR-236).** `POST thread-publications/:id/safety-resolution` with `REDACT` (mask
  only the flagged values) or `CONSENT` + `acknowledged: true` (IBAN, e-mail, account numbers only). Errors:
  `THREAD_SAFETY_NOT_BLOCKED`, `THREAD_SAFETY_NOT_CONSENTABLE`, `THREAD_SAFETY_UNRESOLVABLE`. `safetyBlock` adds
  `canRedact`, `canConsent` and per-finding `consentable`; kinds add `ACCOUNT`. Migration
  `20261129120000_threads_safety_consents` (hashes only).
- **Private keys (2026-12-03).** A key is one secret span from its BEGIN line through its END line (or the end of its material): PEM, encrypted, OpenSSH, PGP, DSA. `REDACT` replaces the whole block, `CONSENT` refuses it, and finding excerpts never show key material.
- **Safety scan.** Secrets and e-mails: whole text. Card, SSN, IBAN: prose only (link targets, bare URLs and evidence markers are removed first); a card needs word edges and a Luhn pass, digits of any script are folded. An IBAN is an unbroken `CC00...` shape or one written in groups (spaces, no-break spaces or hyphens: `EG38 0019 0005 0000 0000 2631 8000 2`, `GB29-NWBK-6016-1331-9268-19`), the grouped form only with its country's exact length and a valid ISO 13616 mod-97 check (2026-11-29, ADR-236 addendum). A blocked `DRAFT` stays editable: `POST thread-publications/:id/revisions` accepts a `DRAFT` that holds a stored revision, answers `REVIEW_REQUIRED` with `findings[{ reason, kind: SECRET|EMAIL|CARD|SSN|IBAN, excerpt }]` when the new text still trips the scan (secrets and cards masked), and `GET generation-state` returns `safetyBlock` with the newest stored text. A passing review moves the publication to `READY_FOR_REVIEW`.
- **Topic.** `THREAD_TOPIC_INVALID` now means fewer than 10 letters or numbers (4 for Chinese, Japanese or Korean), counted per user-perceived character, or an unsavable character.
- **Slug.** Combining marks stay (Devanagari, Thai, Tamil, Bengali, Arabic harakat, Hebrew niqqud); 60 code points of title, cut per grapheme, plus `-` and 8 id characters.
- **Recommended team.** `models[].status` may be `DEGRADED` (with `recentHealth { successRate, samples }`): usable, never preselected, ranked after healthy models. Non-chat names and `REMOVED`/`UNEXPOSED`/non-`CHAT` catalog rows never reach the picker data.
- **Public reads.** `GET public/:slug` returns the markdown with evidence markers numbered or removed; `citations` carries urls only.
- **Owner progress** may carry `queue` (see the generation service guide).
- **Board first page.** The unfiltered Board is newest first with no age window and 12 per page; older Threads are on later pages. Members start with their own language filter, guests with every language. Checked, not a defect.

## Format preview (ADR-189, 2026-10-16)

`modules/publication-format/`: `POST /thread-publications/:publicationId/format-preview` (owner JWT; body `{ idempotencyKey, correlationId }`, strict) -> `PublicationFormatService.preview`. It resolves the newest revision through `FormatPassRepository.findOwnedTarget` (`publication: { ownerId }`: a foreign or missing Thread is 404), takes a pass under a per-Thread advisory lock (`reserve`: a replay of the owner key returns the stored row; three counted passes per rolling 24 h, `429 THREAD_FORMAT_DAILY_LIMIT`), calls generation-service through `ThreadsFormatClient` and stores the result on `thread_format_passes` (migration `20261016090000_threads_format_passes`). `409 THREAD_FORMAT_IN_PROGRESS` while the same key runs; `409 THREAD_FORMAT_NOT_FORMATTABLE` without a generation job. FAILED rows and free `FORMAT_ALREADY_PRETTY` rows do not count. Reply type `ThreadFormatPreview` in `@claw/shared-types`. Nothing is published or saved here: the frontend saves an accepted preview with `POST revisions`.

## QA fixes 2026-10-15

Format passes: only `FORMATTED` counts toward the 3-a-day limit; skips and failures are free, bounded by 10 model calls a day per Thread. One title resolver (`resolvePublicationTitle`) serves the public read, Board, owner list and notifications; migration `20261016120000_threads_backfill_untitled_titles` backfills placeholder titles from the article's first H1/H2. `resolveCitationMarkers` handles the legacy `[address, id]` bracket. A repeated change-request decision answers 200 with the stored decision and `unchanged: true`. See the addenda of [ADR-188](../13-adr/adr-188-reader-change-requests-are-answered-by-the-owner-and-credited-once-applied.md) and [ADR-189](../13-adr/adr-189-thread-articles-are-typeset-by-a-guarded-format-stage-and-rendered-as-rich-safe-html.md).

## Retry with fresh research and the failed-review verdict (ADR-193, 2026-10-27)

`POST retry-generation` accepts an optional boolean `refreshResearch` (strict body, owner-only as before). `ThreadsGenerationClient.retry` forwards it unchanged; the generation service then inherits no research and no model reply for that retry. `generationProgressSchema` passes `failure.review` (`reviewer`, `score`, `minScore`, up to ten blocker texts of at most 600 characters, `blocked`) and the new failure class `EVIDENCE_GAP` and remedies `RESEARCH_MORE` and `NARROW_CLAIMS` through; an older generation service sends none of them. Decision: [ADR-193](../13-adr/adr-193-a-failed-thread-review-names-its-real-cause-and-fills-evidence-gaps-once.md).

## Accepted evidence gaps (ADR-194, 2026-10-27)

`POST retry-generation` accepts an optional `acceptedEvidenceGaps` array (at most 8 trimmed, storable strings, each 1 to 300 characters; owner-only as before); `ThreadsGenerationClient.retry` forwards it unchanged. `generationProgressSchema` passes `failure.review.evidenceGapBlockers` and the `ACCEPT_GAPS` remedy. When the owner-state draft carries `gapsDisclosed`, `savePrivateDraft` stores `gapsDisclosed: true` in the revision content, `createEditedRevision` copies it to an owner edit, and the public publication payload (`GET` public publication, the Board reader's source) returns `gapsDisclosed` as a boolean. The flag changes neither the safety scan nor the publish thresholds. Decision: [ADR-194](../13-adr/adr-194-the-owner-can-accept-disclosed-evidence-gaps-and-the-article-says-so.md).

## My Threads list (ADR-205, 2026-10-31)

`GET thread-publications/mine/page?page&pageSize&q&status` (owner only; `mine` is unchanged) returns `{ items, page, pageSize, total, totalPages }`, newest first (`created_at desc, id desc`). Controller `PublicationListController` -> `PublicationOwnerListService.list` -> `PublicationOwnerPageRepository` (ids + COUNT in SQL from `owner-page-sql.utility.ts`, then a three-query hydration). Status is derived from the publication status and the stored job state (`generation_state`, failure code, step, retryable, checked-at on `thread_publications`, migration `20261031090000_threads_generation_state`). Before a list the service reads, bounded (20 rows, 5 at a time, 4 s, never fatal), the owner's DRAFTs whose state is NULL or GENERATING and older than 30 s from the generation service and stores the answer, so a filter and a count run in SQL. A cancelled job is FAILED with `JOB_CANCELLED`; a REVOKED publication is FAILED with `PUBLICATION_REVOKED`. `canPublish` reuses `PUBLISHABLE_REVISION_WHERE` (shared with `publishReadyRevision`); `canDelete` mirrors the owner delete rules. Search is an escaped `ILIKE ... ESCAPE ''` on the shown title, bounded to the owner's rows. Decision and details: [ADR-205](../13-adr/adr-205-my-threads-list-is-paged-searchable-and-reports-failures.md).

## Translations (ADR-217)

`publication-translations` module: table `thread_publication_translations`, a 30 s reconciler (`PublicationTranslationWorkerService`), `TranslationModelClient` (free Gemma models on the Gemini API, then Ollama cloud, platform-paid, no user wallet) and a repository with the due query, the atomic claim and the sitemap lists. Public read: `GET /thread-publications/public/:slug?lang=xx`; sitemap: `scope=translated&locale=xx`. Operate it by reading `Translation ... failed (<code>)` warnings and the table (`status`, `failure_code`, `attempts`); a stuck `RUNNING` row is taken over after 15 minutes; set a row to `PENDING` to retry at once.

## Start check drops bad backups (ADR-220, 2026-11-22)

`prepareStart` (was `assertCanStart`) returns a cleaned request: a fallback model that is not in the Threads catalog, not on the plan or unpriced is dropped and logged instead of failing the run with `THREAD_MODEL_UNKNOWN`. A bad primary pick is still refused. Retry still validates stored backups strictly.

## Topic limit 1,000,000 characters (2026-11-28, ADR-231)

`topic` on start and retry accepts 1 to 1,000,000 characters (was 10,000), minimum unchanged; the progress `selections.topic` allows the same. The service's Express JSON limit is 8 MB; nginx uses the global 75 MB for `/api/v1/thread-publications`. Long topics are read in parts by thread-generation-service.

## Edit reviews are settled by the server (2026-11-29)

Reading the owner state, submitting an edit and publishing each first record the verdict of a finished edit review.
The owner state carries `pendingRevisionId` while a review still runs. Submitting another edit then answers
`409 THREAD_REVISION_REVIEW_IN_PROGRESS`. A review whose job no longer exists is closed as failed.

## Linear text scans and grouped IBANs (2026-11-29)

**Slow regex work.** A regex that re-reads a run from every start position (`/[...]+$/`, `/^-+|-+$/`, `/\/+$/`, a `\s*` that
crosses lines) cost the square of the run: 10 to 28 seconds of blocked event loop for 200,000 characters (CodeQL
js/polynomial-redos). They are loops now, with the same results, and each has a spec that compares the old regex with the
new code on thousands of small generated texts and times 200,000 hostile characters (budget 500 ms). Times are one run on
the development machine, the old pattern and the new code on the same text.

| Where                                                                                        | Old pattern                                  | Now                         | Old at 200,000 | New at 200,000        |
| -------------------------------------------------------------------------------------------- | -------------------------------------------- | --------------------------- | -------------- | --------------------- |
| translation link trim (`translation-output.utility.ts`)                                      | `/[.,;:!?]+$/u`                              | `trimEndWhere`              | 14.9 s         | 11.5 ms (whole check) |
| non-ASCII host trim (`publication-translation.constants.ts`)                                 | `/[\p{P}\p{S}]+$/u`                          | `trimEndWhere`              | 24.2 s         | 19.8 ms (whole check) |
| reference definitions (`definition-destinations.utility.ts`)                                 | `^\s*\[[^\]\n]+\]:\s*<?(\S+?)>?\s*$` (`gmu`) | one pass                    | 27.9 s         | 7.2 ms                |
| base URL, citation URL slashes (`translation-model.client.ts`, `citation-marker.utility.ts`) | `/\/+$/u`                                    | `trimEndWhere`              | 10.0 s         | 0.1 ms                |
| slug dashes (`derivePublicationSlug`)                                                        | `/^-+\|-+$/gu`, `/-+$/gu`                    | `trimWhere`, `trimEndWhere` | 17.9 s, 17.5 s | 2.5 ms                |
| board excerpt links (`publicationExcerpt`)                                                   | `/!?\[([^\]]*)\]\([^)]*\)/gu`                | `dropLinkTargets`           | 22.0 s         | 0.3 ms                |

**Grouped IBANs (ADR-236 addendum).** Before, only an unbroken IBAN was detected; one written in groups passed the scan.
`findIbanRanges` (`publication-iban.utility.ts`) now also reads groups separated by one space, no-break or thin space, or
hyphen, when the number has exactly its country's length (`IBAN_LENGTH_BY_COUNTRY`) and the mod-97 remainder is 1. The
span is the whole written number, so the owner's Hide replaces it whole (`EG••••0002`) and Keep records one hash (spacing,
dashes and case are ignored). A grouped IBAN's digit groups are blanked before the card and national-id scans. Phone
numbers, invoice numbers, dates and card-like runs do not pass the length and checksum. The scan of 200,000 characters of
`DE89 ` repeated takes 65 ms, a whole safety scan of a 200,000 character hostile article 79 ms.

## Admin-tunable settings (rule 76, ADR-295, ADR-300)

threads-service is the first service on the shared Nest module `@claw/shared-settings-nest` ([ADR-300](../13-adr/adr-300-shared-tunable-settings-nest-module.md)).
`modules/tunable-settings/` is a wrapper that calls `TunableSettingsModule.register({...})` once and re-exports it; the service owns only its
registry (`settings/threads.settings.ts`), the actor resolver (an ADMIN holds both settings permissions, same rule as payment), the exception factory
(`toSettingsHttpException`: the service's coded body plus `min`, `max` or `currentVersion`), two Prisma models and one migration. Other modules
import the wrapper and inject `CachedSettingsReader` by class (`PublicationsModule`, `PublicationFormatModule`, `PublicationCommunityModule`).

**Keys** (each default is the old constant, pinned by `threads.settings.spec.ts`; all three are Live, caution, fail to their default):

| Key                                    | Default | Bounds  | Unit        | Group      | Replaces                           |
| -------------------------------------- | ------- | ------- | ----------- | ---------- | ---------------------------------- |
| `threads.maxActiveGenerationsPerOwner` | 3       | 1 to 6  | generations | Generation | `MAX_ACTIVE_GENERATIONS_PER_OWNER` |
| `threads.formatAttemptsPerDay`         | 10      | 3 to 10 | attempts    | Formatting | `FORMAT_ATTEMPTS_PER_DAY`          |
| `threads.commentsPerMinute`            | 5       | 1 to 30 | count       | Community  | `COMMENT_RATE_LIMIT_MAX`           |

- **`maxActiveGenerationsPerOwner`** is read on every start by `GenerationActiveCapService` (new value on the next start; running jobs are never
  stopped). **It must stay at or above thread-generation-service's per-owner running cap**, or a start that passes here is refused one hop later.
  `ACTIVE_GENERATION_SCAN_LIMIT` (25) stays a constant, `invariant(math)`: the draft window must stay above the setting's ceiling of 6.
- **`formatAttemptsPerDay` is tighten-only** (ADR-298/299 shape: the default is the maximum, 10). It is the cost bound on free skipped format passes and
  is counted **per Thread (per publication), never per owner**: `FormatPassRepository.reserve` reads it before the per-Thread advisory-lock
  transaction and compares it with the day's attempts for that publication. Its minimum is `FORMAT_PASSES_PER_DAY` (3), the daily limit of formatted
  passes (pinned by a spec). The ceiling lives in `FORMAT_ATTEMPTS_CEILING_PER_DAY`, `invariant(security)`, so an admin edit can never raise a spend guard.
- **`commentsPerMinute`** is read on every comment by `CommentRateLimitService`; the 60 s window (`COMMENT_RATE_LIMIT_WINDOW_MS`) stays a constant.
- **Not converted, on purpose.** `BOARD_LIST_RATE_LIMIT_PER_MINUTE` (120) is the argument of a `@Throttle` decorator, evaluated once at module load, so
  it cannot honestly be Live; it carries `invariant(security)`. Every other number in this service is unchanged and still frozen in
  `tools/tunables/baseline/claw-threads-service.json`.

**Tables** (migration `20261212140000_tunable_settings`, additive, idempotent, no seeded rows): `tunable_settings` and the append-only
`tunable_setting_history`. The actor columns are opaque auth user ids with no foreign key; account erasure nulls them
(`AccountDeletionRepository.anonymiseSettingsActor`, [ADR-293](../13-adr/adr-293-deleting-an-account-wipes-every-service-and-keeps-only-the-money-trail.md)).

**Routes** (under `/api/v1/admin/threads`, a new nginx location to this service; `/api/v1/admin/tunable-settings` is auth's):

| Route                                                    | Permission              | Notes                                                                                                     |
| -------------------------------------------------------- | ----------------------- | --------------------------------------------------------------------------------------------------------- |
| `GET /admin/threads/tunable-settings`                    | `ADMIN_SYSTEM_VIEW`     | `{ scope: 'threads', items }` with bounds, default, value, version, source, danger, canEdit               |
| `GET /admin/threads/tunable-settings/:key/history?limit` | `ADMIN_SYSTEM_VIEW`     | newest first; default 50, at most 200                                                                     |
| `PUT /admin/threads/tunable-settings/:key`               | `ADMIN_SETTINGS_MANAGE` | body `{ value, reason, expectedVersion }`; 400 out of bounds (`min`, `max`), 409 stale (`currentVersion`) |
| `DELETE /admin/threads/tunable-settings/:key`            | `ADMIN_SETTINGS_MANAGE` | body `{ reason, expectedVersion? }`; resets to the default                                                |

The class is `@Roles(ADMIN)`. The admin page is the generic one at `/admin/settings/threads` (frontend `REGISTRY_SETTINGS_API_BASES.threads`).

**Observability.** `GET /api/v1/metrics` is new on this service (`modules/metrics`, `ThreadsMetricsService.registerSection`, internal only, public to the
Docker network, no nginx route). The registry adds `claw_threads_settings_*`; a new section goes through `registerSection`. Never put a setting value in a label or log.

**Runbook.** A bad edit: `DELETE` the key (the default returns, audited). A stale or invalid stored value is refused by the reader and reported; the last good
value or the default is served. Rollback of the release: the older image ignores the two tables.

## Models bought credit opens (2026-12-30)

The recommended team and the healing pool never include a model listed in `creditUnlockedModels`; the user can still
pick it (ADR-350).

Start checks honour a bought-credit model the user chose; automatic picks do not (ADR-350).
