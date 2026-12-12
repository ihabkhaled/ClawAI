# QA evidence - the billing grace period becomes an admin setting

Batch: rule 76 conversion in payment-service (ADR-297 follow-up), money key decided by a two-lens panel
Date: 2026-12-12
Commits: see the commit that carries this record
Verdict: PARTIAL

Scope: the env var BILLING_GRACE_PERIOD_MS is replaced by the registry key payment.billingGracePeriodMs (default 3 days, 0 to 7 days, dangerous, falls to its default). Production already ran the 3 day default, so a deploy changes nothing. No running stack was used, so the live lanes are NOT_RUN with the reason.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                       |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | payment-service full vitest 137 files, 1,166 tests pass; new tests: stored deadline = now + setting, a later edit leaves a stored row alone, 0 gives no grace, an unreadable registry gives the default and never throws |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc --noEmit exit 0; eslint 0 errors (3 older warnings in code not touched); the tunables ratchet passes                                                                                                                 |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | the dev payment container was not rebuilt on this change, so the settings route was not called live                                                                                                                      |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no UI change; the generic admin page lists the new key from the registry                                                                                                                                                 |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no committed e2e covers a failed renewal against a live gateway                                                                                                                                                          |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no route or permission changed; edits keep ADMIN_SETTINGS_MANAGE                                                                                                                                                         |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no UI change                                                                                                                                                                                                             |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | acceptance is an admin editing the key and seeing the next failed renewal use it, which needs the live stack                                                                                                             |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | the owner asked for no refactor to retune a number; the key is editable with bounds and a reason; max 7 days is a revenue guard and raising it needs a deploy (accepted cost)                                            |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | the panel chose fail to default: refusing would withhold the entitlement after a captured payment, or leave a failed renewal unflagged so dunning never starts; stored gracePeriodEndsAt is never recomputed             |
| L11  | Regression (neighbouring features still work)                           | PASS           | both services' existing specs pass on the loaded-reader helper; a spec pins the existing past-due event mismatch (event carries the grace end, the row keeps the old period end)                                         |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | no secret is a setting; the key is dangerous so a write needs a reason of at least ten characters; the value is never logged or used as a label                                                                          |
| L13  | Performance and accessibility                                           | NOT_RUN        | the read is an in-memory cached lookup; no load test was run                                                                                                                                                             |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user-facing text                                                                                                                                                                                                      |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | ADR-297, payment CLAUDE, billing runbook, env docs, .env.example and both installers updated; generated env manifest is rebuilt by the hook                                                                              |

## Findings

- An older image still reads the retired env var, so a rollback ignores an edited setting; the runbook says so.
- Existing mismatch, pinned by a test and not changed: the past-due event carries the grace end as the entitlement end while the row keeps the old period end plus the old grace.

## Open gaps

- Not run against a live database or API; the key is seeded on the next payment boot.
