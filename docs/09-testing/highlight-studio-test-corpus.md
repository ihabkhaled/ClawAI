# Highlight Studio test corpus (R12)

Owner requirement R12 for Highlight Studio is "test with more than 10 videos from different
platforms". This page is the corpus that proves it and the way to run it.

- **Corpus (data):** [`scripts/qa/highlight-corpus.json`](../../scripts/qa/highlight-corpus.json).
- **Runner:** [`scripts/qa/live-highlight-studio.mjs`](../../scripts/qa/live-highlight-studio.mjs),
  in the style of the other `scripts/qa/live-*.mjs` scripts: local dev stack only, credentials
  from `.env`, PASS/FAIL lines.
- **Wire contract it uses:** `packages/shared-types/src/types/highlight-*.ts` (REST routes under
  `/api/v1/highlights`, the job event stream, clip and media-token shapes).
- **Where the platforms come from:** the live service's platform registry
  (`apps/claw-live-service/src/modules/sources/constants/`) and the public list
  `LIVE_MARKETING_PLATFORMS` (`apps/claw-frontend/src/constants/live-intelligence-marketing-platforms.constants.ts`).
  Live QA in general: [`skills/run-live-intelligence-qa.md`](../../skills/run-live-intelligence-qa.md).

## Status (2026-11-29)

- **Corpus verified:** all 18 entries and all 9 spares answered `200` with `capability: RECORDED`
  from `POST /api/v1/live/sources/resolve` on the local stack, called as the admin on 2026-11-29
  (live-service image, yt-dlp 2026.10.26). Platform, source kind, length and the portrait flag in
  the JSON are the route's own answers. The sweep command under "Keeping it current" printed
  `18/18 as expected` on the same day. The title, uploader and licence columns come from each
  platform's public page or API (read-only). No video was downloaded.
- **The runner has been exercised, jobs have not been run.** `GET /api/v1/highlights/config`
  answered 404 on the local stack that day, so both `--probe-only` and a full run stopped with
  "Highlight Studio is not deployed here" (exit 2), as designed. The rest of the runner (probe,
  estimate, create, the event stream, the media download, ffprobe, the language checks, the cap
  and the table) was run end to end against a throw-away mock of the REST and SSE contract, with
  good and broken clips. The first real run is the lead's QA step; see "Before a full run".
- **Reviewed a second time the same day.** The corpus data was compared with the resolve route
  again (platform, source kind, length, portrait flag: 0 mismatches of 18) and the sweep printed
  `18/18 as expected`. The runner got these fixes: the default picks use the catalog's
  `models/<name>` keys (with a one-time fallback to the bare names), progress is compared inside
  one source, a poll with no answer no longer cancels a paid job, a create that timed out is asked
  again with the same Idempotency-Key, a Highlight refusal on a 502 or 503 is not retried, the
  length tolerance is the design's 0.2 s, a silent stream gap above 30 s fails, R12 follows the QA
  design (14 videos, 10 platforms, a 2 h+ video, Arabic, 5 spoken languages), and Ctrl-C winds the
  run down instead of cutting it off.

