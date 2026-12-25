# QA evidence - tunables-length-size-count

Batch: tunables-length-size-count
Date: 2026-12-25
Commits: the commit that adds this file
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                      |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `node --test tools/__tests__/tunables-*.test.mjs`: 3 new tests failed first (19 pass, 3 fail); after the change and the freeze 33 pass, 0 fail.                                         |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_APPLICABLE | Only `tools/` scripts and JSON; no workspace and no build. Prettier ran on the changed files.                                                                                           |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | A repository check, no API. Run through its real entry point: `npm run tunables:check` failed on 702 constants before the freeze and passes after (4644 frozen, 820 noted, 167 exempt). |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen.                                                                                                                                                                              |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_APPLICABLE | No product flow.                                                                                                                                                                        |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No roles or plans involved.                                                                                                                                                             |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No screen.                                                                                                                                                                              |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | A new `const PAGE_SIZE = 5` with no note now classifies as `new` (test), the case the owner asked for.                                                                                  |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | LENGTH, LIMITS, THRESHOLDS, SIZE, BYTES, COUNT (also CONCURRENCY and DEPTH) are judged; old constants stay frozen.                                                                      |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | No money value changed; no constant was edited.                                                                                                                                         |
| L11  | Regression (neighbouring features still work)                           | PASS           | All 33 tunables tests pass, including staged mode and check-baseline fixtures. Baseline compared to HEAD: 0 entries lost, 0 changed, 702 added.                                         |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | `npm run security:check` (see the report of this batch); the change adds no input, route or secret.                                                                                     |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | A dev tool; the full-tree check still runs in seconds.                                                                                                                                  |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No user-facing text.                                                                                                                                                                    |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | The lead commits and reads the GitHub gates.                                                                                                                                            |

## Findings

`LENGTH` passed by name, and `LIMITS`, `THRESHOLDS`, `SIZE`, `BYTES`, `COUNT` never made a name judged. 702 existing
constants were invisible; they are frozen, taken from the committed tree only. `DIGITS`, `INDEX`, `IDX` and unit tables
still pass by name. The CI `check-baseline` step (advisory job) reports the growth once, for this push.

Follow-up, same day: that report was a false alarm. `check-baseline` now also reads the source at the base commit: a
number that already stood in the same file with the same value may be listed. A new constant beside old numbers, an old
one with another value and one moved to another file still fail (one new test, 34 pass; the real comparison that failed
on GitHub passes).

## Open gaps

- L15: the lead.
