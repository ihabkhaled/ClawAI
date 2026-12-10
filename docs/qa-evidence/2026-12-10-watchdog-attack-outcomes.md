# QA evidence - watchdog-attack-outcomes

Batch: watchdog-attack-outcomes
Date: 2026-12-10
Commits: not committed yet when this record was written
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

All live testing ran against the local stack or throwaway containers, never production. The results were produced by the
test lanes on 2026-12-10; the writer of this record did not re-run them. Screenshots were kept in the session scratch
folder and are not committed.

## Phase 0: was ClawAI exposed by the reported incident?

No. ClawAI was NOT exposed by it. On the local stack, running the repository's edge configuration, the reported request
shapes were refused by nginx and no response carried file content.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                                                                                  |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Security watchdog suite with 4 workers: 2397 passed, 10 skipped. Frontend full suite: 13811 passed, 1 failed, in `use-plan-form-page.test.ts`, a test outside the watchdog work. That file was edited afterwards; a re-run is not part of this record                                                                               |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | Security watchdog typecheck and lint clean; its dev image built and started healthy. A frontend production build is not part of this evidence; the hooks run it                                                                                                                                                                     |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | Local stack: the reported requests sent through nginx were refused and grouped into 2 alerts; admin API script reported 63 PASS, 0 FAIL; watchdog log line `self-test passed`. Later fixes were covered by tests, not by repeating this whole script                                                                                |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | FAIL           | Headless browser run over the watchdog pages (screenshots such as `dashboard-en-1440.png`, `events-ar-390.png`) found an Events page crash and contrast problems. Fixed afterwards; a complete browser re-run after the fixes is not recorded                                                                                       |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | fail2ban suite against a real fail2ban container: 10 of 10. nginx and watchdog tools tests: 128 of 128 in one run, and 31 of 31 in the docker edge run                                                                                                                                                                              |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | Local: no token gave 401 and a forged unsigned token gave 401 on all 23 watchdog admin routes; a non-admin user got 403 on all 23. Plan tiers do not apply: the routes are admin only                                                                                                                                               |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | Only partly covered: English and Arabic at 390, 768 and 1440 wide, plus zoom checks at 320 and 640. Landscape orientation was not recorded                                                                                                                                                                                          |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | The owner has not walked the screens; nothing is deployed yet                                                                                                                                                                                                                                                                       |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | An alert now states the outcome: refused requests read "Nothing was served", a 200 for a system-file query raised `attack-served`, an unreadable status read as unknown. Owner decisions are recorded in ADR-278                                                                                                                    |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | Admin-only security tooling: no price, plan, quota or public claim changed                                                                                                                                                                                                                                                          |
| L11  | Regression (neighbouring features still work)                           | PASS           | Replay of production log lines through the new fail2ban filters lost no match. Ordinary browsing paths raised no alert apart from two search-text false positives, handled in the detector lane. Log rotation proven on a Linux container                                                                                           |
| L12  | Security (authz and IDOR, secrets, injection)                           | FAIL           | Security review and abuse tests ran locally; gitleaks passed, 0 code-scanning and 0 secret alerts. The last `npm run security:check` read here exited 1: 5 PASS, 1 FAIL (three `css-what` Dependabot alerts, fixed by their own change, open until pushed), 1 SKIPPED (OSV-Scanner). Some injection payload shapes are still missed |
| L13  | Performance and accessibility                                           | FAIL           | Load test on a throwaway Mongo with 303k events and 100k alerts found slow queries, fixed (new event 1.4 s to 15 ms) and the event queue is now capped. axe on 9 pages, light and dark, found a crash and contrast issues; fixed afterwards, with no recorded axe re-run                                                            |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | The watchdog translation specs (`security-watchdog`, `watchdog-dashboard`, `watchdog-triage`) ran in the frontend suite of L01 and passed; Arabic pages captured at three widths                                                                                                                                                    |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | ADR-278, change record, watchdog guides, runbooks, data dictionary and maps updated. GitHub alerts read through `security:check`: see L12. CI for this change has not run because it is not pushed                                                                                                                                  |

## Findings

- Fixed: slow queries and an uncapped event queue under load.
- Fixed: a notification that failed to send was never retried; there is now an outbox.
- Fixed: an Events page crash and colour-contrast problems.
- Fixed: detector false positives and false negatives, including ordinary search text raising an alert.
- Fixed: a path-sweep summary that said "within 0 seconds".
- Local email settings are real: two test "ATTACK SERVED" emails reached the configured admin mailbox before email was
  turned off for the test run.
- Open: some injection payload shapes are not detected.
- Open: the fail2ban filter files on the production server are installed by hand and are unchanged.
- Open by decision: AI analysis stays off.
- Open: one frontend test outside the watchdog work failed in the full run (`use-plan-form-page.test.ts`); it was edited
  afterwards and no re-run is recorded here.

## Open gaps

- L04, L13: repeat the browser and axe runs on the fixed screens (next watchdog session, before calling this done).
- L07: landscape orientation (same run).
- L08: owner walks the dashboard after the deploy.
- L12: push the `css-what` lockfile fix and re-run `security:check`; install the fail2ban filters on the server by hand
  (owner).
