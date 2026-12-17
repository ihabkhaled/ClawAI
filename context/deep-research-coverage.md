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
