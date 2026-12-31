# Service Guide: claw-live-service

> Migrations named here with a 14-digit date are Prisma 7 history, in `apps/claw-live-service/deprecated-prisma7-migrations/`: reference
> only, never run, edit or add to it. The schema is `prisma/contract.prisma` ([ADR-360](../13-adr/adr-360-every-service-runs-on-prisma-8.md)).

## Highlight jobs and bought credit (2026-12-25)

With `boughtCreditContinues` in the quota a Highlight job starts, resumes and holds tokens past a short window;
each model call is paid from bought credit.
Calls the platform pays for (a Free job) are different: the live token meter keeps every window, also when the
user moves to a paid plan in the middle of the job.

## Ended or never granted trial

An account that chat refuses with `PLAN_TRIAL_EXPIRED` also starts no new Live session or Highlight work here. The check is the entitlements
read chat uses (without `enforceTrial=false`), so administrators and admin-given plans pass, bought credit changes
nothing, and the answer carries the same code. Running work finishes and saved results stay readable. A TikTok post scheduled earlier is still sent. An unreachable auth-service answers 503. The read itself is `findTrialRefusal` in `@claw/shared-entitlements`, shared with file-service.

## Overview

| Property   | Value                                                                                                                                                    |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Port       | 4022                                                                                                                                                     |
| Database   | PostgreSQL (`claw_live`), plus Redis for presence and SSE fan-out                                                                                        |
| Public API | `/api/v1/live` (sources, sessions, SSE stream, history, usage, admin)                                                                                    |
| Secrets    | `INTER_SERVICE_AUTH_TOKEN`, `JWT_SECRET`, `ENCRYPTION_KEY` (shared) and `HIGHLIGHT_WORKER_TOKEN`. The Highlight worker holds only the last one (ADR-237) |
| Runtime    | needs `ffmpeg` and `ffprobe` in the container image                                                                                                      |
| Role       | `LIVE_ROLE` picks what a process runs: `api` (default), `highlight-worker`, `all` (see "Highlight Studio contracts")                                     |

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

| Module           | Owns                                                                                                                                                                                      |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| sources          | URL resolve (platform registry, HLS, fixture), Twitch server-pull resolver, SSRF guard with pinned DNS (host or host-suffix pin), HLS fetcher, same-origin HLS proxy, fixture broadcaster |
| processing       | one run per processing key; DB lease with generation fence (`run-coordinator`, `fenced-run-writer`); reconciler (claims expired leases); worker; summary, translation and vision managers |
| realtime         | SSE stream, Redis event bus and replay buffer (`Last-Event-ID`)                                                                                                                           |
| sessions         | viewer sessions, presence, heartbeat, coverage, reaper, `sendBeacon` close, usage                                                                                                         |
| billing          | free seconds, 60 s blocks, fixed-price PAYG through auth-service, grace                                                                                                                   |
| history          | paginated history, feed within coverage, versions, export (PDF, Markdown, TXT)                                                                                                            |
| enhance          | user-picked model rewrite of one card, estimate first                                                                                                                                     |
| deletion         | history deletion, `user.deleted` consumer, orphan-run sweeper                                                                                                                             |
| admin, policy    | overview, stop a run, versioned policy (`LivePolicyVersion`), rollback                                                                                                                    |
| highlights       | Highlight Studio: 16 global sub-modules, `contracts/` and `shared/`. Built 2026-11-29/30 (routes, engine, all stages, billing, delivery, YouTube); seeded off, not live (ADR-237)         |
| platform-media   | Hands audio or video of a public platform link back as a file (ADR-320); see the last section                                                                                             |
| tunable-settings | The admin settings of `platform-media` (rule 76)                                                                                                                                          |

**A run never stays alive with nothing to do it** (2026-12-03). When no worker can be built for a claimed run, the
reconciler ends it `FAILED` with a safe reason (`STOPPED` if it was already stopping). Each pass also moves a live run
older than 60 s that no open session holds to `STOPPING`. Detail: the architecture doc, section 3.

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
| `/admin/tunable-settings` (`GET`, `PUT` and `DELETE` a key, history)    | admin settings of platform media                                           |

Full request and response shapes: [architecture section 9](../03-architecture/live-intelligence-architecture.md).

## Constraints that bite

- Writes are fenced: a worker commits only while its generation matches the run. A deleted or stale run writes nothing.
- ffmpeg reads local files only, and only real media containers (`FFMPEG_INPUT_GUARD`: `-protocol_whitelist file` plus
  a `-format_whitelist` without any playlist or script format; the vision step adds `image2` for its own JPEG); the
  worker fetches playlists and segments itself through the SSRF guard and the DNS-pinned connection. Real-ffmpeg check:
  `processing/workers/__tests__/live-ffmpeg-input.spec.ts` with `LIVE_FFMPEG_SPEC=1`.
- yt-dlp has one route out, the egress guard (see "Media and the egress guard" below): `--proxy` on every run, no direct
  fallback. `NO_PROXY` never reaches a child tool (not in the environment allow-list), and no tool runs if it ever
  does again.
- **Superseded 2026-11-26 (owner: "server only, retry", ADR-221 round 2): no link falls back to the viewer's tab audio or microphone any more.** An unreadable link is read once more after 2 s, then it is `LINK_ONLY` with reason `SERVER_PULL_UNAVAILABLE`. The capture text below describes the old path, kept only for sessions created before then.
- (Before 2026-11-26) YouTube was `BROWSER_CAPTURE` (tab audio on desktop, microphone on phones). `/watch`, `youtu.be` and `/channel/UC...`
  links play (channel links through the `live_stream` embed); `@handle` links are refused with
  `LIVE_YOUTUBE_HANDLE_UNSUPPORTED`.
- Every platform except Discord is `SERVER_PULL` while the stream is live and the policy's `serverPullPlatforms`
  lists it (default: all): the server reads the public playlist itself (`ServerPullResolverService`; Twitch natively when
  a client id is set (policy `twitchClientId`, else the `LIVE_TWITCH_CLIENT_ID` env value), everything else through the pinned `yt-dlp` binary), one `PUBLIC` run for every viewer.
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
- `/api/v1/internal/*` is never routed by nginx (404 at the edge). That includes the Highlight worker gateway,
  `/api/v1/internal/highlight-worker/*`, which opens for `HIGHLIGHT_WORKER_TOKEN` only (not the inter-service token).

## Infrastructure

- Compose: `live-service` in `docker/docker-compose.{dev,prod}.services.yml`, `pg-live` in
  `docker/docker-compose.{dev,prod}.databases.yml` (container `claw-pg-live`, host port 5460, volume `pg-live-data`).
  The prod block sets `SEED_ON_START=true` so the entrypoint seeds policy version 1.
