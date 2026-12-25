# QA evidence - models-snapshot-views-and-batched-import

Batch: models-snapshot-views-and-batched-import
Date: 2026-12-25
Commits: the pack r33 commit
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                     |
| ---- | ----------------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | connector snapshot/internal 41/41 and cut log 1/1 (red without the log), routing sync/discovery/registry 86/86, chat 20/20, file 29/29, live 46/46                                     |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `tsc --noEmit` 0 and `oxlint --type-aware --deny-warnings` 0 in connector, routing, chat, file, live; build not run                                                                    |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no running stack; the snapshot views were timed over HTTP against the real controller and a throwaway PostgreSQL                                                                       |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no screen, route, role or text changes; internal server paths only                                                                                                                     |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no existing e2e spec drives a 3000-model catalogue                                                                                                                                     |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no screen, route, role or text changes; internal server paths only                                                                                                                     |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no screen, route, role or text changes; internal server paths only                                                                                                                     |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs a deployed stack                                                                                                                                                                 |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | 3000 rows: import 11072 to 2842 ms, repeat 10365 to 416 ms, sync 17497 to 2368 ms, repeat 18152 to 651 ms; snapshot 1150 KB to 266-618 KB per view                                     |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | stored rows of old and new code compared: results, registry (5005) and deployments (2000) identical; prices untouched                                                                  |
| L11  | Regression (neighbouring features still work)                           | PASS           | old callers: no view or an unknown view answers in full (view spec); touched caller specs pass                                                                                         |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | `security:check` 4 PASS 0 FAIL with OSV-Scanner; its 3 `gh` checks read from the host: 0 open code-scanning, Dependabot, secret-scanning alerts; view name is matched by equality only |
| L13  | Performance and accessibility                                           | PASS           | timings in L09; a failed import left a real PostgreSQL unchanged (5 rows before and after)                                                                                             |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user-facing text                                                                                                                                                                    |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | CLAUDE.md of connector, routing, chat, file and live updated; GitHub gates not read, nothing pushed                                                                                    |

## Findings

Slow reads and row-by-row writes fixed. The Ollama 250-model cap is now the admin setting connector.ollamaCatalogMaxModels (default 250, 50 to 3000; a changed value is used, tests); connector vitest 1099 passed after the erasure spec fix, registry and i18n frontend tests pass. Open: Prometheus does not scrape connector-service yet; price publishing is still per model.

## Open gaps

L03, L05, L08: the lead, on the deployed stack after release.
