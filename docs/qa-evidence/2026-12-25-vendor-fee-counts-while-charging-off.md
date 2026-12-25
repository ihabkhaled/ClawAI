# QA evidence - vendor-fee-counts-while-charging-off

Batch: vendor-fee-counts-while-charging-off
Date: 2026-12-25
Commits: the commit that adds this record (fix(chat): count a vendor tool fee toward the money limit while charging is off)
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                    |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Chat specs for vendor tools, access control, chat execution and internal generate: 33 files and 542 tests passed. The charging-off case failed first. |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc 0 errors and oxlint 0 errors in a Linux copy; prettier clean. Build is run by the commit hooks.                                                   |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | No running stack.                                                                                                                                     |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | No running stack; no screen changes.                                                                                                                  |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | vendor-tools-chokepoint spec, a whole answer from offer to settlement.                                                                                |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | Only the hold reason decides; the specs cover charging on and off.                                                                                    |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No layout change.                                                                                                                                     |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Needs the deployed services.                                                                                                                          |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Recorded once while charging is off, nothing extra while it is on.                                                                                    |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | Fee is the calls the vendor reported times the price used for the hold.                                                                               |
| L11  | Regression (neighbouring features still work)                           | PASS           | Vendor tool, settlement and internal generate specs pass.                                                                                             |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | The user id comes from the assembled context of the answer; logs carry the status only.                                                               |
| L13  | Performance and accessibility                                           | NOT_RUN        | No load measurement. One auth call after an answer that used a vendor tool, not awaited.                                                              |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No new user-facing text; existing messages are reused.                                                                                                |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Service guide and service CLAUDE.md updated. GitHub gates are read after the push.                                                                    |

## Findings

- While charging was off the settlement sent nothing, so a vendor tool fee was not recorded.

## Open gaps

- L03, L04, L08: after deployment.
- L13: not measured.
- L15: after the push.
