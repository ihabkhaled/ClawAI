# QA evidence - prices are still being tuned notice, and the Deep research cancel and option rule

Batch: testing-phase-notice
Date: 2026-12-30
Commits: the commit that adds this record
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status  | Evidence or reason                                                                                                                                                                                                                                                   |
| ---- | ----------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS    | frontend `vitest run src/components src/lib src/utilities src/hooks/research src/app src/types`: 1152 files, 15668 passed; auth credit, tunable-settings, deep-research-allowance: 72 files, 1336 passed, 7 files (308 tests) skipped for lack of Postgres and Redis |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS    | `tsc --noEmit` exit 0 for frontend and auth; oxlint on the changed files clean (auth without the type-aware pass); no build run                                                                                                                                      |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN | no running stack in the throwaway copy                                                                                                                                                                                                                               |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN | no running stack in the throwaway copy                                                                                                                                                                                                                               |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN | no running stack in the throwaway copy                                                                                                                                                                                                                               |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN | the route is public and reads no user; no live walk per role                                                                                                                                                                                                         |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN | no browser; logical CSS (`text-start`) only                                                                                                                                                                                                                          |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN | needs a deployment                                                                                                                                                                                                                                                   |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS    | specs cover notice on/off, unreadable answer, rule absent before the switch, shares 0 and 10000, equal shares                                                                                                                                                        |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS    | the rule is null until `deep_research.price_policy_cutover_at` exists, so no page states a rule that is not in force; shares come from the two settings; the answer carries no margin or cost                                                                        |
| L11  | Regression (neighbouring features still work)                           | PASS    | the same runs as L01                                                                                                                                                                                                                                                 |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS    | `npm run security:check`: 7 PASS, 0 FAIL, 0 SKIPPED; public route keeps the default rate limit (spec); no live abuse test                                                                                                                                            |
| L13  | Performance and accessibility                                           | NOT_RUN | not measured; the route adds one indexed settings read, pages one request of at most 2 s                                                                                                                                                                             |
| L14  | i18n (13 locales, RTL)                                                  | PASS    | specs: every sentence in 13 languages, placeholders kept, no digit in the words; public dictionary spec 15 passed. No native-speaker review                                                                                                                          |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN | `docs:checks` and `tunables:check` pass; GitHub gates cannot run before the commit                                                                                                                                                                                   |

## Findings

1. The first import order of the new locale modules failed lint; fixed.

## Open gaps

L03 to L08, L13 and L15: whoever applies the patch, after the deployment.