- **Status 2026-12-12 (before the production run below: 14 videos, 9 platforms, 4 spoken languages).** The second
  attempt at a French spoken video (PeerTube, `framatube.org/videos/watch/8e693b9a-e51c-4f5e-a50b-5a322ff383a5`,
  21:23) and at UN Web TV (HS15) failed in ACQUIRE with `HIGHLIGHT_SOURCE_INCOMPLETE` and
  `HIGHLIGHT_SOURCE_TIMEOUT`. Cause: **the host's outbound network, not the code.** The live-service log
  line is `download of <host>/… failed: exit=1 <code>` (the download itself, not the file check: yt-dlp
  ended with a fragment error after its retries, which `HIGHLIGHT_YTDLP_ERROR_RULES` maps to INCOMPLETE and
  retries three times, about 8 minutes each); probes of both hosts timed out in the same hour; other services
  logged 245 connection errors (ETIMEDOUT, ENOTFOUND, fetch failed) in that UTC hour. Re-checked the next day
  on a stable network through the project's own path (`HighlightDownloadManager` and `EgressProxyService`,
  policy limits): the PeerTube video downloads in 58 s (511 MB HLS, ffprobe 1283.1 s against 1283 s stated,
  decode of the first, middle and last 300 s ranges covers 100%), UN Web TV HS15 in 222 s (1.3 GB, 7974.4 s
  against 7974 s), and both probe cleanly. No SSRF refusal, extractor gap or TLS issue exists for either host.
  Not re-run end to end: the dev stack's speech and vision providers cannot answer today (Gemini answers 402,
  the OpenAI connector is DOWN, the Ollama vision models are UNEXPOSED, so the temporary policy chain is
  refused with `HIGHLIGHT_POLICY_MODEL_UNKNOWN`). That is a credentials and catalogue state, not a Highlight
  defect: restore a working local key (or expose one vision model) and run `--only` for the two entries below.
  A short UN Web TV video is the cheaper 10th platform than HS15 (estimate $0.31-$0.43 against $2): the PGA
  Spokesperson's Briefing, `https://webtv.un.org/en/asset/k1t/k1tozmj7wg`, 8:33, English speech, official UN
  upload, probed RECORDED on 2026-12-12.
