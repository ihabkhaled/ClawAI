# QA evidence - credit-meter-tool-fees-and-may-start-client

Batch: credit-meter-tool-fees-and-may-start-client
Date: 2026-12-25
Commits: (fill in after committing)
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                            |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | shared-entitlements `npm test` under `tini -s -g --` in a Linux copy: 20 files, 306 tests passed.                                             |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `npm run typecheck` and `npm run build` clean; oxlint 0 errors, 1 warning.                                                                    |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | Nothing calls the new fields or methods on a running stack, and auth with the routes is not deployed.                                         |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | A server package with no screen.                                                                                                              |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | `payg-meter-money.spec.ts` and `payg-meter-wire.spec.ts` drive the client through `fetch` with the wire answers of the contract.              |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | The client carries no role or plan rule; auth-service decides who passes.                                                                     |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No screen.                                                                                                                                    |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_APPLICABLE | No user-visible behaviour until a service calls it.                                                                                           |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Older or absent auth: `mayStart` refuses with TRY_AGAIN and never says "limit reached"; `recordPlatformCost` answers KEEP (specs).            |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | A fee is never sent beside a fixed price, is rounded up, and is clamped only on finalize (specs).                                             |
| L11  | Regression (neighbouring features still work)                           | PASS           | The package's whole suite passes; existing callers compile (pre-push typecheck of the rehearsal).                                             |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_RUN        | Partly: `npm run security:check`: 3 PASS, 0 FAIL, 4 SKIPPED (OSV and the GitHub alert reads: tools not in the container), so not proven here. |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | No new call is made by any existing path.                                                                                                     |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No user text.                                                                                                                                 |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | README updated. GitHub gates are read after the push.                                                                                         |

## Open gaps

- L03: after auth and a caller are deployed.
- L15: the lead, after the push.
