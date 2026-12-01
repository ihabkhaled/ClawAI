# ADR-221: Live Intelligence analyzes authorized live streams once and shares the result

**Status:** Accepted

**Date:** 2026-11-22

Rules: [rule 28](../../rules/28-billing-integrity-and-api-contracts.md), [rule 37](../../rules/37-payg-credit-integrity.md), [rule 08](../../rules/08-security-rules.md), [rule 17](../../rules/17-rabbitmq-events-and-jobs.md). Related: [ADR-216](adr-216-audio-video-reads-are-billed-transcripts.md), [ADR-217](adr-217-published-threads-are-translated-into-every-app-language.md).
Contract: [live-intelligence-architecture.md](../03-architecture/live-intelligence-architecture.md).

## Context

The owner asked for live captions, translation, summaries and highlights on live streams such as
YouTube Live, shared across viewers and billed per watched second. YouTube's Developer Policies forbid
downloading, caching or separating the audio/video of YouTube content (III.E.1, III.I.7) and retrieving
data by any means other than the API (III.I.14). The IFrame Player API gives playback state and time,
not caption text, and `captions.download` needs edit permission on the video.

## Decision

1. **Sources.** YouTube links play in a `youtube-nocookie` iframe with AI disabled and an honest
   "not supported" state. AI runs only on HLS sources the viewer attests they have rights to analyze,
   and on an admin-enabled fixture stream. Owner decision, 2026-11-22.
2. **A new service, `claw-live-service`** (port 4022, `claw_live`), owns streams, runs, transcripts,
   feed, sessions, usage and policy. It reuses file-service's transcription walk through a new
   platform-paid internal endpoint, auth-service's PAYG meter (`PaygSurface.LIVE_INTELLIGENCE`), the
   Redis publish-and-replay pattern from chat-service, and the cheap model chain pattern from
   threads-service.
3. **One run per processing key** (source identity, access scope, mode, pipeline version). DB row lease
   with a generation fencing token. Every write is fenced, so a stale worker or a deleted run cannot
   commit.
4. **Chunked STT on existing providers** (6 s chunks). Caption latency is about 7–12 s, which is
   accepted and documented. A streaming vendor was rejected for now: it would mean a new vendor and a key.
5. **Hybrid billing.** Server-measured active seconds are settled in 60 s blocks: free monthly seconds
   first, then paid credit only after explicit approval. One 60 s grace per exhaustion episode.
   Shared provider cost is recorded once. Charges are immutable and idempotent.
6. **The same-origin HLS proxy** keeps the CSP closed and is host-pinned to each stream, so it is not
   an open proxy.

## Alternatives rejected

- Server-side capture of YouTube audio (yt-dlp style): forbidden by policy.
- Tab-audio capture by the viewer: legally unclear under III.I.7.
- Owner OAuth captions: needs a verified Google OAuth app. It can be added later.
- A new streaming STT vendor: more cost and a new key, for a latency target that is nice to have.
- Relaxing the CSP to `connect-src https:` for arbitrary HLS hosts: weakens XSS exfiltration defense.

## Consequences

- Public YouTube Live streams cannot be analyzed. The feature's value depends on authorized HLS sources.
- The 3 s caption SLO is not met. Benchmarks are recorded in the QA evidence.
- The live-service proxy carries the HLS bandwidth of its viewers.

## What would make this stale

YouTube grants caption or audio access, a streaming STT vendor is added, or the billing unit changes.

## Addendum 2026-11-22

- **Fixed-price PAYG surface.** The live block price comes from the versioned policy, not a routing rate. live-service
  sends `fixedCostMicroUsd` on reserve and finalize with zero tokens and units; auth-service accepts it only for a surface
  in `FIXED_PRICE_SURFACES` (`LIVE_INTELLIGENCE`) and settles `min(price, hold)`.
- **PDF export** uses a new stateless file-generation endpoint, `POST /api/v1/internal/file-generations/render-pdf`
  (Markdown in, PDF bytes out, nothing stored), not a generation row.
- **YouTube channel links** (`/channel/UC...`) play through the `youtube-nocookie` `live_stream` embed, player only.
  `@handle` links are refused with `LIVE_YOUTUBE_HANDLE_UNSUPPORTED`. Still no capture of YouTube audio or captions.
- **Orphan-run sweeper** (every 300 s, Redis lock) tombstones finished runs that no session or coverage references.
- Caption latency is recorded as speech end to commit on STT provider-cost rows. Built and verified on the dev stack;
  not deployed.

## Addendum 2026-11-22 (batch 2): platforms, live chat, browser capture

- **Owner decision:** YouTube must get AI. It does so through **viewer tab-audio capture**: the viewer's own browser
  shares the tab, and only its audio goes to `POST /api/v1/live/sessions/:id/audio` (6 s PCM16 16 kHz WAV). The owner
  accepts the platforms' terms risk (YouTube Developer Policies III.I.7). Server-side download or capture of any platform
  is still never built. A capture run is `PRIVATE:<userId>` and never shared.