- Images: both Dockerfiles install ffmpeg (Debian package) and build every `@claw/shared-*` package the service declares.
- Environment: `LIVE_SERVICE_PORT`, `LIVE_SERVICE_URL`, `LIVE_DATABASE_URL`, `PG_LIVE_*`, `LIVE_ALLOW_HTTP_SOURCES`,
  `LIVE_WORKER_MAX_CONCURRENCY`, `LIVE_TWITCH_CLIENT_ID` (kept for one release as the fallback of the policy's `twitchClientId`; both empty = Twitch goes through yt-dlp), `LIVE_ROLE` (set per container by compose, default `api`), the shared `ENCRYPTION_KEY` (optional here, 64 hex characters when set) and the shared `REDIS_URL`, `RABBITMQ_URL`, `AUTH_SERVICE_URL`, `CHAT_SERVICE_URL`,
  `CONNECTOR_SERVICE_URL`, `FILE_SERVICE_URL`, `FILE_GENERATION_SERVICE_URL`
  (see [environment-variables](../06-data/environment-variables.md)).
- Production runs this one image as four containers: `live-service` (`LIVE_ROLE=api`), `highlight-worker`
  (`LIVE_ROLE=highlight-worker`, 2 CPUs, 3 GiB, no swap, 256 processes, no port) and the worker's two small
  sidecars, `highlight-db-relay` (`dist/highlight-db-relay.main.js`) and `highlight-egress`
  (`dist/highlight-egress.main.js`), plus the upload scanner `highlight-clamav` (the pinned official ClamAV image, not this
  image, ADR-259). Development runs one container with `LIVE_ROLE=all`. The worker, its networks,
  volumes, heartbeat and the deploy order are in
  the [highlight worker runbook](../11-runbooks/runbook-highlight-worker.md).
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

## Waiting is free, and delivered usage is always collected (2026-12-10)

**Waiting is free (owner decision).** A viewer is billed only while a worker holds the run (live lease) and delivered a
result (a heard or silent chunk) in the last 20 s: `live_processing_runs.last_work_at` and `working_since`, written by
`FencedRunWriter.recordWork`, cleared on every claim. A queued run, a download or safety scan in progress, a failed
chunk and a restart waiting for a new worker bill nothing; no second before `working_since` is counted. Before this,
`last_commit_at` was used, which moves on every lease renewal, so an `ACTIVE` run doing nothing was billed. Watched
history (coverage) is unchanged. One-click summaries already bill processed video only.

**Owed charges.** `live_owed_charges` holds every charge that was delivered and not confirmed collected: Live blocks,
Highlight fixed units and Enhance answers. It is written in the same transaction as the record of what was delivered and
closed when auth confirms. `LiveOwedCollectorService` (roles `api`, `all`, every 60 s) retries open rows after 1, 2, 5,
15, 30 minutes, then hourly, until collected or forgiven. A row is also written when the meter fails three times in a row
(every pending second, never past the spending cap), when a session closes while the meter is down, and when it closes
while the plan is unknown (priced later: free seconds of that month first, paid only if the viewer had approved paying).

**Forgiven after 30 days (owner decision 2026-12-11).** A charge still uncollected 30 days after its row was written is
forgiven and never collected, also when the outage ends or the user tops up. The row is kept with outcome `FORGIVEN` and
`settled_at` as the audit record. The log line carries a count only (`forgave uncollected charges olderThanDays=30
count=N`): no user, session, key or amount. No attempt starts on a row 30 days old; it is marked forgiven an hour later,
so an attempt already running cannot take money for a forgiven row, and a row that ends mid-attempt has its new hold
released. Constants: `LIVE_OWED_FORGIVE_AFTER_DAYS`, `LIVE_OWED_FORGIVE_MARGIN_MS`.

It never charges twice: it finalizes the stored hold again (auth settles a hold once); if auth says it is not open, it
reads `internal/credit/job-debits` for that request id; a debit closes the row; only after two readings of "nothing
debited" 10 minutes apart does it take a new hold. An unreadable answer changes nothing.

**Enhance (2026-12-11).** chat-service takes and settles the hold; its answer states a cost only for a settled
pay-as-you-go call. An answer without one is stored with an owed row holding the provider, model and token counts. Before
it takes anything the collector reads the wallet record: a debit closes the row (a subscriber's normal call ends this
way, about 12 minutes later); after two readings of "nothing debited" it reserves under the same request id (auth hands
back chat's hold while it is open) and finalizes with the tokens. Cached input tokens are billed at the full input rate
there, because chat's answer does not split them out.

Outcomes: `COLLECTED`, `WAIVED` (user not metered, or account deleted), `NOTHING_DUE`, `FORGIVEN`. A user without enough
credit stays owed and is asked again every 6 hours. Open charges:
`SELECT charge_key, user_id, attempts, next_attempt_at FROM live_owed_charges WHERE settled_at IS NULL;`

**Highlight picked models (2026-12-11, ADR-280).** A usable reply whose hold chat left open is written as an owed row
(`chargeKey` = the chat request id) together with the call record, and ended when the charge is confirmed. If it is
never confirmed, the collector takes it once, starting 20 minutes later. A job that is refunded cancels its owed rows
first. Cached input is billed at the full rate there, and it does not count toward daily tokens.

Usage lost before these releases is not billed retroactively.

Migrations `20261210000000_live_work_marks` and `20261211020000_live_owed_forgiveness_and_tokens` are additive and run
before the new live-service. No auth-service or chat-service change.

## A failed run gives the free minutes back (2026-12-30)

When a run ends `FAILED`, `RunLifecycleManager` calls `LiveFailedRunRefundManager.refund(runId)` before viewers are told:

- **Who gets them back.** Every one-click summary session of the run (its report is the product). A watched session only
  when the run wrote no summary card (`SUMMARY`, `FINAL` or `REPORT` event): a viewer who got summaries keeps the charge.
- **How.** Each `FREE` ledger charge gets one `CORRECTION` row (negative seconds, `correctsId`, key `refund:<charge key>`,
  so it happens once) and the month's `freeSecondsUsed` goes down. Accrued, unsettled seconds are dropped, and a summary
  session accrues nothing more on a failed run.
- **Not reversed.** `PAID` charges (wallet money already taken) and `billedSeconds` in history.
- A refund that itself errors is logged (`free seconds were not given back`) and is not retried.
- **On screen.** Visual ("On screen") cards are translated before they are published, like every other card. The browser
  re-judges a waiting card when its 45 s are up, so "Translating..." cannot outlive the stream.

## Enhance billing (2026-11-29)

Enhance is a per-token model call on the user's own wallet: chat `internal/chat/generate` under
`PaygSurface.LIVE_ENHANCE`. chat first applies the ordinary send gate (plan model access, model
offered, token quota), so a model outside the plan is refused with `MODEL_NOT_ALLOWED_FOR_PLAN`
before any money is held. Before this it billed as `LIVE_INTELLIGENCE`, a fixed-price surface,
and every request was refused (`PAYG_PRICING_UNAVAILABLE`), administrators included.
LIVE_ENHANCE is not on the free credit allowance. A charge chat could not confirm is collected later
("Waiting is free, and delivered usage is always collected").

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

Highlight Studio turns a long recorded video into highlight clips
([ADR-237](../13-adr/adr-237-highlight-studio.md), screens: [highlight-studio](../05-frontend/highlight-studio.md),
public page: [flagship-features](../02-business-product/flagship-features.md) section 18). The routes, the engine and
every stage are built. **The feature is seeded off.** It first ran end to end on real videos on the local stack on
2026-11-30 ("First real jobs" below); before that it was tested on fakes, with real ffmpeg and yt-dlp in the dev
container, and the engine on a temporary Postgres database.

The code is in `src/modules/highlights/`: 16 `@Global()` sub-modules (engine, realtime, jobs, policy, admin, retention,
billing, models, media, analysis, research, selection, copy, render, delivery, youtube) that talk through `contracts/`
and the ports each one provides; `shared/` holds the error filter and its HTTP codes, the upload view and the caller's
plan lookup.

### `LIVE_ROLE`: one image, three roles

| What runs                                                                                          | `api` (default) | `highlight-worker` | `all` (dev) |
| -------------------------------------------------------------------------------------------------- | --------------- | ------------------ | ----------- |
| HTTP routes, SSE, admin                                                                            | yes             | no server          | yes         |
| Live run reconciler, session reaper, orphan-run sweeper                                            | yes             | no                 | yes         |
| `user.deleted` consumer (Live's deletion, then the Highlight purge)                                | yes             | no                 | yes         |
| Highlight engine: job claim, lease heartbeat, stage handlers, ffmpeg and yt-dlp, work-file sweeper | no              | yes                | yes         |
| Highlight publishing: YouTube OAuth, uploader, retention sweepers (they need `ENCRYPTION_KEY`)     | yes             | no                 | yes         |

- A container with no `LIVE_ROLE` is `api`, never the engine. Before this change the variable was parsed and nothing
  read it, and the default was `all`, so a stray container would have run the engine next to live captions.
- Each loop skips its own start (no timer, no subscription) and logs one line, for example "The Live run reconciler is
  off: this LIVE_ROLE does not run Live background work". The predicates are in
  `common/utilities/live-role.utility.ts`, the table in `common/enums/live-role.enum.ts`. `api` and `all` share one
  module graph; the worker has its own (ADR-237).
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
  sealing YouTube tokens, the Google OAuth secret and the paid fetch service's API key (ADR-302), bound to what they
  belong to (`encryptWithAad`, each secret bound to its row; one sealer, `HighlightSecretSealerService` in
  `highlights/shared/services/`). It is optional at boot (without it uploads stay off);
  when set it must be 64 hex characters and not all zeros, and a blank value counts as unset.
  **A set `ENCRYPTION_KEY` is refused for `highlight-worker`**: the boot error names the variable and never prints the
  value. The production manifest requires a valid key for `live-service`.
- The production worker gets no `env_file` and none of the shared secrets (see "Worker isolation" below).

### Worker isolation (ADR-237, 2026-11-30)

- **Roles.** `api` and `all` use `AppModule`; `highlight-worker` uses `app/highlight-worker.module.ts` (application
  context, nothing listens). Its ports for charge, models, research, speech and job events are adapters in
  `highlights/worker/` over the gateway in `highlights/gateway/`. `all` calls directly.
- **Worker environment:** `LIVE_ROLE`, `LIVE_DATABASE_URL` (`claw_highlight_worker`, no password),
  `LIVE_SERVICE_URL`, `HIGHLIGHT_EGRESS_URL`, `HIGHLIGHT_WORKER_TOKEN`, `NODE_EXTRA_CA_CERTS`,
  `LIVE_ALLOW_HTTP_SOURCES`, `NODE_ENV`. It refuses to boot with any name in `HIGHLIGHT_WORKER_FORBIDDEN_ENV`, or
  without a valid `HIGHLIGHT_EGRESS_URL`.
- **Network boundary (production).** The worker is on `claw-highlight-link`, `claw-highlight-egress` and
  `claw-highlight-scan` only, all three internal and without a host address; the last one holds the worker and the upload
  scanner `highlight-clamav` (`3310`, clamd's TCP protocol only, `upload-check/clients/highlight-clamd.client.ts`) and
  nothing else, and the scanner's own route to the internet (for `freshclam`) is on a fourth network the worker is not
  on. It reaches `live-service:4022`, `highlight-db-relay:5432` (bytes to
  `pg-live:5432`, `highlights/worker/adapters/highlight-db-relay.adapter.ts`) and `highlight-egress:3128`
  (`sources/utilities/egress-gate.utility.ts`, the same `EgressProxy` class listening). The worker module provides
  `EGRESS_UPSTREAM`; `EgressProxyService` chains every per-run proxy to it (names are not resolved locally, IP
  literals are still judged, the byte cap stays in the worker, an upstream 403 counts as an inside refusal) and
  `ShareLinkService` sends its one request through a `CONNECT` tunnel with TLS verified against the URL's host.
  No other role provides the token, and `HIGHLIGHT_EGRESS_URL` is not part of their configuration. Proof:
  `tools/__tests__/highlight-worker-network.test.mjs` and `scripts/qa/highlight-worker-network-proof.mjs`.
- **Gateway.** `ping`, `charges/{open,commit,abort}`, `models/{platform,picked}`, `research/search`,
  `speech/transcribe`, `events/{publish,discard}`, `source/fetch-ready` and `source/link` (the paid fetch of a refused
  YouTube link, ADR-302: the API role holds the key, the worker only receives a link). A paid call needs a `RUNNING` job under the named lease, not
  stopping, feature on, no kill switch. Bodies are strict; user, surface, price, model, prompt and policy come from
  the API. Per-job ceilings bound platform calls, searches (58 by default) and speech attempts.
- **Database role.** `HighlightWorkerRoleService` writes it at every `api` boot from
  `gateway/constants/highlight-worker-grants.constants.ts`. **A worker query on a new table or column fails with
  `permission denied` until it is added there**; run `highlight-worker-db-role.pg.spec.ts` on a throwaway Postgres
  (`HIGHLIGHT_PG_SPEC_OWNER_URL`).
- **A new worker provider** goes into `highlights/worker/highlight-worker-pipeline.module.ts` too;
  `app/__tests__/highlight-worker-graph.spec.ts` fails while a stage is missing or a keyed class is constructed.
- What is still open: the [highlight worker runbook](../11-runbooks/runbook-highlight-worker.md).

### Shutdown

`main.ts` starts Nest with `forceCloseConnections: true` and `enableShutdownHooks(['SIGTERM', 'SIGINT'])`. Open SSE
streams (Live captions, Highlight job progress) used to keep the HTTP close waiting, so the shutdown hooks never ran and
Docker killed the container after 10 s (exit 137); now they close and clients reconnect with `Last-Event-ID`. Anything
that holds a lease or a child process releases it in `onModuleDestroy` or `beforeApplicationShutdown`, never in
`onApplicationShutdown`, which Nest runs only after the server has closed. CORS also allows the `Idempotency-Key` and
`Last-Event-ID` headers.

### Tables and migrations

The `highlight_*` tables in `claw_live` come from four additive migrations (no existing row is rewritten, no
`live_*` table is touched). The first two:

| Migration                                 | Adds                                                                                                                                                                                                                                                                                                                                                                               |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `20261129200000_highlight_studio`         | 23 tables, 19 enums, 3 range checks (model position 0 to 4, vote score 0 to 100, progress 0 to 100)                                                                                                                                                                                                                                                                                |
| `20261129210000_highlight_contract_fixes` | the `phase` column on work units (default 0, check 0 or more) and a new index on `(job_id, stage, phase, status)` that replaces the old one; tables `highlight_youtube_user_quota_days` and `highlight_model_calls`; two publication indexes (`rendition_id`, `(account_id, status)`); a `YYYY-MM-DD` check on both quota-day tables; a not-below-zero check on the charged amount |

The other two: `20261129220000_highlight_spend_reservations` (open spend reservations, one row each) and
`20261130000000_highlight_tombstone_failure_code` (a nullable `failure_code` on tombstones, for the monthly limit).
The last two have not been applied to any shared database.

| Group               | Tables                                                                                                                                   |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Jobs and stages     | `highlight_jobs`, `_job_models`, `_stage_runs`, `_work_units`                                                                            |
| Media and analysis  | `highlight_assets`, `_transcript_segments`, `_signal_buckets`, `_observations`, `_research_notes`                                        |
| Picking and clips   | `highlight_candidates`, `_votes`, `_clips`, `_renditions`                                                                                |
| YouTube             | `highlight_youtube_app_config`, `_youtube_accounts`, `_oauth_states`, `_publications`, `_youtube_quota_days`, `_youtube_user_quota_days` |
| Money and rights    | `highlight_rights_attestations`, `_usage_charges`, `_provider_costs`, `_model_calls`                                                     |
| Paid YouTube fetch  | `highlight_source_fetch_config` (singleton), `_source_fetch_days` (ADR-302, migration `20261213120000_highlight_source_fetch`)           |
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
- The first two were applied on the dev database through the live container (a second deploy said "No pending
  migrations", `prisma migrate diff` "No difference detected"). In production the API container migrates on start (the worker never does). Rollback is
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
| free                      | 10             | 30 min        | 3     | 720p   | 1               | 0 / 0 (the platform pays)         |
| starter                   | 20             | 60 min        | 5     | 720p   | 1               | 12,000 / 30,000                   |
| trial                     | 10             | 30 min        | 5     | 720p   | 1               | 12,000 / 30,000                   |
| plus                      | 40             | 75 min        | 10    | 720p   | 1               | 12,000 / 30,000                   |
| pro                       | 80             | 120 min       | 20    | 1080p  | 1               | 12,000 / 30,000                   |
| team                      | 150            | 240 min       | 30    | 1080p  | 2               | 12,000 / 30,000                   |
| scale                     | 300            | 240 min       | 30    | 1080p  | 2               | 12,000 / 30,000                   |
| unlimited, admin          | no limit       | 240 min       | 30    | 1080p  | 2               | 12,000 / 30,000                   |
| any other (`defaultPlan`) | refused        | -             | -     | -      | -               | a plan with no row is refused     |

A zero price is valid only on the free plan. The staff slug `admin` has its own row, as in the Live policy.

**Plan numbers of 2026-12-02 (owner decision, ADR-256).** Jobs a month and the longest video above are the ones the
seeder writes on a new install. An existing install gets them from migration
`20261202110000_highlight_plan_limits`, which publishes a NEW active policy version (a copy of the active one, the same
lock and version rule as an admin save, `created_by` NULL, note "plan limits 2026-12-02 ...") that changes only
`plans[free|starter|plus|trial].maxSourceSeconds` and `plans[free|starter|plus|pro|team|scale|trial].jobsPerMonth`.
It only RAISES a number (an administrator's higher value stays, a `null` jobsPerMonth stays unlimited), adds no
plan row, never names `admin`, `unlimited` or any other key, and publishes nothing when no field would change (run it
twice, or on an install the seeder already served: one version). Older versions stay for a rollback. Every number
stays admin-editable policy data; no ceiling moved (`HIGHLIGHT_JOBS_PER_MONTH_CEILING` 100,000,
`HIGHLIGHT_SOURCE_SECONDS_CEILING` 21,600).

### Public plan limits: `GET /highlights/plans` (ADR-256)

`@Public()`, throttled 120 a minute per address, cached in memory 30 s per replica, derived from the ACTIVE policy
(`policy/services/highlight-plan-limits.service.ts`, `policy/utilities/highlight-plan-limits.utility.ts`; shared types
`HighlightPlanLimitsView` and `HighlightPlanLimitsResponse`). Answer: `{ policyVersion, plans: [{ slug, enabled,
jobsPerMonth | null, jobsPerDay, maxSourceSeconds, maxClips, maxOutputHeight, concurrentJobs }] }`, in the order free,
starter, plus, pro, team, scale, then any other enabled plan by name. A disabled plan, `admin` and `unlimited` are
omitted; each field is copied by name, so a price, a stored-bytes cap, a model chain or any later policy key never
reaches a visitor. It is NOT behind the feature switch (a visitor reads the limits while creating is off), but when the
policy cannot be read (no row, an invalid version, a database error) it answers 503 `HIGHLIGHT_POLICY_UNAVAILABLE`
with no numbers; a failure is never cached and no old answer is served in its place. nginx gives it an exact-match
location with `Cache-Control: public, max-age=30` on successful answers only (`infra/nginx/locations.conf` and the
distributed template); the media-token and callback rules are untouched. A published policy change shows on this route
within 30 s.

Other values: clips 15 to 180 s (default 20 to 60 s); approved maximum per job $50 by default and $100 at most; platform
daily budget $20; 3 to 5 picked models, none of which has to see images (`minVisionModels` 0, see "Picks that see
images") and at least 2 judges; 2 active jobs and 1 worker slot;
`ffmpegThreads` 2 (the worker has 2 CPUs; a policy seeded earlier keeps its 4, change it with a policy PUT); source
height up to 1080 and 8 GiB; disk budget 100 GiB with 20 GiB always free; the source copy of a paused job kept 24 h,
results 4 hours after the job ends ("Results last" below), job rows 90 days; a job may run 24 h; YouTube 100
inserts a day for the project and 10 a day per user;
platform model chains: vision Gemini `gemini-3.1-flash-lite`, text Ollama `gemma4:31b` then that Gemini model.

### Who may use it (gate rules)

Since 2026-11-30 (ADR-242, section "Feature access" below):

- New work (probe, estimate, model eligibility, create, resume, rights, YouTube connect, publish, retry and visibility,
  and the check before an upload sends bytes) needs the one feature-access rule: `featureEnabled` and no `killSwitch`
  for everyone, and for a non-administrator **both** `HIGHLIGHTS_USE` **and** the plan state `ENABLED`.
  `ADMIN_HIGHLIGHTS_MANAGE` is ADMIN-only.
- `featureEnabled: false` or `killSwitch` also stops running jobs. Queued and running jobs of a user who lost access
  finish; they cannot be resumed.
- A user's own job reads, stream, clip edits, downloads (media tokens), deletes, cancels, upload cancels and channel
  disconnects need no permission and no plan; they are owner-scoped (a foreign id is a 404).
- `plans[slug].enabled` is **retired** in favour of the plan state. It stays in the policy so an older image reads every
  version, and it can only refuse creating a job (never an administrator's). A plan slug with no row is still refused.
- `GET /highlights/config` always works and answers `accessAllowed` and `reason`. `GET /highlights/plans` is public and
  also works with the feature off (see "Public plan limits").

**Plan limits** (`POST /highlights/jobs`, under a per-user lock): jobs running at once, jobs per UTC day, jobs per
calendar month and stored clip bytes. The daily limit counts every job, deleted ones too. The monthly limit counts
finished, cancelled and deleted jobs, but **not a job that failed because of our error**: a failed job counts only when
its code is clearly the user's (the chosen video is live, upcoming, still processing, DRM-protected, has no video, is
too long or too large, or a paused job was never resumed); every other code, also an unclassified one, counts as ours.
A deleted job keeps that fact in `highlight_tombstones.failure_code`. The list is
`contracts/constants/highlight-monthly-quota.constants.ts`.

### Health, account deletion and events

- `GET /health` gains `highlights`: `"ready"` (the engine runs), `"degraded"` (it should run but is off, for example a
  stage has no handler) or `"off"` (this process does not run it). It is absent while no engine is installed, which is
  today, and it never lowers the overall status: Live captions and the Docker health check keep working. A duplicate
  stage handler fails boot; a missing one only disables the engine.
- `GET /health` also reports the two containers only this service can see, for health-service's dashboard rows:
  `services.videoDownloader` (`GET <YTDLP_RUNNER_URL>/health`, 2 s; `disabled` when unset) and `services.highlightWorker`
  (`highlight_scanner_health.checked_at` younger than 5 minutes; `up` when this process runs the engine; left out when
  the database is down). Neither changes this service's own status (`modules/health/services/process-health.service.ts`).
- `GET /health` also carries the upload scanner, from the row `highlight_scanner_health` that the worker rewrites every
  minute (migration `20261203140000_highlight_scanner_health`; worker grant `SELECT, INSERT, UPDATE`, one row by CHECK):
  `services.highlightClamav` and `services.highlightClamavSignatures` (`up`, `down`, `disabled`; absent = not measured)
  and `scannerSignatureAgeSeconds`. It never lowers the overall status, and this process never connects to the scanner
  ([ADR-259](../13-adr/adr-259-highlight-upload-is-checked-in-the-isolated-worker-with-clamav.md) amendment).
- **One `user.deleted` subscriber.** Every subscriber of one pattern in a service shares one queue
  (`claw.live.live-service.user.deleted`), so a second handler would receive about half of the events and would be lost
  after a broker reconnect. `DeletionService.handleUserDeleted` deletes Live data first, then calls the optional
  `HighlightUserPurgePort` (the retention module provides it). With no port nothing changes. If the port throws, Live's
  deletion is already committed, the event fails and the broker retries (3 retries, then the dead-letter queue); both
  halves are safe to run again. The log carries the event id, never the account id.
- **What the deletion leaves, and why (2026-12-12).** The same event arrives again at +1 h and +24 h (`round` 1, 2);
  everything below is idempotent and cheap when nothing is left.
  - Live sessions, coverage and enhancements are deleted; a run is tombstoned when no one else's coverage points at it.
  - The user's own streams (`access_scope` `PRIVATE:<id>` and `SUMMARY:<id>`: they hold the pasted link, which may carry a
    token, and the title) are deleted with their runs, in batches of 100 (50 batches at most), only when no viewer is
    attached and no worker uses a run; a stream still in use is taken by the next round.
  - **Metering is anonymised, never kept under the user id.** `live_usage_months` and `live_billing_states` are deleted.
    `live_usage_charges` and `live_owed_charges` keep amounts, kinds and dates; `user_id` becomes `deleted:<random uuid>`
    (one per deletion, nothing maps it back) and `session_id` becomes null. An owed charge still open is first closed as
    `WAIVED` (no wallet is left to collect from; owner decision 2026-12-11 forgives debt anyway), so none vanishes
    unrecorded. `live_policy_versions.created_by` of a deleted administrator becomes null.
  - Highlight: every job, upload and YouTube grant (refresh token revoked at Google best effort, then the rows deleted)
    as before. Then, in one transaction: `highlight_job_refunds` and `highlight_token_holds` are deleted (claims on a
    wallet and a token window that died with the account); `highlight_usage_charges`, `highlight_tombstones` and
    `highlight_provider_costs.absorbed_user_id` keep their amounts and dates under the placeholder; `highlight_rights_attestations`
    keeps version, stage and time and loses user, address hash, locale and source hash; `created_by` / `updated_by` of
    policy and YouTube app config become null. A video already published on YouTube stays on YouTube.
  - Redis: the pick lease, the Highlight probe counter and the media-link counters of the last 3 UTC days, and the hourly
    session counters of the last 2 hours are deleted by exact key (no scan). The per-run accrual key (1 h), capture queue
    (2 min) and replay buffers of tombstoned runs expire or are deleted as before.
- Events `highlight.job_finished` and `highlight.publication_finished` (ids, status and counts only; audit consumes
  them) and the notification kinds `HIGHLIGHTS_READY`, `HIGHLIGHTS_FAILED` and `YOUTUBE_REAUTH_REQUIRED` are in
  [event-flow-map](../../context/event-flow-map.md). Notifications carry a count and no text: no video title, channel
  name or link.
- Event `highlight.job_failed` (ADR-305, `HighlightJobFailedPayload`): the same delivery pass
  (`HighlightFinishedDeliveryService`, API role, from the finished-event marker) publishes it once for a job that ended
  FAILED with a SYSTEM-side code (`highlightFailureSideOf`); never for a USER-side code, a cancel or a completed job. It
  carries the job id, owner id, code, side, first failed stage, plan slug, `failedAt` and up to 24 reasons
  (stage, code, side, provider, model, count); no prompt, URL, title, text, e-mail, key or provider text. A publish
  error is logged without its content and never changes the job: the pass retries the delivery (every step is
  idempotent). audit-service opens one system feedback ticket, key `highlights-generation:<jobId>`. It is published here
  and not from the engine because the worker role holds no RabbitMQ client (ADR-237).

### The plan's monthly usage limit (REQ-QUOTA-001, 2026-12-24)

Auth's entitlements carry `quota.providerCostReached`; absent means not reached, and an administrator never has it.

- **Why:** before, estimate, create, continue and resume accepted a job at the limit and it paused at its first hold.
- **Now:** they refuse first, with 409 `HIGHLIGHT_PLAN_USAGE_LIMIT_REACHED`, before any row, hold or charge. It is named
  before a used-up token window and applies to unlimited-token plans too. Resume refuses whatever paused the job.
- **A running job:** the next pick's hold is refused, so it pauses once (`TOKENS`, the plan-allowance reason; there is no
  new pause reason and no migration). Chat's 429 `PROVIDER_COST_BUDGET_EXCEEDED` on a pick pauses it the same way
  (before: retried as an outage). Finished work and charges stay; after the month turns it resumes.
- **Screens** show chat's usage-limit sentence (`chat.limits.planUsageBody`), also on the paused panel, never a token one
  and never a cost or the ceiling.

### Rules the contracts set for the next packages

- Money: every priced call first reserves spend against the job's approved maximum (`reserveSpend`, atomic per job:
  charged plus open reservations plus the next amount must fit) and then settles it (`settleSpend`). A cost the provider
  does not disclose counts at its reserved maximum, and the estimate uses the same rule. The two surfaces are
  `PaygSurface.HIGHLIGHT_STUDIO` (fixed price) and `PaygSurface.HIGHLIGHT_MODELS` (per token); neither is on the free
  allowance. An analysis charge key is `hl:<job>:analysis:<startSec>-<endSec>` and one analysis unit is one block.
- A judge stage does not fail a job because one pick is down: the unit failure ratio is 1 and the handler requires at
  least `minJudgeModels` picks, each with 90% of its own batches done or at most one of them lost (a pick that
  judged nothing never counts). The jobs package owns the FINALIZE stage.
- Text a model wrote (research brief, observations, candidate evidence, votes) is read through the schemas in
  `contracts/schemas` with `safeParse`; a failure means "absent". Every free-text field is built with
  `highlightPlainText(max)`, which checks the length before the link and markup scan. The brief is capped at 64 KB of
  UTF-8. Bound text before `carriesLinkOrMarkup` or `withoutLinksOrMarkup` reads it. `MARKUP_PATTERN`
  (`common/utilities/plain-text.constants.ts`) now bounds its repeats, so a longer tag or link stays as text (before,
  128,000 `[` with no closing character took 4.4 s).
- Child tools see no secrets: `spawnProcess` gives ffmpeg and yt-dlp only `childEnvironment()`.

Live history rows (`GET /live/history`) carry `summary` (boolean) and `mediaStartAt` (the run's start in epoch
milliseconds for a one-click summary, else null; the same origin the export uses), so the history dialog shows video
offsets such as 4:05 instead of clock times (2026-11-29, `history-view.utility.ts`).

**The owner's job search** (`GET /highlights/jobs?search=`, `highlight-job-search.utility.ts`, 2026-12-11) is an OR of:
the title; the platform name, for links only (an upload stores the placeholder platform `DISCORD`); the status, in
English or any of the app's other 12 languages (`HIGHLIGHT_JOB_STATUS_SEARCH_WORDS`; a drift spec reads the frontend
dictionaries); and a word for "uploaded file" (`sourceKind = UPLOAD`). A part of a word matches.

### Engine and stream

- A job has one lease holder: 60 s lease, 10 s heartbeat, 5 s reconcile. A claim and every release bump the job's
  generation, the fencing token every worker write names, so a stale handler can write nothing.
- The kill switch, the feature switch and an unreadable policy **hold** running jobs (they are kept, not failed);
  cancels and deletions still run. An unresumed pause fails when the source expires.
- A unit that throws a Highlight error is retried (10 and 60 s; three attempts); a lost lease aborts. Five claims with
  no committed write fail the job as `HIGHLIGHT_POISON`. A unit that used a fallback leaves its stage DEGRADED; a stage
  shows an error code only when it FAILED.
- **A model check we cannot make is a 503.** When connector-service (or the plan or price read)
  does not answer, the judge list, the estimate and the create call answer
  `HIGHLIGHT_MODEL_CHECK_UNAVAILABLE` (503), so monitoring counts it as our fault. The web app asks
  the judge list in parts of 200, asks a failed part once more, and shows the parts that answered; a
  model without an answer is not offered.
- **An unreachable dependency is waited for (ADR-250).** `HIGHLIGHT_MODEL_UNAVAILABLE`,
  `HIGHLIGHT_BILLING_UNAVAILABLE`, `HIGHLIGHT_TRANSCRIPTION_FAILED`, a network failure and an unreachable worker
  gateway get 8 tries (10, 60, then five times 300 s: about 26 minutes), then the unit fails and the job ends as
  before with every reservation closed. The waiting job holds no slot. Waiting charges nothing.
- The worker writes `highlights/work/.heartbeat` every 10 s for its healthcheck. Shutdown aborts the runs, waits at most
  20 s and releases the leases.
- `GET /highlights/jobs/:id/stream`: the caller's own job, ten streams a user a replica; a `job.snapshot` frame replaces
  the client's state, later frames replay from `Last-Event-ID`.
- Cancel and delete stop the job's pending uploads. An ended job stops counting its disk reservation by its status (its
  files still count).

**Error codes to HTTP** (`highlights/shared/constants/highlight-http.constants.ts`): 404 not found, 403 gate and plan,
409 conflicts (also a duplicate, taken or reconnect-needed channel and an unknown upload outcome), 429 limits (also the
YouTube daily and quota limits), 503 policy, capacity, disk and `HIGHLIGHT_BILLING_UNAVAILABLE`, 402 credit, 400 invalid
input, else 422.

### Billing and models (work package 4, 2026-11-29, tests only, not run live)

| What               | How                                                                                                                                                                                         |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `HIGHLIGHT_STUDIO` | Fixed price (`fixedCostMicroUsd`): 12,000 micro-USD a source minute, 30,000 a rendition (policy). In auth `FIXED_PRICE_SURFACES`. Ledger labels `CLAW_HIGHLIGHTS`/`highlight-studio`        |
| Analyzed share     | An analysis block's whole price is held; only the viewed share is settled, rounded down (union of the viewed sheets over the block's real length). Failed and unscanned parts are free      |
| Meter outage       | `HIGHLIGHT_BILLING_UNAVAILABLE` (503, retried), never a pause and never free work. A chat quota refusal (`QUOTA_*`) pauses the job with `TOKENS` (ADR-257), the wallet with `CREDITS`       |
| `HIGHLIGHT_MODELS` | A paid job's picks, token PAYG through chat `internal/chat/generate` (plan-gated there, `requestId` required, `images[]` allowed). A Free job's picks never go there (next section)         |
| No double charge   | auth reuses only an OPEN hold. `highlight_usage_charges` (unique key) is read before a hold and written before finalize; a picked reply is stored in `highlight_model_calls`                |
| Spend cap          | `charged + open rows + next <= approved`, under a lock on the job row. Table `highlight_spend_reservations`, migration `20261129220000_highlight_spend_reservations`                        |
| Crash recovery     | A new claim closes older-generation rows before reserving; a 60 s sweep (roles `api`, `all`: where the money is) closes rows of jobs with no lease. FIXED counts 0, MODEL its record or max |
| Hold lifetime      | Older than 12 minutes after the work: released and retaken before finalize                                                                                                                  |
| Estimate           | Plan fees plus judge and copy calls at their reserved maximum, plus the platform lines (next heading); the assumed call plan is `contracts/constants/highlight-model-call.constants.ts`     |
| Platform calls     | Policy chains, multi-image, one `HighlightProviderCost` row per dialled call, daily budget stop                                                                                             |

#### The platform lines of the estimate (2026-12-13, ADR-237 amendment)

The approved high bound also covers the calls the platform makes for the quality wave. `highlightPlatformLines` (billing utilities) adds
four lines to low and high, with every count from `contracts/utilities/highlight-platform-calls.utility.ts` (the functions the runtime
uses) and every size from `highlight-model-call.constants.ts` (a drift spec, `highlight-platform-call-drift.spec.ts`, ties each size
to the runtime constant): (1) clip research, `highlightClipResearchCount(clips)` TEXT calls, every selected clip; (2) caption
correction, per clip `ceil(lines / 60)` calls (a line is 2 s of the clip; low = the shortest clip the user allows, one try; high = the
longest, 2 tries); (3) clip re-hear, `ceil(clip s / 8)` speech calls a clip (low shortest, high longest, plus the repair rule); (4)
the doubled OBSERVE sweep, `ceil(s/8) - ceil(s/16)` sheets more, 8 sheets a request, so `highlightExtraSweepRequests` extra vision
calls. High adds the picks' repair rule (+1 call per 4) to research, re-hear and sweep. A line is priced at the FIRST model of its
platform chain (`text`, `vision`, `speechClip` before `speech`) when that has an honest published price (priced, not a stand-in),
else at the lead pick's rate. Free plans are quoted nothing. A job with no seeing pick has the same lines (the sweep is the
platform's own). Searches have no known price: counted against `maxSearchesPerJob`, not priced. Sizes are typical-heavy, not the
models' ceilings (correction output 2,400 tokens against the runtime's 8,192). **These lines are in the quote, the approved
cap and, since ADR-303, the wallet charge** (heading below). 30 clips, 98.6 min, Pro-like fees, 2 seeing picks and 1 text pick: low 4,751,104 to 13,523,041 and
high 13,090,944 to 35,934,744 micro-USD with every line at the lead pick's rate; 5,704,821 and 15,740,562 with the platform's own
cheap chain models.

#### The platform steps are charged at actual use (2026-12-13, ADR-303, owner decision)

Four of the platform's calls are charged to the user's wallet at the cost the provider reported, through the SAME fixed-charge path
the plan fees use (`HighlightPlatformChargeService`, port `HIGHLIGHT_PLATFORM_CHARGE_PORT`; API role only, never in the worker graph):
clip re-hear speech (gateway `transcribeClip`, category `CLIP_REHEAR`), caption correction (`hlk:`, `CAPTION_CORRECTION`), the per-clip
research text call (`hlp:<job>:research:<n>`, `CLIP_RESEARCH`) and the doubled OBSERVE sweep (`SWEEP`, only the share the second pass
added: `highlightSweepShare`, 370 of 740 sheets for 98.6 min). Everything else stays the platform's cost as before: SCAN, the first
OBSERVE pass, JUDGE and RESEARCH fallbacks, whole-video speech and caption translation.

- **One chokepoint, one key.** Key `hlx:<code>:<request id>` (`rs`, `cc`, `sp`, `sw`; at most 128 characters), kind `MODEL`, workflow
  `highlight_platform`, surface HIGHLIGHT_STUDIO. The reservation is made under the job-row lock against `approvedMaxMicroUsd` BEFORE
  the call is sent; the ledger row (`highlight_usage_charges`) is written before auth's finalize, as for every fixed charge. A repeat of a charged request id runs
  the work again and charges 0. A replay after a lost finalize completes the same hold.
