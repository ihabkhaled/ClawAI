# Deep research catalogue, countries wave (dr-catalog-countries)

Date: 2026-12-17 night to 2026-12-18. Vantage: **a home connection in Egypt** (one machine). The production server may see other results (blocks by country or hosting range); rerun from the server before trusting any BLOCKED or timeout row.

Tool: `scripts/qa/deep-research-catalog` (polite pacing, bot name `ClawAI-ResearchBot/1.0`, robots.txt obeyed, no login, cookie, captcha solving, proxy or paid call). Methods run: M1, M3, M4. **M2 and M5 were not run.** Concurrency 2 to 6 on a shared PC. Only verdicts, routes and numbers are stored; the raw rows stay in a git-ignored folder.

## 1. What was probed

| Group                                                                                       | Sites     | READ_LIVE | READ_FEED | READ_API | METADATA_ONLY | BLOCKED | DEAD   |
| ------------------------------------------------------------------------------------------- | --------- | --------- | --------- | -------- | ------------- | ------- | ------ |
| The 322 domains added on 2026-12-17 and never probed                                        | 322       | 280       | 4         | 7        | 13            | 11      | 7      |
| Wave 2: country sites (w3newspapers.com, Wikidata) and 63 world platform rows               | 2,457     | 2,103     | 63        | 40       | 197           | 21      | 33     |
| Wave 3: country sites (world-newspapers.net and .com, a web search for the smallest states) | 715       | 619       | 12        | 12       | 58            | 6       | 8      |
| Wave 4: the last small-state additions                                                      | 35        | 33        | 1         | 1        | 0             | 0       | 0      |
| **Total**                                                                                   | **3,529** | **3,035** | **80**    | **60**   | **268**       | **38**  | **48** |

## 2. How the new domains were found

1. Candidates: country pages of public directories (w3newspapers.com, world-newspapers.net and .com; robots allow them) and the Wikidata official-website property for newspapers, news agencies, magazines and TV channels, plus a few outlets a web search named for the smallest states. About 9,000 candidate hosts.
2. Gate before the seed: each host had to resolve and answer HTTP 200 with a page title through the harness fetch client (robots obeyed), with no parked, for-sale, error, gambling, adult, malware or extremist title or name, no redirect to another site, and no university, tourism, shop or ministry look. About 4,400 passed the first gate; a cap of 60 domains per country was applied.
3. Types come from the directory class, languages from the page lang tag corrected by the title script. No ownership label (no named source).

## 3. Dead and blocked

1. **48 DEAD, 0 switched off.** All 48 names resolve at two DNS services (Cloudflare and Google, apex and `www.`), so they are alive and only timed out, reset or errored from here. By the catalogue rule a name is dead only when apex and `www.` are NXDOMAIN at two services; none is. One was fixed by re-probing (fasozine.com answered on the retry). alittihad.ae redirects to aletihad.ae, which also timed out from here; left as seeded.
2. **38 BLOCKED**: host_blocked 15, robots_unreachable 7, challenge_page 5, robots_disallowed 5, rate_limited 3, forbidden 3. A block is a valid recorded outcome.
3. Full list with reasons and countries: `2026-12-18-probe-wave-countries-dead-and-blocked.txt`.

## 4. World platforms

63 platform rows were added (48 new domains and 15 existing domains now also tagged world; forums, Mastodon-family and Lemmy-family instances, blogs, video, reference, other). The count of non-news world rows is now 156 against the plan's 100 to 120. Some answered 403 or a robots refusal (stackoverflow.com, fandom.com, dcard.tw, peertube.tv): they are real platforms and are kept; BLOCKED is their recorded verdict.

## 5. Not done

1. M2 (product fetch route) and M5 (`site:` search) not run; no probe from the production server.
2. 16 countries stay under 10 domains (list in `context/deep-research-coverage.md`); the directories hold no more for them.
3. Forum, blog and community sites per country are thin; the directories list media only.
4. Countries capped at 60 have more candidates not yet taken.