- **15 platforms:** YouTube, Twitch, Kick and Facebook embed (capability `BROWSER_CAPTURE`). TikTok LIVE, Instagram,
  Rumble, BIGO, LinkedIn, Telegram, Bilibili, CHZZK, SOOP and Nimo TV are `LINK_ONLY` ("Watch on <Platform>"). Discord
  Go Live is refused (`LIVE_DISCORD_PRIVATE`): it has no public link. Links are parsed and never fetched.
- **Live chat:** official chat embeds for a YouTube video (`live_chat`, `embed_domain`), Twitch (`parent`) and Kick.
  Every other platform gets an "Open chat on <Platform>" link.
- Schema: `LiveSourceKind.PLATFORM`, `LiveCapability.LINK_ONLY|BROWSER_CAPTURE`, enum `LivePlatform`,
  `live_streams.platform`, `live_processing_runs.capture_session_id` (additive migration `20261122120000`).

## Addendum 2026-11-23 (batch 3): microphone capture and Twitch server pull

- **Problem:** no mobile browser implements `getDisplayMedia`, so on a phone "Analyze with my browser" was a dead end
  ("This browser can't share tab audio").
- **Microphone capture (owner decision 2026-11-23):** when tab audio is unavailable the viewer's browser captures its
  **microphone** (`getUserMedia`, echo cancellation, noise suppression and auto gain OFF, or the speaker's own sound is
  cancelled out) and posts the same 6 s 16 kHz WAV chunks. Frontend only: the server cannot tell the sources apart, and
  billing is identical. Quality depends on the room; the UI says so.
- **Server pull (owner decision 2026-11-23, "server pull 100%"):** this **reverses, for Twitch only**, the batch-2 line
  "server-side download or capture of any platform is never built". New capability `SERVER_PULL`: the server reads the
  platform's public playlist the way its own web player does, so one `PUBLIC` run serves every viewer, on any device.
  - **Twitch:** the anonymous playback token Twitch's web player requests (`gql.twitch.tv`, public web client id) and
    the usher master playlist. A token that says `forbidden` (geo-block, sub-only) is honoured. The client id lives in
    `LIVE_TWITCH_CLIENT_ID` (env, empty = off), not in code: gitleaks' provider rule `twitch-api-token` matches it and
    the repo never allowlists provider rules (owner decision 2026-11-23).
  - **YouTube: not built.** The watch page no longer carries `hlsManifestUrl`; a playlist needs impersonating another
    client to dodge YouTube's attestation (PO tokens). **Kick: not built.** Its API answers servers with
    `403 Request blocked by security policy`. Defeating either protection is circumvention and stays out; both remain
    `BROWSER_CAPTURE` (tab or microphone).
  - **Owner-accepted terms risk:** Twitch's terms do not grant third-party server access to streams. The owner accepted
    this exposure; it is not a claim that Twitch permits it. Admin can switch it off per platform
    (`serverPullPlatforms`, policy field, default `['TWITCH']`; `[]` = browser capture only, no network call).
- Resolve probes the playlist (token + one playlist fetch, 5 s timeouts). Live → `SERVER_PULL` / `SERVER_PULL_AVAILABLE`;
  offline or refused → private `BROWSER_CAPTURE` / `SERVER_PULL_UNAVAILABLE`.
- Every request keeps the SSRF guard and DNS pinning; the CDN pin is a host-suffix list (`ttvnw.net`,
  `live-video.net`), never a look-alike. A playlist failure drops the token at most once per 30 s, so the next poll
  resolves a fresh one; the worker's poll-failure ceiling still ends a stream that went offline.
- Vision on: the lightest rendition **with video** (Twitch `160p30`); audio only: the audio-only rendition.
- Schema: `LiveCapability.SERVER_PULL` (additive migration `20261123000000_live_server_pull`). Device audio for a
  `SERVER_PULL` session is refused (`422`).
- **What would make this stale:** Twitch changing its token flow or blocking server requests (resolve then falls back
  to capture by itself); YouTube or Kick offering a sanctioned server playlist; the owner withdrawing the terms risk.

## Addendum 2026-11-23 (batch 4): server pull on every platform

- **Owner decision 2026-11-23:** "the mic workaround is 50/50, we need a concrete solution from the server, for all
  providers". This **reverses the batch-3 refusal** for YouTube, Kick and the rest: the owner accepted the terms risk of
  reading every platform's public stream on the server. It is an owner business decision, not a claim that the
  platforms permit it.
- **How:** Twitch keeps its native token path (`LIVE_TWITCH_CLIENT_ID`; empty now means "use yt-dlp" instead of "off").
  Every other platform, and Twitch without the id, asks **yt-dlp** for the stream's HLS URL:
  `yt-dlp --no-config --js-runtimes node --use-extractors default,-generic --format <worst HLS> --print
"%(protocol)s %(url)s" -- <canonical watch URL>`. No shell, argv only, 30 s timeout, 16 KiB output cap
  (`runBoundedProcess`). Only an `https` HLS result is accepted; anything else is "not readable".
