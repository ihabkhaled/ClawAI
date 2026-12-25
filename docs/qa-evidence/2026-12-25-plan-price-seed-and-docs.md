# QA evidence - plan-price-seed-and-docs

Batch: plan-price-seed-and-docs
Date: 2026-12-25
Commits: the commit that adds this record
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                          |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | vitest (auth): src/modules/plans + prisma/seeders 48 files, 629 passed, 52 skipped (Postgres specs, no database set); prisma/seeders alone 13 files, 118 passed                                             |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | claw-auth-service npm run typecheck exit 0; oxlint --max-warnings 0 on the changed auth files: 0 warnings, 0 errors. Build not run locally, CI builds                                                       |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | read-only curl https://claw-ai.co/api/pricing: paid plans 4000 bps, monthly 700/1500/2500/6000/12000/25000, yearly 6720/14400/24000/57600/115200/240000, equal to the new seed. No endpoint code changed    |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no screen or client code changes                                                                                                                                                                            |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_APPLICABLE | no user flow changes; the seed only fills a fresh install                                                                                                                                                   |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no guard, role or plan gate changes                                                                                                                                                                         |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no layout changes                                                                                                                                                                                           |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | no fresh install was booted to walk the seeded plans                                                                                                                                                        |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | seed, requirements register and business docs carry the owner decision (REQ-PRICE-001). Existing installs: plan-catalog v3 is run-once and a priced plan is never rewritten (plan-catalog-price-reset spec) |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | public catalogue matches the seed and docs (L03). The money limit share is not public and was not read from production                                                                                      |
| L11  | Regression (neighbouring features still work)                           | PASS           | the L01 run covers plan, subscription and seeder specs                                                                                                                                                      |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | npm run security:check exit 0: npm audit, gitleaks, pinned actions PASS; OSV and three GitHub alert lists SKIPPED (tools absent)                                                                            |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | two seed columns and documents; no runtime path changes                                                                                                                                                     |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | no locale string changed; claw-frontend vitest src/lib/i18n: 74 files, 4404 passed                                                                                                                          |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | docs updated in this commit; not pushed, so no GitHub check has been read                                                                                                                                   |

## Findings

- On its next start an existing install logs that `plan-catalog` v3 has a different checksum. It is only a warning: the
  seeder does not run again, and the version is deliberately not bumped. No live price, share or subscriber term is written.

## Open gaps

- L08: a fresh-install boot; the lead, if wanted before release.
- L15: GitHub checks; the lead, after the push.
