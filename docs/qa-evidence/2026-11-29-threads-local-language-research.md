# QA evidence - threads-local-language-research

Batch: threads-local-language-research
Date: 2026-11-29
Commits: the feat(threads) research commit that adds this record
Verdict: DONE

Owner request: Threads should search much more for content and context, in different languages, with more sources
from several regions and countries.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | New local-query specs and Google `gl` cases; generation 103 files / 1267, research 100 files / 1158 plus the adapter spec 28                                                      |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | generation and research typecheck 0; root eslint `--max-warnings 0` on changed files; hooks build                                                                                 |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | `live-thread-local-research.mjs` 4/4: research `search_runs` rows show `{"country": "eg", "language": "ar"}` with Arabic queries about the bridge                                 |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen change; the progress panel shows research queries as before, now some in other languages                                                                                |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | `scripts/qa/live-thread-local-research.mjs` committed here and run                                                                                                                |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No route or permission change; research runs under the owner as before, with the existing allowance checks                                                                        |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No layout change                                                                                                                                                                  |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | A real start about an Egyptian bridge collapse searched 9 times, including Arabic searches targeted at Egypt                                                                      |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | English stories with no local angle keep six queries; a bad language or country code is dropped; older planner replies still parse; spend stop keeps both languages               |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | Up to twice the searches per generation, stated in the change note and ADR addendum; the research spend ceiling and healing bounds are unchanged                                  |
| L11  | Regression (neighbouring features still work)                           | PASS           | Full generation and research suites, including the 50-scenario reliability replay                                                                                                 |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | Planner output stays untrusted data: queries are clamped to 160 characters, codes validated by pattern on both sides; no key or URL added; `npm run security:check` before commit |
| L13  | Performance and accessibility                                           | PASS           | Same concurrency (4 queries at a time); bundle size unchanged at 100,000 characters                                                                                               |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No user-facing string changed                                                                                                                                                     |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | generation and research notes, ADR-195 addendum, change note; security:check reads GitHub alerts (0 open)                                                                         |

## Findings

1. A 140,000-character bundle broke the "half of the gateway prompt" limit (caught by an existing spec): kept
   100,000 and raised only the number of sources.

## Open gaps

- Brave still searches from the US.
- Production proof needs the deploy.