- **Safety kept:** the input is the watch URL **we** built from the parsed id, never the raw paste; the `generic`
  extractor is off so no URL can make yt-dlp fetch an arbitrary host; every playlist and segment is still fetched by
  our SSRF-guarded, DNS-pinned fetcher on a host-suffix pin = the resolved URL's registrable domain
  (`manifest.googlevideo.com` → `googlevideo.com`).
- **Link-only platforms upgrade too:** TikTok LIVE, Rumble, BIGO, Bilibili, CHZZK, SOOP, Nimo, LinkedIn and Telegram are
  probed; a live one is `SERVER_PULL` with no embed (the page shows "Watch on …" plus the analysis feed), an offline or
  unreadable one stays `LINK_ONLY`. YouTube, Kick, Facebook and offline Twitch fall back to `BROWSER_CAPTURE` with
  `SERVER_PULL_UNAVAILABLE`. Discord stays refused. Instagram Live has no yt-dlp live support and stays link-only.
- At most 4 yt-dlp runs at once per replica (`YTDLP_MAX_CONCURRENT`); past that a resolve answers "not readable" at
  once and the stream falls back (security review 2026-11-23: unbounded subprocess spawn).
- A resolved URL is cached 60 s per stream (resolve-time probe and the worker's first poll spawn yt-dlp once); a token
  refresh passes `fresh` and bypasses the cache.
- **Binary:** the standalone `yt-dlp_linux` release, pinned by version and SHA-256 in both Dockerfiles (`ARG
YTDLP_VERSION`, `ARG YTDLP_SHA256`); Node in the image is its JavaScript runtime. Missing binary = pull unavailable,
  capture fallback.
- **Policy:** `serverPullPlatforms` accepts every platform except Discord; default (field absent) = all; the admin form
  is one switch (all or none). The seeder writes the full list for a fresh database.
- **Verified 2026-11-23:** from the production server's IP, yt-dlp returned live HLS for YouTube (Al Jazeera English)
  and Kick in about 2 s each; locally, `live-server-pull-smoke.mjs` 20/20 with real captions from YouTube, Kick and
  Twitch.
- **What would make this stale:** a platform blocking datacenter IPs or changing its player (yt-dlp then needs a version
  bump: change both ARGs); the owner withdrawing the terms risk (publish `serverPullPlatforms: []`).

## Addendum 2026-11-24 (batch 5): spoken language, context-aware feed, themed chat, UI

- **Owner request 2026-11-24:** captions in the viewer's language (exact words when the speaker already speaks it, a
  translation otherwise, never the original first), a smarter and faster feed that knows what it is watching (a song is
  a song, with its singer and country), analysis that works in any language, and a live chat that is readable in dark
  and light mode.
- **Root cause found:** every caption was stored with `language: null` (Gemini reports no language), so the server
  "translated" Arabic to Arabic and the page showed the original, then swapped in the copy.
- **Spoken language.** file-service's Live chunk instruction (`TRANSCRIBE_CHUNK_INSTRUCTION`) asks for a
  `[[lang:xx]]` tag before the words, transcribes sung lyrics, never translates; the tag is stripped
  (`splitChunkLanguageTag`). live-service falls back to the writing system (`scriptLanguage`: Arabic, Persian, Urdu,
  Hebrew, Cyrillic, Ukrainian, Greek, Devanagari, Bengali, Tamil, Telugu, Thai, Hangul, Kana, Han, Georgian, Armenian,
  Ethiopic) and lets a Latin line inherit the run's last Latin language only (`resolveSpokenLanguage`).
