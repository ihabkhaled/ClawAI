# QA evidence - vendor-tool-fees-held-as-money

Batch: vendor-tool-fees-held-as-money
Date: 2026-12-25
Commits: the commit that adds this record (fix(chat): hold vendor tool fees as money, not as prompt tokens)
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                  |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | 3 vendor spec files, 35 passed; `vitest related` on the changed files: 157 files, 6543 passed, 9 skipped. Without the held hunks 4 chokepoint tests fail.                                                           |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | Chat `npm run typecheck` clean; pre-commit (lint, tunables, affected typecheck) passed on r2a, r2b, this batch. Chat typecheck and build exit 0 on origin/main 086ee9869 with r2b, r2c, this batch and r3b applied. |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | Needs a running chat and auth stack with the new field; no paid call was made.                                                                                                                                      |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | No screen change; the effect (code execution offered again to a 128k plan) needs the deployed stack.                                                                                                                |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | `vendor-tools-chokepoint.spec.ts` drives the real execution manager: fee held as money, settled by counts.                                                                                                          |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | `vendor-tools-plan-input.spec.ts`: a plan limit, no limit (administrator, local), a limit the results do not fit.                                                                                                   |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No screen.                                                                                                                                                                                                          |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Needs the deployed stack.                                                                                                                                                                                           |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | A turn that failed live at 190,732 prompt tokens now holds 12,000 tool tokens and 30,000 micro-USD (spec).                                                                                                          |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | One fee never goes both ways: finalize sends counts only (spec). Ships after auth, which would otherwise drop the field.                                                                                            |
| L11  | Regression (neighbouring features still work)                           | PASS           | The related run above, on top of the drawn-video and plan-input batches.                                                                                                                                            |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_RUN        | `npm run security:check`: 3 PASS, 0 FAIL, 4 SKIPPED (OSV and the GitHub alert reads: tools not in the container).                                                                                                   |
| L13  | Performance and accessibility                                           | NOT_RUN        | No load measurement. One entitlement read more when a tool is offered.                                                                                                                                              |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No user text.                                                                                                                                                                                                       |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Chat guide and CLAUDE.md updated. GitHub gates are read after the push.                                                                                                                                             |

## Open gaps

- L03, L04, L08: the lead, after auth and chat are deployed.
- L15: the lead, after the push.

## Live check after the release (2026-12-25)

Not run. The released auth service accepts a tool fee held as money, but the released chat service does not send it
yet, so there is nothing to observe. L03, L04 and L08 stay open.
