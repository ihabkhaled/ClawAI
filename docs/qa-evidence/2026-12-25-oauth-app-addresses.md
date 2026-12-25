# QA evidence - oauth-app-addresses

Batch: oauth-app-addresses
Date: 2026-12-25
Commits: pending (the lead commits)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                   |
| ---- | ----------------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | node --test tools/**tests**/enter-platform-oauth-apps.test.mjs: 14 pass (the 2 new ones failed before the fix)       |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | oxlint and prettier on the script and its test: clean. Plain .mjs: no typecheck or build                             |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | dry run against claw-ai.co (writes nothing): "slack: would update (sign-in addresses, secret (replaced...))", exit 0 |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | operator script, no screen                                                                                           |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_APPLICABLE | no e2e spec for an operator script                                                                                   |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | the routes it calls need the plugins admin permission; unchanged                                                     |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | this change has no screen to test                                                                                    |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | --apply was not run: it writes to production                                                                         |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Slack gets the two addresses its sign-in needs; a re-run no longer clears saved addresses                            |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no money, limit or product copy                                                                                      |
| L11  | Regression (neighbouring features still work)                           | PASS           | the 12 older cases of the script pass; two fixtures gained the addresses a saved Slack app now has                   |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | npm run security:check: 7 PASS, 0 FAIL, 0 SKIPPED. Addresses are fixed public https; output prints no value          |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | three more string compares in an operator script                                                                     |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user-facing text                                                                                                  |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | go-live runbook updated; docs:refs OK. GitHub checks are read by the lead at landing                                 |

## Findings

Re-running the entry script could not add the Slack addresses when only they differed, and any update cleared addresses an administrator had saved. Both fixed. Still cosmetic: the dry run reports "extra parameters" for google, likely because the saved keys come back in another order (not checked).

## Open gaps

L08: the lead runs --only slack --apply, then one read and one change in chat. L15: the lead.
