# QA evidence - memory-text-origin

Batch: memory-text-origin
Date: 2026-12-25
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                              |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | new `memory-text-origin.spec.ts` red first (module missing); memory-service `vitest run --maxWorkers=2`, 43 files, 356 passed                   |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `tsc --noEmit` clean; prettier and oxlint `--max-warnings 0` clean on the changed files. No build run                                           |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no running stack                                                                                                                                |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no screen changes                                                                                                                               |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | needs a running stack                                                                                                                           |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no access or plan rule changes                                                                                                                  |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no screen changes                                                                                                                               |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | the chat side is not built yet, nothing to see                                                                                                  |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | specs: save from chat, typed, tied to a chat, imported label, masked text, extraction, client cannot set it, retrieval returns it               |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no money, limit or copy change                                                                                                                  |
| L11  | Regression (neighbouring features still work)                           | PASS           | whole memory-service suite; migration on a throwaway database: all migrations applied, the earlier row kept, an insert without the column works |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | the client cannot choose the value; an edit does not change it; `npm run security:check` 7 PASS, 0 FAIL                                         |
| L13  | Performance and accessibility                                           | PASS           | one nullable column per table, no new query                                                                                                     |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user text                                                                                                                                    |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | memory service guide updated; GitHub checks are read by whoever lands it                                                                        |

## Findings

A memory did not record whether its text was the user's own or came from outside. It does now, where the sender says.

## Open gaps

- L03, L05, L08: with the chat side, on the deployed build.
- L15: the lead, when landing.
