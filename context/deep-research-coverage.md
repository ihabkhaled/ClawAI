# Deep research coverage ledger

What a Deep research job counts, where, and how the end status follows from it. Code: `apps/claw-research-service/src/modules/deep-research`
(`deep-job-coverage.utility.ts`, `deep-job-selector.utility.ts`, `managers/deep-job-engines.manager.ts`, `managers/deep-job-pages.manager.ts`).

| Count (research_jobs column)                   | Meaning                                                                      |
| ---------------------------------------------- | ---------------------------------------------------------------------------- |
| `searchesAnswered`                             | result-page requests an engine answered (a cache hit counts)                 |
| `failedQueries`                                | result-page requests that failed; sent = answered + failed                   |
| `linksSeen`                                    | links the engines returned before dedupe                                     |
| `pagesAttempted`                               | pages tried; robots and domain refusals are taken back out (never attempted) |
| `pagesRead` / `pagesReplaced` / `pagesBlocked` | read with text / replaced by another candidate / refused by robots or policy |

- A platform link answered only by a search snippet or a bare title is NOT read: it counts as tried and failed (`NOT_READABLE`), the source keeps its snippet, and a paid read that ended there is not charged to the owner.
- **K1** pages read / attempted. **K2** answered / sent. **K3** job outcome. Service metrics `claw_research_deep_pages_total`,
  `_searches_total`, `_jobs_total`, admin-only, never in a user reply.
- **End status** (`endStatusOf`): cancelled stays cancelled; nothing collected is FAILED; collected is COMPLETED, or COMPLETED_PARTIAL
  when the stop reason is a gap reason (providers unavailable, no engine, allowance used, time cap, internal failure) or pages failed and were not replaced.
- **Per-source columns**: `rankPage`, `rankPosition`, `providerKind` (engine), `language`, `country`, `sourceType`, `readRoute`, `failureCode`.
- **Bounds**: size settings `research.deepDiscovery.*` clamped by hard code ceilings; memory is one wave of at most `readBatchSize` pages and 6000-character excerpts.
- **Free sources** (`FREE:GDELT`, `FREE:MARGINALIA`, `FREE:COMMON_CRAWL`, `FREE:WAYBACK`): stamped in `providerKind` on the link, counted in `linksSeen` like any engine result and listed in the job's providers used. A free source that was off, keyless, limited or down adds nothing and is never a failed search (`failedQueries` counts engine pages only).

## Open social networks (slice `fin-social-search`, 2026-12-18)

What is searchable by keyword without a sign-in, as measured on 2026-12-17 (a row that fails is skipped; the job goes on):

| Network  | Keyword search | Route (platform row)                                                                         | Not possible without a sign-in                                   |
| -------- | -------------- | -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Bluesky  | yes (posts)    | `bluesky`, `searchPosts` on `api.bsky.app` (public.api.bsky.app answers 403)                 | nothing else; the door may close                                 |
| Mastodon | hashtags only  | `mastodon-social`, `mastodon-online`, `fosstodon`: public tag timeline, one row per instance | free-text status search; instances that close the timeline (422) |
| Lemmy    | yes (posts)    | `lemmy-world`, `lemmy-ml`, `programming-dev`, `feddit-org`: one row per instance             | -                                                                |
| Telegram | via web search | `telegram` site row: `site:t.me <query>`, links read by the Telegram page reader             | search inside Telegram, the Bot API, private channels            |

