# ADR-302: Highlight Studio asks a paid fetch service for a YouTube link only after our own server was refused

- Status: Accepted (2026-12-13, owner decisions). Built and unit-tested. Not deployed. Live proof pending (local dev
  stack first, then production with the QA account). Ships OFF.
- Amends: the addendum of 2026-12-02 in [ADR-237](adr-237-highlight-studio.md) ("never goes around the bot check; no
  proxy, residential pool, ...") and item 9 of
  [ADR-272](adr-272-highlight-big-uploads-are-scanned-in-windows-and-more-limits-are-settings.md) ("no proxy, cookie,
  login or token fallback is planned"). Both are changed only as decision 11 says.
- Rules: [rule 69](../../rules/69-security-pass-on-every-change.md),
  [rule 73](../../rules/73-every-byte-a-user-hands-us-is-scanned-before-use.md),
  [rule 76](../../rules/76-business-and-operational-numbers-are-registry-settings.md).
- Plan: [2026-12-13-highlight-youtube-fetch-fallback](../superpowers/plans/2026-12-13-highlight-youtube-fetch-fallback.md).
  Runbook: [runbook-highlight-source-fetch](../11-runbooks/runbook-highlight-source-fetch.md).

## Amendment 2026-12-25: a refused plan is paused, named and reported

- **What happened.** Every refused YouTube link failed in production from at least 2026-12-23. The facts actor
  (`apidojo/youtube-scraper`) runs a free Apify account in demo mode only, a few runs a month; past that its run
  succeeds, returns ten `{"noResults":"True"}` items and bills them (0.005 USD a run). Its status message asks for a
  paid plan. The account had 4.73 of 5 USD credit left, so credit was not the cause.
- **Why the user saw "check the link".** The browser gave up after 30 s while the server was still working, and a
  failure with no code showed the "could not be read" sentence.
- **Decision.** An all-placeholder answer whose newest run asks for a paid plan is `PLAN_LIMIT`. That call kind is not
  paid for again until the next UTC day, or until an admin saves or tests the card (in memory: a restart costs at most
  one more refused run). Every admin is told once per kind per day (`HIGHLIGHT_SOURCE_FETCH_LIMITED`). The link check
  may now take 200 s (browser and both nginx edges), a check with no answer says so, and the blocked message suggests
  uploading the file. The error code is unchanged (decision 10).
- **Owner decision (2026-12-25).** Apify and the current actor stay. The actor states that a paid plan removes its limit (not tested).

## Context

- **Production is blocked at times.** ADR-237's addendum of 2026-12-02 counted, over 12 hours, link checks answered
  `HIGHLIGHT_SOURCE_SERVER_BLOCKED` 4 times and `HIGHLIGHT_SOURCE_TIMEOUT` 5 times, and 4 bot-checks in 6 hours, while the
  same video read fine hours earlier. The block hits the link check first, then PREFLIGHT, then the download. A refused
  link ends as "upload the file instead". Production's current block rate is not measured (the last count is that one).
- **Proxies are a NO-GO.** The 2026-12-13 look at Webshare's offer found it too costly per video, against policy, and
  it would hand our own egress address check to a third party
  ([investigation](../research/webshare-proxy-investigation.md)).
- **The owner asked (2026-12-13):** try our server first; when YouTube refuses it, use a paid download API; set the key
  and the quality from the Highlight admin page; pick the lowest quality the models really need.
- **Vendor facts, measured on 2026-12-13** with the owner's key (about $0.006 spent):
  - Download actor `coder2077/youtube-video-downloader` on Apify: flat $0.00169 a download plus $0.00005 a run, the
    same at every quality and length. It accepts 144p to 1080p (also 1440p, 2160p, mp3, m4a).
  - A 19 s video at 144p: link in 7 s, 0.5 MB, valid MP4. A 15 minute video at 144p: link returned, 18 MB in 17 s.
    The link is on the vendor's own host, signed, valid about 5 minutes.
  - The download answer has **no length** (`duration: null`). A Vimeo link is refused (YouTube only). Two live streams
    were refused (`download.failed`): no live support.
  - Metadata actor `apidojo/youtube-scraper`: $0.0005 a video; title, length (904 s for the 15 minute video, correct),
    `isLive`, `isPrivate`, format heights; answered in 6 s.
- **Facts from our own code.** With no length there is no plan limit and no price
  ([ADR-273](adr-273-highlight-measures-a-missing-length-before-pricing.md)), so a download fallback alone would never
  be reached: the link check needs the length too. The models never see more than 320x180 (SCAN decodes at
  `scale=320:-2`, frame cells are 320x180). The clips are cut from the same file, and the Full-HD output tier needs a
  source whose short side is 1000 or more. The Highlight worker holds no platform secret and has no route out except
  the public-only `highlight-egress` proxy, so every keyed or paid call is made by the API role.

## Decision

1. **Our own attempt always runs first.** The paid service is asked only after our own read or download ended with
   `HIGHLIGHT_SOURCE_SERVER_BLOCKED`, `HIGHLIGHT_SOURCE_RATE_LIMITED` or `HIGHLIGHT_SOURCE_TIMEOUT` on a YouTube link, only
   when an admin switched it on and stored a key, and never while `youtubeDownloadEnabled` is off (ADR-272, item 8).
2. **Three places, YouTube links only.**
   - The link check (API role, `HighlightSourceProbeService`) asks the facts actor for the title and length. A live,
     private or missing video is refused with the existing codes. The plan's length limit and the price use that
     length. The answer's video id must equal the id in the link.
   - PREFLIGHT (worker) asks the API role over the worker gateway (`source/fetch-ready`) for the same facts, and reserves
     disk from the stated format sizes or, failing that, the length times a fixed rate for the quality in force.
   - ACQUIRE (worker) asks the gateway (`source/link`) for a temporary download link. The API role checks the running
     job and its lease, the per-job count and the daily cap, calls the download actor, checks the returned video id and
     returns the link and the file extension.
3. **The API role holds the key and makes every paid call. The worker only fetches a link.** The worker class
   `HighlightFetchDownloadManager` (`media/managers/highlight-fetch-download.manager.ts`) fetches the link at once
   (it lives about five minutes) through the injected `EGRESS_UPSTREAM`: https on 443 only, at most two redirects,
   each asked of the guard again, a stated size above the link cap refused before a byte is read, the byte cap and the
   180 s stall watchdog while streaming. The worker gets no grant on the new tables, no new secret and no new network.
4. **The downloaded file is scanned like any link download.** It goes through `HighlightSourceScanService.scanDownloaded`
   (sniff and ClamAV in the isolated worker), then the ffprobe media check, then SCAN. A scanner that is down or unsure
   refuses. A finished `source.<ext>` is scanned again on a resumed unit, not fetched again.
5. **Held to the length.** At ACQUIRE a file longer than the job's length plus the completeness tolerance is refused
   (`HIGHLIGHT_SOURCE_UNSUPPORTED`), as ADR-273 does for measured hosts; a shorter one is already
   `HIGHLIGHT_SOURCE_INCOMPLETE`. A vendor that returns another video cannot be underpriced.
6. **Settings, one admin card** next to the YouTube app card, stored in the singleton table
   `highlight_source_fetch_config` (row `singleton`). Every number is an admin-editable, audited value with a seeded
   default and bounds (rule 76):

   | Field                   | Default | Bounds              | Note                                                       |
   | ----------------------- | ------- | ------------------- | ---------------------------------------------------------- |
   | `enabled`               | false   |                     | off until an admin turns it on                             |
   | `apiTokenCipher`        | none    |                     | sealed with `ENCRYPTION_KEY`, bound to the row, write-only |
   | `quality`               | 720     | 360, 480, 720, 1080 | never above the policy's `maxSourceHeight` at run time     |
   | `maxAttemptsPerJob`     | 2       | 1 to 5              | paid download links one run of a job may ask for           |
   | `maxCallsPerDay`        | 300     | 0 to 100000         | all paid calls of the platform in a UTC day                |
   | `requestTimeoutSeconds` | 120     | 30 to 300           | wait for the vendor's answer                               |

   The actor names and the vendor's hosts are constants marked `// invariant(provider-limit)`: another actor has another
   input and answer shape, so swapping it is a code change. There is no new env var.

7. **Quality: default 720p, admin choice of 360p, 480p, 720p or 1080p.** 144p (256x144) and 240p (426x240) are not
   offered: 144p is below one 320x180 frame cell, so every cell is enlarged and blurred. The vendor charges the same at
   every quality, so a lower quality saves no money; it only saves our download time and disk and costs clip sharpness.
   A stated size above the link cap steps one quality down and counts as the next attempt. A vendor answer with no
   usable link is asked again while the run has attempts left, **one quality lower each time** (360p is asked again at
   360p): on 2026-12-13 the vendor refused 720p of a 98-minute live recording on every ask and gave 480p and 360p at
   once. Each ask is one counted attempt, never more. The count is per run (the job id plus `startedAt`), so a
   continued job (ADR-270 amendment) may ask again; a continue is bounded by the plan's daily limit.
8. **The key never leaves the API role.** It is write-only: the admin `GET` returns `hasToken` only. It is never in a
   log, an error, the worker, the browser, an env file or git. The sealer moved from the YouTube folder to
   `highlights/shared/services/highlight-secret-sealer.service.ts` (`HighlightSecretSealerService`), because two features
   now use it. The admin routes are `GET|PUT highlights/admin/source-fetch` and `POST highlights/admin/source-fetch/test`
   (the test returns the plan name and the monthly credit left, a fixed field list, never the vendor's raw answer).
9. **The platform pays.** About $0.0005 (check) + $0.0005 (PREFLIGHT) + $0.0017 (download) = about $0.003 for a refused
   video. The user's price does not change. Ceilings: the existing `probesPerUserPerDay`, `maxAttemptsPerJob` and
   `maxCallsPerDay` (counted in `highlight_source_fetch_days`, shown on the card as "used today"). A counter that cannot
   be read means no paid call.
10. **When the paid service also fails** (vendor error, timeout, expired link, cap reached, counter unreadable, feature
    off) the job or the check ends with the original blocked code, as before. No new user-facing error and no extra
    retry loop.
11. **What changes, and exactly what stays banned.**
    - Changed: ADR-237's "never goes around the bot check" and ADR-272 item 9's "no fallback is planned" are replaced by
      this: after a refusal, and only when an admin switched it on, an outside service fetches the video and we download
      its file.
    - Still banned, with no exception: cookies, accounts and logins, proxies and IP pools of our own, residential or
      datacenter, PO tokens and PO-token providers, solving or skipping the bot check, a spoofed client beyond yt-dlp's
      own default and the existing `android_vr` fallback, a higher request rate, and any of these in chat's link
      analysis (ADR-271) or in Live. The Terms of Service risk the owner accepted in ADR-272 item 8 stays the owner's;
      `youtubeDownloadEnabled` still turns every YouTube download off at once, this path included.
12. **Out of scope.** Live (the vendor refuses live streams), chat's link analysis, every platform except YouTube.
    Uploading a file stays the sure path.

## Security

| Threat                               | Answer                                                                                                                       |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| Key leak                             | Sealed at rest, write-only route, API role only, never logged; a spec asserts the `GET` and the logs carry no key            |
| The vendor link points inward (SSRF) | The worker reaches it only through the public-only, address-pinning egress guard; https on 443; every redirect asked again   |
| The signed link leaks                | Only its host is logged, never the address; the link is used within its five minutes and not stored                          |
| A hostile file                       | The same sniff, ClamAV, ffprobe whitelist and byte cap as every link download; refused when the scanner is down (rule 73)    |
| A different or longer video          | Video id checked in the API role; length checked at ACQUIRE                                                                  |
| A link off the vendor's host         | The client accepts only the vendor's own file hosts and listed container extensions                                          |
| Burning platform money               | Our own attempt first; per-user probe limit; per-job and per-day caps; the counter fails closed                              |
| Vendor slow, down, repriced or gone  | One bounded wait, then today's blocked answer; switch the card off                                                           |
| Worker isolation                     | Unchanged: no new network member, no new secret, no grant on the two tables; `highlight-worker-network.test.mjs` stays as is |

**Data processing.** The vendor receives the video address only: a `youtube.com/watch?v=<id>` address built from the
video id, never the user's text, and no user id, email or address of ours. It sees our server's calls and the key's
account, not our users. The link check, PREFLIGHT and ACQUIRE of a refused link each send that address once or twice.

## Consequences

- A YouTube link that was refused from our server can become a job, for about $0.003 paid by the platform.
- A third party can reprice or disappear (the download actor went from $0.99 to $1.69 per 1,000 in November 2026).
  Then the card is switched off and links are answered as blocked again. The named alternative is Vid Kraken.
- The facts actor adds one paid call to the link check of each refused link. The check is slower by the vendor's
  answer time (about 6 s measured).
- One more byte path enters the worker. It has its own row in
  [`context/upload-entry-points.md`](../../context/upload-entry-points.md) (21e) and its own entry in the guard.
- Two new tables in `claw_live`: `highlight_source_fetch_config` and `highlight_source_fetch_days`
  (migration `20261213120000_highlight_source_fetch`, additive).

## Rejected

- **A proxy, residential pool, cookies, accounts, PO tokens or check-solving of our own.** Still banned (decision 11):
  cost, the Terms of Service, and our own egress address check.
- **The API role downloads the file and hands it to the worker.** Media bytes in the API container before a scan break
  rule 73 (the reason ADR-273 refused LinkedIn).
- **The egress proxy calls the vendor.** It would put a secret and vendor logic into the network boundary container.
- **Google's YouTube Data API for title and length.** Free, but a second key, and it ties Google's API into a download
  flow Google has said it does not approve (ADR-272 item 8). Kept as the documented alternative if the metadata actor
  disappears.
- **144p and 240p as admin choices.** Below the 320x180 cell the models see, and the vendor price is the same.
- **A paid call first, or in parallel with our own.** It would spend money when our own attempt would have worked.
- **The key in an env var or in code.** An admin enters it; rule 76 and the secret rules keep it out of git and env.
- **Charging the user for the vendor call.** Owner decision: the platform pays, the price is unchanged.
- **Live and other platforms.** The vendor refuses live streams and Vimeo; not claimed.

## Testing

Built and unit-tested: the client's answer parsing (id mismatch, a link off the vendor's host, `ok: false`, an empty
list), the settings service (sealing, write-only token, bounds, audit without the key), the daily counter, the link
check's fallback (blocked, live, private, id mismatch, feature off, cap reached, vendor error), the gateway routes
(lease, per-job count, daily cap), and the worker's fetch (https and 443 only, redirect limit, size refusal and step
down, stall, length check, a finished file scanned again). Guards: `upload-entry-points-scanned`,
`highlight-worker-network`, `tunables:check`, the secret scan, and a Postgres spec that the worker role cannot read
either new table.

**Live proof pending.** Planned: the vendor path forced on the dev stack (own download made to fail) for one short and
one 15 minute video at 360p and 720p, then one real blocked link on production with the QA Pro account (spend under
$0.05). No test of the block itself against YouTube beyond normal use.

**Not verified:** a long video's length against the file (only 19 s and 15 min were fetched); age-restricted,
members-only and region-locked videos; 1080p files; the actor's price history beyond the one known change.

**Production run (2026-12-13):** 720p came straight from `*.fastsaver.io` (720x1280, 75 s, one link call). 360p
redirected (307) from `api.fastsaver.io` to `yt1s-worker-N.dlsrv.online`, which the host list refused, so the job ended
with the original refusal. `dlsrv.online` was added to the list and a refused hop now logs its host. After that
release (v1.296.1) 360p passed: one link call, the 307 followed, file 640x360, 241 s, with sound, scanned, then SCAN,
TRANSCRIBE, RESEARCH, OBSERVE and CANDIDATES. The quality was set back to 720p.
