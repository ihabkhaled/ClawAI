# QA evidence - chain-long-runs

Batch: chain-long-runs
Date: 2026-12-03
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                                                    |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | workspace-service `npx vitest run`: 135 files, 1714 tests passed (new: chain-executor-long-run, chain.repository; failed 6/6 before the fix). Frontend chain tests: 11 files, 70 passed (new follow/row/utility tests, failed before the fix).                                                        |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | Integration run: workspace-service typecheck, lint, 1721 tests and build exit 0; frontend typecheck, lint, 1253 files / 12927 tests and build (278/278 pages) exit 0.                                                                                                                                 |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | Integration run, https://claw.local after the stack rebuild: step 1 slowed by a 26 s lock on workspace_connectors: a RUNNING answer at 20036 ms, the run stored FAILED, another user's run and resume 404, double resume 200 then 400 RUN_NOT_RESUMABLE.                                              |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | PASS           | Integration run, https://claw.local after the stack rebuild: headless Chromium, /en/workspace/automations at 1280: Run shows "Failed step s1: no access to connector". Screenshot user-_workspace_automations-en-1280.png (scratch, not committed). A run longer than 20 s was not watched in the UI. |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No committed e2e spec covers workspace chains.                                                                                                                                                                                                                                                        |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN        | No role or plan rule changed. Ownership only was checked: another user id was refused on run and resume (L03 probe); plan tiers not walked.                                                                                                                                                           |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | No layout change (a button disabled state); not walked, see L04.                                                                                                                                                                                                                                      |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | The long (over 20 s) run was proven over the API only (L03); not walked as a user in the UI.                                                                                                                                                                                                          |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | A 20-step run answers inside 20 s (under the browser 30 s timeout and nginx), finishes on the server, and its outcome is stored and shown on the row; see L01 and L03.                                                                                                                                |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | Chains call connector write APIs only; no money, quota, plan limit or public claim changed.                                                                                                                                                                                                           |
| L11  | Regression (neighbouring features still work)                           | PASS           | Full workspace-service suite 1714 passed (upload scan chain test, resume tests); `node --test` nginx-scan-route-timeouts + service-fetch-url-guarded: 17 passed, 0 failed.                                                                                                                            |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | Threats: IDOR (foreign user refused on run and resume, no write), double-submit resume (atomic claim: one 200, one 400), error leak (internal failure stored as fixed text). `npm run security:check`: 7 PASS, 0 FAIL, 0 SKIPPED.                                                                     |
| L13  | Performance and accessibility                                           | NOT_RUN        | No load or accessibility run. Open: no per-user limit on concurrent runs (same as before the change).                                                                                                                                                                                                 |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No new or changed user string; existing key workspaceChains.chain.running is reused.                                                                                                                                                                                                                  |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Docs updated (workspace CLAUDE.md, service guide, nginx reference, nginx comments). GitHub gates not read: nothing is pushed.                                                                                                                                                                         |

## Findings

- Fixed: a chain ran inside its request, so anything over 30 s failed in the browser (150 s at nginx).
- Fixed: the orphan sweep judged `startedAt`, so a run over 15 min, or any resumed older run, was marked FAILED while alive.
- Fixed: two resumes sent together both replayed the writes.
- Fixed: a token refresh that threw left the run and step RUNNING.
- Open: execution is in-process, not durable. A redeploy stops a run; resume repeats the step that was in flight.
- Open: several provider write calls (GitLab, Drive, OneDrive, Gmail, Confluence and others) set no timeout of their own.
- Open: no per-user limit on concurrent runs.

## Open gaps

L02 (builds), L03, L04, L05, L06, L07, L08, L13, L15: the lead, at integration, after the shared dev stack is rebuilt and the batch is pushed.