- **Captions in the UI.** `revealLiveCaptions`: same base language → the exact words; otherwise the translation; while
  it is on the way the caption is hidden, and only after `LIVE_CAPTION_TRANSLATION_WAIT_MS` (12 s) does the original
  show. The overlay sits at the TOP over a platform iframe (the platform's own captions own the bottom).
- **Feed.** The summarizer prompt asks the model to name the content type, to say "singing" for sung words and name the
  song, artist and country when sure, to use the visual notes and web context, to write in `OUTPUT_LANGUAGE` (the
  spoken language) and to emit up to 4 highlights. Cards come every ~18 s of speech or a 6 s pause (were 30 s / 8 s);
  vision samples every 10 s with on-screen text; people are never identified from their face.
- **Research.** The model may return a `researchQuery`; live-service runs research-service `SEARCH_ONLY` as
  `platform:live-intelligence` (`LiveResearchClient`), at most one per minute and 20 per run, never the same query
  twice. Title, snippet and host reach the next prompt as `WEB_CONTEXT`; a URL never does. Failure = no context.
  `RESEARCH_SERVICE_URL` defaults to `https://research-service:4016` (already in the root `.env`); no new env var.
- **Live chat theme.** The page adds YouTube `dark_theme=1` and Twitch `darkpopout` only in dark mode and gives the
  iframe a matching `color-scheme` (a mismatched scheme paints an opaque white canvas: white text on white). Kick's
  popout is dark only. A YouTube channel link now gets its live chat: yt-dlp prints the live video id
  (`%(protocol)s %(url)s %(id)s`) and resolve builds `live_chat?v=<id>`.
- **UI.** Full-screen modal on phones, a LIVE badge, an "AI Analysis" panel with icon tabs that never wrap, cards with
  a coloured edge per kind and importance dots, popovers with padding, an Export menu instead of three buttons, a usage
  bar.
- **Verified 2026-11-24 locally:** `live-language-matrix.mjs` rounds (French→English, Arabic→Arabic, Arabic→English,
  English→Arabic) 18/18 with language detected on every caption, no same-language translation, and translations for
  the rest; a stream of songs produced "Someone sings 'Let It Snow!' … a traditional American winter song". Browser
  lane on desktop, phone and tablet, dark and light: every tab, Enhance, Versions, Export (PDF/Markdown/Text), Open,
  Delete.
- **CodeQL `js/request-forgery`** flagged the redirect Location reaching `pinnedGet`. Accepted in
  `tools/security/codeql-accepted.json` like the shared HTTP chokepoint: every caller is guarded first, each redirect hop
  is re-guarded on the same CDN suffixes (at most 3, https only) and the connection stays DNS-pinned.
- **Not done / honest gaps:** a stream whose owner disables embedding still shows "This video is unavailable" in the
  player (we cannot see that inside a cross-origin frame; "Watch on" stays under it); research cost is recorded by
  research-service, not as a `LiveProviderCost` row (no `RESEARCH` pipeline stage yet); Kick chat is dark in light mode.
- **Fix 2026-11-24 (batch 5b): highlights stayed in the spoken language.** The owner chose English, watched an
  Arabic stream and read Arabic highlights. Two causes: `SummaryManager.apply` handed only the summary card to
  `TranslationManager.translateCard` (highlights were never translated), and a card was tagged with the last
  caption's language instead of the language it was written in. Now every new highlight is translated too, and a card's
  language is `cardLanguage(title, body, requested)`: its own script, a Latin text keeps a requested Latin language,
  otherwise unknown (translated for everyone). Rule restated by the owner: the viewer's language equals the spoken
  language → the exact words, only the other-language parts translated; a different language → everything translated
  (captions, summary cards and highlights). `live-language-matrix.mjs` now fails when a card or highlight in another
  script has no copy in the viewer's language; 21/21 on Arabic→English, mixed Arabic/English→English, Hindi→English
  and Spanish→Arabic.
- **Translation first, then the card.** `SummaryManager` now translates every changed card, highlight and the FINAL
  card (`translateBeforePublish`) between the commit and the publish, so the viewer's copy reaches the page before the
  original; a failed translation never holds a card back. The page keeps a copy that arrives first in
  `cardTranslations` (`eventId:version`) and dresses the card with it when it lands. Same-language viewers wait for the
  other languages' translations (a few seconds per summary) — accepted: no original ever flashes for anyone. The FINAL
  card was never translated before; it is now. Browser check: Arabic stream, English page, 120 samples over 3 minutes,
  0 with Arabic text.

## Addendum 2026-11-24/25 (batch 6): Live & Videos — recorded videos, 18 verified platforms, one-click summary

- **Owner report:** Facebook `share/v` and `share/r` links, an Instagram reel and a `vt.tiktok.com` link all failed
  with `LIVE_SOURCE_UNSUPPORTED`. All six were recorded videos, not live streams; the registry only knew live links.
- **Owner decisions (2026-11-24):** recorded videos are analysed (play along at normal speed, private run per
  viewer, billed per watched second like live); at most 3 hours (policy `recordedVideoMaxSeconds`, 0 = off, ceiling
  12 h); every recommended platform is added and any that fails a real test is dropped from the public claims; the
  feature is renamed **Live & Videos** (nav) / **Live & Video Intelligence** (title); a one-click **Summarize video**
  button sits beside play-along, billed as the video's length in Live minutes (free first, then the same per-minute
  price, approved before it runs) and returns the full report (summary, key moments with times, highlights, full
  transcript; saved in history, exportable); the public page is rewritten at the same URL plus a platforms page.
- **New capability `RECORDED`** (migration `20261124120000_live_recorded_and_platforms`, enum values only). Resolve
  asks yt-dlp first for a live HLS stream (`SERVER_PULL`, unchanged), then for a recorded video
  (`RecordedVideoService.probe`, `--skip-download`, prints `is_live duration id`). Longer than the policy cap →
  `LIVE_RECORDED_TOO_LONG`. A recorded stream is scoped `PRIVATE:<userId>` (its play-along position is the viewer's
  own) and has no live chat.
- **Worker:** `RecordedChunkSource` downloads the video once with yt-dlp into the run's temp dir (same flags as the
  probe, `!is_live & duration<=?43200`, 1.5 GB cap, 15 min, the printed path must lie inside the dir), then cuts 6 s
  chunks as the play-along clock reaches them (16 kHz mono, ffmpeg on the local file only) plus one frame per poll
  for vision. Nothing advances while no viewer of the run is ACTIVE or GRACE (`hasBillableSession`): a viewer waiting
  for credits gets no free transcription and the clock resumes where it paused.
