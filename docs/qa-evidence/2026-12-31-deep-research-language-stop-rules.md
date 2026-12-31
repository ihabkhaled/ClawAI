# QA evidence - deep-research-language-stop-rules

Batch: deep-research-language-stop-rules
Date: 2026-12-31
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                   |
| ---- | ----------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | vitest `deep-research`: research-service 1246 passed, 148 skipped (need a database); chat-service 520 passed, 10 skipped                             |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `tsc --noEmit` clean in research-service and chat-service; oxlint and prettier clean on changed files. No production build (GitHub CI)               |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no running stack for this worktree                                                                                                                   |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | no running stack                                                                                                                                     |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no e2e spec covers the coverage line or the saturation stop                                                                                          |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no route, permission or plan check changes                                                                                                           |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no screen changes; one sentence inside a markdown report                                                                                             |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs a live job with a language that gives nothing                                                                                                  |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | plan 6.4 and 6.6: stop only after each language had its first search (`deep-initial-coverage.spec.ts`); the report names missing languages by reason |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | no price, hold or cap changes; query, time, money and page caps still end a job                                                                      |
| L11  | Regression (neighbouring features still work)                           | PASS           | the deep-research suites of both services, counts in L01                                                                                             |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | `npm run security:check` 7 PASS, 0 FAIL, 0 SKIPPED; new chat schema field is bounded (100 entries, 35 characters, fixed outcomes)                    |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | one pass over the queued queries, bounded by the query cap; no UI                                                                                    |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | three new sentences in the 13 report languages, guard spec in `deep-research-report.utility.spec.ts`; no native reader                               |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | docs are in the patch; nothing pushed, so no GitHub gate; `knowledge:generate` is for the landing commit                                             |

## Findings

chat-service's evidence schema dropped `coverage.languageOutcomes`, so no report could use it; fixed.
The report's own language could read as not searched; fixed in research-service.

## Open gaps

L03, L04, L05, L08, L15: whoever lands the patch, at landing.
