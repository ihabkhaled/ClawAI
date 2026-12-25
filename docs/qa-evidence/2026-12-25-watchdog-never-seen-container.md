# QA evidence - watchdog-never-seen-container

Batch: watchdog-never-seen-container
Date: 2026-12-25
Commits: (fill in after committing)
Verdict: DONE

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                        |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | New test for a never-started container failed first (1 failed, 64 passed). After the fix the whole workspace: 203 files passed, 2 skipped; 3203 tests passed, 10 skipped. |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | Workspace typecheck and build exit 0; oxlint --type-aware --max-warnings 0 and prettier --check clean on the three changed source files.                                  |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | No HTTP route changed. The watcher has no request entry; its input is the collector file, which the tests write and poll() reads.                                         |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen changed; the dashboard title and translations for this kind are unchanged.                                                                                      |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_APPLICABLE | No end-to-end spec covers the container watcher and no user flow changed.                                                                                                 |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No route, permission or plan limit changed.                                                                                                                               |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No screen changed.                                                                                                                                                        |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | Walked through poll() with real collector files: never seen and only created raise nothing; seen running, then stopped, then gone raises container-missing.               |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Matches the public watchdog fix: a container is reported missing only if it was seen running. The workspace CLAUDE.md already said so; now the code does.                 |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | No money, limit or public claim involved.                                                                                                                                 |
| L11  | Regression (neighbouring features still work)                           | PASS           | All workspace tests pass, including the other container findings and the generated detector catalogue check.                                                              |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | npm run security:check: 7 PASS, 0 FAIL, 0 SKIPPED. The change narrows one alert; not-running, crash-loop and unknown-container are unchanged.                             |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | One boolean per tracked container, no new loop, no screen.                                                                                                                |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No user-facing translated text changed; the changed sentence is English catalogue text used by the service and its document.                                              |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | Updated watchdog-container-and-host-watchers.md and regenerated watchdog-detector-catalog.md. GitHub gates are read by the lead after landing.                            |

## Findings

Fixed: a container that was created and never started was reported as missing once it was removed.
Known edge, accepted: what was seen is held in memory, so a container already stopped when the watchdog starts and
removed later is not reported as missing. A non-zero exit is still reported as not-running.

## Open gaps

No NOT_RUN or FAIL lane.
