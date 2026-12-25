# QA evidence - own-app-publish-check

Batch: own-app-publish-check
Date: 2026-12-25
Commits: pending (the lead commits)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                   |
| ---- | ----------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | NOT_APPLICABLE | only the runbook and this record changed; no code to unit test                                                                                                                                                                                       |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_APPLICABLE | only the runbook and this record changed; no code to typecheck, lint or build                                                                                                                                                                        |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | claw-ai.co API scripts: publish-ready with nine slugs, dry 9 READY, then 9 PUBLISHED; 5 accounts x 9 apps: install 201, oauth/start 200, followed to accounts.google.com "Sign in - Google Accounts", install removed 204. Server log lines NOT read |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | API only; the connections screen was not opened                                                                                                                                                                                                      |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no committed spec signs in to a vendor                                                                                                                                                                                                               |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | admin, Pro, Starter, Free and Unlimited: 29 catalogue entries (9 Google), slack and the six without a client 404                                                                                                                                     |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no screen changed by this record                                                                                                                                                                                                                     |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | no vendor sign-in: it needs a person at the vendor page                                                                                                                                                                                              |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | the nine Google apps are shown to everyone and Connect reaches Google sign-in; Slack and six others stay hidden                                                                                                                                      |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | no paid model call; the verification warning is the accepted consequence; runbook says the tools are unproven                                                                                                                                        |
| L11  | Regression (neighbouring features still work)                           | PASS           | the other published apps are still listed (26 published plus 3 built-in)                                                                                                                                                                             |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | the six and Slack stay 404 on every account; no credential or client id printed; no sign-in at Google; test installs removed                                                                                                                         |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | no code changed                                                                                                                                                                                                                                      |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user-facing text changed                                                                                                                                                                                                                          |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | runbook and REQ-CONNECT-003 updated; GitHub checks are read by the lead at landing                                                                                                                                                                   |

## Findings

The nine Google apps were published by name. Connect reaches Google's sign-in page on every plan; nothing was signed
in, so the warning, block or consent screen and every tool call are not proven. An earlier note of 20 catalogue entries
was the first page before publishing and was complete then; there are now 29.

## Open gaps

L04, L05, L08: a person signs in at Google (owner), then one read and one change. L15: the lead at landing.
