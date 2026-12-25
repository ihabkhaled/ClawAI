# QA evidence - platform-paid-job-hold-limits

Batch: platform-paid-job-hold-limits
Date: 2026-12-25
Commits: this commit
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                      |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | auth entitlements and the bought-credit continuation spec               |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | auth: tsc and oxlint on the changed files                               |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | No running stack here                                                   |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen changed                                                       |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | Parallel job holds on real PostgreSQL and Redis, red before the change  |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | Starter and Pro plans, a plan change mid-job; administrators unchanged  |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No screen changed                                                       |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | After deployment                                                        |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | A taken hold is answered again; new holds at the limit are refused      |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | Job holds follow the plan limits; calls that credit holds are unchanged |
| L11  | Regression (neighbouring features still work)                           | PASS           | The specs listed in L01                                                 |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | Parallel holds refused together; no new input                           |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | One read less on the job hold                                           |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No text changed, the refusal is the same                                |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Docs done; GitHub checks are read after the push                        |

## Findings

A long job's token hold follows the plan's limits for every user.

## Open gaps

L03, L08, L15: the lead, after the deployment.
