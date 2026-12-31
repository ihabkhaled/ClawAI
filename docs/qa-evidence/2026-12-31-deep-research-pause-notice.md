# QA evidence - deep-research-pause-notice

Batch: deep-research-pause-notice
Date: 2026-12-31
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status  | Evidence or reason                                                                                                                                                                                                                        |
| ---- | ----------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS    | vitest: research `deep` 1313 passed, 152 skipped; auth `deep` 571 passed, 207 skipped, `notifications email` 1539 passed; web `deep-research notification i18n` 5494 passed; shared-types enums 65 passed. Skipped suites need PostgreSQL |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS    | `tsc --noEmit` clean in auth, research, web and shared-types; oxlint on the changed files with no finding after one import-order fix. No production build (GitHub CI)                                                                     |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN | no running stack for this worktree                                                                                                                                                                                                        |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN | no running stack; no job of the newer price rule exists                                                                                                                                                                                   |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN | no e2e spec covers a deep research pause                                                                                                                                                                                                  |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS    | no route added; the notice goes to `job.userId`; `cancelNow` travels only in the owner money view                                                                                                                                         |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN | no browser run                                                                                                                                                                                                                            |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN | needs a running stack with the newer price rule on                                                                                                                                                                                        |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS    | plan 3.4 and 3.5: told at the pause, amounts before cancel and finish; an owner pause sends nothing                                                                                                                                       |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS    | `deep-research-wallet.spec.ts`: `cancelNow` equals what the cancel then charges; finish states the accepted limit as the most                                                                                                             |
| L11  | Regression (neighbouring features still work)                           | PASS    | the suites in L01 cover settlement, pause, top-up and notifications                                                                                                                                                                       |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS    | the notice is fixed copy with the job id only, no topic or web text; `npm run security:check` result in Findings                                                                                                                          |
| L13  | Performance and accessibility                                           | NOT_RUN | no load or screen reader run; the amounts are plain dialog text                                                                                                                                                                           |
| L14  | i18n (13 locales, RTL)                                                  | PASS    | 13 locales for the notice, its email and the two sentences; locale parity tests in L01. No native reader, no RTL view                                                                                                                     |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN | docs are in the patch; nothing pushed, so no GitHub gate to read                                                                                                                                                                          |

## Findings

`security:check` 7 PASS, 0 FAIL, 0 SKIPPED. Tunables and docs checks pass. No defect found in existing code.

## Open gaps

L03, L04, L05, L07, L08, L13, L15: whoever lands the patch or turns the newer price rule on, before the switch.
