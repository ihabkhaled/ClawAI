# QA evidence - money-limit-gaps-before-charging

Batch: money-limit-gaps-before-charging
Date: 2026-12-25
Commits: the commit that adds this record (fix(chat): count a tool fee on a connector not billed in credit)
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                    |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Chat vendor tool, access, execution and settlement specs pass. Failed first.          |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc 0 errors on chat-service; prettier clean; lint and build run in the commit hooks. |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | No running stack.                                                                     |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | No running stack; no screen changes.                                                  |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | vendor-tools-chokepoint spec.                                                         |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | Specs: charging off, on, a pilot user, and an administrator.                          |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No layout change.                                                                     |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Needs the deployed services.                                                          |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | A tool fee is recorded once or settled once.                                          |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | No money is taken that was not taken before; nothing is shown to the user.            |
| L11  | Regression (neighbouring features still work)                           | PASS           | Settlement and internal generate specs pass.                                          |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | The user id comes from the assembled context; nothing new is logged.                  |
| L13  | Performance and accessibility                                           | NOT_RUN        | No load measurement. No extra call.                                                   |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No new user-facing text.                                                              |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Chat service guide and CLAUDE.md updated. GitHub gates are read after the push.       |

## Findings

- A hold that takes no money for this reason settles nothing, so the fee is recorded as a platform cost.

## Open gaps

- L03, L04, L08: after deployment.
- L13: not measured.
- L15: after the push.