- **What is charged.** The winning call's reported cost, capped at one call's quoted maximum (the SAME `highlightPlatformQuote` the
  estimate multiplies), times the step's share, rounded down. A reply that is unusable, a call that failed or threw, an unknown or zero cost: nothing
  is charged, the hold is released and the key stays free for a later usable answer. A step's charges together never pass its estimate
  line (an allowance of the quote's high call count, summed under the same lock), so the wallet can never be charged more than the
  quote showed; a 30-clip, 98.6-minute test proves it.
- **Refusal.** The three optional steps pause when the approved maximum or the wallet cannot hold the call: research is degraded, a correction
  keeps the lines as heard, a re-hear falls back to the stored transcript. Nothing is sent. The sweep is mandatory analysis: a refusal or a spent allowance
  runs it anyway and the platform pays that share. A meter that cannot read the lead price is transient (`HIGHLIGHT_BILLING_UNAVAILABLE`, nothing sent).
- **Free plan** (`isHighlightPlatformPaidPlan`) and a job with no picks: uncharged and quoted nothing; unmetered admin: free.
- **Zero-clip refund (ADR-280).** The charges are fixed reservations keyed by their charge key, so the refund snapshot and
  `walletChargeMicroUsd` include them: a job that ends with no clip is refunded these too. A charge made after the job failed is
  not in the snapshot (as before).
- **Rate.** The estimate and the charge read the first model of the platform chain through `highlightPlatformRatesOf`; with no
  honest published price they fall back to the lead pick's rate, so the quote never under-states. A call whose own cost is unknown is
  not charged.
- A worker could not ask for a caption correction before (no gateway operation, `HIGHLIGHT_INVALID_STATE`); `CAPTION_CORRECTION` now exists.

#### Unusable replies and unpaid calls ([ADR-250](../13-adr/adr-250-unusable-model-replies-are-the-platforms-cost.md), 2026-12-01)

A billed pick is charged only for a usable reply. live sends chat `settlement: "CALLER"`, stores a usable reply with
`highlight_model_calls.pending_settlement`, then calls `internal/chat/generate/settle` with `CHARGE`; an unusable
reply (unreadable, wrong shape, empty, blocked, cut off) is `RELEASE`d, counts 0 against the job and is booked as a
platform cost in `highlight_provider_costs` (`absorbed_user_id`, `unusable_reply`). Recovery counts 0 for an open
pick reservation with no record. This replaces the "MODEL its record or max" rule in the table above.

Limits (code constants): a pick stops being called for a job at 4 more unusable replies than usable ones or at 8;
one user's unpaid calls stop at 1 USD a UTC day; one chat request id gets 3 unpaid dials; the policy's two daily
platform caps apply.

**Deploy chat-service before or with live-service** (an older chat answers 400 to `settlement`, so nothing is judged
and nothing is charged). Migration `20261201200000_highlight_unusable_reply_money` is additive.

| Log line                                                  | Meaning and action                                                                                |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `a pick keeps answering unusably and is not called again` | The model fails this job's calls. Look at its replies' `finishReason` in chat's logs              |
| `the user reached the daily limit of unpaid calls`        | 1 USD of unusable or lost calls today. Check the user's picks and `absorbed_user_id` rows         |
| `settle not confirmed` / `settle got no answer`           | chat or auth is unreachable. The unit retries; auth gives an unsettled hold back in 15 min        |
| `chat held nothing to charge`                             | Charged already (a lost answer), or the hold expired during an outage: the user paid at most once |
| `chat charged before live could judge the reply` (ERROR)  | chat-service is older than live. Deploy chat                                                      |

**Operating it.** `finalize not confirmed reservationId=…` (ERROR) means a unit is in the ledger but auth did not confirm
the charge. It stays in `live_owed_charges` and the collector takes the money once, also after auth reclaimed the hold;
after 30 days it is forgiven. Never re-charge by hand under the same key. `recovered an abandoned spend reservation` (WARN) is normal after a worker crash or deploy. A job
that delivered no clip is refunded automatically ("Refunds of jobs with no clips"); anything else is an admin credit grant.

#### Refunds of jobs with no clips ([ADR-280](../13-adr/adr-280-a-highlight-clip-can-be-cut-again-and-a-job-with-no-clips-is-refunded.md), 2026-12-11)

A job that turns `FAILED` without one rendered video (it failed, or the judges rejected everything) is refunded in
full. The database books it in `highlight_job_refunds` in the same transaction; the API role pays it back through auth
`POST /api/v1/internal/credit/job-refund` every minute until it succeeds, with backoff up to an hour, and checks once
more after 20 minutes for a late charge. Auth returns each hold once. The job view carries `refund: { status,
amountMicroUsd }`. Open refunds: `SELECT job_id, attempts, next_attempt_at FROM highlight_job_refunds WHERE
completed_at IS NULL;` `refund holds are unreadable` (ERROR) needs a person. Deploy auth-service before or with
live-service. Migration `20261211100000_highlight_clip_edits_and_refunds` is additive; nothing is backfilled.

#### Cutting a clip again (ADR-280)

`POST /api/v1/highlights/clips/:id/edits` with `{ startMs, endMs, aspect: PORTRAIT|SQUARE|LANDSCAPE, framing:
FILL|FIT, captions }`. Free. Refused with `HIGHLIGHT_CLIP_RANGE_INVALID` (400; the range must overlap the clip and lie
inside the video), `HIGHLIGHT_CLIP_EDIT_RUNNING` (one per clip, three per user), `HIGHLIGHT_CLIP_EDIT_LIMIT` (ten per
clip) or `HIGHLIGHT_SOURCE_EXPIRED`. The clip view carries `latestEdit`, `editableUntil` and `sourceDurationMs`.
Rows live in `highlight_clip_edits`; the worker renders them.

Downloads resume: the media route honours `Range` and `If-Range`, sends `ETag` and `Last-Modified`, and a download link
lasts 60 minutes.

#### A pick that cannot answer is replaced ([ADR-255](../13-adr/adr-255-a-failed-judge-is-replaced-not-failed.md), 2026-12-02)

Production case: a Free job with three OpenRouter `:free` judges failed with `HIGHLIGHT_MODEL_QUORUM` because two
picks were rate-limited upstream (`CLOUD_PROVIDER_UNAVAILABLE`) and the third answered nothing readable twice. Now the
API-role model gateway (`HighlightPickFallbackManager`, in front of `HighlightPickedCallManager`) replaces such a pick
for the rest of the job. JUDGE and COPY share it; the worker holds nothing new.

| Part             | Rule                                                                                                                                                                                                                            |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| What triggers it | `pickFault` on the failure: chat's provider or model code (`HIGHLIGHT_CHAT_PICK_FAULT_CODES`), or an unreadable reply after the repair, a pick that keeps failing the job, or 3 dials of one id used. Nothing else              |
| What never does  | A plan refusal, a wallet or quota answer (pauses as before), our meter, the platform budget, the user's unpaid-call limit, chat, auth, the catalog or a price being unreachable (TRANSIENT: the engine waits)                   |
| How many         | 2 replacements a pick. Request ids `<id>`, `<id>:f1`, `<id>:f2` (+ `:repair`); the id bound is 118 characters. Stored reply, spend reservation, hold and the 3-dials rule are per id                                            |
| Which model      | Pinned policy text chain (vision chain first for a seeing pick), then other EXPOSED CHAT models of connector-service (40 asked at once); each passes pick admission; not another pick's or replacement's; not DOWN              |
| Seeing picks     | A pick that reads images gets only a replacement that reads images. A pick that does not may get a seeing one, which is sent no image                                                                                           |
| Order            | After a provider failure the same provider's other models go behind (an OpenRouter 429 is per model, so they stay); `PROVIDER_CREDIT_EXHAUSTED` drops the provider. Free: cheapest first. Billed: dearest that qualifies        |
| Free job         | ClawAI pays: `reserve` before each dial, 3 dials per attempt id, the daily caps; a spent budget is `HIGHLIGHT_CAPACITY` (no further dial, no further swap)                                                                      |
| Billed job       | Never dearer than the model that failed: `maxCallMicroUsd` at this call's size on both published rates. None qualifies: the unit fails. Unusable replies stay the platform's cost (ADR-250); the user pays a usable one         |
| Nothing left     | The unit ends at once (REFUSED with `HIGHLIGHT_MODEL_UNAVAILABLE`, or INVALID_REPLY); the stage fails with `HIGHLIGHT_MODEL_QUORUM` only if too few picks finished. No 26-minute wait                                           |
| What is recorded | `highlight_pick_replacements` (position, sequence, new and replaced model, reason code, source), unit `DEGRADED`, `highlight_votes.details.answeredBy`, job `models[].replacedFrom` (the "Judged by" list shows the real model) |

Migration `20261202120000_highlight_pick_replacements` is additive (one table, a 1 to 2 check on `sequence`); the
worker role has no grant on it (`highlight-worker-db-role.pg.spec.ts` lists it as refused). Deploy `live-service`; chat
is unchanged. A job's rows in this table are the whole story of a job that was judged by someone else:
`SELECT position, sequence, replaced_model, model, reason_code, source FROM highlight_pick_replacements WHERE job_id = …`.

| Log line                                                        | Meaning and action                                                                                                                    |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `pick replaced jobId=… position=… sequence=… reason=… source=…` | A pick was replaced. `reason` is chat's code or `HIGHLIGHT_MODEL_REPLY_INVALID`. Many in a day: check that provider's account or list |
| `no model could answer a pick … replacements=2 reason=…`        | Both replacements failed too, or no model qualified (billed: none cheaper or equal; seeing pick: no seeing model). The unit failed    |

Known limits: chat's account-exhaustion breaker (Redis) is readable only from chat's admin route, so live uses
connector-service's health snapshot (DOWN connectors) and the failure it just saw; an open breaker answers
`PROVIDER_CREDIT_EXHAUSTED` at once and the next candidate is tried. No frontend string says "replaced X" yet.

### Highlight failures are named, and a limit of ours never fails a job ([ADR-305](../13-adr/adr-305-highlight-failures-are-named-and-system-limits-never-fail-a-job.md), 2026-12-15)

| Part               | Rule                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cut-off reply      | Billed output (completion plus hidden thinking) reached the call's output room and the reply cannot be read: asked once more with `HIGHLIGHT_CUT_OFF_RETRY_FACTOR` (2) times the room (ceiling 32,768); chat's hold and live's reservation use the larger room. Booked with `systemFault`: no `absorbed_user_id`, no `unusable_reply`. Still cut off: `HIGHLIGHT_MODEL_REPLY_CUT_OFF`, a pick fault (ADR-255 may replace the model) |
| Daily unpaid limit | Policy setting `unpaidDailyLimitMicroUsd` (default 1,000,000, 0 to 1e12). `HighlightAbsorbedCostManager.dailyLimitReached`: admin plan never; otherwise over the limit sends the call to the platform-paid path (billed bucket) and logs `HIGHLIGHT_UNPAID_LIMIT_REACHED`. `refusalFor` keeps only the per-job strikes                                                                                                              |
| Reasons            | `highlight_jobs.failure_reasons` (JSONB, at most 24): `{stage, code, side, provider, model, count}`, written with `failure_code` by the engine (`buildHighlightFailureReasons`). Owner view `failureReasons` has no provider or model; the admin job view has them                                                                                                                                                                  |
| Side               | `highlightFailureSideOf` (`HIGHLIGHT_USER_SIDE_ERROR_CODES` in `@claw/shared-types`): USER = plan, credit, limit, the user's video or link; everything else SYSTEM                                                                                                                                                                                                                                                                  |
| Cost to the user   | A system code is in neither the monthly quota list nor the not-continuable list: it never counts a job and the job may be continued                                                                                                                                                                                                                                                                                                 |

### Highlight jobs use the daily token allowance ([ADR-257](../13-adr/adr-257-highlight-jobs-use-the-daily-token-allowance.md), 2026-12-02)

A job uses the user's daily token allowance on every plan; a user can have jobs left in the month and still be stopped
because the day's tokens are used. The counter is auth-service's quota window, the one chat records on. Live adds no
counter.

| Part                | Rule                                                                                                                                                                                                                                                                                                            |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Which tokens count  | The user's judge and copy picks only, as chat counts a reply: provider-reported input plus output, thinking included ([ADR-357](../13-adr/adr-357-the-user-pays-for-thinking-once-on-every-provider.md)), a missing report 0. Platform calls (research, sheets, speech) never. Unusable or failed replies never |
| A billed job (paid) | Unchanged: chat (`HIGHLIGHT_MODELS` is a plan-gated surface) checks the tightest window before the call and counts at CHARGE of a usable reply. Live adds nothing, so nothing is counted twice; the wallet charge is as before                                                                                  |
| A Free job          | Live holds the call's largest size before each dial (`highlights/tokens`, `HIGHLIGHT_TOKEN_METER_PORT`, API role only), settles to the reported usage once the reply is recorded and usable, releases it otherwise                                                                                              |
| Start gate          | `POST /highlights/estimates` and `POST /highlights/jobs` answer 409 `HIGHLIGHT_DAILY_TOKENS_EXHAUSTED` when the tightest enforced window has under 64 tokens. Admin and unlimited plans never; an answer without quota figures does not refuse                                                                  |
| Mid-job             | An empty window pauses the job with `TOKENS` (status `PAUSED_CREDITS`). Everything finished is kept, the monthly count and the approval are unchanged. `CREDITS` is the wallet only                                                                                                                             |
| Resume              | A `TOKENS` pause resumes only with room in the window (else the same 409); other reasons are not held back. The frontend resumes without asking for an amount                                                                                                                                                   |
| Estimate            | `dailyTokensEstimate` (optional): about the most daily tokens the picks' calls use, with repairs, for every plan. A figure, never a price                                                                                                                                                                       |
| Ledger              | `highlight_token_holds` (migration `20261202130000`, additive, no foreign key, no worker grant): one row per attempt id (`<id>`, `:repair`, `:f1`, `:f2`). `PENDING` to `OPEN` to `SETTLING` to `SETTLED`, or `RELEASED`                                                                                        |

Auth's `reserve`, `finalize` and `release` carry no idempotency key, so the row is written BEFORE each call and only the
holder that wins a conditional update calls auth: a call whose answer is lost is made at most once (an estimate may stay
counted until the window resets, never counted twice, never free). The sweep (60 s, `api` and `all`) settles an abandoned
`OPEN` hold from the stored call record or gives it back, and does the same for a job that is gone or stopped. Deleting a
job gives its open holds back at once. `SELECT state, held_tokens, input_tokens, output_tokens FROM highlight_token_holds
WHERE job_id = …` is the whole story of one job's tokens.

| Log line                                                | Meaning and action                                                                                                      |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `the token allowance has no room jobId=…`               | A Free hold was refused: the job paused on `TOKENS`. Normal at the end of a user's day                                  |
| `token windows unreadable` / `token hold not confirmed` | Auth could not answer: the call was not made and is retried (`HIGHLIGHT_BILLING_UNAVAILABLE`). Many: check auth-service |
| `token usage not confirmed holdId=…`                    | Auth did not confirm a settlement; not repeated. The hold's estimate stays counted until the window resets              |
| `settled an abandoned token hold`                       | The sweep counted a hold from its record after a crash. Normal after a deploy                                           |

Billed picks of one user run one at a time (amendment 2026-12-03): chat checks the window before a billed call and counts
at CHARGE, so `HighlightPickedCallManager` takes `HIGHLIGHT_PICK_LEASE_PORT` (a Redis key `highlight:pick-lease:<userId>`,
TTL 12 minutes, a wait of at most 10 minutes, then the unit is retried) around each billed dial and around the charge of a
replayed pending reply. Two jobs of one user with room for one reply: one is answered, the other pauses with `TOKENS`.
A wide judge wave of a billed job now calls the provider one pick at a time. Free picks never take the turn.

| Log line                                                 | Meaning and action                                                                        |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `a billed pick waited its whole turn and was not served` | Another pick of the same user held the turn for 10 minutes; the unit is retried           |
| `the pick lease store could not answer: …`               | Redis failed: the pick was not made and is retried (never a free pass). Many: check Redis |
| `a pick lease could not be released; its TTL will`       | The turn frees itself within 12 minutes; one user's other billed picks wait until then    |

Known limits: only Highlight picks are serialized, so a chat message of the same user at the same moment can still pass the
same room as a pick, exactly as two chat messages can. Auth's `reserve` moves the week and month windows without
checking them (live reads them first). A Free hold is sized at the call's largest, so a user with less room than that
pauses early. Deploy: the migration first or with `live-service` (one image, both roles), then the frontend; chat and auth
are unchanged.

### The experimental `youtube.download` scope (2026-12-02)

An optional policy switch, `youtubeDownloadScopeEnabled` (absent = off, same rollback rule as the other added keys),
makes the YouTube sign-in ask for `https://www.googleapis.com/auth/youtube.download` as an optional extra. It is not in
Google's published API definition and nothing in ClawAI uses it. A user who unticks it still connects; the granted
scopes are the stored `scopes` list, shown to the owner only as `downloadScopeGranted` on `GET /highlights/youtube/accounts`.
After a connect that granted it, one POST to `https://oauth2.googleapis.com/tokeninfo` (token in the body) confirms it
and logs only `download permission check verified=true|false`. No migration. Owner checklist:
[runbook-youtube-upload-setup](../11-runbooks/runbook-youtube-upload-setup.md), "The experimental youtube.download scope".

### YouTube upload (work package 9, 2026-11-29, tests only, never run against Google)

Optional "upload to my YouTube". It stays off until the policy has `uploadsEnabled` and an administrator saves a Google
OAuth app (`PUT /api/v1/highlights/admin/youtube-app`; the secret is write-only). Rules the code keeps are in
`apps/claw-live-service/CLAUDE.md`, section "Highlight Studio YouTube upload".

**Your own YouTube video (ADR-258, 2026-12-02).** Clips of a YouTube-link job can be uploaded to the user's connected
channel only when YouTube says that channel owns the video: `videos.list` (`part=snippet`, quota 1) through the channel's
token, `snippet.channelId` equal to the account's channel id, recorded in `highlight_jobs.source_channel_id` (migration
`20261202170000`). Someone else's video is `HIGHLIGHT_YOUTUBE_SOURCE_NOT_OWNED`; a lookup that fails is never an allow
(`OWNERSHIP_UNVERIFIED` since ADR-260, or `REAUTH_REQUIRED`). The finished-job view offers the button when a channel is connected.

**Pick one of my YouTube videos, and auto-upload at creation (ADR-260, 2026-12-03).** `GET /api/v1/highlights/youtube/videos`
(`accountId`, `cursor`) lists a page of 25 of the connected channel's own uploads (title, length) for the wizard's step 1:
`channels.list` + `playlistItems.list` + `videos.list` through the channel's `youtube.readonly` token (about 3 quota units),
new-work gate, nothing stored. The probe and the job-creation check now answer `AVAILABLE` for a YouTube link when the user has
a working connected channel, so the auto-upload checkbox appears; when the job finishes the ownership proof runs, a definite
no uploads nothing and keeps the code in `highlight_jobs.auto_upload_note` (migration `20261203110000`, additive, API role
writes only), shown on the job page with the existing "not on your channel" message.

**Past live streams in the picker (ADR-260 amendment, 2026-12-05).** `GET /api/v1/highlights/youtube/live-streams`
(`accountId`, `cursor`) is the picker's second tab, same rules and shape: `channels.list` + `liveBroadcasts.list`
(`broadcastStatus=completed`, the only filter) + `videos.list`, 3 quota units a page, scope `youtube.readonly`. Only a
processed recording of the stored channel with a length is listed. A channel that cannot stream live answers an empty
page with `liveStreamingNotEnabled: true`.

**Spaced scheduled publishing
([ADR-313](../13-adr/adr-313-highlight-spaced-scheduled-publishing.md), 2026-12-22: built and unit-tested, not deployed).**
`POST /api/v1/highlights/clips/:id/publications` and `jobs/:id/publications` take an optional
`schedule: { startAt, gapMinutes, times?: [{ clipId, publishAt }] }`, and every publication view carries
`publishAt: string | null`. Migration `20261222100000_highlight_publication_schedule` (additive) adds `publish_at`,
`schedule_gap_minutes`, `schedule_hash` and an index on `(account_id, publish_at)` to `highlight_publications`.

| Refusal (400, nothing queued)      | When                                                                   |
| ---------------------------------- | ---------------------------------------------------------------------- |
| `HIGHLIGHT_SCHEDULE_NEEDS_PUBLIC`  | The visibility is not `PUBLIC`                                         |
| `HIGHLIGHT_SCHEDULE_GAP_TOO_LARGE` | `gapMinutes` or a consecutive gap above `youtubeScheduleMaxGapMinutes` |
| `HIGHLIGHT_SCHEDULE_GAP_TOO_SMALL` | Two times of the request less than a minute apart                      |
| `HIGHLIGHT_SCHEDULE_IN_PAST`       | The earliest time is nearer than `youtubeScheduleMinLeadMinutes`       |
| `HIGHLIGHT_SCHEDULE_TOO_FAR`       | The start or the earliest time is beyond `youtubeScheduleMaxDaysAhead` |
| `HIGHLIGHT_SCHEDULE_TIME_TAKEN`    | A time is less than a minute from one pending on the same channel      |

Optional policy settings: `youtubeScheduleMaxGapMinutes` (60, range 1 to 60), `youtubeScheduleMinLeadMinutes` (15),
`youtubeScheduleLateLeadMinutes` (5), `youtubeScheduleMaxDaysAhead` (30). A `PUBLISHED` upload whose `publishAt` is in
the future is uploaded and processed but not public yet. The maximum gap holds inside one request only. A waiting
upload made `PRIVATE` or `UNLISTED` shows no `publishAt` and gets it back with `PUBLIC`. An upload that runs late moves
behind the channel's latest time, also after its last chunk when YouTube says the upload is incomplete.

**Operating it.** Rolling back to a build without ADR-313 publishes queued scheduled uploads at once: cancel them or set
them to `PRIVATE` first. Cancelling a middle clip leaves its gap open.

| Upload status     | Meaning and what happens next                                                                             |
| ----------------- | --------------------------------------------------------------------------------------------------------- |
| `QUEUED`          | Waiting for a slot, for a retry time, or (with `HIGHLIGHT_YOUTUBE_REAUTH_REQUIRED`) for the user          |
| `WAITING_QUOTA`   | The project's or user's daily cap, `quotaExceeded`, or a channel limit (24 h). Pacific midnight resets it |
| `UPLOADING`       | One replica holds a 5-minute lease; another resumes it when the lease expires                             |
| `PROCESSING`      | YouTube has a video id; `videos.list` is asked less and less often, for at most 9 days                    |
| `PUBLISHED`       | YouTube finished processing; the visibility shown is the one YouTube reports                              |
| `FAILED`          | With an error code. A `FAILED` upload that has a video id is never sent again                             |
| `OUTCOME_UNKNOWN` | YouTube may have the video. The user checks YouTube Studio; a retry needs `acceptDuplicateRisk`           |
| `CANCELLED`       | By the user, a deleted clip or job. Impossible once the last chunk was sent                               |

