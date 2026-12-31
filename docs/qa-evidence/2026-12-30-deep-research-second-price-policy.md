# QA evidence - deep-research-second-price-policy

Batch: deep-research-second-price-policy
Date: 2026-12-30
Commits: the commit that adds this record
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                        |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Linux container, `npx vitest run src/modules/deep-research-allowance`: 247 passed, 142 skipped (the two Postgres suites need a database); 82 of them are new. 10 deliberate breaks of the new code were all caught        |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | auth-service `npm run typecheck` clean; `oxlint --type-aware --max-warnings 0` on the module 0 warnings; prettier clean. The build runs in the push gates                                                                 |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | no route calls the new functions                                                                                                                                                                                          |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no screen changed                                                                                                                                                                                                         |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_APPLICABLE | nothing a user can reach changed                                                                                                                                                                                          |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no route or permission changed; the account matrix (Free, trial, paid, custom plan, administrator) is a unit test in L01                                                                                                  |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | backend only                                                                                                                                                                                                              |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | nothing to walk until a route uses the policy                                                                                                                                                                             |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | each row of the option table is a test, at the line and one micro-dollar of cost to each side                                                                                                                             |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | charge plus refund equals the budget in 10,000 random jobs and never passes it; no price, limit or public text changed                                                                                                    |
| L11  | Regression (neighbouring features still work)                           | PASS           | the existing allowance, budget, credit, crash and endpoint specs pass with no edit to them or to the code they cover                                                                                                      |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_RUN        | `security:check` in the offline container: 1 PASS, 0 FAIL, 6 SKIPPED (no network, gitleaks, OSV-Scanner or gh). By reading: no input path, no secret, no log line; unreadable terms and numbers that do not add up refuse |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | a few integer operations for each job, no screen                                                                                                                                                                          |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no string added                                                                                                                                                                                                           |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | service guide, workspace notes, change record and both indexes updated; GitHub gates are read after the push                                                                                                              |

## Findings

The first policy reads 0 included jobs as "switched off". It is left as it is, and the second policy never asks for that count.

## Open gaps

Nothing calls the new functions, so no real job, database or screen has used them. Settings, frozen values on a job, settlement and
the refusal texts belong to later changes. L08, L12 and L15: when those land, and after the push.
