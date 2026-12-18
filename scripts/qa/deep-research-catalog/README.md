# Deep research catalogue probe

A polite, resumable probe. It takes a list of sites and records, per site, URL and method, what can really be read.
Plain Node (24), no dependencies. Runbook: [`skills/probe-a-platform.md`](../../../skills/probe-a-platform.md).

```
node scripts/qa/deep-research-catalog/seed-to-sites.mjs <CATALOG-SEED.md> <sites.json>
node scripts/qa/deep-research-catalog/probe.mjs --sites <sites.json> --out <folder> [--label T0] [--only a.com,b.org] [--limit 20]
node scripts/qa/deep-research-catalog/compare.mjs <folder-a> <folder-b>
```

Write `sites.json` and every `--out` folder into a git-ignored place (for example `.clawai-lab/deep-research-probe/`).
The committed catalogue is a different thing (slice `dr-catalog`); this tool only reads a list.

## Input: `sites.json`

A JSON list. Each entry: `domain` (required, may carry `:port`), `name`, `countries[]`, `languages[]`,
`sourceType` (`social`, `forum`, `blog`, `video`, `review`, `news`, `community`, ...), optional `feed`, optional
`sampleUrls: { home, article, search }`, optional `protocols: ['atproto']`, optional `baseUrl` (for a test server).
`sourceType: news` skips the fediverse check. Entries with a bad or repeated domain are dropped.

## What one site costs

Per site: `robots.txt`, the home page, then up to a feed (or three guessed feed paths), a sitemap, WordPress REST (when the page says
WordPress or no feed was found), Discourse (when hinted or typed forum), nodeinfo plus one platform API (for non-news sites),
the article page, the search or tag page, an oEmbed answer, and two more crawl pages. About 10 to 25 requests, one at a time per host,
`--host-delay-ms` apart (default 1500; a larger `Crawl-delay` wins, up to `--max-crawl-delay-ms`).

## The URLs and the methods

Three URLs per site: home or listing, one article or post, one search or tag page. They come from the catalogue's
`sampleUrls`, else from the home page (links, a GET search form, a tag link), the feed or the sitemap. WordPress `?s=` is the only guess.

| Code | Method                                                                                                                                                   | Runs                                                                                          |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| M1   | plain request, robots.txt verdict, status, content type, size, real text length                                                                          | always                                                                                        |
| M3   | RSS/Atom, sitemap and news sitemap, WordPress REST, Discourse JSON, JSON-LD article, oEmbed, ActivityPub (Mastodon family), Lemmy, PeerTube, AT Protocol | always                                                                                        |
| M4   | crawl of three pages from the home page                                                                                                                  | always                                                                                        |
| M2   | the product's own fetch route (`POST /internal/research/fetch`)                                                                                          | with `--fetch-api <local address>`, `--fetch-token-env <ENV NAME>` and `--fetch-user-id <id>` |
| M5   | `site:<domain>` through each search engine in `--search-config <engines.json>`                                                                           | with that file; an engine whose key variable is empty is skipped                              |

`engines.json` is a list of `{ name, urlTemplate (with {query}), keyEnv, keyIn: "header"|"query", keyName, keyScheme, itemsPath, fields: { title, url, snippet } }`.
Keys are read from the environment by the variable's NAME. They are never printed, never written to a row or a report.
Skipped methods are named in `summary.md` with the reason.

## Verdicts

Per site, from the plan: `READ_LIVE`, `READ_FEED`, `READ_API`, `METADATA_ONLY`, `ARCHIVED`, `SNIPPET_ONLY`, `BLOCKED`
(with the reason), `DEAD` (with the reason). A site works when a lawful route returns real text for at least 2 of its 3 URLs
(`--min-text-chars`, default 200; 60 for one social post). A block by the site is a valid, recorded outcome.

## Politeness and safety (every one is tested)

- The product's bot name `ClawAI-ResearchBot/1.0` (what research-service sends), no other.
- `robots.txt` is read for every host and obeyed on every URL and every redirect hop. A 401, 403 or 429 on `robots.txt`, or a 429 on a page, stops that host.
- One request at a time per host, a delay between them, a cap on requests in flight over all hosts, a timeout, a response size cap (also after decompression).
- Private, loopback, link-local, reserved and local-name addresses are refused, for a literal address, a name that resolves to one, and every redirect.
- Page text is read from the page with the most text among its article, main and body regions (menus, headers, footers and asides removed, forms kept: some sites put the whole page in one form). A page that is still short is `THIN` with reason `thin_page`, or `body_over_size_cap` when the body was cut at the size cap.
- No retry, no other address, no other route around a block. Binary bodies are not read. Public pages only: no login, cookie, captcha or proxy.

## Output (in `--out`)

- `rows.jsonl`: a `run` row, one `probe` row per (site, URL, method), one `site` row with the verdict, a `run-end` row. A site's rows are written in one append after its verdict.
- `summary.md` and `summary.json`: verdict counts, methods run or skipped, timing, one line per site. Only site names, verdicts and route codes: no page text.
- Resume: run the same command again; sites with a `site` row are skipped. `--fresh` starts over.
- Two runs over a stable list give the same verdicts: `compare.mjs` lists any difference and exits 1 on a changed verdict.

Tests: `tools/__tests__/deep-research-probe-*.test.mjs` (a real local HTTP server per fixture site).

## Second vantage point: the production host

`prod-host-probe.sh` re-checks a list of domains from the production host over `ssh ClawAI` (read-only: `dig` at 1.1.1.1 and 8.8.8.8, one `robots.txt` and one home-page GET per domain, the product's bot name, 4 at a time, 15 s). Use it before a DEAD, BLOCKED or doubtful domain is switched off; the usage line is in the script header and in `skills/add-a-source-to-the-research-catalog.md`. Report: `reports/2026-12-18-probe-wave-prod.md`.
