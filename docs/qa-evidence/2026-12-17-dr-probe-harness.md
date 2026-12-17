# QA evidence - dr-probe-harness

Batch: dr-probe-harness
Date: 2026-12-17
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                                           |
| ---- | ----------------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | npm run slice:queue -- node --test tools/**tests**/deep-research-probe-*.test.mjs: 70 tests, 70 pass, 0 fail (safety 25, readers 31, runner 14)                                                                                                                                              |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_RUN        | plain eslint on the changed files: only no-undef for Node globals, the same as existing scripts/qa files; the two real findings were fixed. type-aware lint: runs in the lead Linux hook run. No workspace typecheck: plain .mjs, no build                                                   |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | no HTTP route of the product was added or changed; the tool calls sites, and the product fetch route only when asked (M2, tested against a fake API)                                                                                                                                         |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no UI changed                                                                                                                                                                                                                                                                                |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | round T0: 20 real sites probed twice from this machine, compare.mjs: 20 identical, 0 differ; report scripts/qa/deep-research-catalog/reports/2026-12-17-dr-probe-t0-report.md                                                                                                                |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no role or plan logic changed                                                                                                                                                                                                                                                                |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no UI changed                                                                                                                                                                                                                                                                                |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_APPLICABLE | developer tool; acceptance walked as T0 (L05)                                                                                                                                                                                                                                                |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | items 1-6 of the slice prompt each have a test or the T0 run; M2 and M5 skipped with a reason when not configured (tested); M2 and M5 not run against real services                                                                                                                          |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no money, limit or copy changed                                                                                                                                                                                                                                                              |
| L11  | Regression (neighbouring features still work)                           | PASS           | no product code touched; only new files plus one row in skills/00-index.md                                                                                                                                                                                                                   |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | refusal of private, local and reserved addresses (literal, resolving, redirect hop), size cap incl. gzip bomb, timeout, no retry around 403/429, robots obeyed, keys and token never written: all in the 64 tests. npm run security:check not run on Windows here: runs in the lead hook run |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | no UI; run speed measured in T0 (about 7.5 s wall per site at concurrency 4)                                                                                                                                                                                                                 |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user-visible text                                                                                                                                                                                                                                                                         |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | new skills/probe-a-platform.md, skills index row, scripts README; docs:check and GitHub gates not run here, left to the lead                                                                                                                                                                 |

## Findings

- A robots.txt wildcard pattern as a regular expression hung on a hostile rule (found by a test); replaced by a linear matcher.
- Page-text faults found by the first probe waves, fixed with one regression test each (each fails on the old code): `<head` removal also matched `<header`; every form was dropped; only the first small article card was kept. Also a reason `body_over_size_cap` for a thin body cut at the size cap, and a linear guard for floods of unterminated tags.
- The product code (apps/claw-research-service html-extract) was checked read-only: none of the three faults (see the report).
- Not committed: the lead lands this slice (Windows hook block).

## Open gaps

- L02 type-aware lint, L12 security:check, L15 docs:check: the lead hook run.
- M2 and M5 never run against a real fetch route or search vendor (no address or key given).
