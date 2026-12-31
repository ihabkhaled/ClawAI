# QA evidence - know-the-nginx-zone-of-the-public-resear

Batch: know-the-nginx-zone-of-the-public-resear
Date: 2026-12-31
Commits: 9d012519af
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                  |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `npx vitest run src/signals` in claw-security-watchdog: 6 files, 110 tests passed; `traffic.spec.ts` failed in CI run 52888669211 before the change |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `npx tsc --noEmit -p .` in claw-security-watchdog clean; commit hooks lint passed on 9d012519af                                                     |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no running stack; the change only labels a 429 in the watchdog log reader                                                                           |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no UI change                                                                                                                                        |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no watchdog e2e exists for budget labels                                                                                                            |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no route, role or plan check changes                                                                                                                |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no UI change                                                                                                                                        |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_APPLICABLE | no user-facing behaviour                                                                                                                            |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | every `limit_req` zone in `locations.conf` is now known: the spec `knows every zone nginx limits requests with` passes                              |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no money, limit value or copy changes; nginx rates are untouched                                                                                    |
| L11  | Regression (neighbouring features still work)                           | PASS           | the other 109 signal tests pass in the same run                                                                                                     |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | pattern is anchored and matches the case-insensitive nginx location; no new input, authz or secret surface                                          |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | one extra regex in an ordered list, no UI                                                                                                           |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user-facing text                                                                                                                                 |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | nginx reference, watchdog service guide and share link change record updated; the failed CI run 52888669211 was read                                |

## Findings

The share link added nginx zone `research_deep_share` without a watchdog budget; CI caught it. Fixed.

## Open gaps

- L03 and L05: not run; no live stack in this session. Closed by the next watchdog live QA round.
