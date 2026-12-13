# Plan: a paid fetch service for YouTube links our server is refused on (Highlight Studio)

- Status: PLAN ONLY (2026-12-13). No code written, nothing committed. Waiting for the owner's "go".
- Scope: Highlight Studio link jobs, YouTube links only.
- Owner request (2026-12-13): try our server first; when YouTube refuses it, use the paid download API; the API key and
  the quality are set from the Highlight admin settings; pick the lowest quality the models really need.

## 1. What this changes, in one paragraph

Today a YouTube link that YouTube refuses from our server address ends as "blocked, upload the file instead". After
this change the same link still becomes a job: our own probe and download run first, exactly as now, and only when
they are refused does live-service ask an outside service (Apify) for the video's title and length, and then for a
temporary download link. The file is downloaded from that service's server, virus-scanned and checked like any other
link download, and the rest of the pipeline is unchanged. The feature is off until an admin enters a key and turns it on.

## 2. Facts this plan stands on

Measured on 2026-12-13 with the owner's key (total spend about $0.006 of the $5 free credit):

| What                                                | Result                                                                                                                         |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Download actor `coder2077/youtube-video-downloader` | flat $0.00169 per download + $0.00005 per run, **the same at every quality and length**                                        |
| Qualities it accepts                                | 144p, 240p, 360p, 480p, 720p, 1080p (also 1440p, 2160p, mp3, m4a)                                                              |
| 19 s video at 144p                                  | link in 7 s; 0.5 MB file, valid MP4                                                                                            |
| 15 min video at 144p                                | link returned; 18 MB downloaded in 17 s                                                                                        |
| The link                                            | on the vendor's own host, signed, valid about 5 minutes                                                                        |
| What the answer lacks                               | **no length** (`duration: null`)                                                                                               |
| Vimeo link                                          | refused: YouTube only                                                                                                          |
| Two live streams                                    | refused (`download.failed`): **no live support**                                                                               |
| Metadata actor `apidojo/youtube-scraper`            | $0.0005 per video; title, length (904 s for the 15 min video, correct), `isLive`, `isPrivate`, format heights; answered in 6 s |

Read in the code and the records:

- **The block hits the link check first, not only the download.** ADR-237's addendum of 2026-12-02 counted
  `HIGHLIGHT_SOURCE_SERVER_BLOCKED` on link checks in production. The check, the worker's PREFLIGHT check and the
  download all need the same YouTube answer. A download fallback alone would never be reached: with no length there is
  no plan limit and no price ([ADR-273](../../13-adr/adr-273-highlight-measures-a-missing-length-before-pricing.md)).
  So the plan needs the metadata call too. It uses the same key.
- **The models never see more than 320x180.** SCAN decodes at `scale=320:-2`; the frame sheets are 4x4 cells of
  320x180 (`highlight-scan.constants.ts`, `HIGHLIGHT_SWEEP_SHEET_LAYOUT`). No model gets audio, video or a link.
- **The clips are cut from the same file.** The Full-HD output tier needs a source with a short side of 1000 or more;
  anything smaller renders in the 720 tier.
- **Secrets.** The Highlight worker holds no platform secret and has no route out except the public-only
  `highlight-egress` proxy. Every keyed or paid call is made by the API role through the worker gateway
  (`highlights/gateway`). A sealed admin secret already exists in this service: the YouTube OAuth app
  (`HighlightYoutubeAppConfig.clientSecretCipher`, `HighlightYoutubeSealerService`, `GET/PUT highlights/admin/youtube-app`).

## 3. The quality answer

| Source | Size      | For the models                                                                    | For the clips the user gets                          |
| ------ | --------- | --------------------------------------------------------------------------------- | ---------------------------------------------------- |
| 144p   | 256x144   | **Too low.** Smaller than one 320x180 cell, so every cell is enlarged and blurred | very soft                                            |
| 240p   | 426x240   | Enough: covers the cell                                                           | soft                                                 |
| 360p   | 640x360   | Enough, with margin                                                               | soft (enlarged to the 720 tier)                      |
| 720p   | 1280x720  | Same as 360p for the models                                                       | sharp at the 720 tier                                |
| 1080p  | 1920x1080 | Same                                                                              | Full HD, but long videos can pass the 2 GiB link cap |

**Decision proposed: default 720p, admin choice of 360p, 480p, 720p or 1080p. 144p and 240p are not offered.**
The vendor charges the same for every quality, so a lower quality saves no money. It only saves our own download
time and disk, and it costs clip sharpness. The value in force is never above the policy's `maxSourceHeight`
(the media check refuses a taller file).

## 4. Goals, non-goals, anti-goals

