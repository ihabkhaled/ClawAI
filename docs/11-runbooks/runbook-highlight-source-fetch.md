# Runbook: the paid fetch for YouTube links our server is refused on

Decision: [ADR-302](../13-adr/adr-302-highlight-paid-fetch-for-refused-youtube-links.md). It is built and unit-tested.
**Not deployed. Live proof pending.** It ships OFF. Nothing here needs an env var or a deploy once the code is live: the
key is entered on an admin screen.

What it does: a Highlight YouTube link is read by our own server first. Only when YouTube refused our server, and an admin
switched this on, the API role asks an outside service (Apify) for the video's length and a temporary download link. The
worker downloads that link through the egress guard and scans it like any link download. YouTube only. Live is not
covered (the vendor refuses live streams). The platform pays, about $0.003 for each refused video.

## Before you start

| Check                         | How                                                                                                              |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| The server can store a secret | Open the card. If it says the server has no encryption key, `ENCRYPTION_KEY` is missing for `live-service`.      |
| YouTube downloads are allowed | The policy switch `youtubeDownloadEnabled` (ADR-272) must not be off. Off means no YouTube download of any kind. |
| You have an Apify API token   | From the Apify console, Settings, API and integrations. Use a token of the account you want billed.              |

## Turn on

1. Open `/admin/highlights`, Overview and settings, the card for the paid YouTube fetch (next to the YouTube app card).
2. Paste the Apify API token. It is write-only: after you save, the card says a token is stored and never shows it.
3. Press **Test**. A good key answers with the plan name and the monthly credit left. `NO_TOKEN` means nothing is stored
   (or the server has no encryption key), `REJECTED` means Apify refused the key, `UNREACHABLE` means no answer in time.
4. Pick the quality: 360p, 480p, 720p or 1080p. The default is 720p. The vendor charges the same at every quality, so a
   lower one saves no money, only our download time and disk, and costs clip sharpness. The value in force is never
   above the policy's `maxSourceHeight`. 144p and 240p are not offered: they are below the frame cells the models see.
5. Check the three numbers: download links one job may ask for (default 2, 1 to 5), paid calls a day for the whole
   platform (default 300, 0 to 100000), and the wait for the vendor in seconds (default 120, 30 to 300).
6. Switch **on** and save. The change is audited without the key.
7. Prove it on the dev stack first: make our own download fail, run one short link, and watch "used today" go up.
   Production proof uses the QA Pro account (`.clawai-lab/qa-accounts/accounts.txt`), one real blocked link, spend under
   $0.05. Never test the block against YouTube beyond normal use.

## Read the daily counter

The card shows "used today": paid calls made in the current UTC day, facts and download links together. It comes from
`highlight_source_fetch_days` (one row per UTC day, `facts_calls` and `link_calls`). When it reaches the daily cap, no
paid call is made until the next UTC day and refused links are answered as blocked, as before. A counter that cannot be
read also means no paid call. To read it by hand:

```sql
SELECT day, facts_calls, link_calls FROM highlight_source_fetch_days ORDER BY day DESC LIMIT 7;
```

A day costs about `facts_calls * 0.0005 + link_calls * 0.0017` US dollars. Compare with the credit the **Test** button
shows. Raise the cap only on purpose.

## Rotate the key

1. Make a new token in the Apify console.
2. Paste it in the card and save. A new token replaces the old one; leaving the field empty keeps the stored one.
3. Press **Test**. Then delete the old token in the Apify console.

To remove the stored key without a new one, use the card's remove option (`clearToken`); the feature then cannot make a
paid call even if it is switched on. Rotate on a real leak only (the key is in no env file, log or git, so a leak means a
person or a screen showed it).

## Turn off

Switch the card off and save. It takes effect on the next call: an attempt in flight finishes or fails as today. Turning
off never touches jobs already past ACQUIRE. To stop every YouTube download at once, including our own, set
`youtubeDownloadEnabled` off in the policy.

