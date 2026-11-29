# Service Guide: claw-live-service

## Overview

| Property   | Value                                                                                                                                                                              |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Port       | 4022                                                                                                                                                                               |
| Database   | PostgreSQL (`claw_live`), plus Redis for presence and SSE fan-out                                                                                                                  |
| Public API | `/api/v1/live` (sources, sessions, SSE stream, history, usage, admin)                                                                                                              |
| Secrets    | none of its own: `INTER_SERVICE_AUTH_TOKEN`, `JWT_SECRET` and (since 2026-11-29) `ENCRYPTION_KEY` are shared. The Highlight worker holds neither `JWT_SECRET` nor `ENCRYPTION_KEY` |
| Runtime    | needs `ffmpeg` and `ffprobe` in the container image                                                                                                                                |
| Role       | `LIVE_ROLE` picks what a process runs: `api` (default), `highlight-worker`, `all` (see "Highlight Studio contracts")                                                               |

Live Intelligence analyses a live stream once and shares the result: viewers of the same source and mode attach to one
processing run, one transcript and one summary stream. The decision is
[ADR-221](../13-adr/adr-221-live-intelligence-shared-live-stream-analysis.md), the product rules are in
[live-intelligence-spec](../02-business-product/live-intelligence-spec.md) and the contract that code follows is
[live-intelligence-architecture](../03-architecture/live-intelligence-architecture.md).

## Status

Built and verified on the dev stack 2026-11-22 (API smoke 28/28, billing journey 9/9, 100 concurrent viewers on one run,
browser pause/resume/captions on desktop and mobile). Not deployed to production. The 3 s caption target is not met by
design (about 7-12 s).

## Modules (`src/modules`)

| Module        | Owns                                                                                                                                                                                      |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| sources       | URL resolve (platform registry, HLS, fixture), Twitch server-pull resolver, SSRF guard with pinned DNS (host or host-suffix pin), HLS fetcher, same-origin HLS proxy, fixture broadcaster |
| processing    | one run per processing key; DB lease with generation fence (`run-coordinator`, `fenced-run-writer`); reconciler (claims expired leases); worker; summary, translation and vision managers |
| realtime      | SSE stream, Redis event bus and replay buffer (`Last-Event-ID`)                                                                                                                           |
| sessions      | viewer sessions, presence, heartbeat, coverage, reaper, `sendBeacon` close, usage                                                                                                         |
| billing       | free seconds, 60 s blocks, fixed-price PAYG through auth-service, grace                                                                                                                   |
| history       | paginated history, feed within coverage, versions, export (PDF, Markdown, TXT)                                                                                                            |
| enhance       | user-picked model rewrite of one card, estimate first                                                                                                                                     |
| deletion      | history deletion, `user.deleted` consumer, orphan-run sweeper                                                                                                                             |
| admin, policy | overview, stop a run, versioned policy (`LivePolicyVersion`), rollback                                                                                                                    |
| highlights    | Highlight Studio (2026-11-29): 16 global sub-modules and the frozen `contracts/`. Contracts, tables, seed and role gating only so far: no route, engine or screen yet                     |

## API (`/api/v1/live`, user auth unless noted)

| Method and path                                                         | Purpose                                                                    |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `POST /sources/resolve`                                                 | `{ url }` to `{ sourceKind, capability, embedUrl, reasonCode }`            |
| `GET /streams/:streamId/hls/p`, `GET /streams/:streamId/hls/:file`      | HLS proxy, host-pinned to the stream                                       |
| `POST /sessions`                                                        | start or attach: `{ url, language, mode, attestRights }`                   |
| `POST /sessions/:id/heartbeat`                                          | playback state and position                                                |
| `POST /sessions/:id/approve-credits`                                    | `{ spendingCapMicroUsd? }`                                                 |
| `PATCH /sessions/:id`, `DELETE /sessions/:id`                           | change language or mode, explicit close                                    |
| `POST /sessions/:id/close`                                              | `sendBeacon` close with the close token (`@Public()`)                      |
| `GET /sessions/:id/stream`                                              | SSE: captions, cards, highlights, status                                   |
| `GET /usage`                                                            | free seconds, price, grace, policy version                                 |
| `GET /history`, `GET /history/:id/events`                               | cursor-paginated sessions and the feed within coverage                     |
| `GET /events/:id/versions`, `POST /events/:id/enhance`                  | card versions, enhance (`confirm=false` estimate, `confirm=true` run)      |
| `POST /history/:id/export`                                              | `{ format: PDF, MARKDOWN or TXT }`: summary, context, highlights, captions |
| `DELETE /history`, `DELETE /history/:id`                                | delete history; financial rows stay                                        |
| `GET /admin/overview`, `POST /admin/runs/:runId/stop`                   | staff: live runs, lag, money; stop one run                                 |
| `GET /admin/policy`, `PUT /admin/policy`, `POST /admin/policy/rollback` | versioned policy                                                           |