- **Auto-upload** queues only clips whose explanation parses, frame check `PASS`, cut `SOFT` and no `NEEDS_CONTEXT`,
  `MISLEADING_CUT`, `MINOR_AT_RISK`, `PRIVATE_INFO`, `GRAPHIC`, `SELF_HARM` or `HATE_OR_HARASSMENT` flag, at most 5 per
  job, best rank first, with **the visibility the user chose for the job** (default private; an unreadable value is
  private; it can be changed while still queued, ADR-270). A manual upload may publish any ready clip.
- A queued upload ends after 7 days. The uploader ticks every 15 s in `api` and `all` and uploads in 8 MiB chunks.
- Quota (Google, checked 2026-11-29): `videos.insert` has its own bucket of 100 calls a day. The policy's
  `youtubeDailyInsertCap` is applied as written, with no headroom, so set it below Google's limit to keep some.
- Google setup, step by step, with the exact redirect address and scopes:
  [runbook-youtube-upload-setup](../11-runbooks/runbook-youtube-upload-setup.md). For verification, justify
  `youtube.readonly` by both uses: reading the connected channel, and reading whether an upload was processed or rejected.
- Closed since: nginx logs the OAuth callback as a fixed path (`claw_oauth`), and stored video ids are refreshed or
  deleted within 30 days (see below). Open before Google's review: the public privacy page does not mention YouTube.
- **Launch rehearsal** (`youtube/__tests__/highlight-youtube-rehearsal.spec.ts`): admin keys, sign-in, sealed token,
  broken and resumed upload, token rotation, daily cap, grant removed at Google, reconnect and disconnect against a fake
  Google. With `HIGHLIGHT_PG_SPEC_OWNER_URL` (a throwaway migrated database) it also proves the channel lock, the upload
  claim, the refresh lease, the one-time state, the quota counters and the double-submit key on real Postgres. A refused
  `channels.list` because the YouTube Data API is not enabled now answers `HIGHLIGHT_YOUTUBE_NOT_CONFIGURED`.

