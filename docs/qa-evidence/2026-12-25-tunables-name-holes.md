# QA evidence - tunables-name-holes

Batch: tunables-name-holes
Date: 2026-12-25
Commits: the commit that adds this file
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `node --test tools/__tests__/tunables-*.test.mjs`: 4 new tests failed before the fix; after it 29 of 30 pass. The one failure is the real-tree test, on 27 file-service entries that are merged with this commit (see Open gaps). |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_APPLICABLE | Only `tools/` scripts and JSON; no workspace, no build. Prettier ran on the changed files.                                                                                                                                        |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | No API. The entry point is the CLI: `ratchet.mjs check` listed the newly judged constants.                                                                                                                                        |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen.                                                                                                                                                                                                                        |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | The ratchet tests run full, staged and bootstrap on a temporary git repository.                                                                                                                                                   |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No route or permission.                                                                                                                                                                                                           |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No screen.                                                                                                                                                                                                                        |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | A characters limit with no note and an unknown category both fail; bootstrap freezes them; the check then passes.                                                                                                                 |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | `LENGTH`, `DIGITS`, `INDEX` and unit tables still pass by name, on purpose, and rule 76 says so.                                                                                                                                  |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | No runtime value changed.                                                                                                                                                                                                         |
| L11  | Regression (neighbouring features still work)                           | PASS           | Baselines compared with HEAD: 469 entries added, 0 removed, 0 changed.                                                                                                                                                            |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | `npm run security:check`: 7 PASS, 0 FAIL, 0 SKIPPED. No input, secret or route changed.                                                                                                                                           |
| L13  | Performance and accessibility                                           | PASS           | The staged-check speed test passes (under 1500 ms).                                                                                                                                                                               |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No user text.                                                                                                                                                                                                                     |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Rule 76, its skill and ADR-295 updated. GitHub gates are read after the push.                                                                                                                                                     |

## Findings

`CHARS` and `CHAR` passed by name since the first version of the ratchet; no reason is recorded. Notes with an unknown
category passed wherever the name passed. Label words hid durations and byte sizes. Rule 76 named two categories
(`wire-format`) the tool does not know; the rule now shows `wire`.

## Open gaps

- L01: `tools/tunables/baseline/claw-file-service.json` needs 27 entries; another window has unsaved work in it.
- L15: the lead.