- Goals: a refused YouTube link still makes a job; our server is always tried first; the key, switch, quality and caps
  are admin settings; the spend is capped and visible; nothing weakens the scan or the worker's isolation.
- Non-goals: Live (the service refuses live streams), chat's link watching, other platforms (YouTube only), proxies,
  cookies, accounts, browser-side download. Uploading a file stays the sure path.
- Anti-goals: the key in an env file, a log, the worker or the browser; a paid call when our own attempt would have
  worked; a paid call while `youtubeDownloadEnabled` is off; a file used before ClamAV cleared it.

## 5. Approaches considered

1. **API role resolves, worker downloads (chosen).** The API role holds the sealed key and calls the vendor; the worker
   gets only a short-lived link and fetches it through its existing egress guard. Fits the "worker holds no secret"
   rule and the gateway pattern already used for speech, search and models.
2. **API role downloads the file and hands it to the worker.** Refused: media bytes in the API container before a scan
   (rule 73, the same reason ADR-273 refused LinkedIn).
3. **The egress proxy resolves.** Refused: puts a secret and vendor logic into the network boundary container.
4. **Google's YouTube Data API for the title and length.** Free and official, but a second key, and it ties Google's
   API directly into a download flow Google has said it does not approve (ADR-272 item 8). The Apify metadata actor
   costs $0.0005 and needs no second key. Kept as the documented alternative if that actor disappears.

## 6. Design

### 6.1 Settings (one new card on the admin Highlight page, next to the YouTube app card)

New singleton table `highlight_source_fetch_config` (row id `singleton`), same shape and rules as the YouTube app row:

| Field                   | Default | Bounds              | Note                                                                                            |
| ----------------------- | ------- | ------------------- | ----------------------------------------------------------------------------------------------- |
| `enabled`               | false   |                     | off until an admin turns it on                                                                  |
| `apiTokenCipher`        | null    |                     | sealed with `ENCRYPTION_KEY`, bound to the row; **write-only**: the API answers `hasToken` only |
| `quality`               | 720     | 360, 480, 720, 1080 | capped by `maxSourceHeight` at run time                                                         |
| `maxAttemptsPerJob`     | 2       | 1 to 5              | paid download links one job may ask for                                                         |
| `maxCallsPerDay`        | 300     | 0 to 100000         | all paid calls of the platform in a UTC day (about $0.66 a day at the default)                  |
| `requestTimeoutSeconds` | 120     | 30 to 300           | wait for the vendor's answer                                                                    |
| `updatedBy`, timestamps |         |                     | every change is audit-logged like the YouTube app row                                           |

- Routes: `GET` and `PUT highlights/admin/source-fetch` (admin only, zod-validated, server-side bounds), and
  `POST highlights/admin/source-fetch/test` which calls the vendor's account endpoint and returns only the plan name
  and the monthly credit left (a fixed field list; the vendor's raw answer holds other secrets and is never returned
  or logged).
- A second small table `highlight_source_fetch_days` (day, facts calls, link calls) is the daily counter and what the
  card shows as "used today".
- Rule 76: every number above is an admin-editable, audited value with a seeded default and bounds. The actor names
  and the vendor's hosts are constants marked `// invariant(provider-limit)`: another actor has another input and
  output shape, so swapping it is a code change. No new env var. live-service has no settings registry yet (that is
  a separate backlog item), so these values live on the row, as the Highlight policy's numbers do.

### 6.2 Where the fallback runs (YouTube links only, three places)

It fires only after our own attempt ended with `HIGHLIGHT_SOURCE_SERVER_BLOCKED`, `HIGHLIGHT_SOURCE_RATE_LIMITED` or
`HIGHLIGHT_SOURCE_TIMEOUT`, only when the feature is on with a key, and never when `youtubeDownloadEnabled` is off.

1. **The link check (API role, `HighlightSourceProbeService`).** Own probe with today's retries. On a block: the
   metadata call. A live, private or missing video is refused with the existing codes. The plan's length limit and the
   price use the returned length. The answer's video id must equal the id in the link.
2. **PREFLIGHT (worker).** Own probe. On a block: new gateway route `sourceFacts`; the API role checks the running job
   and its lease, makes the metadata call and returns the length. The disk reservation uses the length and the format
   sizes the answer states, else the length times a fixed rate for the chosen quality.
