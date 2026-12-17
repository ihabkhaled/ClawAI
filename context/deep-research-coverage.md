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
