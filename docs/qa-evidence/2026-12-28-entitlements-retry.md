# QA evidence: an entitlements lookup survives an auth restart

Batch: entitlements-retry
Date: 2026-12-28
Commits: (fill in after committing)
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                     |
| ---- | ----------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | vitest in packages/shared-entitlements: 21 files, 311 tests passed     |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc --noEmit clean; tunables:check OK; lint runs in the commit hook    |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no curl against a restarting auth-service                              |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no screen changed                                                      |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no end-to-end restart spec                                             |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | no permission changed; a 403 and a trial refusal are asked once (spec) |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no user interface                                                      |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs a real restart during a run                                      |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | two 503s then success (spec)                                           |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | only the idempotent GET retries, so nothing is charged twice           |
| L11  | Regression (neighbouring features still work)                           | PASS           | whole package suite passed                                             |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | no new input, secret or endpoint                                       |
| L13  | Performance and accessibility                                           | NOT_RUN        | adds at most 1.6 s when auth-service is away; not measured             |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user-visible text                                                   |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | README updated; GitHub checks read after push                          |

## Findings

- An agent run failed with ENTITLEMENTS_UNAVAILABLE during a release.
