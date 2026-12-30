# QA evidence - deep-research-rule-pins

Batch: deep-research-rule-pins
Date: 2026-12-30
Commits: the commit that adds this record
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                            |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Linux vitest with throwaway Postgres and Redis: auth 429 passed, 0 skipped; research 765 passed, 30 skipped   |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc --noEmit clean; oxlint --type-aware --max-warnings 0 clean; npm run build exit 0 for auth and research    |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | no product source changed, so no branch to prove                                                              |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no screen changed                                                                                             |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_APPLICABLE | specs and docs only, no behaviour changed                                                                     |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | money matrix runs a bought budget for every subject, administrator exempt included                            |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | backend only                                                                                                  |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_APPLICABLE | nothing a user can see changed                                                                                |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | the new specs pass on untouched product code; 7 of 7 deliberate source mutations each made them fail          |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | rounding, switch-off order and settlement bodies are pinned as they are; no price, limit or setting changed   |
| L11  | Regression (neighbouring features still work)                           | PASS           | every deep research spec of both services passed in the same run                                              |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | npm run security:check 7 PASS 0 FAIL 0 SKIPPED; gitleaks on the diff: no leaks; no route, input or dependency |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | no runtime code and no screen                                                                                 |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no string added                                                                                               |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | both service guides updated; GitHub gates are read after the push                                             |

## Findings

- The research service guide said the retention sweep wipes texts. It deletes the job row. Corrected.
- The sweep does not cover the linked `research_runs` row. Not changed here.
- A retention shorter than a month also removes swept jobs from the platform's monthly committed sum. Not changed here.
- Tests ran on Node 24 in a Linux container, not on the `.nvmrc` version: the Windows host blocks the SWC binary.
- The 30 skipped research tests are the job list and dashboard integration specs, which need other databases.

## Open gaps

L15: the checks after the push.
