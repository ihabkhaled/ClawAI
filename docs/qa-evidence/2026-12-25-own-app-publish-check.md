# QA evidence - own-app-publish-check

Batch: own-app-publish-check
Date: 2026-12-25
Commits: pending (the lead commits)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                      |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | NOT_APPLICABLE | only the runbook and this record changed; no code to unit test                                                                                                                                                          |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_APPLICABLE | only the runbook and this record changed; no code to typecheck, lint or build                                                                                                                                           |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | claw-ai.co API script, 5 accounts: catalogue 20 entries each, gmail and slack install 409 PLUGIN_UNAVAILABLE, deepwiki install 201 then delete 204, GitHub oauth/start 200 and 302 to /login. Server log lines NOT read |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | API only; the connections screen was not opened                                                                                                                                                                         |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no committed spec signs in to a vendor                                                                                                                                                                                  |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | admin, Pro, Starter, Free and Unlimited saw the same catalogue and the same refusals of drafts                                                                                                                          |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no screen changed by this record                                                                                                                                                                                        |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | no vendor sign-in: it needs a person at the vendor page                                                                                                                                                                 |
| L09  | Product verification (it does what the owner asked, edge cases decided) | FAIL           | the owner asked to show own-app apps to everyone; none can offer a working Connect yet (Google verification, Slack setup and listing, six with no app)                                                                  |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | no paid model call; nothing published                                                                                                                                                                                   |
| L11  | Regression (neighbouring features still work)                           | PASS           | the published apps tried (deepwiki, github) still install; GitHub sign-in starts                                                                                                                                        |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | drafts refuse install on every plan; no credential or id printed; test installs removed                                                                                                                                 |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | no code changed                                                                                                                                                                                                         |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user-facing text changed                                                                                                                                                                                             |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | runbook updated; GitHub checks are read by the lead at landing                                                                                                                                                          |

## Findings

Nothing published: each app using our own sign-in app lacks something a person must do at the vendor. The apps were hidden because nobody had proven they work.

## Open gaps

L04, L05, L08 and L09: after the owner completes the vendor steps in runbook section 11. L15: the lead.