- **One-click summary** (migration `20261124130000_live_video_summary`, additive): `POST /live/sessions` with
  `summarize: true` (RECORDED only, else `LIVE_SUMMARY_NEEDS_RECORDED`) uses the scope `SUMMARY:<userId>`, so it is
  its own run apart from play-along. The run reads 30 s pieces as fast as transcription allows (2 per poll) on media
  time from the run's start (`mediaStartAt` in the create answer; the page shows `m:ss` offsets and reveals the whole
  report at once). The worker records `LiveProcessingRun.processedMediaSeconds`; a summary session's heartbeat accrues
  exactly the new processed seconds (`summaryMediaAccrual`, fenced on `accruedMediaSeconds`) and never wall time. The
  page shows the estimate first (`liveSummaryEstimate`: minutes, free minutes left, paid minutes) and, when minutes
  are paid, approves them together with the confirmation.
- **Platforms.** 24 host-matched platforms (`VIDEO_PLATFORM_HOSTS`: the path is the id, query params only when they
  identify the video, plain id characters only, never escaped because yt-dlp matches Odysee's `@a:1/b:2` and Weibo's
  `fid=1:2` literally). Facebook share links are followed ONE redirect through the SSRF guard on `facebook.com`
  (`ShareLinkService`, client name `ClawAI-LinkCheck/1.0`: with no name Facebook answers `/unsupportedbrowser`).
  Facebook `reel/<id>` and `<page>/videos/<slug>/<id>`, Instagram `reel|reels|p|tv/<code>` (official embed), TikTok
  `@user/video/<id>` (embed) and `vt.`/`vm.`/`t/` share links, Twitch `videos/<id>` (player) and clips, and Kick
  `<user>/videos/<uuid>` (was silently read as the live channel) are recognised. Frontend frame allowlist adds
  `www.instagram.com`, `www.tiktok.com`, `www.dailymotion.com`, `player.vimeo.com`.
- **Bug found while testing:** server pull of a YouTube news channel failed because its master playlist (12 h rewind)
  measured 1.04 MB against a 1 MB cap. `HLS_PLAYLIST_MAX_BYTES` is now 4 MB. This also fixes production.
- **Billing bug found and fixed before shipping:** a summary heartbeat with no new progress fell through to wall-clock
  accrual (60 s video billed 60 + 16 pending); summary sessions now never accrue wall time.