**TikTok publishing ([ADR-314](../13-adr/adr-314-highlight-tiktok-publishing.md), 2026-12-22, live: a real
"Only me" post worked, public posting waits for TikTok's audit; first tested on a fake TikTok, migration `20261222120000_highlight_tiktok_posts` applied and the web pages shipped).** Setup: [runbook](../11-runbooks/runbook-tiktok-publish-setup.md).

| Route (under `/api/v1/highlights`)     | What it does                                                        |
| -------------------------------------- | ------------------------------------------------------------------- |
| `GET tiktok/accounts`                  | The caller's accounts and whether TikTok posting is available       |
| `POST tiktok/oauth/start`, `complete`  | Connect an account (single-use state)                               |
| `GET tiktok/accounts/:id/creator-info` | Fresh from TikTok: nickname, privacy options, switches, limits      |
| `DELETE tiktok/accounts/:id`           | Disconnect: cancel its waiting posts, revoke, delete the held files |
| `POST jobs/:id/tiktok/posts`           | Queue clips with a schedule (`Idempotency-Key` required)            |
| `GET tiktok/posts?jobId=`              | The caller's posts, latest time first, at most 200                  |
| `POST tiktok/posts/:id/cancel`         | Cancel before TikTok is asked; later posts close the gap            |
| `GET`, `PUT admin/tiktok-app`          | Admin: client key, write-only secret, `enabled`, `audited`          |
| `GET media/tt.<signed>`                | Public, signed, expiring: the file TikTok downloads                 |

Settings (optional policy keys): `tiktokScheduleMaxGapMinutes` (60), `tiktokDefaultGapMinutes` (30),
`tiktokScheduleMaxHoldHours` (96), `tiktokScheduleLateGraceMinutes` (5), `tiktokDailyPostsPerAccount` (15),
`tiktokMaxAccountsPerUser` (3), `tiktokMaxPendingPostsPerUser` (60), `tiktokMaxHeldBytes` (20 GiB),
`tiktokPullUrlMinutes` (120), `tiktokMaxPostAttempts` (3), `tiktokProcessingTimeoutHours` (6),
`tiktokRetryDelayMinutes` (5).

| Post status       | Meaning and what happens next                                                        |
| ----------------- | ------------------------------------------------------------------------------------ |
| `QUEUED`          | Waiting for its time (or for the app, the account or the user's access to be usable) |
| `POSTING`         | One replica holds a lease and is about to ask, or is asking, TikTok                  |
| `PROCESSING`      | TikTok accepted it; status is asked every 30 s                                       |
| `PUBLISHED`       | Done. The held file and the clip's own files are deleted                             |
| `FAILED`          | With `errorCode` and, from TikTok, `failReason`                                      |
| `OUTCOME_UNKNOWN` | TikTok may have it. Never sent again; the user looks in the account                  |
| `CANCELLED`       | By the user, a disconnect, a deleted clip or job                                     |

**Operating it.** Watch the disk: waiting posts keep their bytes past the result wipe (at most
`tiktokMaxHeldBytes` a user). Deleting a clip or a job cancels its unsent posts. The daily cap and spacing come from
`highlight_tiktok_sends` (account hash and time, 24 h), so deleting resets neither. After `PUBLISHED` only the posted
rendition's files are deleted, and only when no TikTok post or YouTube upload (waiting or retryable) needs them. Stop
everything with `"enabled": false` or the kill switch; the queue waits and resumes at
the same pace. Rolling back keeps the queue and posts nothing.

**Operating it.** `YouTube refused the Google app` (ERROR): the client id, secret or API enablement is wrong.
`channel link <id>: grant not revoked, token destroyed` (ERROR): ask the user to remove the access in their Google
account. `upload outcome unknown, not retried` (WARN): never re-queue it by hand.

### Understanding the video (work package 6, 2026-11-29, tests on fakes only, never run on a real video)

| Stage      | Units                                | What it does                                                                                                                                                                                                                   |
| ---------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| TRANSCRIBE | `chunk:N`                            | Speech in chunks of at most 29 s, each sent in pieces of at most 12 s cut at its pauses (ADR-247), through file-service with the Highlight payer; pauses in each, and for English the times of inner full stops. Platform-paid |
| RESEARCH   | `identify`, `query:N`, `brief`       | Names the topic (platform text chain), searches (`SEARCH_ONLY`, `platform:highlight-studio`), writes a brief whose entries are quoted                                                                                          |
| OBSERVE    | `window:N` = one 10 min charge block | The platform vision chain views the 2 fps sweep sheets SCAN wrote (8 s a sheet); local detectors add loudness, motion and cut events. Only the viewed share is charged                                                         |

**Clip research inside COPY (2026-12-13, ADR-237 amendment).** When a web search and a platform model exist, every
selected clip (`highlightClipResearchCount`, up to the job's clip count; it was the best 20) first runs a COPY unit `research:R` (phase 0): one `SEARCH_ONLY` search
built from the clip's own words, the brief's names it says and the topic (never a link, the note or the style request;
`sanitizeHighlightQuery`), then one platform TEXT call that writes at most 5 cited facts and 12 keywords from the numbered
sources only. A fact survives when it quotes a source word for word, its numbers are in the quote, it shares words with
the quote and it is not news that may be newer than the video; a keyword survives when the sources, the clip's words or
the brief's names contain it. The sheet is the unit's stored result; `clip:R` is planned in phase 1 with it and the copy
prompt reads it under `CLIP_RESEARCH:`. No sheet (search empty, model failed, no port) is the copy of before. Cost: one
search and one platform text call a clip, platform-paid and since 2026-12-13 in the estimate ("The platform lines of the
estimate", below); the copy call itself stays inside the estimate's 12,000 characters. The brief's name list for the speech context and the caption correction is
`highlightBriefTerms` (research utilities).

SCAN itself is part of the media package. What is claimed and what is not: every frame and the whole audio track are
measured on our server (SCAN); AI sees two frames a second on 4x4 sheets (and 8 more frames of each shortlisted candidate, the close look), not every frame; the local detectors say a
second stands out, never what happened. Block prices add up to exactly the source minutes rounded up; what is charged
is the viewed share of each, so the total never passes the estimate.

**Untrusted text.** Speech, titles, the user's note, frames, web pages and model replies are data. They are cleaned
(length first; no link, bare domain or IP path, markup, hidden character or data-block delimiter) and fenced in every
prompt; system prompts are fixed; replies are schema-checked and can only produce a transcript line, search queries, a
brief or bounded events. No page address enters a prompt.

**Keys.** The production worker holds no provider key: its platform and picked model calls go through the worker
gateway in the API role, and it has a network boundary of its own (see "Worker isolation").

### Platform text and vision calls: thinking and cost (2026-12-01)

Google bills Gemini's hidden thinking as output and states it only in `total_tokens`. Billed output is
`completion_tokens + unreportedOutputTokens(body)` (`@claw/shared-utilities`), never below the reported completion
and never counted twice. Ollama's `eval_count` already includes thinking.

| Path                                      | Cost row                   | What it counts                                               |
| ----------------------------------------- | -------------------------- | ------------------------------------------------------------ |
| Highlight policy chains (vision, text)    | `highlight_provider_costs` | Priced on billed output; `output_tokens` holds billed output |
| Free picks (through chat, `platformPaid`) | `highlight_provider_costs` | chat now sends `unreportedOutputTokens` on this reply too    |
| Unusable or unpaid billed picks           | `highlight_provider_costs` | As before (ADR-250), `output_tokens` now billed output       |
| Live summary, translation, vision, report | `live_provider_costs`      | Priced since 2026-12-01 (every such row was 0 before)        |

- **Live pricing** is in `LiveModelClient`: each answered attempt of a chain is priced at routing-service's published
  rate (`HighlightModelRateClient`, cached 60 s). The sum travels on the reply, or on `LiveModelError` when no attempt
  answered, and one row holds it, so a billed attempt that answered nothing is attributed to the row of the model that
  answered (or `none`). No rate or no stated usage counts 0 with the warning `cost unknown, counted as 0`. A timed-out
  call states no usage and stays 0.
- **Budgets.** These rows are what `dailyBudgetMicroUsd` (Live's soft stop at `budgetSoftStopPercent`), the admin
  overview's cost and margin, `live.run_ended` and the Highlight daily platform caps sum. No user charge reads them.
- **Request.** On the `GEMINI` connector both clients send the shared `geminiThinkingSetting`: `reasoning_effort`, and
  for a Pro model 2,048 more `max_tokens`, which the Highlight reservation also holds. Without it
  `gemini-3-flash-preview` was cut off on a 400 token frame call (382 hidden tokens).
- **Billed picks:** since [ADR-357](../13-adr/adr-357-the-user-pays-for-thinking-once-on-every-provider.md) the user pays for the
  thinking of a usable reply. chat puts it in `outputTokens`; live's reservation and the job estimate add the 2,048 token
  room of a Pro model (`highlightPickMaxOutputTokens`).

### Speech-to-text cost and the permanent refusal (2026-12-01)

Live and Highlight both call file-service `transcribe-chunk`; the platform pays. A provider bills every 200, also a
cut-off, blocked, empty or refused one. file-service returns those in `failedAttempts` (on the 200 and on the
error body), apart from `costMicroUsd`.

| What               | Live Intelligence (`live_provider_costs`)                  | Highlight Studio (`highlight_provider_costs`)                     |
| ------------------ | ---------------------------------------------------------- | ----------------------------------------------------------------- |
| Transcript         | On arrival, `stt:<run>:c<startAt>:…` (again in the commit) | On arrival, `hl-stt:<job>:<seq>:…`, written again by `persist`    |
| Billed, not usable | On arrival, `stt-failed:<run>:<startAt>:…`                 | On arrival, `hl-stt-failed:` or `hl-stt-blocked:<job>:<seq>:…`    |
| `succeeded`        | `false` for the failed ones                                | `false` for the failed ones                                       |
| Unknown cost       | Stored as 0, as before                                     | Stored null (the daily cap counts it at the fixed unknown figure) |
| Budget             | `dailyBudgetMicroUsd`                                      | The Free or the paid platform cap, by the job's plan              |
| Permanent refusal  | 400, 413, 422: no retry, the chunk is a GAP                | `BLOCKED` skips the piece; other 400, 413, 422 fail the chunk     |

No user charge changes: Live bills viewers by the minute and Highlight by the viewed analysis block.

**The plan's monthly money limit (2026-12-25, not deployed; deploy auth first).**

- **Start check.** auth's `may-start` is asked once: before a new Highlight job is stored (surface `HIGHLIGHT_STUDIO`),
  before a maybe clip is picked on a finished job, and before a viewer's new analysed Live session attaches its run
  (`LIVE_INTELLIGENCE`). At the limit: 402 `PROVIDER_COST_BUDGET_EXCEEDED`, no amount. Auth away or unclear: asked once
  more, then 503 "try again" (Highlight: `HIGHLIGHT_BILLING_UNAVAILABLE`; up to 10 s when auth hangs). A running job or session, Continue, a mode switch and an
  approval are never asked, and neither is
  a reload of a running watch. Only auth's 204 starts work. Auth decides who
  passes (admins, own hardware, bought credit).
- **Older Highlight gate.** Entitlements publishes the money limit as reached only when bought credit does not carry
  the user on, so the gate agrees with `may-start`. It still answers 409 on the estimate and on Resume of a paused job.
  It no longer decides the money limit on create (`may-start` does) or on Continue; their token-window check stays.
  At the limit without bought credit, a running or continued job can still pause on `TOKENS` at its next model pick.
- **Highlight cost records.** A sweep (API and `all` roles, safe on several replicas) sends each settled
  `highlight_provider_costs` row of a finished or deleted job (and of a paused job once the row's month has ended,
  because auth takes only this month and the previous one) with `platform-cost`, requestId `live:hl:<row key>`
  (hashed past 128), `occurredAt` the row's time. Columns: `platform_record_due`, `platform_recorded_at`,
  `platform_record_claimed_until`, `platform_record_skip`, `platform_credit_covered_micro_usd`. Rows older than the migration are never sent. Settings:
  `highlight-cost.batchSize`, `intervalSeconds`, `settleSeconds`, `retrySeconds`.
- **Credit is subtracted, not doubled.** What the job's credit debits paid (plan fees and every charged platform step,
  `hlx:`: research, caption correction, speech re-hear, sweep; never a picked-model charge) is taken off its rows,
  oldest first, decided once per row. Only the rest is sent. A new ledger kind must be decided in
  `HIGHLIGHT_COST_CHARGE_KIND_PAID` before it compiles.
- **Too old to send.** A row older than the previous month is refused by auth: logged as an error
  (`PLATFORM_COST_OUT_OF_PERIOD`) and kept with that code.
- **Not sent** (code in `platform_record_skip`): credit paid the whole cost (`PAID_BY_CREDIT`); it failed through
  our fault or our limit cut a reply off (`OUR_FAULT`); a successful platform pick, already in auth
  (`SUCCESSFUL_PICK`); an unknown or estimated cost, logged as an error (`COST_UNKNOWN`); zero (`NO_COST`); no account
  (`NO_USER`); or auth's permanent refusal code.
- **Live runs.** Live is held to the money limit at the start of a session, and the platform's daily budget
  bounds the spend.
- Known open points about what the limit covers are tracked internally.

Who pays each call: [media pricing](../business/media-pricing.md).

**Language, context and models (2026-12-13).** The API role sends file-service `languageHint` (the title's own script, never the user's output language), `context` ("Title: x. Terms: a, b", at most 600 characters, cleaned, never logged) and `models` (the policy's optional `platformModelChains.speech`, GEMINI/OPENAI only, at most 3, tried first). The worker's transcription client sends none of them. `speechClip` is a second optional chain for `HighlightGatewaySourceManager.transcribeClip`, used when a chosen clip is heard again for its captions (next paragraph). Both chains are optional policy keys, never seeded, saved through `PlatformModelChoiceService` with an audio check. **Rollback:** an older live-service refuses a policy version that holds them, so roll the policy back first. **Deploy:** file-service before live-service (an older file-service answers 400 to the new fields). **Limits:** a non-audio model is refused as `UNKNOWN_MODEL` (no `NOT_AUDIO` code); OpenAI's `prompt` can be echoed on silent audio; the hints help, they do not guarantee the language. Decision: ADR-303. Admin steps: runbook-highlight-speech-chains. Deploy file-service, then chat, then live; roll the policy back before an older live image.

**A clip heard again (2026-12-13, slice S5).** Before RENDER corrects a clip's captions, `HighlightClipSpeechManager` (provider of
`HIGHLIGHT_CLIP_SPEECH_PORT`; `analysis/` for `api` and `all`, the worker pipeline module for the isolated worker) cuts the clip's range
of the source with the media tool into WAV pieces of at most 12 s at measured pauses, sends them two at once, and answers pieces in source
milliseconds. In the worker each piece goes through the gateway speech route with a marker: `{lease, seq: piece, clip: {clipId}, audioBase64}`;
the worker sends no prompt, model, language or term. The API role checks the running job and lease, that the clip is the job's, that the
piece number is below `ceil(clip length / 5 s) + 1` (37 for a 180 s clip) and counts the clip's calls apart (4 attempts a piece); it builds
the hints (language from the brief's `eventLanguage ?? sourceLanguage`, else the title's script; terms from `highlightBriefTerms`) and uses
the `speechClip` chain. **Cost for the estimate:** one speech call per piece, about `clip length / 8 s` calls (6 to 9 for a 60 s clip, at most
37 for 180 s), 30 clips about 200 calls a job, each at most 12 s of audio (about 390 KB of WAV, 520 KB as base64 on the gateway); each is
booked as a TRANSCRIBE-stage platform cost the moment it arrives (key `hl-stt:<job>:clip:<clip>:<piece>:<id>`, failures `hl-stt-failed:`),
counts to the daily caps, and a sent request is never cut by an abort. Each heard piece is also charged to the user at its reported cost (category `CLIP_REHEAR`, key `hlx:sp:hl:<job>:clip:<clip>:<piece>`; see "The platform steps are charged at actual use"); a refusal answers like a piece not heard. A piece that is not heard answers `null` for the whole clip, so the
captions use the stored transcript. The gateway operation `COPY_CLIP_RESEARCH` (stage COPY, TEXT chain, request id
`hlp:<job>:research:<rank>` for the COPY unit of that name only) carries the per-clip research call.

**Out of credit or key refused (2026-12-11).** On 503 `TRANSCRIBE_CHUNK_PROVIDER_REFUSED` Highlight stops asking,
fails TRANSCRIBE with `HIGHLIGHT_MODEL_UNAVAILABLE` without starting the remaining chunks, and the user is charged
nothing (analysis never starts). Live treats it like any temporary failure. The picture analysis (OBSERVE) does
the same when every platform vision model refuses its key or credit: the other allowed models are tried once, the
block is not charged and the job fails.
Before 2026-12-01 Highlight also lost the cost of heard pieces whenever their unit was retried or failed.
Errors to watch: `speech cost not booked jobId=…`, `speech calls not booked runId=…`.

**Never-answered calls (2026-12-01).** Both clients send `x-caller-timeout-ms` (20,000 and 60,000), so file-service
ends the provider call first and returns it as a `failedAttempts` entry with `estimated: true`. Both ledgers keep
the flag in the new `estimated` column (migration `20261201230000_flag_estimated_speech_costs`); an estimate counts
in the same budgets as a measured cost. A Highlight unit that is aborted no longer cuts a request already sent: the
client returns at once and books the late reply. The worker gateway does not cut it either, also for a stopping job,
and books the reply itself when the worker never reads it (`speech cost booked for a lost reply jobId=…`).
**Deploy order:** live-service (and its highlight worker, the same image) first, then file-service. A newer
file-service in front of an older live-service makes a Highlight chunk with a blocked piece fail at once.

**Operating it.** `chunk not transcribed jobId=… seq=…` (WARN): one speech chunk failed; the stage tolerates 10%.
`too few sheets viewed jobId=… unit=…` (WARN): the vision chain did not answer for enough sheets, or sheets exceed
300 KB; the block was not charged and will be retried. `search jobId=… got no answer` (WARN): research degrades, the
job goes on.

### Media and the egress guard (work package 5, 2026-11-29; real ffmpeg and yt-dlp in the dev container only)

**Egress guard.** yt-dlp fetches pages, redirects, manifests and segments chosen by third parties, and in
development (and in `live-service`) the container sits on the same Docker network as the databases. Every yt-dlp run (Live and Highlight Studio) therefore gets
`--proxy` to an in-process forward proxy on loopback (`modules/sources/adapters/egress-proxy.adapter.ts`). The proxy
resolves every destination itself, refuses it when any answer is not public (loopback, private, link-local, metadata,
CGNAT, IPv6 outside global unicast, `2001::/23`, documentation and 6to4 ranges, or any subnet of the container's own
interfaces; the same shared list guards the HLS reader and the source checks), connects to the
checked address only (no rebinding) and follows no redirect. Ports: 80 and 443; Live also 8443. In the production
worker this loopback proxy chains to the `highlight-egress` container (2026-11-30), which applies the same rule
again from outside the worker.

Proof (2026-11-29, `claw-live-service` dev container, real yt-dlp 2026.10.26 and ffmpeg 5.1.9, 66 checks): downloads
of names that only the proxy can resolve succeeded (so the traffic went through it); 20 hostile redirects, DNS answers
pointing inside, a rebinding name, inside HLS segment and key URIs (yt-dlp's own and its ffmpeg downloader) and raw
CONNECT lines to `claw-pg-live`, `redis`, loopback and the metadata address never reached any of six canary listeners;
the same canary was reached without the proxy. The test server was readable only because the test enabled the generic
extractor and allowed one loopback address; production does neither.

Not covered by the in-process guard: a compromised yt-dlp, ffmpeg or node process can open its own socket. The
production worker's networks give that socket no route ("Worker isolation"), and since 2026-12-10 `live-service`'s
yt-dlp runs in a container that has none either ("Video downloader" below). node runs the YouTube solver with `--permission`, which refused a socket in the container but is not a
security boundary; a public address of this same server is reachable on the web ports.

#### Video downloader (2026-12-10)

Before: `live-service` ran yt-dlp (Highlight probe, Live server pull and recorded videos, chat link reads) in its own
container, next to the whole `.env` (JWT secret, encryption key, inter-service token, database URLs), the shared TLS
private key, the clips and uploads volumes, and a network that reaches every datastore. A scrubbed child environment
does not stop code execution in yt-dlp: it runs as the same user and can read the parent's environment and files.

Now yt-dlp runs in `video-downloader`: same image, `node dist/ytdlp-runner.main.js`, no `env_file`, no certificate, no
data volume (scratch only), read-only root in production, no capabilities. Its one network (`claw-downloader-link`) is
internal and holds only it and `live-service`. For each run `live-service` posts the arguments (`POST /run`, port
8099), opens the usual egress proxy on that network, and gets back the exit code, output and files into its own
temporary folder. The Highlight worker is unchanged (it was already isolated). If the downloader is down, link reads
fail; there is no fallback.

| Symptom (log)                                                                  | Meaning and fix                                                                         |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| Every link read fails, `PROCESS_SPAWN_FAILED`                                  | `video-downloader` is down: `docker ps -a --filter name=claw-video-downloader`          |
| `NO_PROXY would let a download tool bypass the egress guard; unset it` (ERROR) | A code defect: `NO_PROXY` is back in the child environment allow-list. Restore the list |
| `egress guard refused N internal destination(s)` (WARN)                        | A link led inside our network; the connection was refused                               |
| `probe of <host>/… failed: HIGHLIGHT_SOURCE_*` (WARN)                          | The code is the cause; yt-dlp's text is never logged                                    |
| `download of <host>/… failed: exit=… HIGHLIGHT_SOURCE_*` (WARN)                | Same, for ACQUIRE                                                                       |
| `disk reservation refused: free space could not be measured` (WARN)            | The work volume is missing or unreadable                                                |

**Tools.** Every ffmpeg and ffprobe input has `-protocol_whitelist file` and a container whitelist; disguised HLS,
DASH, SDP and concat files were refused with no connection made. SCAN decodes each 300 s bucket once, writing
per-second signals and 1280x720 sweep sheets (74 to 158 KB on the files tried, 204 KB on pure noise; the model cap is
300 KB). Disk is admitted against `diskBudgetBytes` and `minFreeDiskBytes` under an advisory lock.

**A source is whole only when every stream is (2026-12-13).** ffprobe's file length is the longest stream, so a
picture that stops early hid behind a whole sound track: a vendor's 98-minute file carried 16 minutes of picture, its
later video did not decode, and the job failed in SCAN with `HIGHLIGHT_TOO_MANY_GAPS`. ACQUIRE now also reads each
stream's stated length (an MP4 track duration, or the Matroska `DURATION` tag; MPEG-TS and FLV state none) and refuses
a stream shorter than the job's length minus the completeness tolerance as `HIGHLIGHT_SOURCE_INCOMPLETE`: the file is
removed and the unit retried. A fetched file also leaves `vendor-incomplete-<height>` in the job folder, and the next
ask is one quality below that picture (the same ask returned the same broken file), within the job's paid attempts. A SCAN range that still does not decode removes
the source and rewinds once to ACQUIRE (`highlightMissingSource`) instead of failing; buckets already scanned keep
their results, and a second broken copy fails the unit as before.

**Measured downloads (residential network, not production):** a 19 s YouTube video with the Highlight profile and with
Live's recorded profile, both through the guard. Probes through the guard also read Dailymotion and archive.org;
Vimeo asked for a login with and without the guard. Not run: long videos, production's network, other platforms.

### YouTube link path (2026-12-02, owner decision: best effort, never around the bot check)

> **Changed 2026-12-13 (ADR-302):** after our own attempt is refused, and only when an admin switched it on, a paid fetch
> service supplies the length and a download link; see "Paid fetch for a refused YouTube link" below. What this section bans
> for our own attempts (cookies, accounts, proxies, IP pools, PO tokens, check-solving) stays banned.

YouTube blocks our data-centre address at times ("Sign in to confirm you're not a bot"). Production on 2026-12-02 showed
4 bot-checks in 6 hours and, over 12 hours, link checks answered `HIGHLIGHT_SOURCE_SERVER_BLOCKED` (4) and
`HIGHLIGHT_SOURCE_TIMEOUT` (5), while the same video read fine hours earlier: the block comes and goes per address and
moment. The owner's decision: **we do not get around it** (no cookies, no logged-in account, no proxy or residential
pool, no PO-token provider, no spoofed client beyond yt-dlp's own default and the existing `android_vr` fallback, no
solving or skipping the check, no higher request rate). Users who need a sure result upload their own file (ADR-254);
the link path is best effort. Re-checked on 2026-12-13 against a concrete offer (Webshare, from $2.99 a month): the
cheap plans sell the very address class YouTube refuses, the kind reported to work is billed per gigabyte and costs
more per video than the job earns, and it would move our own egress address check to a third party — NO-GO, the
decision stands ([investigation](../research/webshare-proxy-investigation.md)). What the link check does, all of it in
`highlights/media`:

- **Patient retry** (`HighlightProbeRunnerManager`, `utilities/highlight-probe-retry.utility.ts`, constants in
  `constants/highlight-probe-resilience.constants.ts`). A timeout on any site, or YouTube's server block (bot check or
  withheld formats) on a YouTube link, is asked again **at most twice**, after about 4 s and about 12 s (each wait is
  its base times a random factor between 0.75 and 1.25, so a wait is never under 3 s and 9 s). Attempts of one probe
  never overlap, and one probe stays inside a 55 s budget (nginx's default read timeout for this location is 60 s): a
  retry starts only when its wait plus 10 s of attempt time still fits, and an attempt gets what is left of its 45 s.
  A 403 on another site, a rate limit (429), a missing or private video, a length or size refusal are final, as before.
  A caller abort during a wait ends the probe as an abort. Every retry sits inside the existing per-user limits
  (one probe per user at a time, 3 per replica, 6 a minute, 60 per UTC day: the daily counter is charged before the
  read, so a retry or a cache hit never gives a user more probes).
- **A short cache in Redis** (`HighlightProbeCacheRepository`, API role only: the worker has no Redis). Key
  `claw:highlight:probe-cache:<sourceIdentity>`, where `sourceIdentity` is the SHA-256 of `platform:canonical id`, so
  every link shape of one video shares an entry and **neither a link nor a raw id is ever a key or a log word**. A
  successful probe's facts (length, title, size, shape) are kept 10 minutes; the token is still signed per user, and
  the caller's own length limit is checked again on a hit. A failed probe is kept 2 minutes for everyone, but only the
  failures that say something about the source or the address (`HIGHLIGHT_PROBE_CACHEABLE_FAILURES`: server blocked,
  timeout, rate limited, failed, not found, login required, geo blocked); the caller's own refusals (too long, capacity,
  an abort) are never kept. A hit answers with the same error code. The cache only ever says "do not ask now": a miss, a
  value that fails its schema, a Redis error or a Redis that takes over 500 ms all mean "ask", and nothing here can fail
  a probe. One read per video and length limit runs at a time on a replica; other callers wait for it.
- **The worker's PREFLIGHT re-probe (`inspect`) never reads or writes the cache.** It must see the source as it is now,
  and it keeps the retry (the retry lives in the runner, which both roles share).
- **Error codes are unchanged** (`HIGHLIGHT_SOURCE_SERVER_BLOCKED`, `HIGHLIGHT_SOURCE_TIMEOUT`, ...): the frontend's
  "upload the file instead" message reads them. Logs carry the code and the fixed category from `ytdlpErrorCategory`
  (`bot-check`, `timeout`, `forbidden`, ...): a failure line ends with the code and the category in brackets, a retry
  line says `will be asked again in N ms (retry 1)`. Never the link, the id or yt-dlp's text.
- **Metrics:** live-service has no metrics module (no prom-client), so there is no counter yet. The category in the log
  line is the signal until one exists.
- **yt-dlp pin.** Both Dockerfiles pin `YTDLP_VERSION` and `YTDLP_SHA256` together. Since 2026-12-10 the pin is
  2026.12.06 (sha256 `babeaad74de6d6457ea026b3934fff8de57e0d65a353d93895957af07c427046`, checked against the
  release's `SHA2-256SUMS`, whose signature verified with the project's `public.key`). It was four days old: above
  rule 70's three-day minimum. The version only moves up. To bump: change both ARGs in `Dockerfile` and
  `Dockerfile.dev`, rebuild `live-service`, `highlight-worker` and `video-downloader` (one image), and re-run
  `node scripts/qa/egress-isolation-proof.mjs`, which downloads a real video.
- **Live shares only the binary.** Live's server pull and recorded-video probe go through `YtdlpRunnerService`, not the
  Highlight runner: they keep their own rules (a 60 s in-process cache and one shared lookup for server pull, one more
  read after 2 s, the `android_vr` client fallbacks) and get the new retry and cache only if someone ports them.
- **Not done on purpose:** the Highlight download (ACQUIRE) has no new retry: the engine already retries a transient
  unit (10 s, 60 s, three tries) and a block there is not in its transient set.

### Paid fetch for a refused YouTube link (ADR-302, 2026-12-13: built and unit-tested, not deployed, live proof pending)

[ADR-302](../13-adr/adr-302-highlight-paid-fetch-for-refused-youtube-links.md) changes the decision above in one place.
Our own attempt still runs first and still never uses cookies, an account, a proxy or IP pool, a PO token or
check-solving. After it ended with `HIGHLIGHT_SOURCE_SERVER_BLOCKED`, `HIGHLIGHT_SOURCE_RATE_LIMITED` or
`HIGHLIGHT_SOURCE_TIMEOUT` on a YouTube link, and only when an admin switched it on, the API role asks a paid fetch service
(Apify) and the worker downloads the file it names. **Ships OFF.** YouTube only; Live and chat's link analysis do not use it.
Runbook: [runbook-highlight-source-fetch](../11-runbooks/runbook-highlight-source-fetch.md).

- **Module** `highlights/source-fetch` (API role): `HighlightSourceFetchConfigService` (read, write, seal, audit),
  `HighlightSourceFetchClient` (the vendor's HTTP calls: facts, link, account), `HighlightSourceFetchService` (the rules:
  feature on, key present, `youtubeDownloadEnabled` on, video id equal, daily cap, per-job count). It provides the port
  `HighlightSourceFactsFallbackPort` that the link check (`HighlightSourceProbeService`) calls after a refusal; the port
  answers `null` (feature off, out of calls, no answer) so the caller throws its own original error.
- **Settings** (one admin card on `/admin/highlights`, next to the YouTube app card):

  | Field                   | Default | Bounds              | Note                                            |
  | ----------------------- | ------- | ------------------- | ----------------------------------------------- |
  | `enabled`               | false   |                     | off until an admin turns it on                  |
  | API token               | none    |                     | sealed, write-only; the view returns `hasToken` |
  | `quality`               | 720     | 360, 480, 720, 1080 | never above the policy's `maxSourceHeight`      |
  | `maxAttemptsPerJob`     | 2       | 1 to 5              | paid links one run may ask for, each miss lower |
  | `maxCallsPerDay`        | 300     | 0 to 100000         | all paid calls in a UTC day                     |
  | `requestTimeoutSeconds` | 120     | 30 to 300           | wait for the vendor's answer                    |

- **Admin routes** (`ADMIN_HIGHLIGHTS_MANAGE`, zod-validated, bounds enforced on the server): `GET highlights/admin/source-fetch`
  (the settings, `hasToken`, `encryptionReady`, `callsToday`, `maxSourceHeight`; never the token), `PUT
highlights/admin/source-fetch` (audited without the token; `apiToken` absent keeps the stored one, `clearToken` removes
  it), `POST highlights/admin/source-fetch/test` (status `OK`, `NO_TOKEN`, `REJECTED` or `UNREACHABLE`, plus the plan
  name and the credit left; the vendor's raw answer is never returned or logged). Types: `HighlightAdminSourceFetch*` and
  `HighlightSourceFetchTestStatus` in `@claw/shared-types`.
- **Tables** (migration `20261213120000_highlight_source_fetch`, additive): `highlight_source_fetch_config` (singleton row
  `singleton`) and `highlight_source_fetch_days` (one row per UTC day: `facts_calls`, `link_calls`). The worker role has no
  grant on either (`highlight-worker-db-role.pg.spec.ts`).
- **Worker gateway routes**: `source/fetch-ready` (PREFLIGHT: the API role checks the running job and its lease and returns
  the video's facts, so the length limit, the price and the disk reservation have a length) and `source/link` (ACQUIRE:
  the API role checks the job, lease, per-job count and daily cap, calls the download actor, checks the video id and
  returns a temporary link and its file extension). A counter that cannot be read means no paid call.
- **Worker fetch**: `HighlightFetchDownloadManager` (`media/managers/highlight-fetch-download.manager.ts`) downloads the link
  at once through the injected `EGRESS_UPSTREAM`: https on 443, at most two redirects each asked of the guard again and
  held to the vendor host list (`fastsaver.io`, and `dlsrv.online`, where some formats such as 360p are sent with a 307;
  a refused hop logs its host only, never the signed path), a stated
  size above the link cap refused before a byte is read (one quality down, counted as the next attempt), the byte cap and
  the 180 s stall watchdog. The file then goes through the same `HighlightSourceScanService.scanDownloaded` (sniff and
  ClamAV), ffprobe and SCAN as any link download. At ACQUIRE a file longer than the job's length plus the completeness
  tolerance is refused (`HIGHLIGHT_SOURCE_UNSUPPORTED`). The worker gets no new network and no new secret. A vendor
  answer with no usable link is asked once more by the gateway while the job has attempts left (each ask counts one).
- **Vendor facts** (measured 2026-12-13): download actor `coder2077/youtube-video-downloader`, about $0.0017 a download at
  every quality, no length in its answer; facts actor `apidojo/youtube-scraper`, about $0.0005. A refused video costs
  about $0.003. The actor names and the vendor's hosts are constants (`// invariant(provider-limit)`).
- **Logs** carry only the failure kind (`REJECTED`, `UNREACHABLE`, `NO_RESULT`) and statuses, never the token, the vendor's
  answer or a full link (its host only).
- **The sealer** moved to `highlights/shared/services/highlight-secret-sealer.service.ts` (`HighlightSecretSealerService`):
  the YouTube OAuth app and tokens and this key all use it, each bound to its own row (`encryptWithAad`).

### Which links the probe accepts (platform matrix, 2026-12-05)

All parsing is in `modules/sources` (the registry Live and chat links share); the rules below the registry are in
`highlights/media`.

- **Recorded shapes added:** Kick clips (`/<user>/clips/clip_<id>` or `?clip=`, which used to become the channel's live
  page; any other `/clips` link is now refused), CHZZK `/video/<n>`, SOOP `vod.sooplive.com/player/<n>` (and
  `PLAYER/STATION`), Telegram posts `t.me/<channel>/<n>`, Bilibili `av` ids up to 19 digits.
- **Query parameters kept** because they name the video: Douyu `rid`, SHOWROOM `id`, Steam `id`, LRT `episode`, TuneIn
  `topicId`. **Dropbox** file names may hold spaces and brackets; they are percent-encoded in the canonical URL.
- **A live-named extractor** with no finished state is refused, except 17LIVE's `IchinanaLiveClip` and `IchinanaLiveVOD`.
- **Sound only** (`vcodec` `none`; or no codec named and a stated width of 0; or an audio file ending with no codec and
  no frame size) is `HIGHLIGHT_SOURCE_NO_VIDEO` at the probe. A width that is absent refuses nothing. The format choice
  takes every format without a stated width of 0 first: UN Web TV lists audio-only MP4s as 720p and 1080p beside real
  HLS video, and the HLS video is taken.
- **Long videos** (2026-12-11): the download first asks for a format whose stated size or bit rate fits 90% of the scan
  limit, so a 2 h Twitch video takes the 2.1 Mbit/s 720p rendition, not the 4.7 Mbit/s source, and a 1 h Dailymotion
  video with only 1080p and 288p takes 288p. Where no format states a bit rate, the byte cap still ends it with
  `HIGHLIGHT_SOURCE_SCAN_LIMIT`.
- **Containers the download cannot keep** (ogv, mpg, avi, wmv, 3gp and the like) are left out of the single-file format
  choice, for the probe and the download alike: another rendition is taken, or the probe refuses.
- **No length stated** ([ADR-273](../13-adr/adr-273-highlight-measures-a-missing-length-before-pricing.md)): measured for
  Bluesky, Picarto, LRT, Dropbox (finished HLS playlist, through the egress guard) and Instagram (its media link);
  every other site stays refused. ACQUIRE refuses a file longer than the measured figure before anything is charged.
- **Still not possible:** LinkedIn (no length without reading unscanned media), `v.douyu.com` (yt-dlp needs PhantomJS,
  so the host is not accepted), a SOOP VOD for subscribers, and sound-only or live-only sites.
- **A page that embeds YouTube obeys `youtubeDownloadEnabled`** (ADR-272, amendment 2026-12-05): while the switch is
  off, yt-dlp gets no YouTube extractor in the probe, the download and chat's link download, so a Steam workshop item
  with a YouTube video is refused (`HIGHLIGHT_YOUTUBE_DOWNLOAD_DISABLED`) before any charge. An unreadable policy blocks.
- **Known gap, not changed here:** a file over the download cap whose size the probe cannot see (a Dropbox original of
  3.7 GB) passes the probe, then yt-dlp stops it with exit 0 and the job fails with the general
  `HIGHLIGHT_SOURCE_FAILED`, not a size code. Nothing is charged.

### A video file as the source (ADR-254, 2026-12-02: built and tested, not deployed)

The second answer to the YouTube block: the user uploads the file. Module `highlights/upload/` (API role only), the
worker's read side in `media/services/highlight-upload-source.service.ts`. Decision and rejected options:
[ADR-254](../13-adr/adr-254-highlight-video-file-source.md); the check of the file (scan, magic bytes, ffprobe) runs in the
isolated worker, not here: [ADR-259](../13-adr/adr-259-highlight-upload-is-checked-in-the-isolated-worker-with-clamav.md)
and the next section.

- **Routes** (`/api/v1/highlights/uploads`): `POST` (create: `{ sizeBytes, extension }`, no file name field, a strict
  body), `POST :id/chunks/:index` (raw `application/octet-stream`, the raw parser is mounted for that path only in
  `live-api.bootstrap.ts`), `POST :id/complete` (202), `GET :id`, `DELETE :id`. Create and complete call
  `requireNewWork` (both are listed in `access/__tests__/route-gates.spec.ts` as NEW_WORK); chunk, status and cancel are
  OWNER routes and still refuse while `featureEnabled` is off, the kill switch is on or `fileSourceEnabled` is false. A
  foreign, unknown or malformed id is a `404 HIGHLIGHT_NOT_FOUND`.
- **State** is `highlight_uploads` (migration `20261202100000_highlight_upload_source`): status `UPLOADING`,
  `VALIDATING`, `READY`, `REJECTED`, `CANCELLED`, `EXPIRED`, `CONSUMED`; `received` is a bitmap, one bit per chunk,
  set with `set_bit` in one statement (parallel chunks do not overwrite each other). No file name, no URL. The job
  row gains `source_kind` (default `LINK`) and a unique `source_upload_id` (migration `20261202101000_...`). Since
  ADR-259 the worker role has SELECT on `highlight_uploads` and UPDATE of its verdict, facts and lease columns only
  (`HIGHLIGHT_WORKER_UPLOAD_COLUMNS`, guard trigger `highlight_worker_upload_guard`).
- **Files.** `uploads/<id>/upload.part` while receiving (a sparse file of the final size, written at each chunk's
  offset, a stored chunk is never written twice), renamed to `source.bin` at complete. Ids are cuid path segments;
  every path comes from `contracts/utilities/highlight-upload-path.utility.ts`; links are never followed
  (`O_NOFOLLOW`, `lstat`). Production: volume `highlight-upload-data`, read-write in `live-service`, **read-only** in
  `highlight-worker`; `scripts/claw.sh reset:credentials` removes it too.
- **Limits.** One active upload per user (a repeated create for the same untouched file answers the same upload; replaced when idle for 2 minutes or when it is a checked file no job took;
  `429 HIGHLIGHT_CONCURRENCY_LIMIT` otherwise); a daily cap of `max(5, 3 x plan.jobsPerDay)` creates
  (`429 HIGHLIGHT_DAILY_UPLOAD_LIMIT`); size `min(maxUploadBytes ?? 4 GiB, maxSourceBytes, 20 GiB)` (a file above ClamAV's 2,147,483,645-byte stream limit is scanned in overlapping windows, ADR-272;
  `422 HIGHLIGHT_SOURCE_TOO_LARGE`); the user's own open and queued uploads together at most `maxOpenUploadBytesPerUser ?? 4 GiB` (summed and inserted
  under a per-user advisory lock; `429 HIGHLIGHT_UPLOAD_SPACE_LIMIT`, ADR-259 decision 17; a Free account's cap is
  `min(freeMaxOpenUploadBytesPerUser ?? the largest upload, that per-user cap)`, and a Free create is refused with
  `503 HIGHLIGHT_DISK_UNAVAILABLE` once all open uploads would pass
  `max(diskBudgetBytes x (freeUploadSharePercent ?? 50) / 100, the largest upload)`, summed under one lock (ADR-259
  decisions 20 to 22); an idle upload is replaced only
  after the new one is created, and a policy cap below the largest upload is refused); an upload that never
  received a chunk is dropped after 10 minutes; a partly received one after `partialUploadRetentionHours` idle
  (24 by default, 1 to 72), and at most `max(24 h, that window)` after it began; a checked file no job took after 1 hour; open uploads must fit `diskBudgetBytes` and the volume's free space
  (`503 HIGHLIGHT_DISK_UNAVAILABLE`); throttles 10 creates and 20 completes a minute, 600 chunks, 240 status reads.
- **Complete** (`HighlightUploadRouteService.seal`, serialized with chunk writes): the file is the recorded size and
  within the cap, flushed, renamed to `source.bin`, and the check is QUEUED (`highlight_uploads.status = VALIDATING` with
  `check_max_seconds`, `check_max_height`, `check_max_bytes`, `check_queued_at`). Nothing in `highlights/upload/` opens the
  bytes with a parser or runs a process (`upload-check/__tests__/highlight-upload-no-shell.spec.ts` fails if it did).
- **The check** (ADR-259, `highlights/upload-check/`, `highlight-worker` and `all` roles only; the `api` role never starts
  its loop). `HighlightUploadCheckLoopService` claims ONE queued row per replica every 3 s
  (`HighlightUploadCheckRepository.claimNext`: `FOR UPDATE SKIP LOCKED`, a 90 s lease renewed every 20 s,
  `check_generation` is the fence every write names, a due `check_retry_at`) and `HighlightUploadCheckService.run` does, in
  order: size and cap; magic bytes (`highlightUploadSniff`: `ftyp` at byte 4 or the EBML magic, the name, extension and
  content type are never read); the scan (`HighlightClamdClient`, a plain TCP INSTREAM client to `highlight-clamav:3310`,
  frames of 256 KiB, connect 5 s; while sending, idle 60 s and 10 min in all; after the last byte a verdict wait of
  2 min + size / 2 MiB/s, because clamd is silent while it scans (ADR-272 amendment), only `stream: OK` and `stream: <name> FOUND` are verdicts, the
  sha256 is taken in the same pass); then `MediaToolPort.probeFile` (ffprobe through the bounded runner: whitelists `file`
  and `mov,matroska,webm,mpegts,flv,wav` in argv, 60 s, 256 KB, no decode), container `mov/mp4` or `matroska/webm` only, a
  video stream, claimed length x 500 bytes <= size, then `highlightSourceFileError` (plan length, policy height, pixel and
  frame-rate bomb limits). **Outcomes:** READY (`scanned_at`, `sha256`, `duration_ms`, size), REJECTED with a code
  (`HIGHLIGHT_UPLOAD_INFECTED` for an infection: only `infected=true` is logged, never the signature), or RETRY when the
  scanner gave no verdict (down, loading, silent, garbage, a smaller limit): the row is released with `check_retry_at`
  15, 45 and 120 s ahead, at most 4 tries and 40 minutes (plus 20 per extra scan window) from `check_queued_at`, then REJECTED
  `HIGHLIGHT_UPLOAD_SCAN_UNAVAILABLE`; a row claimed a fifth time (a worker that keeps dying) is refused the same way; the
  API's sweeper refuses a check queued for 60 minutes only when no worker holds a check (and any check after 24 hours). The worker's volume is read-only, so **the API deletes the file of
  a refused upload** (at the first `GET :id` and in the sweeper). The development switch `HIGHLIGHT_UPLOAD_SCAN_DEV_SKIP`
  is read by `highlightUploadScanMaySkip` only with the flag, a non-production `NODE_ENV` and `LIVE_ROLE=all`.
  Real ffprobe results on generated files (mp4, silent mp4, webm, mkv accepted; text, random bytes, an HLS playlist
  naming `file:///etc/passwd`, a concat file, a zip, a PNG refused by their first bytes; a transport stream, an flv and an
  audio-only mp4 refused by ffprobe) are in the QA record. The scanner image, its configuration and the two limits found
  by measuring it are in ADR-259 decision 8 (`infra/clamav/clamd.conf`).
- **The token.** `HighlightUploadTokenService.sourceFor` signs the claims with the probe token's own key and shape
  (`upload` claim added to `highlightProbeClaimsSchema`, optional, strict): `sourceUrl` and `watchUrl` are
  `upload:<id>`, `platform` the placeholder `DISCORD` (`HIGHLIGHT_UPLOAD_PLATFORM_PLACEHOLDER`), `sourceIdentity` the
  sha256. `GET :id` while READY mints a fresh token every call (the frontend renews one minute before it ends), but only for a row
  with `scanned_at`: a READY row no scan cleared hands out nothing and `HighlightUploadPortService.isUsable` says false.
  `HighlightJobRepository.admit` refuses a second job for the same upload under the user's admission lock
  (`HIGHLIGHT_PROBE_TOKEN_INVALID`) unless the job holding it is the user's own unsuccessful one, which then gives it
  up (ADR-270); `HighlightQuoteService` refuses a file that is not the caller's, not READY or held by a running or
  successful job, and every file when `fileSourceEnabled` is false.
- **ACQUIRE and PREFLIGHT** branch on `job.sourceKind` (`HighlightJobRuntime.sourceKind?`, `sourceUploadId?`): see
  the ADR (decision 6). `HighlightAcquireStageService` and `HighlightPreflightStageService` take
  `HighlightUploadSourceService` as an **optional last constructor argument**; without it an UPLOAD job fails
  `HIGHLIGHT_SOURCE_UNSUPPORTED` and nothing is downloaded. It is provided in `HighlightMediaModule` and in the worker
  pipeline module (`HighlightMediaFilesAdapter.copyWithDigest` does the copy and the hash).
- **Views.** `toHighlightJobSummary` and the admin view say `platform: 'UPLOAD'`, `watchUrl: ''` and `sourceKind`
  for an upload; `sourceUrl` and the placeholder never leave the server.
- **Removal.** `HighlightUploadSweeperService` (60 s; see the ADR, decision 7; ADR-259 adds the refused file and the stuck
  check), `HighlightJobPurgeService.erase`
  (asks `HIGHLIGHT_UPLOAD_PORT.uploadOfJob` before the job's rows go, removes after) and `HighlightUserPurgeService`
  (`purgeUser`). The worker role does not run the sweeper and has no upload port, so `DELETE /highlights/jobs/:id`
  removes the file itself. A file stays until its job ends; a FAILED, CANCELLED or COMPLETED_PARTIAL job keeps it for
  `failedUploadRetentionHours` (optional policy key, 0 to 72, absent = 24, never seeded), never past
  `jobRetentionDays` (`HighlightUploadKeepService`). A kept file counts toward the open-upload caps; a running job that
  already copied its file counts toward the shared pool only.
- **Retry and style request (ADR-270).** Job views say `retryable`; `GET /highlights/jobs/:id/retry-draft` (owner,
  the create gate, 20 a minute) returns what the wizard needs and writes nothing: the create route prices again.
  `settings.styleInstructions` (500 characters, `highlight_jobs.style_instructions`) goes above the untrusted block of
  the copy prompt, and as a `STYLE` line into a caption translation that already happens; it may only choose wording.
  With one, the copy reply's language check is skipped.
- **Continue in place (ADR-270 amendment).** `POST /highlights/jobs/:id/continue` puts the SAME failed job back to
  `QUEUED`; the engine resumes it. Nothing is redone or paid again: DONE units, the SOURCE asset, charges, the approved
  maximum, progress and `generation` stay.
  - Gate: owner only (a foreign or unknown id is 404 `HIGHLIGHT_NOT_FOUND`); new work, like resume
    (`requireNewWork`, then the plan's `highlightPlanAllowsCreate`). It is listed in `route-gates.spec.ts`.
  - Who may: status `FAILED`, no lease, results not wiped, not being deleted, and at least one stage still open (a job
    whose every stage passed, such as `NO_CLIPS`, is refused). An upload job whose kept file a wizard retry already took
    is refused, and so is a job whose failure it would meet again (`HIGHLIGHT_NOT_CONTINUABLE_FAILURE_CODES`: the
    user-caused codes, `HIGHLIGHT_POISON`, `HIGHLIGHT_UPLOAD_INFECTED`, `HIGHLIGHT_SOURCE_UNSUPPORTED`). Every refusal
    is 409 `HIGHLIGHT_INVALID_STATE`.
  - Limits: the same as a new job (`highlightContinueLimitError`), read under the per-user admission lock: running jobs,
    the day, the month and stored clips (429), plus the empty-token-window gate (ADR-257). Each continue writes a
    `highlight_job_continues` row (user id, job id, time; no foreign key, so deleting the job keeps the count), and the
    daily limit counts those rows for new jobs and continues alike: a job that fails every time cannot be continued
    without end. The month counts the job only when finishing would add it (it failed with our error, so it stopped
    counting, and it was created this month). The rows are swept after 7 days and removed with the account; the worker
    role has no grant on the table.
  - Refund row: the database books `highlight_job_refunds` when the job fails. A row nobody has touched
    (`attempts = 0`, not completed) is DELETED in the same transaction by one conditional delete (not closed: the
    trigger enrols a job only when no row exists, so a second failure must be able to enrol again). Any other row means a
    refund started or finished: 409, nothing changes. A job that is later cancelled is not refunded, as before.
  - One transaction: job to `QUEUED` (failure code, `finished_at`, `started_at`, expiry times, `finished_event_pending_at`,
    pause fields cleared; `stale_claims` 0; `started_at` reset so the run budget starts again). FAILED stage runs go to
    `PENDING`; their FAILED and PENDING units go to `PENDING` with attempts 0. A FAILED optional stage (RESEARCH, COPY)
    that already settled is left alone. The one-time rewind mark `HIGHLIGHT_ASSET_MISSING` is cleared, so a swept source
    rewinds to ACQUIRE and downloads again, once per continue.
  - The job status is published on the job stream. The log line is `job continued jobId=<id>` (no title, no link).
  - Specs: `jobs/__tests__/highlight-continue.spec.ts` (HTTP, two users), `engine/__tests__/highlight-engine-continue.spec.ts`.
- **Maybe clips (owner decision 8, 2026-12-13).** A candidate the judges rated under `HIGHLIGHT_MIN_RAW_QUALITY` is stored
  `REJECTED` with `details.dropReason = LOW_QUALITY`; it used to be dropped for good, now it is a "maybe" that is rendered
  only when the user picks it. Two owner-scoped routes in `HighlightMaybesController` (jobs module, API role):
  - `GET highlights/jobs/:id/maybes` (`HighlightMaybeService.list`): the maybes that fit the places left
    (`clipCount` minus the job's non-deleted clips), best score first, none that overlaps a live clip, each with range,
    score (0 to 100), category, reason and juror count; plus `canPick`, `pickCostMicroUsd`, `approvedMaxMicroUsd`,
    `chargedMicroUsd` and `requiredApprovedMaxMicroUsd` (null when the job's cap already covers one more pick). Empty
    for FAILED/CANCELLED jobs, expired results and foreign jobs (404). `canPick` is true only for a COMPLETED or
    COMPLETED_PARTIAL job whose source is kept.
  - `POST highlights/jobs/:id/maybes/:candidateId/pick` (202, throttled, body `{ approvedMaxMicroUsd? }`): new-work gate
    (`route-gates.spec.ts`), plan must allow, then `HighlightMaybeRepository.pick` in ONE transaction under the user's
    admission lock. Idempotent: a candidate that already has a clip returns that clip. Refused as 404 (not yours, not a
    maybe, or overlapping a live clip), 409 `HIGHLIGHT_INVALID_STATE` (job not finished, or no place left),
    `HIGHLIGHT_SOURCE_EXPIRED` / `HIGHLIGHT_RESULTS_EXPIRED`, 429 `HIGHLIGHT_CONCURRENCY_LIMIT` / `HIGHLIGHT_STORAGE_LIMIT`
    (the plan's concurrent jobs and stored bytes; the day and month limits are not counted), and
    `HIGHLIGHT_APPROVAL_TOO_LOW` / `HIGHLIGHT_APPROVAL_TOO_HIGH` (below).
  - **What the pick writes.** The clip (PENDING, next rank, template copy from `highlightTemplateCopy`), the candidate to
    SELECTED, and the job back to `QUEUED` (`startedAt`, `finishedAt`, expiry times and pause fields cleared, so the run
    budget starts again and the finished event fires again) with the RENDER and FINALIZE stage runs and the FINALIZE unit
    back to `PENDING`. The engine does the rest: RENDER plans one unit for the new clip (`render:<clipId>:<aspect>`; done
    units are skipped), FINALIZE re-ranks and completes. COPY is NOT reopened, so a picked maybe keeps template text and the
    only extra cost is its render. Finishing sets `clipsExpireAt` again, which extends the download window.
  - **How it is paid.** There is no new money path: the RENDER unit books `priceMicroUsdPerRendition` (the job's pinned policy
    version, per aspect, so BOTH costs twice) through `withFixedCharge`, against `job.approvedMaxMicroUsd`. The pick checks
    `chargedMicroUsd + cost <= approvedMaxMicroUsd` up front. When the cap is too low the caller sends a higher
    `approvedMaxMicroUsd` (at least `requiredApprovedMaxMicroUsd`, never lower than the current cap, never above the plan's
    `maxApprovedMaxMicroUsd`); it is written in the same transaction. The original estimate is unchanged: the extra cost is
    shown at the pick, not in the first quote.
  - Files: `jobs/{controllers/highlight-maybes.controller.ts, services/highlight-maybe.service.ts,
repositories/highlight-maybe.repository.ts, utilities/highlight-maybe.utility.ts, constants/highlight-maybe.constants.ts,
types/highlight-maybe.types.ts, dto/highlight-maybe.dto.ts}`; spec `jobs/__tests__/highlight-maybe.spec.ts`.
  - Admin policy: `candidatesPerClip` (default 5) and `maxCandidates` (default 150) have fields in the admin editor
    (`HIGHLIGHT_POLICY_ADDED_FIELDS`, labels in 13 locales).
- **Free upload policy.** `freeMaxOpenUploadBytesPerUser` (1 byte to the disk ceiling, never below the largest
  upload; absent = the largest upload) and `freeUploadSharePercent` (1 to 100; absent = 50, 100 = no share kept back).
  No seeder writes them and the admin editor has no field for them yet: an administrator sets them with
  `PUT /api/v1/highlights/admin/policy` (the editor keeps them on its next save). An older live-service refuses a
  version that names them.
- **Policy.** `maxOpenUploadBytesPerUser` (absent = 4 GiB, MiB field in the admin editor), `fileSourceEnabled` (absent = on) and `maxUploadBytes` (absent = 4 GiB, range 1 to 20 GiB in
  `HIGHLIGHT_POLICY_BOUNDS.added`; the effective cap is never above 20 GiB and never above `maxSourceBytes`, ADR-272), both optional in the strict schema like `wordTimingEnabled`; `GET
/highlights/config` sends `limits.maxUploadBytes` and `limits.fileSourceEnabled`. The admin editor has the switch
  and a MiB field.
- **Edge.** nginx location `~ ^/api/v1/highlights/uploads/[^/]+/chunks/[0-9]+$` (POST, 4 MiB: exactly one chunk, the raw parser's limit; 5 MiB until ADR-259), in `locations.conf`
  and the distributed template, pinned by `tools/__tests__/live-nginx-routing.test.mjs`.
- **Tests.** `upload/__tests__/` (HTTP routes with the security cases, the real check loop behind them, rules, sweeper,
  purge, file modes), `upload-check/__tests__/` (the clamd client against a fake clamd on a real socket with the EICAR test
  string built from two halves, the check order, the loop, retries and fences, the magic bytes, the no-shell source scan,
  `highlight-clamd-real.spec.ts` against the real pinned image with `HIGHLIGHT_CLAMD_SPEC_PORT`),
  `gateway/__tests__/highlight-worker-upload-grants.spec.ts` and the pg spec (the worker's grants and guard on real
  Postgres), `tools/__tests__/highlight-clamav-config.test.mjs` and `highlight-worker-network.test.mjs`,
  `media/__tests__/highlight-upload-acquire.spec.ts`, `jobs/__tests__/highlight-upload-source.spec.ts`,
  `policy/__tests__/highlight-policy-file-source.spec.ts`, and `upload/__tests__/highlight-upload-ffmpeg.spec.ts`
  (real ffprobe, only with `HIGHLIGHT_FFMPEG_SPEC=1` on Linux with the image's ffmpeg).

### Every byte path is scanned (owner order 2026-12-03, ADR-259 amendment: built and tested on fakes, not deployed)

The order after the upload incident: every byte a user or a third party hands live-service is sniffed by its own first
bytes and scanned before a media parser or a disk sees it. Decision: the amendment at the end of
[ADR-259](../13-adr/adr-259-highlight-upload-is-checked-in-the-isolated-worker-with-clamav.md); the table of every entry is in
`apps/claw-live-service/CLAUDE.md`, "Every byte path is scanned". The audit found three paths with no scan:

- **G3, a Highlight LINK source.** `HighlightAcquireStageService` downloads with yt-dlp, then calls
  `HIGHLIGHT_SOURCE_SCAN_PORT` (`HighlightSourceScanService`, `upload-check/`, exported by `HighlightUploadCheckModule`)
  BEFORE the first ffprobe: size and cap, `highlightSourceSniff` (the upload sniff plus MPEG-TS, 3 sync bytes at 0, 188 and
  376, and FLV, because `HIGHLIGHT_SOURCE_EXTENSIONS` allows both), then the upload check's own `scan` (the same
  `HighlightClamdClient`, fail-closed outcomes and development switch). Outcomes: clean goes on to ffprobe; infected
  (`HIGHLIGHT_UPLOAD_INFECTED`), not a video (`HIGHLIGHT_SOURCE_UNSUPPORTED`), too large or empty: the file is deleted and the
  unit FAILS; no verdict (`HIGHLIGHT_UPLOAD_SCAN_UNAVAILABLE`, now in `HIGHLIGHT_TRANSIENT_MEDIA_ERRORS` and
  `HIGHLIGHT_OUTAGE_ERROR_CODES`): the unit is retried 8 times over about 26 minutes and the file is kept, so the retry
  scans `source.<ext>` again instead of downloading again (`finishedDownload`), then the job fails with that code. A build
  with no scanner provided behaves the same (the port is `@Optional()` so the class still builds; the worker graph spec proves
  it is wired). Not scanned twice: an UPLOAD job (its check did) and a source an earlier run recorded. The download itself is
  capped at `highlightLinkSourceMaxBytes` = min(policy `maxSourceBytes`, 2,147,483,645), so a file ClamAV cannot take stops
  early (a link download is not windowed, ADR-272).

- **More settings and a switch (ADR-272).** Optional policy keys, absent = today's value, never seeded, each with a server
  range in `HIGHLIGHT_POLICY_BOUNDS.added` and its default in the admin view's `defaults`:
  `freeMaxOpenUploadBytesPerUser`, `freeUploadSharePercent` (50), `failedUploadRetentionHours` (24),
  `uploadsPerDayFloor` (5), `youtubeMaxAccountsPerUser` (5), `youtubeOpenPublicationsPerUser` (100),
  `maxSearchesPerJob` (58 when absent: RESEARCH's 8 queries plus one search for each of up to 50 clips; it was 40). The switch `youtubeDownloadEnabled` (absent = on) stops YouTube video downloads in Highlight
  and in chat's link fetch, before any charge. The admin page types the largest upload in GiB (up to 20). The billing, retention and quota rules are unchanged (the new failure codes are not in
  `HIGHLIGHT_USER_CAUSED_FAILURE_CODES`, so a scanner outage never counts against the user's month; an infected file does not
  count either, the daily limit still counts every job).
- **G6, `POST /live/sessions/:id/audio`.** `LiveCaptureService.ingest` scans the chunk (one call, at most 400 KB) AFTER the
  owner, state, access, rate, WAV and time checks and BEFORE `enqueue`: `LiveMediaGuardService.assertWav` (RIFF/WAVE, then
  `FileScanClient`). 422 `LIVE_CAPTURE_AUDIO_INVALID` (no reason given) for a refusal, 503 `LIVE_CAPTURE_SCAN_UNAVAILABLE`
  for no verdict; nothing is queued. The browser's capture hook treats 422 as fatal (it stops) and 503 as one lost chunk.
- **G4, HLS segments and recordings.** `HlsChunkSource.materialize` sniffs (`liveMediaSniff`: the families
  `FFMPEG_INPUT_GUARD` allows) and scans the assembled body (init segment included) BEFORE `writeFile`, so an unscanned
  segment never touches the disk or ffmpeg; a refusal fails the poll and the run worker counts it. `RecordedChunkSource`
  scans the downloaded file BEFORE ffprobe; a permanent refusal removes the file and is remembered (no second scan), no verdict
  asks again at the next poll. `FIXTURE` (local demo files) is not scanned.

**What is probed is what was scanned (attack review of ADR-259, 2026-12-03).** `HighlightUploadCheckService.run` copies the
upload once into `work/upload-check/<id>-g<generation>.bin` (`HighlightUploadCheckCopyAdapter`: created exclusively, 0400, removed
in a `finally`, stale ones purged at worker start after 3 h) and runs the size check, the signature, the clamd scan and
ffprobe on the COPY, so a swap of the API-writable original after the scan changes nothing (`highlight-upload-check-private-copy.spec.ts`).
`copyUpload` in ACQUIRE copies to `upload-copy`, compares the sha256 with the signed identity, and only then probes
(scope UPLOAD: `mov,matroska,webm`), then renames to `source.<ext>`. `scanDownloaded` returns the scanned sha256 and
ACQUIRE refuses a recorded file whose digest differs. `parseHighlightClamdReply` returns `LIMIT_EXCEEDED` for
`Heuristics.Limits.Exceeded.*` (the client throws SCAN_LIMIT: `HIGHLIGHT_SOURCE_SCAN_LIMIT`, no retry). The worker guard trigger
now needs an unexpired lease and bounded READY facts (real-Postgres spec in `highlight-worker-db-role.pg.spec.ts`).

**Second review (RV-L, 2026-12-03).** The guard trigger now classifies every lease write (claim, renewal, release), makes a
verdict a release and refuses a statement that changes more than one upload row (`highlight_worker_upload_statement_guard`);
it narrows the gap and does not close it (ADR-259 decision 16). `HIGHLIGHT_SOURCE_SCAN_LIMIT` is the code for a limit we
introduced (scanner size, clamd limits, a download over the scannable cap under a larger policy); it is not user-caused and
is translated in 13 locales. The sniffs take `moov`, `mdat`, `free`, `skip`, `wide`, `pnot`, `junk` as first atoms. Superseded
and stale private copies are removed (`removeSuperseded`, the loop's purge every 10 minutes). Live recordings: selectors
without `+`, no merge flag, `--max-filesize 1500M`, `RecordedVideoTooLargeError` and `LiveRunFatalError` end the run at once;
`RunWorker` does not count an unavailable scan as a failed poll (ceiling `WORKER_SCAN_UNAVAILABLE_CEILING_MS`, 10 minutes) and
ends the run at once on an infected input; `RecordedChunkSource` scans a clean file once. The entry-points guard test
(`tools/__tests__/upload-entry-points-scanned.test.mjs`) lists the recorded-video scan and checks that the scan call comes
BEFORE the enqueue, the write and the probe it protects (`before`).

**The scan endpoint** (`file-scan/`, `FileScanClient`): file-service `POST /api/v1/internal/files/scan`, Service auth,
body `{ filename, mimeType, contentBase64 }` (at most 15 MiB decoded; a fixed generic name; `audio/wav` for a chunk,
`application/octet-stream` for media because Live's own sniff already decided the family), `200 { clean: true }` the only pass,
422 a refusal, 503 (the scanner is the sole failing check) and every other answer, a malformed 200 or a 15 s timeout: no
verdict. One try, no retry on a live path; a warning at most every 30 s, category only. **Limits that follow:** a segment or
a segment above 15,000,000 bytes is refused as `TOO_LARGE`, never skipped. **A recording above that goes to the stream route**
(`FileScanClient.streamScan`, file-service `POST /api/v1/internal/files/scan-stream`, ADR-262 addendum; `LiveMediaGuardService.assertMediaFile`
sniffs first, then picks the route by size with `liveScanRouteOf`: JSON up to 15,000,000, STREAM up to 1,600,000,000, else `TOO_LARGE`).
It is sent with `node:http` from a file stream (a fetch with a stream body would be chunked, which file-service refuses), `Content-Length`
and `x-scan-size` from `lstat`, `x-scan-media-class`, a 10-minute deadline and 60 s idle while sending only (file-service is silent while it scans), no name; only `200 { clean: true }` passes; 422,
413 and 400 are refusals; 503 (`SCAN_BUSY`, `ANTIVIRUS_UNAVAILABLE`), a reset while sending and everything else are no verdict. One stream scan in
flight per process (`FILE_SCAN_STREAM_MAX_CONCURRENT`, a second is no verdict at once), the recording is sent again after 15 s
(`FILE_SCAN_STREAM_RETRY_MS`), and the 10-minute unavailable ceiling applies. Specs: `file-scan-stream.client.spec.ts` (a fake file-service on a real
socket, 400 MB streamed with bounded memory). Latency:
a chunk is about 190 KB (a 6 s chunk), one call every 6 s a session; a segment of a few MB is one call per segment, run one
after the other inside the poll; both are estimates, not measurements (the endpoint was not built when this was written).

**Deploy order:** file-service with the scan endpoint BEFORE live-service. An older file-service answers 404, which is "no
verdict": every browser chunk, segment and recording is refused (503). Highlight link downloads need only the worker and its
scanner (already deployed with ADR-259).

**Tests.** `upload-check/__tests__/highlight-source-scan.spec.ts` and `highlight-source-sniff.spec.ts` (a fake clamd on a
real socket, EICAR built from two halves), `media/__tests__/highlight-link-scan-acquire.spec.ts` (order, infected deleted,
scanner down retried and kept, no double scan, the cap), `app/__tests__/highlight-worker-graph.spec.ts` (the scanner is
wired), `file-scan/__tests__/` (client contract, guard, sniff), `sessions/services/__tests__/live-capture-scan.spec.ts`
(the real route over HTTP against a fake file-service on a real socket), `processing/workers/__tests__/live-media-scan-sources.spec.ts`.

**A failed Live run says why (2026-12-03, tests only, not seen on a running stack).** The run stores a `LiveRunFailureCode`
in `live_processing_runs.failure_code` (no migration) and the viewer gets status `FAILED` with it, at once on the stream
and on every heartbeat; before this the page kept saying "Analyzing". The codes:

| Code                      | When                                                                  |
| ------------------------- | --------------------------------------------------------------------- |
| `LIVE_RECORDED_TOO_LARGE` | yt-dlp skipped it above 1500M, or it is above the scan cap            |
| `LIVE_MEDIA_REJECTED`     | the safety scan refused it                                            |
| `LIVE_MEDIA_UNUSABLE`     | not media the server reads (sniff, or ffprobe after 30 polls)         |
| `LIVE_SCAN_UNAVAILABLE`   | no scan verdict for the whole 10-minute ceiling                       |
| `LIVE_SOURCE_UNREACHABLE` | the download or the playlist kept failing (30 polls)                  |
| `FAILED`                  | anything else, and every row written before these codes (admin lists) |

### Choosing the clips and writing their text (work package 7, 2026-11-29, tests on fakes only, no real model or Postgres)

The last engine package: with it every stage has exactly one handler (`selection/__tests__/highlight-stage-chain.spec.ts`
boots the real module and runs one job from QUEUED to COMPLETED over fake edges).

**CANDIDATES** (`window:N`, then `merge`) is plain code and calls no model. It groups what SCAN, TRANSCRIBE and OBSERVE
stored into moments (a cluster compares with its anchor only), cuts each to the user's clip length between sentences
(see "Where a clip is cut") and keeps at most `max(clips, min(clips x candidatesPerClip, maxCandidates))` (5 a clip, up to 150, by default; both are
optional Highlight policy settings, it was 3 and 60), the best of every 10-minute window first. Nothing observed means
`HIGHLIGHT_NO_CLIPS`.

After `merge`, CANDIDATES plans `look:N` units (phase 2, 8 candidates each, 2 at once) when a pick sees images: the worker
cuts each candidate's own 4x2 contact sheet (8 frames from its start to its end, 200 KB at most) out of the source asset
with the guarded ffmpeg wrapper, into `work/<job>/look-<key>/`. No model is called and nothing is charged; a look that
cannot be cut is skipped and the candidate is judged on its sweep sheet alone.

#### Where a clip is cut (2026-11-30, pieces and forced cuts 2026-12-01, ADR-247)

1. **TRANSCRIBE measures pauses.** file-service answers with text only (Gemini has no timestamps), so the stage
   measures the silences in the 16 kHz WAV it already sends: 20 ms frames, quiet relative to the chunk's own levels
   (narration over music never reaches a fixed level), at least 240 ms. Stored in
   `highlight_transcript_segments.pauses` (migration `20261130100000_highlight_transcript_pauses`, nullable; the worker's
   table grant covers it). No model call and no file-service change. The chunk then goes to speech-to-text in
   **pieces of at most 12 s** cut in the longest pause at least 5 s in (1.5 s overlap without one), one transcript row
   each: a piece edge is a second that is known, so a full stop near it is placed well. A unit is done when every
   piece was heard; on its last try a minority still unheard (a provider blocking the same words) is left as a gap.
2. **Sentences.** Each chunk's text is cut at its full stops and commas; each place is matched to a pause (monotonic
   match over expected second = share of letters over voiced time). A sentence edge is `clean` only where a full stop
   and a pause agree: the pause is at least 300 ms, within 1.2 s of where the neighbouring matches put it, and no
   clearly longer pause within 2 s went unused. A join of overlapping chunks is never clean (speech-to-text ends every
   piece with a full stop), nor is a join whose next piece starts in lowercase, has no full stop in a punctuated
   transcript, or has under 300 ms from word to word (1 s of silence always counts). A title or initial ("Dr.") ends
   nothing. Only a transcript without punctuation (under 20% of chunks with a full stop) is split at pauses of 700 ms
   or more. Captions, judges, copy and OBSERVE read these sentence lines too.
3. **The cut.** The start and end are chosen together, inside the user's length, only outside speech: sentence
   boundaries first, then measured silences and scene changes where nobody speaks (`SOFT`), then the aimed second when
   nobody speaks there (`HARD`). The aim is the setup, the moment and its reaction. A pause of 450 ms or more is
   preferred to a shorter one up to 3 s further away. When no pair fits, the cut falls at measured pauses (one real
   sentence edge where one fits), is marked as in speech and dropped while any clean proposal exists; only with no
   pause at all is it the raw aim.
4. **Outros and adverts.** A sign-off, sponsor read or request to subscribe, follow or visit (patterns in 13
   languages) is a part no clip may touch; in the last 15% of the video (at least 60 s, at most 5 minutes) it takes
   everything after it. The OBSERVE and judge prompts
   refuse them too, and two judges that are at least half of the panel flagging `AD_OR_SPONSOR` drop the candidate
   (`PROMOTIONAL`). One exception: a candidate that is the whole source (starts and ends within 1 s of its edges) is the
   user's own complete short video, so it is marked `WHOLE VIDEO` for the judges, who are told it is never
   `AD_OR_SPONSOR`, and `PROMOTIONAL` does not drop it. The quality floor still applies.

A transcript stored before the migration has no pauses: only the gaps between chunks count, as before.

**Measured (2026-11-30, [record](../qa-evidence/2026-11-30-highlight-sentence-cuts.md)).** Two 4 to 5 minute NASA
narrations: starts clean 6 of 6, ends 4 of 6; both bad ends are a real pause where speech-to-text wrote a full stop
and the script has a comma or semicolon. A 31:46 unscripted live show, judged by ear and captions: starts 7 of 10,
ends 6 of 10. People pause mid-sentence when they talk freely, and a full stop's second is only estimated inside a
29 s chunk. Speech-to-text also wrote fake running clocks ("00:04 seconds.") into 2 of its 79 chunks; they are now
removed.

**Short pieces (2026-12-01, [ADR-247](../13-adr/adr-247-highlight-speech-pieces-and-forced-cuts.md),
[record](../qa-evidence/2026-11-30-highlight-cuts-long-video.md)).** On the same live show, one moment a minute, edges
graded blind from the audio on each side: clean sentence breaks 62% to 71%, mid-sentence 25% to 21%, clips clean at
both ends 39% to 57%. Speech-to-text calls rise about 2.7 times, its cost about 16% (0.042 to 0.049 USD per source
hour at the 2026-11-30 rate card; up to about 62% on noisy gaming audio, where truncated replies are billed but not
recorded, ADR-247). Unscripted talk is better, not solved: the launch label stays.

**Five videos ([ADR-247](../13-adr/adr-247-highlight-speech-pieces-and-forced-cuts.md) amendment, 2026-12-01).**
`scripts/qa/highlight-cut-eval/` scores every edge offline against two local punctuation sources. Mid-sentence edges
with the estimated times: 17% to 23% on three clear talks, **52% on two fast multi-speaker panels**. Pause rules,
8 s pieces and a text-model filter did not help new videos; word-level timing did. Whisper word times cost too much
and the isolated worker cannot reach local speech, so the next step uses a forced aligner.

**Word times from the speech vendor (2026-12-24, media-tools slice, part T1).** file-service's `transcribe-chunk` for the Highlight
payer returns `words` (`{startMs,endMs,text}`, from the piece's start) when `gemini-transcribe-1` or Groq turbo answered.
`HighlightTranscribeManager` matches them to the stored text's own words (case and punctuation ignored, a short look-ahead,
at least `providerWordMinMatchPercent` of the spoken words found: a policy setting, default 80, 50 to 100, with a field in the admin policy editor) and stores the full stops they time in `word_stops`, for any language whose text
carries `. ? ! …`. A piece that has them skips the aligner below. With no `words` (a vendor without times, an older
file-service, words that do not fit, or `wordTimingEnabled` off) the piece takes the path described next, unchanged.
Log line, counts only: `vendor word times jobId=… seq=… withTimes=N/M stops=K`.

**Word timing by forced alignment (ADR-247 second amendment, built 2026-12-01,
[record](../qa-evidence/2026-12-01-highlight-word-timing.md)).** After a unit's pieces are heard, TRANSCRIBE aligns
each **English** piece that has a full stop between two words to its own audio, on the worker's CPU
(wav2vec2-base-960h int8 ONNX in the image; no provider call, no charge). The stops are stored in
`highlight_transcript_segments.word_stops` (migration `20261201220000`, nullable) and the sentence and pause
utilities split the row there; no cutter rule changed. Held-out mid-sentence edges **40.3% to 31.0%**, clips with none
39.9% to 53.4% (every video improves). Switch: `wordTimingEnabled` in the Highlight policy, absent = on. The model
runs in a child process with an empty environment, one piece at a time on one thread; any failure (no model, crash,
30 s a piece or 60 s a unit, other language) keeps today's behaviour. Log line, counts only:
`word timing jobId=… seq=… timed=N/M stops=K`.

**Real long jobs ([ADR-247](../13-adr/adr-247-highlight-speech-pieces-and-forced-cuts.md)).** 31:46 English and
98:34 Arabic sources completed with 10 clips each. A fake clock glued together ("00:0100:02…") is now removed, and a
clip tag that mixes two non-Latin scripts is dropped.

**Deploy:** `live-service` only (the migration runs at its start). The worker uses the same image, so recreate both.

**JUDGE** (`model:P:batch:N`, then `select`): the user's 3 to 5 picks score batches of 8 blind, each in its own order.
A pick qualifies with 90% of its own batches or all but one of them, so one provider error does not fail a paid job.
`select` is code: per-judge
percentiles, an absolute quality floor (median 5.5 of 10), no moment twice, variety caps that give way before a place is
left empty. Variety decides which clips are taken; their ranks follow the score, so "Best first" is true. The floor never gives way, so a job can end with fewer clips than asked. Vision picks get two images for each candidate of a batch (its sweep sheet and its close look, up to 16 a call) and their answers double as the frame check (`PASS`, `DISPUTED`, `UNAVAILABLE`; two rejections drop it).

**COPY** (`clip:R`): the first pick writes the title, description and one tags string in the job's output language.
Every link, address and @mention is removed. Each clip already has template text, so a failed or refused reply keeps it.
A clip the user edited is never written again.

**Money.** The call sizes are the ones the estimate priced (`contracts/constants/highlight-model-call.constants.ts`): judge
36,000 prompt characters, 8 images, 4,096 output tokens; copy 12,000 and 1,536. An unreadable or refused reply is not
asked for again, a pick that can no longer qualify is not called, and every call still goes through the approved-maximum
reservation.

| Symptom (log)                                                | Meaning and fix                                                                 |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| `shortlist jobId=… candidates=0` (LOG)                       | OBSERVE and the local detectors reported no moment; the job fails with NO_CLIPS |
| `selected jobId=… clips=n/m` (LOG), n below m                | Expected: the rest was below the quality floor, a duplicate or under quorum     |
| `frames missing for some candidates jobId=… sent=n/m` (WARN) | A sweep sheet is gone or over 300 KB; those clips cannot get a frame `PASS`     |
| Job fails with `HIGHLIGHT_MODEL_QUORUM`                      | Fewer than `minJudgeModels` picks finished their batches; read the unit errors  |
| `copy kept as the template text jobId=… clipId=…` (WARN)     | The first pick could not write; the template title and tags stay                |
| `a judge reported instructions in the video material` (WARN) | Possible prompt injection in speech or on screen; the reply is still only data  |

Not built: a juror proposal pass, a separate verify or rerank pass (neither is in the approved estimate), the upload
ranking (`uploadRank`) and a platform category classifier. Flags, the frame check and `HARD` cuts decide which clips
may upload by themselves.

### Clip captions: screened, corrected, short (2026-12-13, owner answers 1 to 4 and 11; built and unit-tested, not deployed)

Evidence: the first Fortnite clip (Egyptian Arabic, output Arabic) burned the raw speech-to-text. One piece was heard as
Azerbaijani and the translation step turned it into an Arabic sentence nobody said; four words lasted ten seconds.

Order inside RENDER's caption step (`render/managers/highlight-caption.manager.ts`): words, screen, correct, translate,
cut.

1. **Words.** The clip heard again by a better speech model when `HIGHLIGHT_CLIP_SPEECH_PORT` is provided
   (`HighlightClipSpeechPort.hearClip`, pieces of at most 12 s in source milliseconds, with optional `pauses` and
   `wordStops`); otherwise the stored transcript, exactly as before. `null`, an empty list, an exception or a reply
   that fails `highlightHeardPiecesSchema` all mean "use the stored transcript".
2. **Screen** (`highlightScreenPhrases`). A line is dropped, never translated, when it is unintelligible (fewer than two
   letters, or the undecodable character) or when its script is not the clip's spoken script (the script holding at least
   60% of the letters; Arabic, Persian and Urdu are one family). When no script holds 60% the clip really mixes scripts
   and only unintelligible lines go. A line already in the job's language, by the reported language or by its own script,
   makes no translation call.
3. **Correct** (one platform TEXT-chain call per clip through the model gateway, so the worker holds no key). Input: the
   heard lines, up to 3 lines of speech before and after the clip, the job title, the research glossary terms and
   entity names (40 terms, 48 characters each). The model may fix misheard words and spelling, or set `drop`. It may not
   translate, add or rewrite. Each item is checked: a line that was asked, once, no link or markup the heard line did not
   carry, a length of 0.5x to 1.5x of the heard line (plus 6 characters), and the spoken script. A broken item keeps the
   heard line (a line reported in another language than the clip's is dropped instead). More items than lines, or more
   than half dropped, is an invalid reply: one retry, then the heard lines are kept and the stored track says
   `correctionFailed` (unit DEGRADED, spec `captionCorrectionFailed`). A pause is not waited for. The clip always renders.
4. **Translate** only the lines not already in the job's language (unchanged: 3 tries, `translationFailed`).
5. **Cut** (`splitHighlightPhrase`). A sentence is cut into cues of at most 3 s: at the silences the transcript measured
   (`pauses`), and otherwise by the length of the words, an estimate that is right to about a word. A cue never starts
   before the words after a silence and never lasts more than 3 s. A track stored before this change is reused as it is, with its long cues.

Priced calls added per clip (platform-paid, covered by the render price, no effect on the user's approved maximum):
correction, 1 call per 60 lines (a three-minute clip is 1 or 2), at most 2 attempts each; the clip re-hear, 1 call per
clip on the admin's clip speech chain (priced by the other side of the port). Unchanged: translation, 40 lines a call.

### First real jobs (2026-11-30, local stack, real providers)

Five jobs ran to completion on NASA recordings of 4 to 5 minutes (one through archive.org in English, two through
YouTube in Arabic and English), about 2.5 minutes each; one cancel, one `docker restart` and one `SIGKILL` mid-job, and
one forced server failure. Evidence: [QA record](../qa-evidence/2026-11-30-highlight-real-video.md). There is **no
file upload**: a source is always a link.

Fixed because of them:

| Defect                                                                                       | Fix                                                                   |
| -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Captions showed a whole transcript chunk squeezed into its overlap with the clip             | `highlightSpeechWithin` keeps and times only the words inside the cut |
| Judges and copy got every speech line cut at 300 characters, with words from outside the cut | Same function; `HIGHLIGHT_SPEECH_LINE_MAX_CHARS` is 1,000             |
| A judge's reason claimed words said after the clip                                           | Speech before and after a candidate is labelled as not in it          |
| The clip's "why" named internal candidate ids                                                | `highlightWhyWithoutIds`, and the prompt forbids it                   |

What held: reservation and per-unit charges matched the estimate rules; analysis and each render were charged once
across both restarts; a cancel charged the analyzed block and the judge calls already made; no hold stayed open; a job
that failed with `HIGHLIGHT_DISK_UNAVAILABLE` did not count against the month; the sweeper removed a YouTube source
and its frames once the retention time passed (forced by moving `source_expires_at` back).

Still open after those jobs, and fixed in "Before switching on" below: Free could not finish a job, the job's figure
was above the wallet debit, and the pick list showed models the estimate would refuse. Also:

- ~~Cuts fall inside sentences~~ fixed the same day (see "Where a clip is cut" and
  [the sentence-cut record](../qa-evidence/2026-11-30-highlight-sentence-cuts.md)).
- ("Judged by" now hides the `models/` prefix.)
- In the dev container `docker restart` does not reach node (PID 1 is npm), so a restarted job waits for its 60 s lease.

### Before switching on (2026-11-30, owner decisions and pre-launch gaps)

**Free: ClawAI pays the picks.** A job whose pinned plan is `free` (`isHighlightPlatformPaidPlan`) sends judge and
copy calls to `HighlightPlatformPickManager`, which asks chat's internal generate with `platformPaid: true`: no wallet
hold, no daily token quota read or counted **by chat** (live holds and counts the user's daily tokens itself, ADR-257,
section "Highlight jobs use the daily token allowance"), nothing added to `charged_micro_usd`, and **any provider the Free plan
allows** (chat re-checks the pick on every call). Free picks are capped at `minPickedModels` (3). Before each dial the
pick is re-admitted (plan, exposure, own price, vision) and its maximum is reserved against the Free daily cap. No
failure pauses the job except an empty token window (`TOKENS`). Each dial writes a `highlight_provider_costs` row (`pick:<requestId>#<uuid>`), priced by
live-service from the reported tokens (chat names no cost); the replay record stores `charged 0` (chat keeps no replay
for these calls). The estimate asks a Free user for nothing.

What bounds the platform's spend on Free:

| Bound                      | Value (seed)                                                                                                                                 |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Per account                | 1 job a month (a job that failed because of our error does not count), 3 a day (all count), 1 at a time                                      |
| Per job                    | 15 minutes, 3 clips, 720p, 3 picks; each request id dialled at most 3 times, and again at most 3 times for a repair                          |
| All Free accounts together | their own daily cap (`platformFreeDailyBudgetMicroUsd`, 5 USD a UTC day); paid jobs never count against it                                   |
| All other jobs together    | `platformDailyBudgetMicroUsd` (20 USD a UTC day); Free use never counts against it                                                           |
| Probes                     | `probesPerUserPerDay` (60) a user a UTC day, 6 a minute                                                                                      |
| Counted, not reserved      | speech to text: checked against the cap before each call, its cost recorded after (calls in flight can pass it)                              |
| Not counted by any cap     | web search (research-service names no cost; at most 58 searches a job by default, `maxSearchesPerJob`). Failed speech calls are not recorded |

The table above and the paragraph before it were rewritten on 2026-11-30: a Free job's picks now go through chat
(see "Feature access" below).

**What users see as spent** is `walletChargeMicroUsd`: the total of the `CONSUMPTION` rows in auth's ledger under the
job's own hold ids (`POST internal/credit/job-debits`, `HighlightWalletChargeService`), the same debits the user's
credit history lists. Null means it could not be read. `chargedMicroUsd` (what counts against the approval, reserved
maximums included) is shown to nobody as spend; the admin list calls it "Counted toward approval".

**Other fixes.**

- chat answers HTTP 402 also for `PAYG_PRICING_UNAVAILABLE` (the meter could not check) and `PAYG_MODEL_UNPRICED`
  (we published no price). Both paused the job as `CREDITS`, which counts against the month if never resumed. They now
  retry (`HIGHLIGHT_BILLING_UNAVAILABLE`) or refuse the pick (`HIGHLIGHT_MODEL_NOT_PRICED`).
- A third 402, `PLAN_CALL_LIMIT_EXCEEDED` (one call is larger than the plan's per-call limit, ADR-197), also paused the job
  as `CREDITS`, so "The next step needs more credit" showed for an account with $50 (2026-12-05). More credit cannot fix
  it: `highlightRejectionResult` now refuses the pick with `HIGHLIGHT_MODEL_NOT_ALLOWED`. The auth-side cause (an
  administrator was limited while metering was off) is in the auth service guide.
- **YouTube storage rule** (Developer Policies III.E.4: stored API data is refreshed or deleted within 30 days). The
  channel id and name were already checked weekly and removed after 25 days. Uploaded video ids were kept 90 days
  unchecked. Now `highlight_publications.video_checked_at` is set when YouTube returns or lists the id; the uploader
  asks again after 7 days; a video YouTube no longer lists loses its id at once; an id unconfirmed for 25 days is
  deleted, also without `ENCRYPTION_KEY` (as are unverifiable channels). `video_id_removed_at` keeps the upload from
  ever being sent again; the reported visibility falls back to private. Migration
  `20261130200000_highlight_video_data_age` (two nullable columns; the worker has no grant on this table). A revoked
  grant's token is now destroyed after 6 days, inside the 7-day deletion rule (III.D.2).
- Consent: `consent_version` and `consented_at` were already stored; `consented_at` is now when the user accepted (the
  start of the sign-in), not when Google came back.
- Source probes per user per UTC day: policy `probesPerUserPerDay`, 60 when unset (`HIGHLIGHT_DAILY_PROBE_LIMIT`, 429;
  Redis `claw:highlight:probes:<day>:<user>`; an unavailable counter refuses).
- `POST /highlights/models/eligibility` (1 to 200 models, 30 a minute) answers the same admission as estimate and
  create; the picker shows only what it accepts, plan refusals locked.
- `GET /highlights/admin/policy` sends `bounds` (`HIGHLIGHT_POLICY_BOUNDS`, which the schema is built from).

### QA

Test corpus and runner for the owner's "more than 10 videos on different platforms" requirement:
[highlight-studio-test-corpus](../09-testing/highlight-studio-test-corpus.md) and `scripts/qa/live-highlight-studio.mjs`.
It stops with "Highlight Studio is not deployed here" (exit 2) until the routes exist. Evidence for the contracts:
`docs/qa-evidence/2026-11-29-highlight-contracts.md`.

### Results last 4 hours (ADR-249, 2026-12-01; 2 hours until 2026-12-02)

[ADR-249](../13-adr/adr-249-highlight-results-last-two-hours.md). Owner rule: results can be downloaded for 4 hours (2 until the owner raised it on 2026-12-02; the hours are the policy
value `resultRetentionHours`, migration `20261202160000_highlight_result_retention_four_hours`),
then they are wiped, and getting them again is a new job and a new charge.

- **Deadline.** The engine sets `highlight_jobs.clips_expire_at` = finish time + `resultRetentionHours` (1 to 168,
  default 2) of the job's **pinned** policy version, for every end: completed, partial, failed, cancelled, expired
  pause. `source_expires_at` of an ended job is never later than it. A paused job has no result deadline.
- **Refused from the deadline on** (rule: `contracts/utilities/highlight-result-retention.utility.ts`; ask it, never
  compare dates by hand): clip views (`EXPIRED`, no text, no renditions), research notes, clip text edits, media
  tokens and signed links (a token is never signed past the deadline), new uploads, retries, auto-upload, the next
  chunk of a running upload, and the "ready" notification. The owner gets 410 `HIGHLIGHT_RESULTS_EXPIRED`; another
  user still gets 404. Deleting stays allowed.
- **Wipe.** `HighlightResultWipeService` (`api` and `all`): at start, then every 30 s, 60 s Redis lock
  `claw:highlight:sweep:results`. Worst case about 30 s after the deadline, about 90 s after a replica died holding
  the lock. Order: one transaction blanks the database, then files, the job's clip folder, the replay buffer;
  `highlight_jobs.results_wiped_at` only when all succeeded. A failed job is retried every pass and never blocks the
  others. Only the API role writes `results_wiped_at`; the worker role has no grant on it.
- **A new column or table that holds generated text goes into `HighlightResultWipeRepository`** and into
  `highlight-result-wipe.pg.spec.ts`, which seeds every such column with a marker and fails if one survives while
  also checking that no money or audit row changed.
- **Never reuse a result across jobs.** A cache or dedupe keyed on the source would give an expired result back
  without a charge; charge keys and model request ids carry the job id.
- The work volume sweeper runs every 60 s; the clip-row sweeper (300 s) now removes only files of deleted clips.
- Migration `20261201150000_highlight_result_retention` (column, index, new policy version). Rolling the image back
  also needs a policy rollback: the older strict schema refuses `resultRetentionHours`.
- Worth knowing on call: `sweep expired results: N` is logged per pass that wiped something;
  `results of job <id> are not wiped yet` repeats until the cause (a file that cannot be deleted, Redis down) is fixed.

## Feature access, per-plan limits and the platform caps (2026-11-30)

Rule and contract: [ADR-242](../13-adr/adr-242-one-feature-access-rule-and-a-monthly-thread-allowance.md).
`allowed = platformOpen AND (isAdmin OR (role has the permission AND plan state == ENABLED))`; `platformOpen` is
`featureEnabled` for Live and `featureEnabled` without `killSwitch` for Highlight Studio. It gates **new work only**.
Every route and its gate is listed, and checked against the controllers, in
`src/modules/access/__tests__/route-gates.spec.ts`.

**Refusals** (`{ message, errorCode, reason }`): `FEATURE_NOT_PERMITTED` and `FEATURE_NOT_IN_PLAN` (403,
`reason` `ROLE` | `PLAN_LOCKED` | `PLAN_HIDDEN`), `FEATURE_PLATFORM_CLOSED` (403, administrators too),
`FEATURE_ACCESS_UNAVAILABLE` (503: auth-service did not answer; never a 403, never a default plan). An auth-service
that does not send `featureAccess` yet reads as `HIDDEN`, so deploy auth first.

**Live.** `LiveAccessService` asks auth on resolve, session create, approve-credits, language or mode change and
Enhance (a replay of a stored enhancement needs nothing). A running session (heartbeat, browser audio) uses an answer
at most 15 s old; when auth cannot be asked, the last good answer holds for **at most 5 minutes**, then heartbeat and
audio answer 503 (the reaper detaches the silent session after 30 s). A heartbeat that finds access gone detaches the
session with reason `ACCESS_REVOKED`, settles what was delivered, and answers 200 with state `DETACHED` and
`accessReason`. History, events, export, delete, close and the beacon close ask nothing.
`GET /live/config` answers `{ featureAvailable, accessAllowed, reason, limits }` to a denied caller too, and 503 when
it cannot check. The 403 `FEATURE_PLATFORM_CLOSED` replaces the former 503 `LIVE_DISABLED` for the feature switch;
the kill switch still answers 503 `LIVE_DISABLED`.

**Bug fixed.** A failed plan lookup used to price a block under the policy's default plan (0 free seconds), so an auth
outage turned a Free user's included minutes into "credits required". The plan now comes from the same cached answer
(at most a minute old, or the last good one for 5 minutes); an unknown plan settles nothing (`DEFERRED`, the seconds
stay pending) and `GET /live/usage` answers 503. Seconds still pending when such a session closes become an owed
charge, priced once the plan can be read ("Waiting is free, and delivered usage is always collected").

**Per-plan Live limits** (policy plan rows, both optional): `recordedVideoMaxSeconds` (0 to 43,200; 0 = no recorded
videos) and `maxConcurrentSessions` (1 to 100). Absent means the platform-wide `recordedVideoMaxSeconds` and
`maxSessionsPerUser`, so an older policy changes nothing. A platform-wide recorded length of 0 turns recorded videos
off for everyone. A plan capped **below** the platform-wide length also refuses a video whose length the site does not
report. The session limit is checked again inside the insert, under a per-user advisory lock.

**Live policy.** `PUT /live/admin/policy` takes `baseVersion`; a stale one is a 409 `POLICY_CONFLICT` and writes
nothing (checked under a lock; optional for one release). `twitchClientId` (letters and digits, 64 at most) replaces
`LIVE_TWITCH_CLIENT_ID`; absent or empty falls back to the env value for one release. The Live schema is not strict:
an older image ignores the new keys, and a policy it publishes drops them.
`GET /live/admin/users/:userId/usage` (`ADMIN_LIVE_MANAGE`): plan, decision, plan limits, open sessions, this month's
charges and the last 12 months of free and paid seconds. `planKnown: false` with null fields while auth is down.

**Highlight policy keys, and why a rollback needs care.** `platformFreeDailyBudgetMicroUsd` (default 5,000,000) and
`probesPerUserPerDay` (default 60, 1 to 10,000) are **optional**, because the policy schema is strict: an older image
refuses a version that carries a key it does not know, and the feature then fails closed. So nothing writes them: not
the seeder, not an upgrade. The admin view sends `defaults` and `bounds.added`. Set them only after this release is
there to stay; before rolling live-service back past it, publish (or roll the policy back to) a version without them.

**Retiring `plans[slug].enabled` (safe order).** The code reads both: the plan state from auth, and the old flag, which
can only refuse. So there is no order in which a plan opens by itself. (1) For every plan whose policy row has
`enabled: false`, set the plan's Highlights state to `LOCKED` or `HIDDEN` in the plan editor. (2) Publish a policy with
every row `enabled: true` (`defaultPlan` stays `false`: a slug with no row has no price). The key stays in the schema;
a later release removes it.

**Two daily caps on the platform's spend.** Each platform-paid model call first **reserves** its maximum as a
`highlight_provider_costs` row, under a per-bucket advisory lock, then replaces it with what it cost. The bucket is
the job's pinned plan: `free` jobs against `platformFreeDailyBudgetMicroUsd`, every other job against
`platformDailyBudgetMicroUsd`, so **Free use never stops a paid job**. A crash leaves the maximum counted. The cap
read is the active policy's. Speech-to-text is counted in the same buckets (`free_job`, migration
`20261130300000_highlight_free_budget`) and checked before each call, not reserved. Web search has no known cost and
is not counted. `GET /highlights/admin/overview` adds `freeProviderCostTodayMicroUsd`.

**Free picks go through chat** (`platformPaid: true` on `POST /internal/chat/generate`, surface `HIGHLIGHT_MODELS`).
Refusals asking again cannot change end the pick (not allowed, ended trial, no own price, not vision, retired model,
too large). Everything else is retried and never pauses; an older chat answers 400 `VALIDATION_FAILED` before dialling.
A 200 without `platformPaid: true` is not used and counts as unknown cost. **chat must be live before or with
live-service; roll live back before chat.**

**YouTube waits for keys.** `PUT /highlights/admin/youtube-app` takes `clientId`, a write-only `clientSecret` and
`enabled` (`redirectUri` optional; only the server's own is accepted). `GET` returns the exact `redirectUri` to copy,
`configured`, `state` (`NOT_CONFIGURED` | `DISABLED` | `READY`), `missing` (`ENCRYPTION_KEY`, `CLIENT_ID`,
`CLIENT_SECRET`, `REDIRECT_URI`) and `uploadsEnabledByPolicy`. Until it is configured every publishing route answers
`HIGHLIGHT_YOUTUBE_NOT_CONFIGURED` and the availability is `NOT_CONFIGURED`, also while the policy's `uploadsEnabled`
is still false. Uploading needs both the app `enabled` and the policy's `uploadsEnabled`.

**Admin per-user Highlight usage:** `GET /highlights/admin/users/:userId/usage` (`ADMIN_HIGHLIGHTS_MANAGE`): plan,
decision, plan limits, jobs this month and in 24 hours, active jobs, stored clip bytes, probes today, the platform's
known cost this month and the last 20 jobs without title, URL or transcript.

## Admins choose platform models; the server checks the choice (2026-12-01, rules/71)

Covers the three Live chains (`summaryModelChain`, `visionModelChain`, `councilModelChain`) and the two Highlight
Studio chains (`platformModelChains.vision`, `.text`). Rule:
[rules/71](../../rules/71-admins-choose-models-from-the-shared-picker.md).

- **Request style.** Derived from the connector by `platformModelApiStyleFor` in `@claw/shared-types` (`GEMINI` →
  `OPENAI_COMPAT`, `OLLAMA` → `OLLAMA`). Both model clients (`LiveModelClient`, `HighlightPlatformModelClient`) dial by
  it, so a stored wrong style (production held `GEMINI` with `OLLAMA`) is dialled correctly as soon as this ships. The
  stored `style` is used only for a connector the table does not name.
- **Save guard.** `modules/model-choice/PlatformModelChoiceService`, used by `LivePolicyAdminService` and
  `HighlightPolicyAdminService`. A save refuses: any entry whose style is not the connector's; a **new or changed**
  entry on a connector no client dials, a media generator, or a pair connector-service does not offer
  (`models/validate-exposed`); a new frame-chain entry whose catalog row has no `IMAGE_INPUT` (`models-snapshot`).
  An entry the active version already holds in the same chain is not asked about, so a reorder or a corrected style
  is no change. A rollback is held to the style check only.
- **Catalog down.** A new or changed entry gets 503; unchanged entries save normally, so every other setting (the
  emergency stop included) can still be saved.

| Refusal            | Highlight code                          | Live code                          | Status |
| ------------------ | --------------------------------------- | ---------------------------------- | ------ |
| Wrong style        | `HIGHLIGHT_POLICY_MODEL_STYLE_MISMATCH` | `LIVE_POLICY_MODEL_STYLE_MISMATCH` | 400    |
| Not offered        | `HIGHLIGHT_POLICY_MODEL_UNKNOWN`        | `LIVE_POLICY_MODEL_UNKNOWN`        | 400    |
| No image input     | `HIGHLIGHT_POLICY_MODEL_NOT_VISION`     | `LIVE_POLICY_MODEL_NOT_VISION`     | 400    |
| Catalog unreadable | `HIGHLIGHT_POLICY_CATALOG_UNAVAILABLE`  | `LIVE_POLICY_CATALOG_UNAVAILABLE`  | 503    |

The body is `{ message, errorCode, errors: [{ field, message }] }`; `field` names the entry
(`platformModelChains.vision.0.style`, `summaryModelChain.1`). The Highlight 503 carries no field list.

- **Wiring.** `HighlightPolicyAdminService` is provided by `HighlightAdminModule` (API only), no longer by the
  `@Global()` `HighlightPolicyModule`: the key-less highlight worker loads that module, and the guard's catalog client
  sends the inter-service token. `highlight-worker-graph.spec.ts` fails if the worker constructs it.
- **Deploy order.** No migration and no seed change. live-service, then the frontend (an old frontend can still save;
  it only loses the translated refusal text).

## The pinned request uses a fresh connection (ADR-245, 2026-12-01)

`pinnedGet` now sets `agent: false` when it dials itself. With the default agent, Node 24 could hand it a kept-alive
socket another client had opened for the same host and port, without calling the pinned lookup (reproduced, spec in
`common/utilities/__tests__/common-utilities.spec.ts`). The highlight worker tunnel path is unchanged.

## Picks that see images (2026-12-01)

No pick has to read images. `minVisionModels` may be 0 to 5, is seeded 0, and stays editable on the admin policy
page; a number above 0 is enforced as before (`HIGHLIGHT_MODEL_NOT_VISION`).

What changes with fewer than 2 seeing judges (nothing else in the engine does):

| Part        | Behaviour                                                                                               |
| ----------- | ------------------------------------------------------------------------------------------------------- |
| JUDGE       | A pick that cannot see gets no image; it judges from the speech and the platform vision chain's notes   |
| Scoring     | Unchanged: frames are not part of the score                                                             |
| Quorum      | Unchanged: counted by finished batches                                                                  |
| Frame check | `verification = UNAVAILABLE`, the candidate is kept. It drops only on 2 rejections from judges that saw |
| Estimate    | Images are priced only for the picks that will be sent them                                             |
| Auto-upload | Takes only `verification = PASS`, so none of these clips uploads by itself; manual upload is unchanged  |

**Migration `20261201090000_highlight_vision_picks_optional`.** A stored 2 would have kept blocking Start, and a seeder
never edits an existing row. The migration publishes a new active version, a copy of the active one with
`minVisionModels` 0, only when the active value is exactly 2 (the old seeded default). It runs once, under the same
advisory lock as an admin save; `createdBy` is null and the note says what it did. Chosen over treating the stored
value as advisory, which would have left an admin field that does nothing. Test on real Postgres:
`policy/__tests__/highlight-vision-picks-migration.pg.spec.ts` (`HIGHLIGHT_PG_SPEC_OWNER_URL`, throwaway database).

**Deploy:** `live-service` and `highlight-worker` together (one image). An older image refuses a version that holds
0 (its lower bound is 2), so after an image rollback, roll the policy back to the previous version on the admin page.

## Chat link analysis (ADR-271, 2026-12-04)

Module `modules/media-links`, API role only. Both routes need `Authorization: Service <INTER_SERVICE_AUTH_TOKEN>`;
nginx answers 404 for `/api/v1/internal/`. Always 200 for a well-formed request: a failure is a code in the body.
Decision: [ADR-271](../13-adr/adr-271-chat-reads-and-watches-public-platform-links.md).

| Route                                | Body                                                     | Answer                                                 |
| ------------------------------------ | -------------------------------------------------------- | ------------------------------------------------------ |
| `POST internal/media-links/describe` | `userId`, `urls` (1 to 3), `preferredLanguages` (0 to 5) | one item per link: description and captions, or a code |
| `POST internal/media-links/fetch`    | `userId`, `url`, `maxDurationSeconds`                    | `fileId`, `durationSeconds`, `title`, or a code        |

`fetch` of a post with no video stores its one public picture (10 MB, JPEG/PNG/GIF/WebP, 3 redirects) and answers
`durationSeconds: 0`. Same daily cap, slot and kill switch as a video. `maxDurationSeconds: 0` asks for a picture
only. Captions are scanned before they are read. The stored file carries `provenance` (`origin: platform`, the platform, a
hash of the watch URL), so what is made from it is still platform media.

An item has an empty `transcript` only when the platform lists no usable track, or the track was read and holds no
words (or came only in a format that cannot be read). A listed track that could not be read fails the item instead
(with an optional `description`: title and description from the page read, empty `transcript`), so chat can still
answer from that text but downloads and charges nothing: `TIMEOUT` (12 s an attempt, one retry, inside the 27 s deadline),
`BLOCKED_BY_PLATFORM` (refused, not retried), `UNSAFE_FILE` (scan or content refusal), `UNAVAILABLE` (empty run or
no scan verdict). The log line is `captions could not be read (CODE)`.

| Code                  | Meaning                                                                          |
| --------------------- | -------------------------------------------------------------------------------- |
| `UNSUPPORTED_LINK`    | Not on the platform registry. No network request was made.                       |
| `BLOCKED_BY_PLATFORM` | Sign-in wall, bot check, region or rate limit. Suggest an upload.                |
| `NOT_PUBLIC`          | Private, members only, age or payment gate.                                      |
| `LIVE_STREAM`         | Live, upcoming or still being processed.                                         |
| `TOO_LONG`            | Longer than the caller's limit or 1800 s; nothing was downloaded.                |
| `TOO_LARGE`           | Over 50 MB at 480p, or the run passed its byte cap.                              |
| `LIMIT_REACHED`       | Daily cap (200 describes, 20 fetches, 500 MB stored) or too many runs of theirs. |
| `UNSAFE_FILE`         | The scan or the content check refused a file.                                    |
| `TIMEOUT`             | The step passed its time limit.                                                  |
| `UNAVAILABLE`         | Everything else: switched off, scanner or Redis down, busy, unreadable, removed. |

Operations: kill switch `chatMediaLinksEnabled: false` in the active Live policy (admin policy API; a replica reads it
within the policy cache time). Logs show the host and the code only. `egress guard refused N internal destination(s)`
(WARN) means a link led inside our network and was refused. Temp folders are `claw-media-link-*` under the system temp
directory and are removed after every request. A fetch holds up to about 70 MB of memory while it uploads the file to
file-service.

**Ticket for a system-side failure (2026-12-15, ADR-305).** The finished-event outbox (API role; the worker role has no broker client, ADR-237) also publishes `highlight.job_failed` for a FAILED job whose code is on our side. audit-service files one system ticket per job (`highlights-generation:<jobId>`). A user-side failure publishes nothing; a publish error is logged and never changes the job.

## Platform media as a file (ADR-320, 2026-12-22)

`POST /api/v1/internal/platform-media/deliver` (service token, chat-service only):
`{ userId, url, format: mp3 | m4a | mp4, rightsConfirmed, language }`. It always answers with `ok`: the stored file with its
origin and a `summarySource` for chat's summary, or a `code` with a sentence in the user's language and the limit.

Order: switches and rights, link registry, daily count, length, download, scan, ffmpeg, check of the result, store. Links, address
guard, download and scan are those of [chat link analysis](#chat-link-analysis-adr-271-2026-12-04). It never logs in, sends cookies
or uses the paid fetch of ADR-302, and storing starts no paid transcription.

Codes: `DISABLED`, `FORMAT_OFF`, `RIGHTS_NOT_CONFIRMED`, `UNSUPPORTED_LINK`, `BLOCKED_BY_SITE`, `NOT_PUBLIC`, `LIVE_STREAM`,
`DOWNLOAD_DISABLED`, `TOO_LONG`, `TOO_LARGE`, `LIMIT_REACHED`, `STORAGE_LIMIT_REACHED`, `UNSAFE_FILE`, `NO_AUDIO_TRACK`,
`NO_VIDEO_TRACK`, `VERIFY_FAILED`, `BUSY`, `TIMEOUT`, `UNAVAILABLE`.

| Setting (`platform-media.`)                         | Default       | Bounds            |
| --------------------------------------------------- | ------------- | ----------------- |
| `enabled`, `mp3Enabled`, `m4aEnabled`, `mp4Enabled` | on            |                   |
| `maxVideoSeconds` / `maxAudioSeconds`               | 60 / 300      | 5 to 1,800        |
| `maxVideoBytes` / `maxAudioBytes`                   | 25 MB / 15 MB | 1 to 50 MB        |
| `maxVideoHeight`                                    | 720           | 144 to 1,080      |
| `concurrency`                                       | 1             | 1 to 4            |
| `timeoutMs`                                         | 120,000       | 10,000 to 170,000 |
| `perUserPerDay`                                     | 20            | 0 to 500          |

They are on the admin settings screen under `/api/v1/live/admin/tunable-settings` and apply from the next request. The Live policy
switches `chatMediaLinksEnabled` and `youtubeDownloadEnabled` also turn it off. Tables: `TunableSetting`,
`TunableSettingHistory` (migration `20261222180000_live_tunable_settings`).

Deploy file-service first: an older one refuses the origin field, and the answer is `UNAVAILABLE`. Tested with one real public
19-second clip; every other platform with a fake downloader. Not deployed.

## Model prices are read in batches

The judge list (`POST /highlights/models/eligibility`), the estimate and the create call read the
prices of their models with one `POST internal/router-models/costs/snapshots` per 200 models
(`HighlightModelRateClient.prime`). One request per model took 4 to 6 s for 200 models. When the
batch route cannot answer, each price is asked alone as before, so the services roll in any order.

## Models bought credit opens (2026-12-30)

Highlight model admission asks the shared `isCostClassOpen`, so a model the user's bought credit pays for is accepted
(ADR-350).

Pick admission never uses a model only bought credit opens, because it cannot tell who pays (ADR-350).
