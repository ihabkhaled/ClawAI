# Probe round T0, 2026-12-17 (harness check on 20 sites)

Sites probed: 20. Probe rows: 177.

Run from the development machine. The same 20 sites were probed twice; the second run gave identical verdicts, reasons and routes for all 20 (compare.mjs: 20 identical, 0 differ). Run 2 took 144.6 s against 149.1 s. This is the table of run 1. Only public site names, verdicts and route codes are in this file.

## Verdicts

| Verdict       | Sites |
| ------------- | ----- |
| READ_LIVE     | 4     |
| READ_FEED     | 3     |
| READ_API      | 2     |
| METADATA_ONLY | 3     |
| ARCHIVED      | 0     |
| SNIPPET_ONLY  | 0     |
| BLOCKED       | 6     |
| DEAD          | 2     |

## Methods

- M1: ran
- M2: skipped, no --fetch-api address was given
- M3: ran
- M4: ran
- M5: skipped, no --search-config file was given

## Time

- One site, from start to verdict: mean 24.3 s, median 18.8 s, 90th percentile 98.0 s.
- Whole run: 149.1 s, so 7.5 s per site at the concurrency used.
- About 7.2 pages and 8.9 probe rows per site.

## Per site

Note: aljazeera.net is live; the home resolver gave `enotfound`, and two DNS-over-HTTPS services answer for it. A name is dead only when apex and `www.` are NXDOMAIN at two independent DNS services.

| Site                 | Verdict       | Reason                  | Routes                               | URLs read (home, article, search) |
| -------------------- | ------------- | ----------------------- | ------------------------------------ | --------------------------------- |
| aljazeera.net        | DEAD          | enotfound               |                                      | no, no, no                        |
| apnews.com           | BLOCKED       | challenge_page          |                                      | no, no, no                        |
| bsky.app             | READ_API      |                         | M3:atproto                           | yes, yes, no                      |
| dev.to               | READ_FEED     |                         | M3:rss                               | yes, yes, no                      |
| facebook.com         | BLOCKED       | robots_disallowed       |                                      | no, no, no                        |
| globalvoices.org     | READ_API      |                         | M3:rss, M3:wp-rest                   | yes, yes, yes                     |
| kooapp.com           | DEAD          | http_404                |                                      | no, no, no                        |
| lemmy.world          | READ_LIVE     |                         | M1:plain, M3:lemmy, M3:rss, M4:crawl | yes, yes, yes                     |
| lobste.rs            | BLOCKED       | robots_disallowed       |                                      | no, no, no                        |
| mastodon.social      | METADATA_ONLY | one_url_readable        | M3:activitypub                       | no, no, yes                       |
| medium.com           | BLOCKED       | challenge_page          |                                      | no, no, no                        |
| meduza.io            | READ_FEED     |                         | M3:rss                               | yes, yes, no                      |
| news.ycombinator.com | READ_LIVE     |                         | M1:plain, M3:rss, M4:crawl           | yes, yes, no                      |
| quora.com            | BLOCKED       | challenge_page          |                                      | no, no, no                        |
| reddit.com           | BLOCKED       | robots_disallowed       |                                      | no, no, no                        |
| substack.com         | METADATA_ONLY | one_url_readable        | M1:plain, M3:json-ld, M4:crawl       | no, yes, no                       |
| t.me                 | READ_LIVE     |                         | M1:plain, M4:crawl                   | yes, yes, no                      |
| theguardian.com      | READ_FEED     |                         | M3:rss                               | yes, yes, no                      |
| wordpress.com        | READ_LIVE     |                         | M1:plain, M3:rss, M4:crawl           | yes, yes, no                      |
| youtube.com          | METADATA_ONLY | preview_or_listing_only |                                      | no, no, no                        |