- **Policy upgrade:** the seeder (runs on every prod start) adds, once, a new active policy version with the 24
  platforms appended to `serverPullPlatforms` and `recordedVideoMaxSeconds: 10800`, only while the active config has
  no `recordedVideoMaxSeconds` (an administrator's later choices are never overwritten). Dev: version 12.
- **Verified 2026-11-24/25 locally** (`scripts/qa/live-platform-sweep.mjs`, `live-summary-run.mjs`,
  `live-language-matrix.mjs`): RECORDED for the owner's two Facebook links, the Instagram reel, the TikTok link,
  YouTube, Dailymotion, Streamable, Rutube, OK.ru, VK, Odysee, Mixcloud, Niconico, Weibo, Rumble; SERVER_PULL for a
  live YouTube news channel; `LIVE_RECORDED_TOO_LONG` for a 10 h video; Discord refused. Summary: 60 s TikTok in 27 s,
  5 min Facebook video in 47 s (7/7, offsets 0,30,60…, 323 s billed for 325 s). Play-along: recorded Facebook reel
  and live channel 14/14 with every caption, card and highlight translated for an English viewer.
- **Failed real tests, not claimed publicly (still recognised, fall back to link-out):** Vimeo (every video needs a
  login now), Reddit and Douyin (need cookies; we pass none), Naver TV and TwitCasting past broadcasts (extractor
  errors in yt-dlp 2026.10.26). Rumble answered 403 to repeated hits (anti-bot) and is flaky. Live-only link shapes
  (BIGO, LinkedIn, Telegram, CHZZK, SOOP, Nimo, Bilibili live, SHOWROOM, 17LIVE, Huya, Douyu, Picarto, Trovo, DLive)
  were not tested live today (no known live channel); they use the same yt-dlp path that passed for the others.
- **Not done / honest gaps:** a summary needs the page open (heartbeats bill it; closing the tab stops the run and
  bills only what was processed); the speaker's "ClawAI" is sometimes transcribed "Kloe AI"; YouTube `@handle` links
  are still refused.
- **Second pass 2026-11-25 (security review + every-platform rounds).** A commit security review flagged summary
  billing as fail-open: closing the tab left the media processed since the last heartbeat unbilled, and the run could
  race ahead of what was billed. Now detach folds that media into the final block (`foldSummaryMedia`,
  `accrueSummaryMedia`, fenced), and a summary run only advances while its viewer was billed up to within
  `SUMMARY_MAX_UNBILLED_SECONDS` (180 s) of its position (`hasBillableSession(runId, position - 180)`). A live room
  that reports no length on a live extractor (Huya serves FLV, not HLS) is no longer taken for a recorded video, and a
  download shorter than 1 s (an image post) fails as `LIVE_RECORDED_UNREADABLE` instead of ending silently.
- **Every platform tested 2026-11-25** (live channels found through each platform's public listing; Playwright rounds
  through the real `/live` page plus the API sweep). Passed: YouTube (live, video, Shorts), Facebook (video, reel, share
  links), Instagram (reel), TikTok (video, short link), Twitch (live, past broadcast, clip), Kick (live), Dailymotion
  (live, video), X (video), Rumble (video; anti-bot 403 at times), Bilibili (live), Niconico, VK, OK.ru (video; probe
  flaky), Rutube (live, video), Odysee, Streamable, Mixcloud, Picarto (live) = 18. Failed: CHZZK and Douyu (yt-dlp
  extractor errors), SOOP (extractor wants a new domain and still fails), SHOWROOM (403), Huya (FLV only), Bluesky
  (400), Kakao TV (timeouts), DLive (API host gone), Weibo (the only test link was an image post), Vimeo, Reddit,
  Douyin, Naver TV. Not testable today (no live channel found): Trovo, TwitCasting, 17LIVE, BIGO, LinkedIn, Telegram,
  Nimo, Instagram/TikTok/Facebook live. The public pages claim only the 18, as "more than 15 platforms".
- **Push security review 2026-11-25:** a mode change on a summary session moved it to a new run while keeping its
  billed media count, so the new run's first minutes went unbilled. A summary's mode is now fixed (like a capture's)
  and every run switch resets `accruedMediaSeconds` as a backstop. Stability: 78 link checks over 3 rounds gave the
  same answer per platform (only channels that went offline and Rumble's anti-bot 1 of 3 differed).
- **Owner report 2026-11-25 (production, phone): portrait videos and the summary view.** A reel was cropped into a
  16:9 frame, the summary's 30 s transcript blocks covered the whole player, "Open chat on Facebook" showed for a
  video, and a 30 s reel's summary ended "Summary ready" with an empty report. Now: resolve returns `portrait`
  (yt-dlp's reported width/height win, else the link shape: Facebook reel and `share/r`, Instagram reels, TikTok,
  YouTube Shorts) and the page frames it 9:16 (36% of a phone's height, 70% on desktop); captions over the video are
  clamped to 3 lines and hidden on a summary; recorded videos show no chat link; and when a run ends the worker
  summarizes the transcript that was never summarized (and samples the last frame) before the final summary, which is
  built from those cards. Verified in the browser at 390x844: reel frame 171x304, summary of the 30 s reel shows 3
  cards.

## Addendum 2026-11-26 (round 2): server-only reads, consistent languages, songs, agents, the video report

Owner report (production, phone and desktop): a YouTube video on a phone fell back to the microphone; an English
viewer sometimes got one Arabic highlight, summary or caption; an Arabic song line ("انا بموت", Tamer Hosny) was
reported as someone wanting to die; TikTok links failed; the admin could not choose the analysis model; the video
summary was not detailed. Owner decisions (2026-11-26):

- **Server only, retry.** A link is never read through the viewer's microphone or tab audio again. The resolver tries
  the server read, waits `RESOLVE_RETRY_DELAY_MS` (2 s) and tries once more with a fresh probe; still unreadable is
  `LINK_ONLY` with reason `SERVER_PULL_UNAVAILABLE` and the page says the server cannot read it right now.
  `capabilityFor` never returns `BROWSER_CAPTURE` (the capture code stays for old sessions). Root cause of the phone
  bug: YouTube answers data-centre addresses with "Sign in to confirm you're not a bot"; `YtdlpRunnerService` now
  retries YouTube with `player_client=android_vr` (then `android_vr,web_safari`) only when that block appears, and a
  5th concurrent yt-dlp call waits up to 30 s for a slot instead of failing.
- **One language per viewer.** The server checks every translation is written in the target script
  (`isInLanguage`) and asks again up to `TRANSLATION_MAX_ATTEMPTS` (3). The page shows "Translating…" for a card in
  another script with no copy yet and, after 45 s, the original marked "shown in its original language"; foreign
  captions wait 30 s (was 12 s).
- **Songs.** Speech-to-text starts every sung line with ♪. Sung lines are lyrics, never the singer's own state (rule in
  every analysis prompt). When the summarizer asks no web search but lines were sung, the service searches the
  longest sung line plus the word "lyrics" in the spoken language itself (at most 3 per run), so the next summary can
  name the song and artist.
- **Agents: draft then merge.** Policy `councilModelChain` (1 to 3 models, default one Gemini flash-lite agent):
  every agent drafts the summary, highlights, final card and report parts in parallel, then the main chain
  (`summaryModelChain`) merges the valid drafts (`LiveCouncilService`, `COUNCIL_MERGE_INSTRUCTION`); no valid draft →
  the main chain answers alone. Captions stay one fast speech-to-text pass. Every draft is a cost row. The admin form
  picks each model (main + up to 5 fallbacks, vision + fallbacks, 1 to 3 agents) from the chat model list.
- **The detailed video report.** A one-click summary run ends with a `REPORT` feed event (migration
  `20261126120000_live_video_report`): written in the viewer's language, built per 5-minute part of the transcript
  (with on-screen notes and web context) as a moment about every 10 s ("0:44 — …"), then one overview call for the
  summary and chapters; up to 12 key quotes in their original language. The page draws it as sections with times;
  exports include it. A failed part is skipped, never invented; a failed report never stops the run from ending.
- **Platforms (owner: "more than 30 live and 30 video platforms, test them one by one", and list them all in the app
  and on the marketing page).** 36 platforms added (enum + migration `20261126130000_live_platforms_round2`, host rows
  with subdomain suffixes for Bandcamp and WebCamera.pl). Link shapes yt-dlp cannot read are rewritten: TikTok
  `/embed[/v2]/<id>`, `/player/v1/<id>`, `m.tiktok.com/v/<id>.html` → `www.tiktok.com/@/video/<id>`; VK `live-` →
  `video-`; GoodGame `/channel/<u>` → `/<u>`; SOOP → `play.sooplive.com/<id>` (the only readable host today);
  Bilibili `/video/<BV…>` and LinkedIn `/posts/<slug>` now parse. Some CDNs answer 403 without the page's headers
  (Roya, RaiPlay, Odysee, VK): yt-dlp now prints `%(http_headers)j` and the probe and the worker send only an
  allow-list (user-agent, accept, accept-language, referer, origin, sec-fetch-mode; never cookies). An encrypted live
  playlist (`#EXT-X-KEY` other than `METHOD=NONE`, RaiNews24) is refused at the probe: it would never caption.
  Verified on 2026-11-26 through our own `POST /live/sources/resolve` plus a real session per live link: 22
  platforms live (SERVER_PULL and captions arrived) and 39 recorded (RECORDED), 53 distinct; only those are listed in `LIVE_MARKETING_PLATFORMS`, which now feeds the public
  pages AND the in-app "Supported platforms" list; the copy says "more than 50 platforms". The policy upgrade adds the
  36 platforms to a non-empty `serverPullPlatforms` (production stores an explicit list of 38). Not claimed: Vimeo
  (login), Reddit, Douyin, Naver TV, SHOWROOM, Huya and Niconico live (not HLS), Douyu, Bluesky, Kakao TV, DLive,
  Trovo, 17LIVE, BIGO, Telegram, Nimo, Dropbox (file names with spaces), PandaLive (adult content), RaiPlay live
  (encrypted). Resolve but gave no captions in a real session, so not claimed live: Steam and TwitCasting (signed
  fMP4 segments answer 401/403), PeerTube (garr.tv), WebCamera.pl (no audio track), YouNow (channel went 18+/offline),
  France TV and Match TV (became unreadable between sweep and session). TikTok live and CBS News needed a reviewed
  second CDN in the host pin (`SERVER_PULL_EXTRA_CDN_SUFFIXES`: realcrius.com, cbsivideo.com). Known gap: an OK.ru
  live broadcast reports neither "live" nor a length, so it is probed as a recorded video. The owner asked for 30
  live platforms; 22 are verified today.
- **TikTok share codes (owner link, 2026-11-26):** newer `vt.tiktok.com` codes are up to ~20 characters with `-`; the
  pattern was 5-16 alphanumerics, so the link read as unsupported. Now 5-32 with `-` and `_`.

## Addendum 2026-11-29: researched context and a full export

Owner request: an export carries the highlights, captions and summary, and every summary of a video or live stream
gains context, topic, explanation and research from hundreds of keywords.

- **One `CONTEXT` card per run.** Keywords come from every part of the speech; up to 12 searches are planned from
  them; the pages are read; keywords are taken from those pages too; the brief is written from the speech cards and
  the numbered pages. A fact is shown only with a source number that exists. A link or markup the source text did
  not have rejects the whole brief. Alternative rejected: grounding inside the model call (no source list to check
  against, and no way to keep unsupported facts out).
- **Budgets are policy** (`contextBrief`), because the research and model calls are platform-paid.
- **The end of a run keeps its lease.** The 15 s lease was renewed only once per loop pass; research made the last
  pass outlast it, a second worker claimed the run and stopped it. The worker now renews while the end work runs.
- **Export** is ordered summary, context, highlights, timeline, captions, so a cut at the PDF limit loses captions
  first.

## Addendum 2026-11-30: feature access, per-plan limits, and an unknown plan

- Live now enforces the one feature-access rule of
  [ADR-242](adr-242-one-feature-access-rule-and-a-monthly-thread-allowance.md) on new work and on a running session.
  A running session keeps its last good answer for at most 5 minutes of an auth outage. Keep-and-manage routes
  (history, events, export, delete, close) ask nothing.
- **Decision: an unknown plan prices nothing.** The earlier "fall back to the default plan rather than blocking
  playback" is withdrawn: the default plan has no free seconds, so the fallback charged or stopped people during an
  outage. Settlement is deferred; the user keeps what cannot be priced.
- Two per-plan limits join the policy (longest recorded video, concurrent sessions), optional so an old version keeps
  its behaviour. The Twitch client id moves from the environment into the policy (env fallback for one release).
- Rejected: a stored copy of each user's plan in `claw_live` (a second source of truth that a role or plan change would
  have to invalidate), and billing deferred seconds later with a sweeper (it would charge a closed session at a plan
  read afterwards).

Details: [service-guide-live](../04-backend/service-guide-live.md), "Feature access, per-plan limits and the platform
caps".

## Addendum 2026-12-01: every billed speech call is booked, and a block is permanent

- **Found on a real long Highlight job** (QA record `2026-11-30-highlight-cuts-long-video`): file-service priced only
  the successful chunk call. About 125 cut-off (`MAX_TOKENS`) replies in one run cost money that no ledger showed,
  and a `RECITATION` block answered 502, so callers asked again and paid again.
- **Decision.** Every provider 200 whose answer is not used is priced once. The chunk route returns them in the
  additive `failedAttempts` list (200 and error body) and its caller books them; on user-metered paths the hold is
  released as before and file-service books them in `transcription_platform_costs`. No user is newly charged.
- A content-policy block is 422 `TRANSCRIBE_CHUNK_BLOCKED` (and 422 `TRANSCRIBE_READ_BLOCKED`), unless a
  rate-limited or out-of-quota provider was skipped before it. Everything else keeps 502.
- A `MAX_TOKENS` cut-off stays temporary: it is not a refusal, and the next model or a later try may finish. Its
  cost is now visible, so that choice can be revisited with real numbers.
- Rejected: adding the failed calls into `costMicroUsd` (one figure with two meanings, and no per-model
  attribution); a cost ledger in file-service for chunk calls too (two records of one call); booking a timed-out
  call at a guess (no usage exists).
- **Deploy order:** live-service first, then file-service.

## Addendum 2026-12-01: Live's own model calls are priced, thinking included

- **Found.** Summary, council, translation, report, context and vision calls wrote their `live_provider_costs` rows
  with cost 0, so `dailyBudgetMicroUsd`, the admin cost and margin and `live.run_ended` showed speech only.
- **Decision.** Every answered call is priced on the billed tokens (Gemini's hidden thinking counted once) at the
  model's published rate, and Gemini calls carry the shared thinking setting. No viewer charge reads these rows.
  Details and measurements: [ADR-250](adr-250-unusable-model-replies-are-the-platforms-cost.md), amendment
  2026-12-01.
- **Effect to watch.** The soft stop now counts more spend. With the seeded chains (Ollama first, priced 0 on the
  local rate card; Gemini 3.1 Flash Lite at 0.25 and 1.50 USD per million) the added amount is small, but a dearer
  admin-chosen chain reaches the cap sooner.

## Addendum 2026-12-01: a speech call that never answers is accounted once

- **Found.** Live waits 20 s and Highlight 60 s for `transcribe-chunk`, while file-service gave the provider 120 s.
  A caller could give up first, so nobody booked the call: neither the late reply nor the timeout. A Live caption's
  successful cost was also written only in the fenced commit, so a worker that lost its lease booked nothing.
- **Decision: the caller states its patience.** Header `x-caller-timeout-ms` (a header, so an older file-service
  ignores it; absent, the payer's own 20 s or 60 s applies). Every provider call of a chunk walk ends 3 s before it,
  and no call starts with under 3 s left. file-service therefore learns the outcome while the caller still waits.
- **Decision: exactly one side books each call.** A reply that is written carries every cost and the caller books
  them. A reply that is never written (the caller hung up before it, or while it was sent) makes file-service book
  every call of the request in `transcription_platform_costs`, a good answer as `UNDELIVERED` with its real usage.
  The Highlight worker's gateway does the same for the second hop. In the in-process path the client lets an aborted
  unit go at once, keeps the request open and books the late reply.
- **Decision: a sent call with no outcome is a bounded, flagged estimate.** Timeout, abort, or a connection lost
  after sending (`TIMEOUT`, `CANCELLED`, `CONNECTION_LOST`) is priced at the most it could have been billed: the
  audio sent plus the instruction in, the granted output ceiling out (a per-second model: the seconds sent). It is
  stored `estimated = true` in all three ledgers and counts in platform budgets. An error status, a failed connect
  or a refused request is not billed and not recorded. **No user is ever charged for one.**
- **Changed from the addendum above:** it rejected booking a timed-out call at a guess. A missing row made budgets
  read low on exactly the days a provider is failing; a flagged upper bound is visible and can be left out of a total.
- Live books a heard chunk's cost when the reply arrives, keyed per reply (`stt:<run>:c<startAt>:<uuid>`); the commit
  writes the same key again. Two workers that both heard a chunk made two paid calls and book two rows.
- Admins read `transcription_platform_costs` at `/admin/speech-costs`
  (`GET /api/v1/files/admin/transcription-costs`, admin role and `ADMIN_USAGE_VIEW`, sums only).
- Rejected: raising the callers' waits above 120 s (a 6 s caption cannot wait two minutes, and the lease is 15 s);
  letting file-service keep a late call after answering and record it itself (the caller's budget would never see it,
  or would see it twice); a cost event from file-service to live-service (a second record of one call).
- **Still not covered:** a file-service process that dies during a provider call writes nothing.
- **Deploy order:** none required. Both sides work with an older peer. Both new migrations only add a column.
