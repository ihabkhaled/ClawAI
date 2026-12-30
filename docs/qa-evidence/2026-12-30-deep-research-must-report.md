# QA evidence - deep-research-must-report

Batch: deep-research-must-report
Date: 2026-12-30
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status  | Evidence or reason                                                                                                                                                                                                                                                                                                                                     |
| ---- | ----------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS    | Linux container (node 26.15.1): research `vitest run deep- research-job tunable` 870 passed, 94 skipped (need a database); chat full run 9925 passed, 13 skipped; frontend `vitest run deep-research registry-setting i18n locale` 6665 passed.                                                                                                        |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS    | `tsc --noEmit` 0 errors (research, chat, frontend); `oxlint --type-aware` on changed files 0 findings; prettier --check clean; `npm run build` research and chat exit 0. Frontend production build not run.                                                                                                                                            |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN | No live stack in the throwaway copy; the two new routes are covered by unit tests only.                                                                                                                                                                                                                                                                |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN | No running UI; the start card and "Use in a new chat" are covered by component tests only.                                                                                                                                                                                                                                                             |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN | No e2e spec run; it needs the running stack.                                                                                                                                                                                                                                                                                                           |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN | No accounts used. No plan gate or permission was changed.                                                                                                                                                                                                                                                                                              |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN | No browser. One text line added to the start card with existing classes.                                                                                                                                                                                                                                                                               |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN | Needs a deployed or local stack and a real research job; no paid call was allowed.                                                                                                                                                                                                                                                                     |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS    | Each of the three reports has a test for the decided behaviour (deep-handover, deep-fallback-report, writer, thread-seed, planned-queries, page tests). Proven at code level only, not on claw-ai.co.                                                                                                                                                  |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS    | No price or cap changed. A source-list report is built at read time, never stored, so the job releases as before (test "charges nothing"). Saved sections are not paid for again (writer redelivery test). `npm run tunables:check` OK.                                                                                                                |
| L11  | Regression (neighbouring features still work)                           | PASS    | Full chat-service suite and the frontend deep-research and i18n suites pass (counts in L01).                                                                                                                                                                                                                                                           |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS    | New internal route behind ServiceTokenGuard with an owner check (test: another user id is refused); new user route checks thread and job ownership and the id shape (thread-seed tests); hostile title and address escaping tested. `npm run security:check`: 2 PASS (npm audit, pinned actions), 5 SKIPPED (gitleaks, OSV, three GitHub alert reads). |
| L13  | Performance and accessibility                                           | NOT_RUN | No load or accessibility run. Added work: one progress call per writer heartbeat and one Redis write per finished section.                                                                                                                                                                                                                             |
| L14  | i18n (13 locales, RTL)                                                  | PASS    | Spend-stop line, three settings texts and the source-list report headings in 13 languages; i18n and registry-setting-text tests pass. RTL not viewed.                                                                                                                                                                                                  |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN | Service guides, frontend doc and change note updated; `npm run docs:checks` OK. Nothing committed or pushed, so no GitHub gate exists to read; `knowledge:build` not run.                                                                                                                                                                              |

## Findings

- Fixed: a report not written in 30 minutes left no report; a release restarted the writing from zero.
- Fixed: "Use in a new chat" opened a chat holding nothing about the research.
- Fixed: the start form announced the default search count and no spending limit.
- Open: whether a release really interrupted the reported job, and where the two odd source labels came from, are not proven.

## Open gaps

L03, L04, L05, L06, L07, L08, L13, L15: whoever lands the patch, on a local stack and then in CI, before it is called
done. Skipped scanners in L12 run in CI.

## Live restart check (2026-12-30, local stack, qwen3 1.7b)

chat-service was stopped after one report section and started again. The job ended COMPLETED with a report; saved
sections were not rewritten. Writing resumed about five minutes after the start (writer lock). The price-rule fence
spec now expects the one last ask at the window: 24 passed, 1 skipped on a throwaway database.
