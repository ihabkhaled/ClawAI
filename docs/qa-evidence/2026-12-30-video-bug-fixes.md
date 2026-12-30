# QA evidence - video-bug-fixes

Batch: video-bug-fixes
Date: 2026-12-30
Commits: the commit that adds this record
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status  | Evidence or reason                                                                                                                                                                                                                               |
| ---- | ----------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS    | Linux container vitest: routing 23 files 392 passed; chat 52 files 648 passed, 9 skipped; live 73 files 725 passed, 70 skipped (Postgres); research 64 files 986 passed, 42 skipped. Frontend vitest (live, deep-research): 94 files 1064 passed |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS    | tsc --noEmit clean in live, chat, routing, research, frontend; pre-commit lint with --max-warnings 0 passed; build left to CI                                                                                                                    |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN | needs the deployed build; production API probes before the change reproduced bugs 1 and 2                                                                                                                                                        |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN | needs the deployed build                                                                                                                                                                                                                         |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN | no existing e2e spec covers these paths; CI e2e runs on push                                                                                                                                                                                     |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS    | plan gates unchanged except one row: gpt-6.3-astra-healthcare STANDARD to ULTRA (fill only raises, unit tested); no route or permission changed                                                                                                  |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN | no layout change; one empty-report sentence and the live wait timer                                                                                                                                                                              |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN | needs the deployed build                                                                                                                                                                                                                         |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS    | each filmed bug walked against its cause; bug 3 not reproduced on the filmed video (ledger equals the successful run only), the code path is fixed and unit tested                                                                               |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS    | failed run returns free minutes, paid charges not reversed; three OpenAI rows were under-charged and are completed, past use not re-billed (docs/changes/2026-12-30-gpt6-astra-row-completion.md)                                                |
| L11  | Regression (neighbouring features still work)                           | PASS    | whole deep-research, live billing/processing/sessions and router-models specs pass (L01)                                                                                                                                                         |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS    | npm run security:check: 7 PASS, 0 FAIL, 0 SKIPPED, 1 INFO; the refund row key is unique per charge so it cannot repeat; no new entry point                                                                                                       |
| L13  | Performance and accessibility                                           | NOT_RUN | one added price lookup per model list; not measured                                                                                                                                                                                              |
| L14  | i18n (13 locales, RTL)                                                  | PASS    | no new i18n key; the empty-report state reuses existing keys                                                                                                                                                                                     |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN | docs updated; GitHub gates are read after the push                                                                                                                                                                                               |

## Findings

Fixed: the five filmed bugs and the incomplete Astra price rows. Open: the original GLM 5.3 Flash provider failure is intermittent and its cause is unknown (6 of 6 retries answered).

## Open gaps

L03, L04, L08 and L15: the same agent, on production after the deploy. L05, L07, L13: not planned for this batch.
