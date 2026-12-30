# QA evidence - deep-research-removal-fences

Batch: deep-research-removal-fences
Date: 2026-12-30
Commits: the commit that adds this record
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                  |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | research-service deep specs: 59 files, 830 passed, 78 skipped (they need a database); watchdog own-pass: 262 passed |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `tsc --noEmit` clean in research-service and watchdog; hooks run lint and typecheck again; build left to CI         |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no live stack in this batch                                                                                         |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no screen changed                                                                                                   |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | the real-Postgres specs were not run here                                                                           |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no route, permission or plan gate changed                                                                           |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | server only                                                                                                         |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs a deployed build                                                                                              |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | retention wipes the run's texts, leaves erasure's mark alone, no text is written back on a removed job              |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | rows and charges are still kept; no price, charge or refund changed                                                 |
| L11  | Regression (neighbouring features still work)                           | PASS           | research-service deep specs: 59 files, 830 passed, 0 failed; watchdog own-pass: 262 passed                          |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | closes three findings of the review of 76f74d7dc5; only a public key is added to the watchdog                       |
| L13  | Performance and accessibility                                           | NOT_RUN        | one more bounded read and write per removal batch, not measured                                                     |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user-facing text                                                                                                 |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | research guide and watchdog runbook updated; GitHub checks read after the push                                      |

## Findings

1. Medium, fixed: retention hid jobs and left the research run's question, evidence and error. A migration wipes them
   for jobs already removed.
2. Medium, fixed: retention could overwrite the account erasure's removal mark.
3. Medium, fixed: plan, thread and report writes by id could put text back on a removed job.

## Open gaps

- The migration was not run on a real database here; CI runs migrations.
