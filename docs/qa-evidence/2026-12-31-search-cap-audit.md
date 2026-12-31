# QA evidence - search-cap-audit

Batch: search-cap-audit
Date: 2026-12-31
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                         |
| ---- | ----------------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | research-service vitest: 399 files passed, 13 skipped; 5570 tests passed, 157 skipped. Frontend registry-setting tests: 5 files, 2184 passed. Restoring the SerpAPI-only cap and the raw log lines made 5 of 30 tests fail |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | research-service typecheck, lint and build exit 0; frontend typecheck exit 0; tunables:check OK                                                                                                                            |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no running stack in the worktree; no paid search calls allowed                                                                                                                                                             |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | the only screen change is one new row on the admin settings page; no running stack                                                                                                                                         |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no running stack                                                                                                                                                                                                           |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | no access rule changed; read only: settings writes sit behind AuthGuard, SessionRevocationGuard, RolesGuard (ADMIN) and PermissionGuard (ADMIN_SETTINGS_MANAGE); not walked with real accounts                             |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no layout changed                                                                                                                                                                                                          |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs the running app                                                                                                                                                                                                      |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | capped vendor is skipped with PROVIDER_DAILY_CAP_REACHED while the others answer; free providers take nothing; tested                                                                                                      |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_RUN        | the default of 5000 calls per vendor per day is a choice the owner has not confirmed                                                                                                                                       |
| L11  | Regression (neighbouring features still work)                           | PASS           | whole research-service suite, including Deep research booked calls and ledger specs                                                                                                                                        |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | npm run security:check: 7 PASS, 0 FAIL, 0 SKIPPED; a header error quoting a key is no longer logged (tested)                                                                                                               |
| L13  | Performance and accessibility                                           | NOT_RUN        | not measured; one Redis counter call per paid provider per uncached search                                                                                                                                                 |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | one setting text in 13 locales, registry-setting guard tests pass; not read by native speakers                                                                                                                             |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | docs, rule 19, service CLAUDE.md and knowledge:build in the same patch; GitHub gates run at landing                                                                                                                        |

## Findings

Real: the daily cap covered SerpAPI only and was skipped with no counter; adapter health checks and `search.provider_error` logged raw driver text, which can quote a key.
Not real: a failed audit line is not thrown by design (the history row is written in the same transaction as the change); `research.*` writes are admin-only and recorded; no route returns `grossMarginBps`.

## Open gaps

L03, L04, L05, L08, L10, L13, L15: whoever lands the patch; L10 needs the owner to confirm the default.