Full request and response shapes: [architecture section 9](../03-architecture/live-intelligence-architecture.md).

## Constraints that bite

- Writes are fenced: a worker commits only while its generation matches the run. A deleted or stale run writes nothing.
- ffmpeg reads local files only (`-protocol_whitelist file`); the worker fetches playlists and segments itself through the
  SSRF guard and the DNS-pinned connection.
- **Superseded 2026-11-26 (owner: "server only, retry", ADR-221 round 2): no link falls back to the viewer's tab audio or microphone any more.** An unreadable link is read once more after 2 s, then it is `LINK_ONLY` with reason `SERVER_PULL_UNAVAILABLE`. The capture text below describes the old path, kept only for sessions created before then.
- (Before 2026-11-26) YouTube was `BROWSER_CAPTURE` (tab audio on desktop, microphone on phones). `/watch`, `youtu.be` and `/channel/UC...`
  links play (channel links through the `live_stream` embed); `@handle` links are refused with
  `LIVE_YOUTUBE_HANDLE_UNSUPPORTED`.
- Every platform except Discord is `SERVER_PULL` while the stream is live and the policy's `serverPullPlatforms`
  lists it (default: all): the server reads the public playlist itself (`ServerPullResolverService`; Twitch natively when
  `LIVE_TWITCH_CLIENT_ID` is set, everything else through the pinned `yt-dlp` binary), one `PUBLIC` run for every viewer.
  A live link-only platform (TikTok, Rumble, …) becomes `SERVER_PULL` with no embed; offline it stays `LINK_ONLY`. Offline or a
  forbidden token → one more read after 2 s, then `LINK_ONLY` with `SERVER_PULL_UNAVAILABLE`. Resolve does a token call plus one
  playlist fetch (5 s timeouts each). The worker's pin is a host-suffix list (`ttvnw.net`, `live-video.net`). Device
  audio for a `SERVER_PULL` session is `422`. yt-dlp resolves in ~2 s, 30 s timeout, cached 60 s, at most 4 at once per replica (more answer "not
  readable" at once and fall back) (ADR-221 batch 4).
  Upgrading yt-dlp: change `YTDLP_VERSION` and `YTDLP_SHA256` together in both Dockerfiles. Turning it off: publish a
  policy with `serverPullPlatforms: []`.
- Every caption carries its spoken language (2026-11-24, ADR-221 batch 5): file-service's `[[lang:xx]]` tag, else the
  writing system (`scriptLanguage`), else the run's last Latin language. A caption is translated only for viewers in
  another language; summaries are written in the spoken language and translated per viewer. Summary cards AND
  highlights are translated; a card's language is read from its own text (`cardLanguage`), so a model that ignored
  `OUTPUT_LANGUAGE` is still translated, and translations are published before the card (fix 2026-11-24).
- The summarizer may ask for one web search (`researchQuery`); `LiveResearchClient` runs research-service `SEARCH_ONLY`
  as `platform:live-intelligence`, at most 1 a minute and 20 a run. Only title, snippet and host reach the prompt.
- A failed server pull logs why (`yt-dlp found no live HLS … exit=…`, `playlist did not answer`, `concurrency cap`).
- Paid blocks are priced by the policy and sent to auth-service as `fixedCostMicroUsd` (auth `FIXED_PRICE_SURFACES`).
- PDF export calls file-generation `POST /api/v1/internal/file-generations/render-pdf` (stateless, nothing stored).
- The staff plan slug `admin` must have a row in the policy `plans` map, or staff fall to `defaultPlan` (0 free seconds).
- The orphan-run sweeper runs every 300 s under a Redis lock and tombstones finished runs nothing references.
- The dev frontend needs `docker restart claw-frontend` to see new routes.
- Rollback: set the policy `killSwitch`, or stop the live-service container. The database changes are additive.

## SSRF refusal reports (ADR-233)

When the SSRF guard refuses an HLS URL the **user pasted** (`POST /live/sources/resolve` and session create, both
through `SourcesService.resolveHls`) **and** its host is internal (a non-public IP literal in any scheme or port, or a
name with a non-public DNS answer), `AbuseSignalClient` reports `SSRF_REFUSED` for that user to auth-service. A
`SourceUnsafeException` carries the verdict (`internalTarget`); the 422 body is unchanged. A dead name, plain http or
an odd port on a public host is not reported. Platform links, share-link redirects, server pull, the HLS proxy and the
workers never report: those hosts are not the viewer's choice (a public stream is shared). The report is fire and forget
(2 s), at most one per user per minute per process, and logs the host only.

## Boundaries

- The `claw_live` database belongs to this service alone. Other services call its API; none reads it.
- It calls file-service (speech to text), connector-service (model chain), auth-service (plan, PAYG meter) and
  chat-service over HTTPS with the inter-service token. It publishes and consumes events only through
  `@claw/shared-rabbitmq`.
- `/api/v1/internal/*` is never routed by nginx (404 at the edge).

## Infrastructure

- Compose: `live-service` in `docker/docker-compose.{dev,prod}.services.yml`, `pg-live` in
  `docker/docker-compose.{dev,prod}.databases.yml` (container `claw-pg-live`, host port 5460, volume `pg-live-data`).
  The prod block sets `SEED_ON_START=true` so the entrypoint seeds policy version 1.
- Images: both Dockerfiles install ffmpeg (Debian package) and build every `@claw/shared-*` package the service declares.
- Environment: `LIVE_SERVICE_PORT`, `LIVE_SERVICE_URL`, `LIVE_DATABASE_URL`, `PG_LIVE_*`, `LIVE_ALLOW_HTTP_SOURCES`,
  `LIVE_WORKER_MAX_CONCURRENCY`, `LIVE_TWITCH_CLIENT_ID` (Twitch's native server pull; empty = Twitch goes through yt-dlp), `LIVE_ROLE` (set per container by compose, default `api`), the shared `ENCRYPTION_KEY` (optional here, 64 hex characters when set) and the shared `REDIS_URL`, `RABBITMQ_URL`, `AUTH_SERVICE_URL`, `CHAT_SERVICE_URL`,
  `CONNECTOR_SERVICE_URL`, `FILE_SERVICE_URL`, `FILE_GENERATION_SERVICE_URL`
  (see [environment-variables](../06-data/environment-variables.md)).
- Production runs this one image as two containers: `live-service` (`LIVE_ROLE=api`) and `highlight-worker`
  (`LIVE_ROLE=highlight-worker`, 2 CPUs, 3 GiB, no swap, 256 processes, no port). Development runs one container with
  `LIVE_ROLE=all`. The worker, its volumes, its heartbeat and the deploy order are in
  the highlight worker runbook (ships with the worker).
- Gateway: `location /api/v1/live` plus two regex locations in `infra/nginx/locations.conf` and the distributed template
  (`CLAW_LIVE_ORIGIN`): the session SSE stream (`/api/v1/live/sessions/:id/stream`) and the HLS proxy
  (`/api/v1/live/streams/:id/hls/*`), both with `proxy_buffering off`, placed before the prefix.
- TLS: `live-service` is in the `HOSTS` list of `install-tls.sh` and `install-tls.ps1`; re-run `install-tls` so the
  certificate lists it.
- Health: registered in `claw-health-service` (`SERVICE_URLS`, platform status group).

## Default policy (seed v1, owner decision 2026-11-22)

`prisma/seeders/live-policy.seeder.cjs` inserts `LivePolicyVersion` version 1 with `activeKey = 'active'` only when the
table is empty, so an administrator's later versions are never overwritten.

| Plan                               | Free seconds per month | Paid price (micro-USD per minute) |
| ---------------------------------- | ---------------------- | --------------------------------- |
| free                               | 1800                   | 20000                             |
| starter                            | 7200                   | 20000                             |
| plus                               | 18000                  | 20000                             |
| pro, team, scale, unlimited, admin | 36000                  | 20000                             |
| any other plan (`defaultPlan`)     | 0                      | 20000                             |

Other values: `killSwitch` false, `featureEnabled` true, `visionBilling` `ACTUAL_COST`, `graceSeconds` 60,
`maxActiveStreams` 20, `maxSessionsPerUser` 3, `sessionsPerUserPerHour` 30, `dailyBudgetMicroUsd` 20000000,
`budgetSoftStopPercent` 80, `serverPullPlatforms` `['TWITCH']` (a version saved before 2026-11-23 reads as
`['TWITCH']`), empty summary and vision model chains (set by the admin before launch).

## Upgrading an existing install

An existing `.env` is never rewritten. Add `PG_LIVE_PASSWORD`, `LIVE_DATABASE_URL`, `LIVE_SERVICE_URL`, and the other
`PG_LIVE_*` values (or run `bash scripts/ensure-prod-env.sh --env /srv/clawai/.env`), start the database once
(`docker compose ... up -d pg-live`), re-run `install-tls` so the certificate lists `live-service`, then deploy. See
[add-a-service-to-production](../11-runbooks/add-a-service-to-production.md).

## Recorded videos and "Summarize video" (2026-11-24, ADR-221 batch 6)

| What                | How                                                                                                                                                                |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Recorded video link | Resolve → `RECORDED` (private), `durationSeconds` in the answer; > policy `recordedVideoMaxSeconds` → 422 `LIVE_RECORDED_TOO_LONG`                                 |
| Play along          | `POST /live/sessions` as before; the worker downloads once and cuts 6 s chunks on the play-along clock                                                             |
| One-click summary   | `POST /live/sessions` with `summarize: true` (RECORDED only, else 422 `LIVE_SUMMARY_NEEDS_RECORDED`); answer has `summary: true`, `mediaStartAt`                   |
| Summary billing     | Heartbeats accrue the run's newly processed media seconds (`processedMediaSeconds` − `accruedMediaSeconds`), never wall time; free first, then paid after approval |
| Share links         | `facebook.com/share/{v,r,p}/<code>`: one guarded redirect on `facebook.com`                                                                                        |

Migrations: `20261124120000_live_recorded_and_platforms` (enum values), `20261124130000_live_video_summary` (three
columns with defaults). The seeder upgrades the active policy once (24 platforms, 3 h cap). Runbook: nothing manual —
deploy runs `migrate deploy` then the seeder.

- TikTok share links (`vt.`/`vm.tiktok.com/<code>`, `tiktok.com/t/<code>`): the code is 5-32 characters of letters,
  digits, `-` and `_` (newer codes are ~20 characters with a dash; 2026-11-26). A share link to a LIVE that has ended
  resolves to TikTok and shows "can't be read right now", not "unsupported".

## Enhance billing (2026-11-29)

Enhance is a per-token model call on the user's own wallet: chat `internal/chat/generate` under
`PaygSurface.LIVE_ENHANCE`. chat first applies the ordinary send gate (plan model access, model
offered, token quota), so a model outside the plan is refused with `MODEL_NOT_ALLOWED_FOR_PLAN`
before any money is held. Before this it billed as `LIVE_INTELLIGENCE`, a fixed-price surface,
and every request was refused (`PAYG_PRICING_UNAVAILABLE`), administrators included.
LIVE_ENHANCE is not on the free credit allowance.

## Researched context and the full export (2026-11-29)

| What           | How                                                                                                                                                                                                                                 |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CONTEXT` card | Migration `20261129100000_live_context_brief` adds the enum value. One per run: topic, background, terms, cited facts, sources, keywords                                                                                            |
| When           | Live stream: after 5 minutes, then every `refreshSeconds`. One-click summary: once, after the video report                                                                                                                          |
| Research       | One platform-paid `SEARCH_THEN_FETCH` run, `detailed` mode, up to 12 queries, 25 results, 20 pages of 1,500 characters kept, 90 s timeout                                                                                           |
| Policy         | `contextBrief`: `enabled` true, `maxKeywords` 300 (20-500), `maxQueries` 12 (1-12), `researchDepth` 3 (0-5), `refreshSeconds` 900 (300-7200), `minTranscriptChars` 600 (100-20000). An older policy version reads as these defaults |
| Cost           | Platform-paid model calls and web searches; at depth 3 each rewrite asks Google about four times. Lower `researchDepth` or raise `refreshSeconds` to spend less                                                                     |
| Export         | Summary, context and research, highlights, timeline, captions. 13 heading languages. One-click summaries print video positions                                                                                                      |
| PDF limit      | 600,000 characters (file-generation `RENDER_PDF_MAX_CONTENT_CHARS`); the captions are cut first                                                                                                                                     |

A run that finds fewer than `minTranscriptChars` of speech, or whose speech grew by less than 15% since the last
context, costs nothing. If research finds nothing, the card shows no facts and no sources.

## Highlight Studio contracts (2026-11-29)

Highlight Studio turns a long recorded video into highlight clips (lead decisions 2026-11-29; public page:
[flagship-features](../02-business-product/flagship-features.md) section 18). What exists today is the base the next
work packages build on: the shared types, the frozen contracts, 25 tables, the seeded policy, role gating of Live's
background work and the account-deletion hook. **There is no Highlight route, engine or screen yet and the feature is
seeded off**, so nothing is visible to users. `GET /api/v1/highlights/config` answers 404 on the dev stack.

The code is in `src/modules/highlights/`: 16 `@Global()` sub-modules (engine, realtime, jobs, policy, admin, retention,
billing, models, media, analysis, research, selection, copy, render, delivery, youtube) that see only `contracts/` and
the ports each one provides. Contracts are frozen: a later package that needs a change writes it down for the lead.

### `LIVE_ROLE`: one image, three roles

| What runs                                                                                          | `api` (default) | `highlight-worker` | `all` (dev) |
| -------------------------------------------------------------------------------------------------- | --------------- | ------------------ | ----------- |
| HTTP routes, SSE, admin                                                                            | yes             | health only        | yes         |
| Live run reconciler, session reaper, orphan-run sweeper                                            | yes             | no                 | yes         |
| `user.deleted` consumer (Live's deletion, then the Highlight purge)                                | yes             | no                 | yes         |
| Highlight engine: job claim, lease heartbeat, stage handlers, ffmpeg and yt-dlp, work-file sweeper | no              | yes                | yes         |
| Highlight publishing: YouTube OAuth, uploader, retention sweepers (they need `ENCRYPTION_KEY`)     | yes             | no                 | yes         |

- A container with no `LIVE_ROLE` is `api`, never the engine. Before this change the variable was parsed and nothing
  read it, and the default was `all`, so a stray container would have run the engine next to live captions.
- Each loop skips its own start (no timer, no subscription) and logs one line, for example "The Live run reconciler is
  off: this LIVE_ROLE does not run Live background work". The module graph is the same in every role, so a role never
  changes dependency injection. The predicates are in `common/utilities/live-role.utility.ts`, the table in
  `common/enums/live-role.enum.ts`.
- `api` and `all` do exactly the same Live work: 12 role-matrix tests (3 roles x 4 loops, fake timers) show three ticks
  each, and none at all for the worker.
- Compose sets `LIVE_ROLE=all` in development and `api` and `highlight-worker` in production. Only `api`, `all` or an
  unset role migrate and seed; the worker never does, and an unknown value stops the entrypoint (exit 64) before any
  migration.

### Secrets: what the worker must not hold

The worker downloads and decodes hostile media. If it held `JWT_SECRET`, an exploit could sign an access token for any
user; if it held `ENCRYPTION_KEY`, it could read the YouTube tokens. So:

- `JWT_SECRET` is optional only for `highlight-worker` (blank counts as unset). Code reads it through
  `AppConfig.jwtSecret()`, which throws in that role. `api` and `all` still require it (32 characters or more); it keys
  the session close token.
- `ENCRYPTION_KEY` is the shared at-rest key (the same one other services use; no new variable). It is reserved for
  sealing YouTube tokens and the Google OAuth secret, bound to what they belong to (that sealing code is not built yet,
  and the service reads the key but uses it for nothing today). It is optional at boot (without it uploads stay off);
  when set it must be 64 hex characters and not all zeros, and a blank value counts as unset.
  **A set `ENCRYPTION_KEY` is refused for `highlight-worker`**: the boot error names the variable and never prints the
  value. The production manifest requires a valid key for `live-service`.
- Compose blanks both values for the worker. The worker still receives the rest of `.env` through `env_file` (database,
  Redis, RabbitMQ, inter-service token): an explicit environment list and an egress limit are open gaps, written in the
  runbook.

### Shutdown

`main.ts` starts Nest with `forceCloseConnections: true` and `enableShutdownHooks(['SIGTERM', 'SIGINT'])`. Open SSE
streams (Live captions, Highlight job progress) used to keep the HTTP close waiting, so the shutdown hooks never ran and
Docker killed the container after 10 s (exit 137); now they close and clients reconnect with `Last-Event-ID`. Anything
that holds a lease or a child process releases it in `onModuleDestroy` or `beforeApplicationShutdown`, never in
`onApplicationShutdown`, which Nest runs only after the server has closed. CORS also allows the `Idempotency-Key` and
`Last-Event-ID` headers.

### Tables and migrations

25 `highlight_*` tables in `claw_live` and 19 enum types, in two additive migrations (no existing row is rewritten, no
`live_*` table is touched):

| Migration                                 | Adds                                                                                                                                                                                                                                                                                                                                                                               |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `20261129200000_highlight_studio`         | 23 tables, 19 enums, 3 range checks (model position 0 to 4, vote score 0 to 100, progress 0 to 100)                                                                                                                                                                                                                                                                                |
| `20261129210000_highlight_contract_fixes` | the `phase` column on work units (default 0, check 0 or more) and a new index on `(job_id, stage, phase, status)` that replaces the old one; tables `highlight_youtube_user_quota_days` and `highlight_model_calls`; two publication indexes (`rendition_id`, `(account_id, status)`); a `YYYY-MM-DD` check on both quota-day tables; a not-below-zero check on the charged amount |

| Group               | Tables                                                                                                                                   |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Jobs and stages     | `highlight_jobs`, `_job_models`, `_stage_runs`, `_work_units`                                                                            |
| Media and analysis  | `highlight_assets`, `_transcript_segments`, `_signal_buckets`, `_observations`, `_research_notes`                                        |
| Picking and clips   | `highlight_candidates`, `_votes`, `_clips`, `_renditions`                                                                                |
| YouTube             | `highlight_youtube_app_config`, `_youtube_accounts`, `_oauth_states`, `_publications`, `_youtube_quota_days`, `_youtube_user_quota_days` |
| Money and rights    | `highlight_rights_attestations`, `_usage_charges`, `_provider_costs`, `_model_calls`                                                     |
| Policy and deletion | `highlight_policy_versions`, `_tombstones`                                                                                               |

- Money is a `BigInt` in micro-USD; offsets are an `Int` in milliseconds.
- Job content (assets, transcript, candidates, clips, renditions, publications, model calls) is deleted with the job.
  Rights attestations, usage charges, provider costs, tombstones and the per-user YouTube day counts hold plain ids with
  no foreign key, so deleting a job or an account never lowers a count or erases a financial row.
- Stages run in phases: `highlight_work_units.phase`. The engine starts phase k+1 only after every phase-k unit ended, and
  an optional `planPhase` plans a later wave from earlier results (research: identify, then `query:N`, then `brief`;
  candidates: `window:N`, then `merge`).
- YouTube quota days are Pacific dates built by one function, `highlightQuotaDay` (`America/Los_Angeles`, tested on the
  2026-03-08 and 2026-11-01 clock changes). One row per project day and one per user day, incremented in the same
  transaction. The per-user row has no foreign key, so deleting jobs does not reset a user's daily upload cap.
- `highlight_model_calls` stores a picked model's validated reply and charged amount under its unique request id before
  the call returns; a repeated request id returns the stored record without calling chat, so a retried unit never pays
  twice.
- Applied on the dev database through the live container: the first deploy applied the second migration, the second
  deploy said "No pending migrations", `prisma migrate diff` said "No difference detected" and `prisma validate` is
  valid. In production the API container runs `prisma migrate deploy` (the worker never does). Rollback is
  `featureEnabled: false` or the kill switch; the schema is additive.

### Seeded policy (feature off)

`prisma/seeders/highlight-policy.seeder.cjs` inserts `highlight_policy_versions` version 1 with `activeKey = 'active'`
only when the table is empty, so an administrator's later versions are never overwritten. `live-policy.seeder.cjs`
calls it through `seedAll`: the Live and Highlight seeds run independently, each failure is logged by name and the exit
code is 1 only after both ran, so one failing seed never leaves the other without its base policy.

Defaults: `featureEnabled` **false**, `killSwitch` false, `uploadsEnabled` false (YouTube uploads stay off until an admin
configures a Google OAuth app). Prices in micro-USD: 12,000 per source minute and 30,000 per clip rendition; the models
a user picks are token-priced on top. Per-plan limits (every plan: 3 jobs a day, 10 GiB stored):

| Plan                      | Jobs per month | Longest video | Clips | Height | Running at once | Price (source minute / rendition) |
| ------------------------- | -------------- | ------------- | ----- | ------ | --------------- | --------------------------------- |
| free                      | 1              | 15 min        | 3     | 720p   | 1               | 0 / 0 (the platform pays)         |
| starter, trial            | 2              | 30 min        | 5     | 720p   | 1               | 12,000 / 30,000                   |
| plus                      | 4              | 60 min        | 10    | 720p   | 1               | 12,000 / 30,000                   |
| pro                       | 15             | 120 min       | 20    | 1080p  | 1               | 12,000 / 30,000                   |
| team, scale               | 40             | 240 min       | 30    | 1080p  | 2               | 12,000 / 30,000                   |
| unlimited, admin          | no limit       | 240 min       | 30    | 1080p  | 2               | 12,000 / 30,000                   |
| any other (`defaultPlan`) | refused        | -             | -     | -      | -               | a plan with no row is refused     |

A zero price is valid only on the free plan. The staff slug `admin` has its own row, as in the Live policy.

Other values: clips 15 to 180 s (default 20 to 60 s); approved maximum per job $50 by default and $100 at most; platform
daily budget $20; 3 to 5 picked models, at least 2 with vision and at least 2 judges; 2 active jobs and 1 worker slot;
`ffmpegThreads` 2 (the worker has 2 CPUs; a policy seeded earlier keeps its 4, change it with a policy PUT); source
height up to 1080 and 8 GiB; disk budget 100 GiB with 20 GiB always free; source files kept 24 h after the job ends,
clips 7 days, job rows 90 days; a job may run 24 h; YouTube 100 inserts a day for the project and 10 a day per user;
platform model chains: vision Gemini `gemini-3.1-flash-lite`, text Ollama `gemma4:31b` then that Gemini model.

### Who may use it (gate rules)

- Permission `HIGHLIGHTS_USE` goes to every user and is added back at each auth boot, so it can never hide or switch the
  feature off. `ADMIN_HIGHLIGHTS_MANAGE` is ADMIN-only. The switch is the policy.
- `featureEnabled: false` or `killSwitch` blocks new work (probe, estimate, create, resume, re-render, publish) and stops
  running jobs. A user's own job reads, clip downloads (media tokens) and deletes stay allowed, so people can take their
  clips.
- `plans[slug].enabled: false` blocks creating new jobs only. A plan slug with no row is refused (fail closed).
- `GET /highlights/config` always works. The frontend shows the navigation only with `HIGHLIGHTS_USE` and
  `config.featureAvailable`, and the create form only with `planAllowed`.
- The shared-types comments and the older contract text say "every route except config checks the three flags". The lead
  decision above is the rule for the routes; the comments are to be aligned when the jobs package builds them.

### Health, account deletion and events

- `GET /health` gains `highlights`: `"ready"` (the engine runs), `"degraded"` (it should run but is off, for example a
  stage has no handler) or `"off"` (this process does not run it). It is absent while no engine is installed, which is
  today, and it never lowers the overall status: Live captions and the Docker health check keep working. A duplicate
  stage handler fails boot; a missing one only disables the engine.
- **One `user.deleted` subscriber.** Every subscriber of one pattern in a service shares one queue
  (`claw.live.live-service.user.deleted`), so a second handler would receive about half of the events and would be lost
  after a broker reconnect. `DeletionService.handleUserDeleted` deletes Live data first, then calls the optional
  `HighlightUserPurgePort` (the retention module provides it). With no port nothing changes. If the port throws, Live's
  deletion is already committed, the event fails and the broker retries (3 retries, then the dead-letter queue); both
  halves are safe to run again. The log carries the event id, never the account id.
- Events `highlight.job_finished` and `highlight.publication_finished` (ids, status and counts only; audit consumes
  them) and the notification kinds `HIGHLIGHTS_READY`, `HIGHLIGHTS_FAILED` and `YOUTUBE_REAUTH_REQUIRED` are in
  [event-flow-map](../../context/event-flow-map.md). Notifications carry a count and no text: no video title, channel
  name or link.

### Rules the contracts set for the next packages

- Money: every priced call first reserves spend against the job's approved maximum (`reserveSpend`, atomic per job:
  charged plus open reservations plus the next amount must fit) and then settles it (`settleSpend`). A cost the provider
  does not disclose counts at its reserved maximum, and the estimate uses the same rule. The two surfaces are
  `PaygSurface.HIGHLIGHT_STUDIO` (fixed price) and `PaygSurface.HIGHLIGHT_MODELS` (per token); neither is on the free
  allowance. An analysis charge key is `hl:<job>:analysis:<startSec>-<endSec>` and one analysis unit is one block.
- A judge stage does not fail a job because one pick is down: the unit failure ratio is 1 and the handler requires at
  least `minJudgeModels` picks with 90% of their own batches done. The jobs package owns the FINALIZE stage.
- Text a model wrote (research brief, observations, candidate evidence, votes) is read through the schemas in
  `contracts/schemas` with `safeParse`; a failure means "absent". Every free-text field is built with
  `highlightPlainText(max)`, which checks the length before the link and markup scan. The brief is capped at 64 KB of
  UTF-8. Never call `carriesLinkOrMarkup` or `withoutLinksOrMarkup` on text you did not bound first: `MARKUP_PATTERN`
  (`common/utilities/plain-text.constants.ts`) is quadratic on a run with no closing character (128,000 `[` took 4.4 s;
  through the new schemas the same input takes 0.1 ms).
- Child tools see no secrets: `spawnProcess` gives ffmpeg and yt-dlp only `childEnvironment()`.

Live history rows (`GET /live/history`) carry `summary` (boolean) and `mediaStartAt` (the run's start in epoch
milliseconds for a one-click summary, else null; the same origin the export uses), so the history dialog shows video
offsets such as 4:05 instead of clock times (2026-11-29, `history-view.utility.ts`).

### Decided but not built yet

These are the lead's decisions after the contracts review (plus one request from the frontend). They bind the next
packages and are **not** in the code or the schema yet:

- Spend reservations become a database row each (recovered or released after a crash), not memory of the lease holder.
  Today the contract says the lease holder keeps them, so a worker crash between reserve and settle would forget one.
  The billing package owns it; the schema change goes through the lead.
- `YOUTUBE_REAUTH_REQUIRED` links to `/highlights?panel=youtube` (the shared-types comment still says `/highlights`).
- `MARKUP_PATTERN` gets bounded repeats like `LINK_PATTERN` (`[^>]{0,2000}`, `[^\]]{0,500}`, `[^)]{0,2000}`); a longer tag
  stays as text. It is still unbounded today and affects every Live caller; the engine package owns the change.
- The admin YouTube app update accepts only the redirect `https://<CLAW_HOSTNAME>/highlights/youtube/callback` and
  requires a new client secret whenever the client id changes. Documented on the request type; the server code belongs
  to the jobs and YouTube packages.
- The auth fixed-price list (`FIXED_PRICE_SURFACES`) and chat's plan-gated list for `HIGHLIGHT_STUDIO` and
  `HIGHLIGHT_MODELS`, and removing the temporary exemption in `tools/__tests__/payg-surface-exhaustiveness.test.mjs`,
  come with the billing package; until then the test names the two surfaces as pending and fails as soon as one gets a
  producer.
- Before the worker container is deployed, the engine package must write its heartbeat file (see the runbook): without it
  the container is unhealthy by design.

### QA

Test corpus and runner for the owner's "more than 10 videos on different platforms" requirement:
[highlight-studio-test-corpus](../09-testing/highlight-studio-test-corpus.md) and `scripts/qa/live-highlight-studio.mjs`.
It stops with "Highlight Studio is not deployed here" (exit 2) until the routes exist. Evidence for the contracts:
`docs/qa-evidence/2026-11-29-highlight-contracts.md`.
