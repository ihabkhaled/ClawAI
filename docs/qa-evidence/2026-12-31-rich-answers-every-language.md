# QA evidence - rich-answers-every-language

Batch: rich-answers-every-language
Date: 2026-12-31
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                     |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | vitest related to the changed files: 50 files, 473 tests passed; wider run (markdown, charts, shares, observability, research): 124 files, 1808 passed |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | frontend tsc --noEmit clean; oxlint --max-warnings=0 on changed files clean. Build NOT run                                                             |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | browser rendering only; no API or server code changed                                                                                                  |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | task limited to unit and component tests; only the browser-check tester starts the stack                                                               |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | task limited to unit and component tests                                                                                                               |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no permission, plan or route changed; drawing of an answer is the same for every role                                                                  |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | jsdom has no layout: dir attributes and texts are proven, painting and widths are not                                                                  |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs a running app                                                                                                                                    |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | 13 locales x 7 cases in rich-answers-languages plus mixed-direction and CJK cases, all passed                                                          |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no money, limit, price or public claim changed                                                                                                         |
| L11  | Regression (neighbouring features still work)                           | PASS           | the 124-file run above passed, 0 failed                                                                                                                |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | security:check 7 PASS, 0 FAIL, 0 SKIPPED; the link change only shortens an http autolink; both new patterns are bounded                                |
| L13  | Performance and accessibility                                           | NOT_RUN        | no timing or screen-reader run                                                                                                                         |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | rich-answers-languages, 13 locales with real dictionaries, ar and fa right to left; no new translation key                                             |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | change record, frontend CLAUDE.md and the mixed-direction doc written; knowledge:build and GitHub gates belong to landing                              |

## Findings

Fixed: unparsed CJK bold, bare address swallowing a sentence, dir="auto" on questions and chart labels, value and unit reordered in right-to-left charts. Open: the web draws no maths.

## Open gaps

L04, L05, L07, L08, L13: the browser tester after landing. L15: whoever lands the patch.