## The vendor changes its price, or disappears

1. Switch the card off. Refused links are answered as blocked again ("upload the file instead"): nothing breaks.
2. The vendor can reprice (the download actor went from $0.99 to $1.69 per 1,000 in November 2026) or remove an actor.
   The actor names are constants (`HIGHLIGHT_SOURCE_FETCH_FACTS_ACTOR`, `HIGHLIGHT_SOURCE_FETCH_LINK_ACTOR`): another
   actor has another input and answer shape, so swapping one is a code change and a new ADR amendment.
3. The named alternative is **Vid Kraken**. Google's YouTube Data API is the documented alternative for the length only.
4. Proxies, cookies, accounts and PO tokens of our own stay banned whatever the vendor does.

## Where to look when a refused link still fails

Read `docker logs claw-live-service` (API role: link check, gateway) and `docker logs claw-highlight-worker` (PREFLIGHT,
download). The logs carry **only failure kinds and statuses**: `REJECTED` (the key was refused), `UNREACHABLE` (no answer,
a network failure, a 5xx or 429) and `NO_RESULT` (an empty or unusable answer, a link off the vendor's host), and the
job's `HIGHLIGHT_` code. They never carry the token, the vendor's raw answer or a full download link (only its host).
Do not add a log line that does.

| What you see                                         | Likely cause and step                                                                                            |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| The job still ends `HIGHLIGHT_SOURCE_SERVER_BLOCKED` | Card off, no key, daily cap reached, or the vendor failed: read the card and the counter, then the log kinds.    |
| `REJECTED` in the log                                | The vendor refused the key. Press **Test**, rotate the key.                                                      |
| `UNREACHABLE` often                                  | The vendor is slow or down. Raise the wait only up to 300 s; otherwise switch off.                               |
| `HIGHLIGHT_SOURCE_UNSUPPORTED` after a fetched file  | The file was longer than the length plus the tolerance, or the sniff or ClamAV refused it. This is correct.      |
| `HIGHLIGHT_UPLOAD_SCAN_UNAVAILABLE`                  | The scanner gave no verdict; the job waits and retries, never goes on unscanned. See `runbook-highlight-worker`. |
| A live stream, private video or other platform       | The vendor refuses these. Expected; nothing to fix.                                                              |
| `vendor link redirect refused to=https://<host>`     | The vendor moved its files to a new host. Check that it is the vendor's, then add it to the host list in code.   |
| A fetched file retried with `SOURCE_INCOMPLETE`      | Its picture or sound stopped early (a 98-minute live replay). Asked again one quality lower; nothing to fix.     |
| `source does not decode, fetching it again`          | SCAN found a range that does not decode and fetched the source once more. Two in a row fail the job.             |
| The vendor answers `download.failed` for every video | Its own service is down (seen 2026-12-13). Jobs end with YouTube's refusal; try again later.                     |

## The vendor's file hosts (production, 2026-12-13)

720p files came straight from `*.fastsaver.io`. 360p answered `api.fastsaver.io` with a 307 to
`yt1s-worker-N.dlsrv.online`, which was refused until `dlsrv.online` was added to
`HIGHLIGHT_SOURCE_FETCH_LINK_HOST_SUFFIXES`. A refused hop now logs its host (never its path).

## Not verified

A long video's length against the file, age-restricted, members-only and region-locked videos, and 1080p files.

## "The backup video fetch hit its plan limit"

1. **Meaning.** Apify ran the actor but refused this account's plan ("Monthly run limit exceeded per user"). Credit on
   the account can be almost full. Refused links keep failing with the blocked message.
2. **Confirm.** Log line `source fetch apidojo~youtube-scraper: PLAN_LIMIT`; in the Apify console the run's log says the
   same.
3. **Fix.** Subscribe the Apify account to a paid plan, then press **Test** on the Highlight fetch card. That ends the
   pause; otherwise it ends at the next UTC day.
4. **Do not** retry links to check: every refused run is billed.