- **Production run 2026-12-12 (two new passes: a French spoken video and a 10th platform).** Run on `https://claw-ai.co` as the
  admin QA account (admin bypass, no token windows, no credit meter; `chargedMicroUsd` and `walletChargeMicroUsd` read 0 for an
  admin, so the real provider cost is the difference of `providerCostTodayMicroUsd` in `GET /highlights/admin/overview` before and
  after each job, with no other job running). Picks: `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`, `gemini-2.5-flash-lite`
  (admitted by `POST /highlights/models/eligibility`). Both jobs: `publish: PRIVATE, autoUpload: false`, output language `fr`,
  LANDSCAPE, 2 clips, then the clips were downloaded through the public media route and read. Each job ran about 2 to 5 minutes. Evidence:
  `.clawai-lab/prod-qa/highlight/adm-*-verify.json`. The jobs were deleted afterwards (both answer 404).

  | Video                                                                                 | Platform  | Spoken | Length | Job result                                                                                                                                                                                                                                                                     | Clips | Cost                                |
  | ------------------------------------------------------------------------------------- | --------- | ------ | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----- | ----------------------------------- |
  | Tutoriel Framapad (`framatube.org/videos/watch/4ebf637e-83d1-4fd7-b255-2716cfd7447b`) | PeerTube  | fr     | 4:11   | PASS: COMPLETED, 2 of 2 READY, 1280x720, lengths 32.63 s and 27.87 s match the clip ranges within 0.03 s, Range request 206, no-store, attachment, French titles, descriptions and tags. JUDGE and COPY ended DEGRADED (a replacement pick answered), the job still completed. | 2     | about $0.014 (estimate $0.17-$0.21) |
  | PGA Spokesperson's Briefing (`webtv.un.org/en/asset/k1t/k1tozmj7wg`)                  | UN Web TV | en     | 8:33   | PASS: COMPLETED, 2 of 2 READY, 1920x1080, lengths 28.93 s and 32.30 s match within 0.03 s, same media checks, French copy. JUDGE and COPY ended DEGRADED as above.                                                                                                             | 2     | about $0.027 (estimate $0.21-$0.26) |

  The first attempt the same day, as a QA account with no subscription (platform-paid), paused in JUDGE with `pauseReason: TOKENS`
  (that account's token windows were empty) and was cancelled at $0.00. Not checked: the spoken language was not measured on its own
  (the clip copy is French and the speech was transcribed, but no language detector was run), and the clip text was not read by a person.
  With these two the record is 16 videos, 10 platforms and 5 spoken languages (English, Arabic, French, Russian, Italian), provided the
  earlier rows still stand.

## How the videos were chosen

- **Only content that is clearly fine to analyse:** a first-party Creative Commons upload, a
  public-domain work (NASA, a US government band, the Internet Archive's public-domain films), or
  an official public upload by the rights holder (Olympic Games, CNN, beIN SPORTS, the United
  Nations). The licence column says which, and where the evidence is (the platform's own licence
  field, the item's licence URL, or the channel). Clips made from them stay on the local stack:
  the runner never asks for a YouTube upload and attests no rights.
- **Only platforms the live service reads for recorded videos** (`recorded: true` in
  `LIVE_MARKETING_PLATFORMS`), with links in the shape its parser accepts.
- **A spread of lengths:** 3 to 10 minutes, about 30 minutes, about 1 hour, 2 hours or more.
- **A spread of content:** gaming, sports, news, talk and podcast, music performance, tutorial,
  non-English speech, a vertical (portrait) video and a mostly silent film.
- **Every output language and aspect:** the 18 jobs cover all 13 output languages and the three
  aspects (PORTRAIT, LANDSCAPE, BOTH).

## The corpus

Lengths are what the resolve route reported. "Out" is the job's output language for titles,
descriptions and tags; "Clips" is the clip count asked for.

| ID   | Platform         | Video                                                                        | Length  | Tests                         | Spoken | Out | Aspect    | Clips | Licence                                                    |
| ---- | ---------------- | ---------------------------------------------------------------------------- | ------- | ----------------------------- | ------ | --- | --------- | ----- | ---------------------------------------------------------- |
| HS01 | YouTube          | Character Rigging - Blender 2.80 Fundamentals (Blender)                      | 7:48    | tutorial, 3-10 min            | en     | es  | LANDSCAPE | 3     | CC BY (YouTube licence field)                              |
| HS02 | YouTube          | A Salute to the Armed Forces of the USA (U.S. Marine Band)                   | 4:01    | music performance, no speech  | none   | fr  | PORTRAIT  | 2     | US government performance, official upload                 |
| HS03 | YouTube          | Full overtime, Canada vs. United States, women's ice hockey final (Olympics) | 9:43    | sports, 3-10 min              | en     | pt  | BOTH      | 3     | Official upload by the rights holder (Olympic Games)       |
| HS04 | YouTube (Short)  | Artemis Daily Wrap: Flight Day 8 (NASA)                                      | 1:15    | vertical portrait, news       | en     | hi  | PORTRAIT  | 2     | Public domain (NASA media)                                 |
| HS05 | CNN              | What happens now after the US authorizes data centers in space               | 5:22    | news, 3-10 min                | en     | de  | LANDSCAPE | 2     | Official upload by the rights holder (CNN)                 |
| HS06 | Odysee           | Odysee Sync Tool Tutorial (@OdyseeTutorials)                                 | 5:57    | tutorial, 3-10 min            | en     | it  | PORTRAIT  | 2     | CC BY-NC-SA 4.0 (Odysee licence field)                     |
| HS07 | PeerTube         | Let's Play SuperTux! Part 1 (Benrob0329, framatube.org)                      | 16:50   | gaming with commentary        | en     | ja  | PORTRAIT  | 4     | CC BY-SA (PeerTube licence field); SuperTux is a free game |
| HS08 | TED              | Do schools kill creativity? (Sir Ken Robinson)                               | 19:11   | talk                          | en     | ar  | PORTRAIT  | 4     | CC BY-NC-ND 4.0 (TED usage policy)                         |
| HS09 | YouTube          | Keynote — Blender Conference 2024 (Blender)                                  | 29:51   | talk, about 30 min            | en     | fa  | BOTH      | 5     | CC BY (YouTube licence field)                              |
| HS10 | Rutube           | Automated pipelines for small teams — Blender Conference 2025 (Russian)      | 49:23   | talk, non-English             | ru     | ru  | LANDSCAPE | 5     | CC BY Blender talk, Russian-language upload                |
| HS11 | Bilibili         | DOGWALK 的制作 — Blender Conference 2025 (Blender官方)                       | 54:39   | talk, Chinese title           | en     | zh  | PORTRAIT  | 5     | Official upload by the rights holder (Blender)             |
| HS12 | Dailymotion      | مؤتمر صحفي, a press conference (beIN SPORTS MENA)                            | 59:31   | sports talk, non-English, 1 h | ar     | en  | LANDSCAPE | 5     | Official upload by the rights holder (beIN SPORTS)         |
| HS13 | Internet Archive | The General (Buster Keaton, 1926)                                            | 1:07:20 | mostly silent film            | none   | th  | LANDSCAPE | 5     | Public domain (item licence URL)                           |
| HS14 | Twitch           | Watch the Perseverance Mars Rover Landing (NASA)                             | 1:59:48 | news, live event, about 2 h   | en     | en  | BOTH      | 8     | Public domain (NASA media)                                 |
| HS15 | UN Web TV        | General Assembly: 112th plenary meeting, 80th session                        | 2:12:54 | news, multilingual, 2 h+      | multi  | fr  | LANDSCAPE | 8     | Official upload by the rights holder (United Nations)      |
| HS16 | YouTube          | KCM 2026 Season 4 Week 7 - Starcraft Broodwar (SaiyanKCM)                    | 2:01:20 | gaming, esports cast, 2 h+    | en     | ru  | BOTH      | 10    | CC BY (YouTube licence field)                              |
| HS17 | PeerTube         | Dall'Information Literacy all'AI Literacy, modulo 1 (LearningGARR, garr.tv)  | 1:33:55 | lecture, non-English          | it     | it  | PORTRAIT  | 6     | CC BY-NC-SA 4.0 (PeerTube licence field)                   |
| HS18 | YouTube          | Ancien Patron de la DGSE sans filtres ? Alain Juillet (Thinkerview)          | 2:53:37 | news interview, non-English   | fr     | en  | PORTRAIT  | 10    | CC BY (YouTube licence field; description says BY-NC-SA)   |

**Coverage.** 11 platforms (YouTube, CNN, Odysee, PeerTube, TED, Rutube, Bilibili, Dailymotion,
the Internet Archive, Twitch, UN Web TV). Lengths: 3-10 min HS01, HS02, HS03, HS05, HS06; about
30 min HS09 (HS07 and HS08 sit between); about 1 h HS10, HS11, HS12, HS13; about 2 h HS14; 2 h or
more HS15, HS16, HS18 (HS18 is close to the live service's 3 h recorded-video limit). Spoken
languages: English, Arabic, French, Russian, Italian, a multilingual UN session and two without
speech. The entries are ordered short and cheap first, and the first 15 cover all 11 platforms: if
the spend cap stops a run early, the platforms are already covered.

## Before a full run

1. **The routes are deployed.** `GET /api/v1/highlights/config` must answer; on a 404 the runner
   stops at once with "Highlight Studio is not deployed here".
2. **The feature is on.** The seeded policy (version 1) has `featureEnabled: false`; an
   administrator publishes a version with it on (`PUT /api/v1/highlights/admin/policy`,
   permission `ADMIN_HIGHLIGHTS_MANAGE`).
3. **The daily job limit allows the run.** The seed gives every plan, the staff `admin` plan too,
   `jobsPerDay: 3`. Raise `plans.admin.jobsPerDay` to at least the number of entries for the QA
   day, or run in parts with `--only`; the runner stops starting jobs at the first
   `HIGHLIGHT_DAILY_JOB_LIMIT`. The platform-paid analysis has its own daily stop,
   `platformDailyBudgetMicroUsd` (20 USD in the seed).
4. **The picks are usable.** The default picks are Gemini models (`models/gemini-3.8-flash`
   leads and writes the copy, then `models/gemini-3.5-flash-lite` and
   `models/gemini-3.1-flash-lite`). All three are ACTIVE, exposed, vision-capable GEMINI chat
   models in the connector catalog (checked again in the connector database on 2026-11-29), which
   stores their keys as `models/<name>`. The runner writes them that way. If the first estimate
   refuses every pick with `HIGHLIGHT_MODEL_NOT_ALLOWED`, `HIGHLIGHT_MODELS_INVALID` or
   `HIGHLIGHT_MODEL_NOT_PRICED`, it asks once more with the bare names (an estimate is free) and
   keeps the form that is accepted for the rest of the run. An entry whose estimate refuses a
   pick for another reason fails with the refusal code; set `HIGHLIGHT_QA_MODELS` to picks the
   account's plan allows.
5. **Docker is running.** ffprobe reads each downloaded clip inside a throw-away container of the
   live-service image with no network and the clip folder mounted read-only. Set
   `HIGHLIGHT_QA_FFPROBE` to use a host ffprobe instead.

## Running it

Probe and estimate every entry first. This spends nothing and shows what a full run would
approve:

```bash
NODE_EXTRA_CA_CERTS=certs/rootCA.pem node --env-file=.env scripts/qa/live-highlight-studio.mjs --probe-only
```

The full run (one job at a time; it takes hours):

```bash
NODE_EXTRA_CA_CERTS=certs/rootCA.pem node --env-file=.env scripts/qa/live-highlight-studio.mjs
```

A few entries only:

```bash
NODE_EXTRA_CA_CERTS=certs/rootCA.pem node --env-file=.env scripts/qa/live-highlight-studio.mjs --only=HS01,HS04,HS13
```

| Setting                            | Default                                                                                                  | Meaning                                                                     |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `HIGHLIGHT_QA_MAX_USD`             | `30`                                                                                                     | Total spend cap of the run, in USD                                          |
| `HIGHLIGHT_QA_MODELS`              | `GEMINI:models/gemini-3.8-flash,GEMINI:models/gemini-3.5-flash-lite,GEMINI:models/gemini-3.1-flash-lite` | 3 to 5 distinct `provider:model` picks; the first leads and writes the copy |
| `HIGHLIGHT_QA_CLIP_COUNT`          | the entry's own                                                                                          | One clip count for every entry                                              |
| `HIGHLIGHT_QA_JOB_TIMEOUT_MINUTES` | 3 x the source length, at least 45                                                                       | How long the runner follows one job before it cancels it                    |
| `HIGHLIGHT_QA_FFPROBE`             | unset                                                                                                    | A host ffprobe binary instead of the container                              |
| `HIGHLIGHT_QA_KEEP_CLIPS=1`        | off                                                                                                      | Keep the downloaded clips (the folder is printed at the end)                |
| `HIGHLIGHT_QA_DELETE_JOBS=1`       | off                                                                                                      | Delete each job after its checks; by default jobs stay for review in the UI |
| `HIGHLIGHT_QA_MIN_READY_SHARE`     | `0.5`                                                                                                    | A COMPLETED_PARTIAL job passes only with at least this share of its clips   |
| `HIGHLIGHT_QA_REPORT`              | the OS temp folder                                                                                       | Where the JSON report is written                                            |
| `HIGHLIGHT_QA_EMAIL`, `_PASSWORD`  | `ADMIN_EMAIL`, `ADMIN_PASSWORD`                                                                          | The account the run uses (never printed)                                    |

**Money.** Each job is approved for exactly its estimate's high value, and a job whose high value
is above what is left of the cap is skipped. At the seed prices (0.012 USD per source minute and
0.03 USD per rendered file) the 18 entries cost about 15 USD in fixed fees (about 16 hours of
video, 115 rendered files), plus the picked models' tokens. **Time.** Jobs run one after another
and the runner waits up to 3 times the source length for each, so a full run is a long,
unattended job: start it on a quiet machine.

## What one entry does and checks

1. Probes the link (`POST /highlights/sources/probe`) and compares platform and length with the
   corpus. A link that no longer probes is **BLOCKED**, never PASS. Before the first job the
   runner probes every entry, two at a time, so dead links show up before money is spent.
2. Asks for an estimate (`POST /highlights/estimates`) with the three picks; every pick must be
   admitted and the range must be whole micro-USD.
3. Creates the job (`POST /highlights/jobs`, one `Idempotency-Key` per run and entry) with
   `publish: { visibility: PRIVATE, autoUpload: false }` and no rights attestation.
4. Follows `GET /highlights/jobs/:id/stream` with `Last-Event-ID` on reconnect, a 60 s quiet
   limit, at most 6 reconnects and then polling, and a deadline. It checks that the first frame is
   the `job.snapshot`, that no gap between two reads of the stream passes 30 s (the server sends a
   heartbeat every 15 s), that progress never goes down and that the charge never passes the
   approved amount. Progress is compared inside one source only: the stream's events with the
   stream's, the database reads (the snapshot frame and the polls) with the database's, because the
   contract lets a snapshot replace the client's state. A job paused for credits, past its deadline,
   out of contact (20 polls in a row without an answer) or stopped with Ctrl-C is cancelled. A poll
   that gets no answer is counted, not fatal: it never cancels a paid job by itself.
5. For every READY clip: title present and at most 100 characters; description present and at
   most 5000 UTF-8 bytes; tags one comma-separated string of at most 500 characters with no empty
   item; the clip's language is the one asked for, and its title and description plausibly read
   in it (the share of letters in the language's script; for Latin languages, common words;
   Arabic and Persian told apart by their own letters; Japanese needs kana); the range lies inside
   the source and the asked clip length; no two clips mostly overlap and no two share a title.
6. For every READY rendition the aspect asks for: mints a media token
   (`POST /highlights/clips/:id/media-tokens`), downloads the file through the public media route
   (video type, `no-store`, sent as an attachment, a Range request answers 206), and reads it with
   ffprobe: the frame is 9:16 or 16:9 within 3%, and the length matches the clip range within
   0.2 s (the QA design's rule A2).

A job passes when it COMPLETED with every asked clip READY, or COMPLETED_PARTIAL with at least
half of them, and every check above holds.

## Reading the result

The run ends with one row per entry (platform, length, output language, aspect, READY clips of
those asked, spend, result, notes), a tally, the money spent, and the R12 line. R12 is met as the
Highlight Studio QA design (the live acceptance rule) states it: at least 14 videos passed on at
least 10 platforms, among them one of 2 hours or more, an Arabic one (spoken or output) and at
least 5 spoken languages (`multi` and `none` do not count). When it is not met, the line says what is missing. Refusals, skips and blocked links never
count. Results: PASS, FAIL, BLOCKED (the link or the account cannot start the job), SKIPPED (the
cap, a refusal such as the daily job limit that stops new jobs, or a Ctrl-C), PROBED (a
`--probe-only` run). Exit codes: 0 all passed, 1 a FAIL or BLOCKED, 2 the run could not start (not
deployed, switched off, login, a non-local host), 3 only skips, 130 stopped with Ctrl-C. The JSON
report (every entry and clip, without tokens) is written to the temp folder and its path printed.

**Ctrl-C.** Once: the running job is cancelled, the run winds down (the rest are SKIPPED), the
table and the report are written, and the temp folder is removed. Twice: it leaves at once.

## Safety

- It refuses any host but `claw.local`, `localhost`, `127.0.0.1` and `[::1]`.
- It never uploads: visibility PRIVATE, `autoUpload: false`, no rights attestation.
- Most entries are official uploads, not Creative Commons or public domain. Treat their clips as
  review material: they stay on the local stack, and after the review delete the jobs in the
  Highlight Studio page (their results are wiped 2 hours after each job ends, ADR-249: copy the clips out
  before then to review them). `HIGHLIGHT_QA_DELETE_JOBS=1`
  deletes a job right after its checks pass; a job that failed a check is always kept.
- A create that gets no answer is asked once more with the same `Idempotency-Key`, so a timeout
  cannot leave a second paid job behind. A 502 or 503 is retried (3 times, 60 s apart) only when
  the body is not a Highlight refusal.
- Credentials and media tokens are never printed. The media URL is rebuilt from the token only
  when the server's path is a same-origin media path.
- Downloaded clips are untrusted files: they go to a new temp folder, ffprobe reads them with no
  network and a read-only mount, and they are deleted after the checks.
- Model and web text is printed without control characters.

## Spares and rejected candidates

Spares (each read by the live-service image's yt-dlp on 2026-11-29; CC BY unless noted):

| Platform         | Video                                                                                              | Length  | Why it is a spare                              |
| ---------------- | -------------------------------------------------------------------------------------------------- | ------- | ---------------------------------------------- |
| YouTube          | David Kriesel: Traue keinem Scan, den du nicht selbst gefälscht hast (media.ccc.de, `7FeqF1-Z1g0`) | 1:03:40 | German talk; YouTube already has seven entries |
| YouTube          | JLESA2019 lecture on foreign workers and Japanese teaching (`FTxHc8nz2Zs`)                         | 1:23:49 | Japanese speech                                |
| YouTube          | Edraak Media podcast on gyms and body building (`ANKanzmlQqQ`)                                     | 1:07:28 | Arabic podcast                                 |
| YouTube          | KDE España 05x07 Software Libre y la política (`OglrHEZu5w0`)                                      | 2:05:46 | Spanish, 2 h+                                  |
| YouTube          | Big Buck Bunny (Blender, `aqz-KE-bpKQ`)                                                            | 10:35   | Animation with no dialogue                     |
| PeerTube         | F00F plays SuperTuxKart! (part 2), framatube.org, public-domain dedication                         | 57:09   | Gaming, about 1 h                              |
| PeerTube         | RMS: A tour of malicious software (FSF, framatube.org, CC BY-SA)                                   | 1:14:04 | English talk                                   |
| Internet Archive | His Girl Friday (1940, public domain)                                                              | 1:31:45 | Comedy film                                    |
| Odysee           | Spanish Linux tutorial, OverTheWire bandit2 (@NeTenebrae, CC BY-NC-SA)                             | 6:23    | Non-English tutorial                           |

Rejected:

- **Odysee videos that yt-dlp cannot read.** Several first-party Creative Commons uploads (0 A.D.,
  Xonotic and Skellboy gameplay, Linux tutorials) answer "No video formats found" with yt-dlp
  2026.10.26: they are not on Odysee's streaming CDN. Check a new Odysee link before adding it.
- **Odysee names with `'`, `(`, `)` or `%`.** The live service keeps host-matched paths only when
  every segment is plain (`[\w@.:~+-]`), so such a link is not recognised at all.
- **Democracy Now! on the Internet Archive** (CC BY-NC-ND): yt-dlp reports no duration.
- **A 20 s CNN clip**: shorter than one clip.
- **Vimeo**: the live service does not read Vimeo links (not claimed in `LIVE_MARKETING_PLATFORMS`).
- **Re-uploads with a Creative Commons label** (sports broadcasts, stand-up sets): the uploader
  cannot grant that licence.

## Blocked YouTube link (ADR-302)

A YouTube link that our own server is refused on can still become a job when an admin switched on the paid fetch
([ADR-302](../13-adr/adr-302-highlight-paid-fetch-for-refused-youtube-links.md),
[runbook](../11-runbooks/runbook-highlight-source-fetch.md)). It is not a corpus entry: the case needs a real YouTube
link and a paid vendor key, so it is run by hand and never by the sweep. Built and unit-tested; live proof pending.

1. **Dev stack, own download forced to fail.** Store a key in the admin card, press Test, pick 360p, switch on. Make the
   worker's own yt-dlp download fail for one short video (a few minutes) and one 15 minute video. Expect: the job passes
   PREFLIGHT, ACQUIRE fetches the vendor link, ClamAV and ffprobe clear the file, and the job reaches READY. Repeat at 720p.
   Check "used today" goes up by the facts and link calls, and the downloaded file's length is within the tolerance of the
   quoted length.
2. **Refusals.** A live stream and a private video are refused with the existing codes. With the card off, or the daily
   cap at 0, the refused link ends `HIGHLIGHT_SOURCE_SERVER_BLOCKED` as before and no paid call is counted.
3. **Production, QA Pro account** (`.clawai-lab/qa-accounts/accounts.txt`): one real blocked link at 360p and one at 720p,
   spend under $0.05. Do not test the block against YouTube beyond normal use, and never run a pentest on production.

## Keeping it current

Links die and platforms change. Re-check the corpus through the resolve route before relying on
it (the sweep script prints PASS when each link is still a RECORDED video):

```bash
node -e "const c=require('./scripts/qa/highlight-corpus.json');require('fs').writeFileSync('.ai/local/highlight-cases.json',JSON.stringify(c.entries.map((e)=>({url:e.url,expect:'RECORDED'}))))"
NODE_EXTRA_CA_CERTS=certs/rootCA.pem node --env-file=.env scripts/qa/live-platform-sweep.mjs .ai/local/highlight-cases.json
```

To add or replace an entry: pick a video from the licence classes above on a platform with
`recorded: true`; resolve it (it must come back RECORDED, shorter than 3 hours and inside the
plan's `maxSourceSeconds`); record platform, kind, length, title, uploader and the licence
evidence in the JSON; choose categories from CORE plus at most two other packs, one of the 13
output languages and an aspect; and update the table here.
