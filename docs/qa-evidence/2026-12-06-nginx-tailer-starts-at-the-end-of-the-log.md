# QA evidence - nginx-tailer-starts-at-the-end-of-the-log

Batch: nginx-tailer-starts-at-the-end-of-the-log
Date: 2026-12-06
Commits: (this push)
Verdict: PARTIAL

Found by the read-only production check after the watchdog deploy: 14 nginx alerts ("traffic spike, baseline 0", "high 4xx/5xx rate")
and one immediate email, all created in the minute the watchdog started. The nginx traffic tailer began at byte 0, so it read the
whole existing access log at once and counted its history as one burst. It now starts at the end of an existing file.

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                 |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `npx vitest run src/watchers/nginx`: 6 files, 47 tests passed. New: an existing file is read from its end; a file that appears later is read from its first line; the older cases still run with `fromEnd: false`. |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `npx tsc --noEmit -p .` and `npx eslint --max-warnings 0 src/watchers/nginx` print nothing.                                                                                                                        |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | Closes on production after this deploys: the alert count after a restart must not jump by a burst of "baseline 0" spikes.                                                                                          |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No UI changed.                                                                                                                                                                                                     |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_APPLICABLE | No browser flow changed.                                                                                                                                                                                           |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No route or permission changed.                                                                                                                                                                                    |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No markup changed.                                                                                                                                                                                                 |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Acceptance is the production page after the next watchdog restart: no burst of spike alerts. Recorded after the deploy.                                                                                            |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Decided: a live watcher reads new lines only (`tail -f`); a restart loses the lines written while it was down, which is the accepted cost of not replaying history.                                                |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | No money, limit or copy.                                                                                                                                                                                           |
| L11  | Regression (neighbouring features still work)                           | PASS           | The full nginx watcher folder passes (47 tests), including rotation (a shrunk file restarts at its start) and the partial trailing line case.                                                                      |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | No new input or endpoint. A genuine burst after the start is still detected; only history from before the start is skipped.                                                                                        |
| L13  | Performance and accessibility                                           | PASS           | Fewer bytes read on start: the existing log is no longer parsed once from byte 0.                                                                                                                                  |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No user-facing copy.                                                                                                                                                                                               |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | `apps/claw-security-watchdog/CLAUDE.md` states the tail rule; the commit carries a Docs trailer.                                                                                                                   |

## Findings

- On production after the deploy: the 8 reported watchers all send heartbeats (`/health/heartbeat` 200, chain valid), the mounts reached the container read-only, the research migration is applied. The alert list holds 16 unacknowledged: 13 low "baseline 0" spikes and 1 emailed from the replay of the log history (fixed here), 1 old "certificate file missing" from before the cert path was set, and 1 old "watchers stopped emitting heartbeats" (320 occurrences, from before the watchers reported at all).

## Open gaps

- L03, L08: after this deploys, restart-time alert count on production.
- The two old alerts above need an admin acknowledgement; they are real past events, not auto-closed because tamper signals never auto-close.