Each row has the admin `enabled` switch and its own `maxResults` / `timeoutMs`. The catalogue gains the seventh protocol reader, oEmbed
(title, author and text of a page's own endpoint). The rows are job-only (chat research never reads them): a job asks at most 4 of the API rows in its academic round and counts Lemmy as FORUM, Bluesky and Mastodon as SOCIAL.

## How each shipped route reaches a source (2026-12-31)

Every ready-made route, checked against the seeds by `search/seeds/__tests__/source-access-matrix.spec.ts`: a new template without a row here, or a row
that says "search words" for a route that only takes a handle, fails the test. All of them ship switched off with no key. A public page is read by our own reader; a site that refuses
the bot in robots.txt is not read, so all that is left of it is a search snippet, and it is reported as such.

| Route                        | Access           | Takes        | Gives                                                   | Used by a job                 |
| ---------------------------- | ---------------- | ------------ | ------------------------------------------------------- | ----------------------------- |
| `serpent-web`                | web search API   | search words | links and snippets                                      | yes, when the row is on       |
| `serpent-news`               | web search API   | search words | news links and snippets                                 | yes, when the row is on       |
| `serpent-video`              | web search API   | search words | video links and snippets                                | yes, when the row is on       |
| `serpapi`                    | web search API   | search words | links and snippets, one engine per row                  | yes, when the row is on       |
| `brave-search-api`           | web search API   | search words | links and page passages (an excerpt, never a page read) | yes, when the row is on       |
| `serper`                     | web search API   | search words | links and snippets                                      | yes, when the row is on       |
| `mojeek`                     | web search API   | search words | links and snippets                                      | yes, when the row is on       |
| `dataforseo`                 | web search API   | search words | links and snippets                                      | yes, when the row is on       |
| `custom-blank`               | web search API   | search words | what its mapping names                                  | yes, when the row is on       |
| `serpent-youtube-transcript` | paid vendor read | a link       | the transcript                                          | yes, for a link the job found |
| `serpent-youtube-comments`   | paid vendor read | a link       | comments                                                | yes, for a link the job found |
| `serpent-youtube-search`     | paid vendor read | search words | video links and descriptions                            | yes, in a social round        |
| `serpent-reddit-search`      | paid vendor read | search words | post links and titles                                   | yes, in a social round        |
| `serpent-reddit-post`        | paid vendor read | a link       | comments of the post                                    | yes, for a link the job found |
| `serpent-tiktok-search`      | paid vendor read | search words | clip links and descriptions                             | yes, in a social round        |
| `serpent-telegram-channel`   | paid vendor read | a handle     | public channel posts                                    | no: admin Try only            |
| `serpent-threads-profile`    | paid vendor read | a handle     | public posts of one profile                             | no: admin Try only            |
| `serpent-instagram-profile`  | paid vendor read | a handle     | public posts of one profile                             | no: admin Try only            |
| `serpent-x-profile`          | paid vendor read | a handle     | public posts of one profile                             | no: admin Try only            |
| `serpent-substack-posts`     | paid vendor read | a handle     | posts of one publication                                | no: admin Try only            |
| `apify-x-search`             | paid vendor read | search words | public posts                                            | yes, in a social round        |
| `apify-facebook-search`      | paid vendor read | search words | public page posts                                       | yes, in a social round        |
| `apify-instagram-hashtag`    | paid vendor read | a hashtag    | public posts with the tag                               | yes, in a social round        |
| `apify-linkedin-search`      | paid vendor read | search words | public posts                                            | yes, in a social round        |
| `apify-page-reader`          | paid vendor read | a link       | the page text                                           | yes, for a link the job found |

- **A profile lookup is not a search.** A route that takes a handle reads one named account. It cannot find who wrote about a topic, so a job never sends its topic to one.
- The platform registry adds 17 official public APIs (keyless) and 28 site searches (`site:<domain>` on the web engines: links and snippets only).
- **Not available without a sign-in:** search inside Telegram, Threads and Instagram captions, private groups and profiles. No route claims it.
- **An answer of HTTP 200 that carries an error is a failure, never "nothing found"** (`provider-ok-status-errors.spec.ts`, every route above). The row's health check says so too.

## Source catalogue coverage (counted 2026-12-18)

Counted from the seed files (`modules/catalog/constants/catalog-seed-*.ts`), unique domains, one country code per row (a site of several countries counts once per country). Plan target: PLAN.md section 7.3.

| Group                                                                        | Before (2026-12-17)                                | Now                                             | Target            | Distance                                                              |
| ---------------------------------------------------------------------------- | -------------------------------------------------- | ----------------------------------------------- | ----------------- | --------------------------------------------------------------------- |
| Unique domains                                                               | 3,924                                              | 7,181                                           | 6,000-9,000       | inside the range, 1,181 above the floor                               |
| Countries present                                                            | 193 of 193 UN members (198 codes with territories) | same                                            | 193               | none                                                                  |
| Countries with 35 or more domains                                            | 36                                                 | 103                                             | all 193 (35-65)   | 90 countries below 35                                                 |
| Countries with 10 to 34                                                      | 113                                                | 79                                              | none (35-65 each) | 79 countries short by 1 to 25 domains                                 |
| Countries with fewer than 10                                                 | 49                                                 | 0 (the 16 were lifted to 10-13 on 2026-12-18)   | none              | none                                                                  |
| World platform rows (social, forum, blog, video, reference, other; not news) | 94                                                 | 156                                             | 100-120           | reached, above the top of the range                                   |
| Domains probed with the harness (M1, M3, M4)                                 | 3,602                                              | 7,131 rows seeded; 3,602 + 3,529 = 7,131 probed | all               | the 15 rows that are duplicates of earlier domains were not re-probed |

The 16 countries that were under 10 (GW, VC, DJ, KM, DM, TL, SZ, ST, LC, SM, AG, BN, NR, SC, GQ, KI) now hold 10 to 13 domains each: wave 4 (`catalog-seed-countries-wave-4.constants.ts`, 65 official, university, central-bank and broadcaster sites found through the Wikidata official-website property, each proven by a probe with a title naming it) added them because the news directories were used up. They are mostly official and university sites, not news. Report: `scripts/qa/deep-research-catalog/reports/2026-12-18-probe-wave-prod.md`.

What the numbers do not say: forums, blogs and local community platforms per country are thin (the directories list news outlets and media; the new rows are mostly news, TV and agencies). The 10-20 apps and 10-20 community sites per country of the plan are not met anywhere except the platform rows. Types come from the directory class (newspaper, agency, television) and are not checked by a person. Languages come from the page lang tag, corrected by the title script, and can be wrong. No ownership label was added (no named source).

Probe result for the 3,529 sites added or never probed (this PC, Egypt home connection; production can differ): READ_LIVE 3,035 (86%), READ_FEED 80, READ_API 60, METADATA_ONLY 268, BLOCKED 38, DEAD 48. All 48 DEAD names still resolve at two DNS services (timeouts from here), so none was switched off. Report: `scripts/qa/deep-research-catalog/reports/2026-12-18-probe-wave-countries.md`.

Second vantage point (2026-12-18): the 48 DEAD, 38 BLOCKED and 892 doubtful rows were re-probed from the production host. 47 of the 48 DEAD answered there (the home connection had timed out), 427 of the 892 doubtful rows were readable and 384 refuse a bot but are alive; 9 domains were switched off (1 no DNS, 4 for sale, 2 hijacked, 2 parked), the rest stay enabled. 20 names SERVFAIL at both resolvers and stay doubtful.

Review when: the source catalog changes or the site probe is run again.

## Public research reuse (2026-12-31, off)

`research.deepReuse.enabled` is off. When on, an equal research-page job also reads the public pages an earlier one opened ([ADR-354](../docs/13-adr/adr-354-deep-research-reuse-keeps-public-addresses-only.md)). It does not skip searches.
