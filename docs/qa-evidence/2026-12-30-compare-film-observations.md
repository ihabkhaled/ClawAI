# QA evidence - compare-film-observations

Batch: compare-film-observations
Date: 2026-12-30
Commits: the commit that adds this record
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                   |
| ---- | ----------------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | vitest, changed areas only: chat stream-progress-tracker, judge-referee, provider-stream-executor, compare-judge: 12 files 139 passed; web compare panel, lane card, runtime-progress, lane text: 11 files 76 passed |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc --noEmit exit 0 in claw-chat-service and claw-frontend; oxlint on the changed files; prettier; tunables:check OK. Build left to CI                                                                               |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no running stack and no paid model call was allowed; the judge prompt is asserted in a unit test                                                                                                                     |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | needs a deployed build                                                                                                                                                                                               |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no existing e2e spec covers these lines                                                                                                                                                                              |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no route, permission or plan gate changed                                                                                                                                                                            |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | text and badge changes only, no layout class changed; not looked at in a browser                                                                                                                                     |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs a deployed build                                                                                                                                                                                               |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | each recorded observation was checked against main; the ones left are listed in the change record                                                                                                                    |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | no money, limit or claim changed; cost still reads unavailable once final usage has no price                                                                                                                         |
| L11  | Regression (neighbouring features still work)                           | PASS           | the specs in L01 pass; a judge with a critic keeps its Score and Feedback lines                                                                                                                                      |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | npm run security:check: 7 PASS, 0 FAIL, 0 SKIPPED, 1 INFO; no new input, route or entry point; the judge note is a constant                                                                                          |
| L13  | Performance and accessibility                                           | NOT_RUN        | no measurable path added; accessibility not measured                                                                                                                                                                 |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | no new string; the count is the existing Models label and a number, so no plural form is needed                                                                                                                      |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | docs written; knowledge:build, hooks and GitHub checks run when the patch is committed                                                                                                                               |

## Findings

Fixed: a judge quoting a critic that never ran, "1 Models", early "0 tokens / Cost unavailable", burst token rates, raw models/ prefix on live lane cards. Open: see the change record.

## Open gaps

L03, L04, L07, L08: whoever lands the patch, on production after the deploy. L15: at commit and push. L05, L13: not planned.
