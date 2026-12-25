# QA evidence - plan-model-cap

Batch: plan-model-cap
Date: 2026-12-25
Commits: the commit that adds this file
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                                   |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `plans-model-access.endpoint.spec.ts` failed 8 of 8 before the fix. After: `npx vitest run src/modules/plans src/app` 571 pass, 38 skipped (opt-in). `PLAN_MODEL_ACCESS_PG=1` on `plan-model-access.postgres.spec.ts`: 2 of 2 on a throwaway PostgreSQL. `json-body-limits` 33 pass. |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | claw-auth-service `npm run typecheck` clean; `oxlint --type-aware --max-warnings 0` on the changed files clean; Prettier clean on them. Build not run (CI).                                                                                                                          |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | No signed-in call against a running stack. The real HTTP path (body parser, guards, validation, service, client) is in the endpoint spec, with connector-service and the repository faked.                                                                                           |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | No browser run. No screen changed.                                                                                                                                                                                                                                                   |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | The endpoint spec saves 201, 501, 3,000 and 5,000 rows over HTTP; 5,001 is a 400 with nothing written.                                                                                                                                                                               |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | Body parser spec: the raised limit admits an administrator only; a signed-in non-admin, a forged token and no token stay at 100 kB (413). Route guards unchanged.                                                                                                                    |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No screen changed.                                                                                                                                                                                                                                                                   |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Not walked in the admin page. The test row is shaped as the page sends it, including `dailyTokenLimitOverride: null`.                                                                                                                                                                |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Up to 5,000 rows save; one unknown pair or one failed batch writes nothing; a failed write keeps the old list; an empty list still asks connector-service nothing.                                                                                                                   |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | No price, quota or plan number changed. The row bound is in the service guide, the plan specification and `technical-debt.md`.                                                                                                                                                       |
| L11  | Regression (neighbouring features still work)                           | PASS           | All plans and app specs of claw-auth-service pass (571).                                                                                                                                                                                                                             |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | `npm run security:check`: 7 PASS, 0 FAIL, 0 SKIPPED. The body limit went from 256 kB to 8 MB, so the parser gate went from any signed-in user to administrators.                                                                                                                     |
| L13  | Performance and accessibility                                           | PASS           | On a throwaway PostgreSQL, saving 5,000 rows and replacing them took 2.8 s together. The exposure check is at most 25 calls; not timed against a real connector-service.                                                                                                             |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No setting and no new user-facing text.                                                                                                                                                                                                                                              |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Docs updated and `docs:refs` passes; the lead commits and reads the GitHub gates.                                                                                                                                                                                                    |

## Findings

Three separate refusals sat on the same save. The DTO stopped at 500 rows; the service stopped at 200 (the
connector endpoint's per-call limit, treated as the plan's limit); and the schema refused the
`dailyTokenLimitOverride: null` the admin page sends for every row with no override. The body limit (256 kB) would
have been the fourth at about 1,400 rows.

## Open gaps

- L03, L04, L08: no run against a live stack.
- L15: the lead.
- Not checked: what a plan with thousands of rows does to the entitlements answer read by other services.
