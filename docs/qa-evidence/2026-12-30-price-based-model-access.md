# QA evidence - price-based-model-access

Batch: price-based-model-access
Date: 2026-12-30
Commits: the commit that adds this record
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                              |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | routing vitest: full suite 196 files, 6842 tests; router-models and tunable-settings 57 files, 919 tests; frontend registry-setting-text-guard 1383 tests       |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | routing typecheck and frontend typecheck silent (exit 0); oxlint --type-aware on changed files, no new warning; build not run (CI)                              |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | patch only; no live or local stack priced a model                                                                                                               |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | the settings page group and the price dialog were not opened in a browser                                                                                       |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no e2e spec covers publishing a price                                                                                                                           |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | specs cover each class and an administrator choice; the settings keep the existing admin settings permission (not re-tested by a request)                       |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no layout change; rows on the generic settings page                                                                                                             |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs a deploy                                                                                                                                                  |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | dear token, picture, video, audio and speech prices class higher; a pick wins; existing classes stay; seeded plans still give every paid plan PREMIUM and ULTRA |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | no rate and no past charge changes; access only narrows for new dear media models and dearer new spellings; ADR-344 states it                                   |
| L11  | Regression (neighbouring features still work)                           | PASS           | full routing suite; six expectations updated for the new third argument of repository.publish, settings specs for eleven new keys                               |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | no new route; lines are dangerous settings with reason and history, ordered by registry relations; npm run security:check 7 PASS, 0 FAIL, 0 SKIPPED             |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | a few in-memory comparisons per publish                                                                                                                         |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | 11 titles and descriptions, 1 group, 1 unit in 13 locales; guard test passed; translations not reviewed by a native speaker                                     |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | docs:checks OK and knowledge:build run; GitHub checks are read after the push                                                                                   |

## Findings

Before: a media price was "Mid" at any amount and a new spelling copied a cheaper row's class. Fixed (ADR-344). Open: which plans reach PREMIUM and ULTRA is plan data and was not changed.

## Open gaps

L03, L04, L05, L08: the lead, after the deploy (price one unpriced model, open the settings group). L15: the lead, after the push.
