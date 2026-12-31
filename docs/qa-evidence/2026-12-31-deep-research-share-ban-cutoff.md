# QA evidence - deep-research-share-ban-cutoff

Batch: deep-research-share-ban-cutoff
Date: 2026-12-31
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                  |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | auth `vitest run src/modules/users src/modules/abuse-defense`: 646 passed, 4 skipped; research deep-share spec 29 passed; nginx share test 2 passed |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_RUN        | auth `tsc --noEmit` and `oxlint --type-aware` on the changed files passed; the workspace build was not run                                          |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no stack was started; the event path is proven by unit tests only                                                                                   |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | no stack or browser was started                                                                                                                     |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no stack was started                                                                                                                                |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | ban, automatic suspension and admin-class protection specs pass within the 646 above                                                                |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no user interface change                                                                                                                            |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs a running stack                                                                                                                               |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | a banned account now sends the event research-service already handles (unit tests); timed bans remove links for good, stated in the docs            |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no money, limit or customer copy change                                                                                                             |
| L11  | Regression (neighbouring features still work)                           | PASS           | all users and abuse-defense specs pass                                                                                                              |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | `npm run security:check`: 7 PASS, 0 FAIL, 0 SKIPPED                                                                                                 |
| L13  | Performance and accessibility                                           | PASS           | public view timed on 400,000-character hostile reports with a throwaway spec: worst 189 ms                                                          |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user-facing strings                                                                                                                              |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | `npm run docs:check` passed; GitHub checks can only be read after a push                                                                            |

## Findings

1. Fixed: admin ban, automatic suspension and attack block did not send `user.deactivated`, so public research links of a banned account stayed up.

## Open gaps

L02 build, L03, L04, L05, L08, L15: closed by the lead at landing and by the live browser check before the switch is turned on.
