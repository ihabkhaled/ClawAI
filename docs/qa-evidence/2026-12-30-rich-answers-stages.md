# QA evidence - rich-answers-stages

Batch: rich-answers-stages
Date: 2026-12-30
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status  | Evidence or reason                                                                                                                                                                                                               |
| ---- | ----------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS    | chat-service `vitest run src/modules`: 719 files, 15481 passed, 16 skipped. Frontend whole suite: 1595 files, 20084 passed, 2 failed (both fixed; 32 related files, 338 passed afterwards). `rich-answers-languages`: 79 passed. |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_RUN | Typecheck of both workspaces and zero-warning lint of the changed files passed; the build was not run (lead or CI).                                                                                                              |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN | No live stack was started from the worktree.                                                                                                                                                                                     |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN | No browser run; layout and right-to-left painting are unproven.                                                                                                                                                                  |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN | No e2e spec was written or run.                                                                                                                                                                                                  |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN | Owner checks are tested in unit and HTTP tests only; no live accounts per plan.                                                                                                                                                  |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN | jsdom has no layout; no device widths checked.                                                                                                                                                                                   |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN | Needs a live stack.                                                                                                                                                                                                              |
| L09  | Product verification (it does what the owner asked, edge cases decided) | NOT_RUN | Image search cards, voice answers, automatic two replies, activity rows and the public variant are not built.                                                                                                                    |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_RUN | No new charge or limit was added; no live settlement was checked.                                                                                                                                                                |
| L11  | Regression (neighbouring features still work)                           | NOT_RUN | Unit regression only (L01).                                                                                                                                                                                                      |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_RUN | `npm run security:check`: 7 PASS, 0 FAIL, 0 SKIPPED. The pick endpoint has 404 tests for another user and another thread. No live abuse or stress run through a running service.                                                 |
| L13  | Performance and accessibility                                           | NOT_RUN | No performance or accessibility tool was run; hostile chart input has unit tests.                                                                                                                                                |
| L14  | i18n (13 locales, RTL)                                                  | PASS    | `npx vitest run rich-answers-languages`: 13 locales x 6 cases, 79 passed; native wording reviewed by one agent per locale. Painted right-to-left layout is not covered (L07).                                                    |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN | `docs:checks` OK, `knowledge:check` 76 files current, `tunables:check` OK; `knowledge:test:fast` 1932 pass, 1 fail (workflow is advisory test; no workflow file changed). GitHub checks not run: nothing pushed.                 |

## Findings

Fixed during testing: copy button spoke English in every language; Persian digits in Compare latency and credit reset dates.

## Open gaps

L02 to L13 and L15: the lead, at landing and with a live stack, before any switch is turned on. All new switches are seeded off.
