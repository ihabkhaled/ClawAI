# QA evidence - catalog-growth

Batch: catalog-growth
Date: 2026-12-25
Commits: the pack r26 commit
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                             |
| ---- | ----------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | routing `vitest run model-cost` 372/372 (19 files); connector prisma.service + connector-models 22/22; both new tests failed before the change |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `tsc --noEmit` 0 and `oxlint --type-aware` 0 errors in connector and routing; build not run                                                    |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no running stack; the code paths were timed directly on a throwaway PostgreSQL                                                                 |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no screen, route, role or text changes; two internal server paths only                                                                         |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no existing e2e spec drives a 3000-model catalogue                                                                                             |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no screen, route, role or text changes; two internal server paths only                                                                         |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no screen, route, role or text changes; two internal server paths only                                                                         |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs a deployed stack                                                                                                                         |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | measured with 3000 made-up models: 300 unpriced cost classes 37307 ms to 361 ms; sync of 3000 new models saved in 24159 ms                     |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | prices are unchanged: the same rows and the same dearest-rate rule, only read once per lookup                                                  |
| L11  | Regression (neighbouring features still work)                           | PASS           | the 19 model-cost spec files and the connector repository specs pass                                                                           |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_RUN        | `security:check` not run; no input, auth or secret surface changes                                                                             |
| L13  | Performance and accessibility                                           | PASS           | timings in L09; no screen change                                                                                                               |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no screen, route, role or text changes; two internal server paths only                                                                         |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | both service CLAUDE.md files updated; GitHub gates not read, nothing pushed                                                                    |

## Findings

Both faults are of one family: work that grows with the catalogue inside a fixed time limit. Fixed here.

## Open gaps

L03, L05, L08: the lead, on the deployed stack after release. L12: the push gates.
