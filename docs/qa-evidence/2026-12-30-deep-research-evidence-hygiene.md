# QA evidence - deep-research-evidence-hygiene

Batch: deep-research-evidence-hygiene
Date: 2026-12-30
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                              |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | research `vitest run`: 4953 passed, 96 skipped (database specs not run). Frontend `vitest run registry settings i18n`: 4747 passed. Every one mocked; no paid or model call.                                                                                    |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | research typecheck 0 errors against this tree's shared-types (the worktree links node_modules to the main folder, so the plain script and `build` read main's older package). oxlint clean after two fixes; prettier applied. Build not proven for that reason. |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | No live stack.                                                                                                                                                                                                                                                  |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | No running UI; only two admin setting texts added.                                                                                                                                                                                                              |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | Needs the running stack.                                                                                                                                                                                                                                        |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No route, permission or plan gate changed.                                                                                                                                                                                                                      |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No layout or component change.                                                                                                                                                                                                                                  |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Needs a stack and a real research job.                                                                                                                                                                                                                          |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | deep-evidence-hygiene and deep-follow-up-share specs: one engine counted once, edited copy not cited, failed search never "nothing found", follow-up asked at 9 of 10 searches; 6,000 queries give 20,000 distinct links.                                       |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | No price, charge, cap or default limit changed; the held-back share only reorders searches inside the same cap. `npm run tunables:check` OK.                                                                                                                    |
| L11  | Regression (neighbouring features still work)                           | PASS           | Full research-service suite (L01).                                                                                                                                                                                                                              |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | No new route or dependency. Hostile page text: the copy check is linear and symmetric, so a page that swallows a source cannot remove it (spec). `npm run security:check`: 7 PASS, 0 FAIL, 0 SKIPPED.                                                           |
| L13  | Performance and accessibility                                           | NOT_RUN        | No load run; only the mock volume spec.                                                                                                                                                                                                                         |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | Two new settings translated in 13 locales; registry-setting and i18n specs pass.                                                                                                                                                                                |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Service guide and change note updated. Nothing committed or pushed, so no GitHub gate to read.                                                                                                                                                                  |

## Findings

- Fixed: two vendors of one engine counted a page twice; a failed language was listed as searched; follow-up rounds never ran once the query cap was full.
- Open: the start estimate (`worstCaseJobCost`) assumes one priced call per query, not every engine row and page.

## Open gaps

L03, L04, L05, L08, L13, L15: whoever lands the patch, on a local stack and then in CI.
