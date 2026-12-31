# QA evidence - trial-plans-share-the-free-queue-cap-cop

Batch: trial-plans-share-the-free-queue-cap-cop
Date: 2026-12-30
Commits: 93b9b989c0
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                         |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | research vitest 4955 passed, 96 skipped; auth entitlements 297 passed; frontend setting tests 2286 passed                                  |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc clean for research and auth; commit hooks ran lint and typecheck on the change                                                         |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no live API call was made                                                                                                                  |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | no browser walk                                                                                                                            |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no e2e spec run                                                                                                                            |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN        | plan classes checked by unit tests only                                                                                                    |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no layout change                                                                                                                           |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs a deployed build                                                                                                                     |
| L09  | Product verification (it does what the owner asked, edge cases decided) | NOT_RUN        | needs a deployed build                                                                                                                     |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_RUN        | no price or limit number changed; not walked live                                                                                          |
| L11  | Regression (neighbouring features still work)                           | PASS           | database specs on a throwaway Postgres: research-job 14 passed, price fence 24 passed and 1 skipped, money 12 passed, query plans 5 passed |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | two review findings fixed with tests: trial or default plan cannot bypass the queue cap; a near copy cannot remove a source                |
| L13  | Performance and accessibility                                           | NOT_RUN        | no performance measurement                                                                                                                 |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | setting text updated in 13 locales; setting guard tests pass                                                                               |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | docs updated; GitHub checks read after the push                                                                                            |

## Findings

Trial and default plans counted as paying for the queue cap; an attacker page could own near-copy detection. Both fixed.

## Open gaps

L03, L04, L05, L06, L08, L09, L10, L13, L15: owner or QA after the deploy.

## Follow-up (same day, second security review)

`sameOriginAs` replaces the mark inside web text; pages that address a model are deduplicated and ranked last.
Run: research `vitest run src/modules/deep-research` 840 passed, 94 skipped; chat deep-research utilities and
clients 283 passed; `tsc --noEmit` clean for both. Not run: a live report with the new field.
Third review: invisible characters and nested wording; research `vitest run src/modules/deep-research` 877 passed,
95 skipped; `tsc --noEmit` and oxlint clean.
Fourth review: ignorable and fullwidth characters, line-split instruction; same test run 882 passed, 95 skipped.
