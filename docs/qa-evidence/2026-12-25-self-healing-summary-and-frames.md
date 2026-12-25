# QA evidence - self-healing-summary-and-frames

Batch: self-healing-summary-and-frames
Date: 2026-12-25
Commits: pending (the lead commits)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | incident-service vitest: 41 files, 755 passed. node --test tools/healing (real containers): 54 passed, 0 skipped (1 failed before the runner fix) |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | incident-service tsc --noEmit: exit 0. oxlint tools/healing and prettier: clean. Build NOT run                                                    |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | no route changed                                                                                                                                  |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | this change has no screen to test                                                                                                                 |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no e2e spec drives the runner against a booted stack; the container tests are L01                                                                 |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no permission changed                                                                                                                             |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | this change has no screen to test                                                                                                                 |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | no run with a real model; the service is off in production                                                                                        |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | a clean result no longer starts with an empty line; frame lines of the extension are stored unchanged                                             |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | no money path changed; the runbook lists each production change of going live                                                                     |
| L11  | Regression (neighbouring features still work)                           | PASS           | the same two runs as L01: incident-service 755 passed, healing 54 passed                                                                          |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | npm run security:check: 7 PASS, 0 FAIL, 0 SKIPPED. No sanitizer or permission change                                                              |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | one string join                                                                                                                                   |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user-facing text                                                                                                                               |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | self-healing runbook updated; docs:refs OK. GitHub checks are read by the lead at landing                                                         |

## Findings

The server stores frame lines only under the consent category DIAGNOSTICS_WITH_LOG_TAIL. The not yet applied extension patch for useful reports sends DIAGNOSTICS, so its frames would be dropped; an amendment patch was handed to the extension owner.

## Open gaps

L05 and L08: the first watched run (runbook-self-healing). L15: the lead.
