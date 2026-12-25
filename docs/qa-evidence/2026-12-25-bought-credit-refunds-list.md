# QA evidence - bought-credit-refunds-list

Batch: the admin Refunds page shows bought-credit payments and their refunds, read only
Date: 2026-12-25
Commits: (fill in after committing)
Verdict: PARTIAL

Snapshot tested: Linux clone, origin/main 086ee9869b plus the r1d pack plus this one.

| Lane | What                                                                    | Status  | Evidence or reason                                                                                                                                                                                                         |
| ---- | ----------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS    | Payment `src/modules/refunds` 131 pass; new database spec 1/1 on a throwaway PostgreSQL 17 with every migration; frontend 5 files, 17 pass. Against the earlier unpaged, unregistered read side the new specs fail 9 of 14 |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS    | `tsc` exit 0 in payment and frontend; oxlint `--max-warnings 0` on the changed files; `next build` not run                                                                                                                 |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN | No payment-service stack with r1d's migration was started; the route, guard, bounds and query are covered by specs only                                                                                                    |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | PASS    | Playwright against `next dev` with a mock API: list, page 2, empty and failed scenes in en and ar, 0 failures; no write request sent. Screenshots `list-en-1440.png`, `list-ar-390.png` and 7 more (session scratchpad)    |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN | No e2e spec covers the Refunds page                                                                                                                                                                                        |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS    | The real `PermissionGuard` on the new route: refused without `ADMIN_PLANS_MANAGE`, refused when signed out, allowed with it. Not clicked through as each role                                                              |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | PASS    | 1440, 768 and 390 wide, en and ar (RTL): no sideways scroll. Landscape and dark theme not viewed                                                                                                                           |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN | Needs the deployed build with a real top-up                                                                                                                                                                                |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS    | Fully refunded payments stay listed; unreadable balance shows as not known; no action button                                                                                                                               |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS    | Amounts in the payment's minor units; failed refunds ignored; pending shown apart from refunded; the refund itself re-reads the balance. No real ledger or gateway                                                         |
| L11  | Regression (neighbouring features still work)                           | PASS    | The existing refund and Refunds-page specs pass, including the 22 refund race tests on the database                                                                                                                        |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS    | Read only, one GET; permission guard; query is a strict zod schema (page, limit up to 100), unknown fields refused; no secrets or provider ids in the answer. `security:check` not run here                                |
| L13  | Performance and accessibility                                           | NOT_RUN | Not measured. A page reads at most one wallet per distinct user (100 at the largest page)                                                                                                                                  |
| L14  | i18n (13 locales, RTL)                                                  | PASS    | 12 new keys in all 13 locales, typed; en and ar viewed in the browser. The other 11 were not read by a native speaker                                                                                                      |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN | Payment guide, billing runbook, credit refund rule and API reference updated; nothing pushed, so no GitHub run exists                                                                                                      |

## Findings

1. A captured top-up stays `CAPTURED` after a refund (the refund is a new row), so refunded ones stay on the list.
2. A chargeback writes no refund row, so this list does not show it. Written down in the payment guide.
3. Found, not caused by this batch: payment's database specs cannot share one vitest worker (the second file cannot build
   its Prisma client), so each is run on its own.

## Open gaps

L03, L05, L08, L13, L15: whoever lands the release, after the deploy. Test data: nothing was created on any live system.