3. **ACQUIRE (worker).** Own download. On a block: new gateway route `sourceLink`; the API role checks the job, the
   lease, the per-job count and the daily cap, calls the download actor with the quality in force, checks the returned
   video id, and returns the link and the file extension. The worker fetches it **at once** (the link lives about five
   minutes) through the injected `EGRESS_UPSTREAM`: https on 443 only, at most two redirects, each asked of the guard
   again, a stated size above the link cap refused before a byte is read (then one step down in quality, counted as
   the next attempt), the byte cap and the 180 s stall watchdog while streaming, into `download.part-<generation>/`,
   kept as `source.<ext>`. From there nothing changes: `HighlightSourceScanService.scanDownloaded` (ClamAV), the sniff
   and ffprobe media check, then SCAN.
4. **Held to the length.** As for ADR-273's measured hosts, ACQUIRE refuses a file longer than the stated length plus
   the completeness tolerance (`HIGHLIGHT_SOURCE_UNSUPPORTED`); a shorter one is already `HIGHLIGHT_SOURCE_INCOMPLETE`.
   A vendor that returns another video cannot be underpriced.
5. **When the fallback also fails** (vendor error, timeout, expired link, cap reached, counter unreadable): the job or
   the check ends with the original blocked code, as today. No new user-facing error, no extra retry loop.

### 6.3 Money

- Per refused video: about $0.0005 (check) + $0.0005 (PREFLIGHT) + $0.0017 (download) = **about $0.003**.
- The platform pays; the user's price does not change (proposed, see section 11).
- Ceilings: `probesPerUserPerDay` (existing), `maxAttemptsPerJob`, `maxCallsPerDay`. A counter that cannot be read
  means no paid call (fail closed).

### 6.4 Security pass (rule 69) and scanning (rule 73)

| Threat                               | Answer in the design                                                                                                                                   |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Key leak                             | sealed at rest, write-only route, API role only, never in a log, an error, the worker or the browser; a spec asserts the GET and the logs carry no key |
| The vendor link points inward (SSRF) | the worker can only reach it through the public-only, address-pinning egress guard; https only; redirects re-asked                                     |
| The signed link leaks                | only its host is logged, never the full address                                                                                                        |
| A hostile file                       | same ClamAV, sniff, ffprobe whitelist and byte cap as every link download; refused when the scanner is down                                            |
| A different or longer video          | video id check in the API role; length check at ACQUIRE                                                                                                |
| Burning platform money               | own attempt first; per-user probe limit; per-job and per-day caps; fail closed                                                                         |
| Vendor slow or down                  | one bounded wait, then today's blocked answer                                                                                                          |
| Privacy                              | the vendor receives the video address only: no user id, email or address of ours                                                                       |
| Worker isolation                     | unchanged: no new network member, no new secret; `highlight-worker-network.test.mjs` stays as is                                                       |

Rule 73: the new fetch is one more byte path into the worker. It gets its own row in
`context/upload-entry-points.md` and in `tools/__tests__/upload-entry-points-scanned.test.mjs`, with
`scanDownloaded` as its scan site.

### 6.5 Decisions this reverses (recorded in the new ADR-302)

- ADR-237 addendum 2026-12-02: "never goes around the bot check; no proxy, residential pool, ...".
- [ADR-272](../../13-adr/adr-272-highlight-big-uploads-are-scanned-in-windows-and-more-limits-are-settings.md) item 9
  (2026-12-05): "no proxy, cookie, login or token fallback is planned".
- What stays true: no cookies, accounts, logins, proxies or PO tokens of our own. What is new: an outside service
  fetches the video and we download its file. The Terms of Service risk the owner accepted in ADR-272 item 8 stays the
  owner's; the `youtubeDownloadEnabled` switch still turns everything off at once.

## 7. Files (by slice; names follow the existing folders)

**Slice 1: settings backend** (`apps/claw-live-service`, `packages/shared-types`)

- `prisma/schema.prisma` + one migration: the two tables; the worker gets no grant on either.
- New folder `src/modules/highlights/source-fetch/`: `constants/`, `types/`, `schemas/` (zod), `repositories/`
  (config, day counter), `services/` (config read/write with sealing, admin test call), `controllers/`
  (admin routes), `clients/` (the vendor HTTP client: facts, link, account), `utilities/` (quality in force,
  answer parsing), module file, specs beside each.
- The sealer: reuse `HighlightYoutubeSealerService` by moving it to `highlights/shared/` under a neutral name
  (two users now); its specs move with it.
- `packages/shared-types`: the admin request and response types.

**Slice 2: admin UI** (`apps/claw-frontend`)

- `components/admin/highlights/admin-highlight-source-fetch.tsx` (the card: switch, key field that never shows the
  stored key, quality select, three numbers, "Test" button, "used today"), a hook under `hooks/admin/highlights/`,
  the query and mutation in the existing admin Highlight API layer, constants, types, and the text in all 13 locales.
- TSX holds components only; no model is chosen here, so rule 71 does not apply.

