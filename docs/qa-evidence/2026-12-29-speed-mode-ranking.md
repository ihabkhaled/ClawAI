# QA evidence - speed-mode-ranking

Batch: speed-mode-ranking
Date: 2026-12-29
Commits: (fill in after committing)
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                                              |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | vitest speed-mode-router: 9 passed; routing.manager spec has ranked-pick and unpriced-fallback cases            |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | claw-routing-service tsc --noEmit exit 0, oxlint --type-aware --max-warnings 0 on changed files, npm run build  |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no running stack was called                                                                                     |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | not deployed                                                                                                    |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no e2e spec was run                                                                                             |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN        | candidates come from the plan-filtered eligibility list; not walked with real plan accounts                     |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no screen changed                                                                                               |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | not walked on a deployed build                                                                                  |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | unit tests: cheapest first, dearest first, unpriced dropped, attachment fit ahead of price, AUTO when empty     |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | price comes from the model cost catalog; tunables:check OK; price stands in for speed and strength (documented) |
| L11  | Regression (neighbouring features still work)                           | PASS           | vitest src/modules/routing: 83 files passed, 5365 tests passed                                                  |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | npm run security:check: 7 PASS, 0 FAIL, 0 SKIPPED. No new entry point; the plan gate still runs after routing   |
| L13  | Performance and accessibility                                           | NOT_RUN        | each Fast or Thorough turn prices every eligible model in batches; no load measurement                          |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user text changed                                                                                            |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | routing engine doc and service guide updated; GitHub checks not read yet                                        |

## Findings

- LOW_LATENCY always picked one fixed OpenAI model and HIGH_REASONING one fixed Anthropic model, whatever the plan.

## Open gaps

- Not verified live. No per-model latency or quality score exists, so catalog price stands in for both.