**Slice 3: the link check falls back** (`apps/claw-live-service`)

- `HighlightSourceProbeService`: the fallback branch behind a small `HighlightSourceFetchFactsService`; specs for
  blocked, live, private, id mismatch, feature off, cap reached, vendor error.

**Slice 4: worker and gateway**

- Gateway: paths, schemas, two routes on `highlight-worker-gateway-internal.controller.ts`, a
  `highlight-gateway-source-fetch.manager.ts` (lease, counts, caps), counter names.
- Worker: gateway client methods; `highlights/media/` gets a `highlight-fetch-download.manager.ts` (the egress fetch)
  behind the media tool port; `highlight-preflight-stage.service.ts` and `highlight-acquire-stage.service.ts` get the
  fallback branch; the new provider is added to `highlight-worker-pipeline.module.ts`.
- Specs: each branch, the size refusal and step-down, the stall, the redirect limit, the length check, the resumed
  unit (a finished `source.<ext>` is scanned again, not fetched again).

**Slice 5: knowledge and proof** (lands with the slices it describes, not after)

## 8. Knowledge delta, by path (Akinator)

- New: `docs/13-adr/adr-302-highlight-paid-fetch-for-refused-youtube-links.md` + its line in `adr-index.md`.
- New: `docs/11-runbooks/runbook-highlight-source-fetch.md` (turn on, rotate the key, read the counter, turn off,
  what to do when the vendor reprices or disappears) + its line in the runbooks README.
- Updated: `docs/13-adr/adr-237-highlight-studio.md` (addendum pointer), ADR-272 (item 9 pointer),
  `docs/04-backend/service-guide-live.md` (YouTube link path, settings, routes),
  `docs/research/webshare-proxy-investigation.md` (one line: proxies stay no-go; this is the path taken),
  `docs/09-testing/highlight-studio-test-corpus.md` (the blocked-link case),
  `context/upload-entry-points.md`, `context/database-ownership-map.md` (two tables),
  `apps/claw-live-service/CLAUDE.md` (line 809 "Never add one" becomes the exact new boundary; the gateway and
  secret sections), the comment in `media-link-ytdlp.constants.ts`, the frontend admin Highlight doc,
  the data-processing or sub-processor list if one exists (the vendor receives video addresses).
- Skills: `skills/add-an-upload-path.md` is followed, not changed. No new rule: rules 69, 73 and 76 already cover it.
- Routers (CLAUDE.md, AGENTS.md and the generated ones): no text change expected; regenerated by `knowledge:build`.
- Memory: `project_youtube_proxy_unblock_deferred.md` is corrected (proxies still dropped; a paid fetch service was
  approved on 2026-12-13). The test key in the git-ignored lab folder is deleted once the owner rotates it; the
  real key is only ever entered in the admin card.
- No marketing page: this is not a new flagship (rule 66).

## 9. Tests and proof

- Unit and integration specs listed per slice; a Postgres spec that the worker role cannot read either new table.
- Guards: `upload-entry-points-scanned`, `highlight-worker-network`, `tunables:check`, the secret scan.
- QA evidence record with the 15 lanes; lanes the change cannot touch are marked NOT_RUN with the reason.
- Live proof, local first: the vendor path forced on the dev stack (own download made to fail) for one short video
  and one 15 minute video, at 360p and 720p; then on production with the QA Pro account, one real blocked link,
  spend under $0.05. No test of the block itself against YouTube beyond normal use.
- Scoped checks only (rule 77 item 14); one concern per slice branch; hooks never bypassed.

## 10. Order

Slice 1, then 2 and 3 in parallel, then 4, with the ADR and the docs inside the slice they describe. The feature is
shipped OFF. Turning it on in production is an admin action after the deploy is verified.

## 11. Open decisions (each has a default; "go" accepts the defaults)

1. Default quality **720p** (same vendor price as 360p; sharper clips).
2. **The platform pays** the roughly $0.003; the user's price is unchanged.
3. Daily cap **300 calls**, **2** download attempts per job.
4. Metadata from the **Apify metadata actor** (same key), not Google's API.

## 12. Not verified

- That the download actor returns a file whose length matches for long videos (only 19 s and 15 min were fetched).
- The vendor's behaviour for age-restricted, members-only and region-locked videos.
- Whether the vendor's file host ever redirects (none seen in two downloads).
- The size of 720p and 1080p files from this vendor; only 144p was downloaded.
- The actor's price history beyond one known change ($0.99 to $1.69 per 1,000 in November 2026): a third party can
  reprice or disappear; Vid Kraken is the named alternative.
- Production's current block rate; the last count on record is ADR-237's of 2026-12-02.
