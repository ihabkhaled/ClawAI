# QA evidence - green-main-after-dependency-bumps

Batch: green-main-after-dependency-bumps
Date: 2026-12-21
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                                                                                        |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | claw-frontend `npx vitest run`: 1430 files, 16095 tests passed. claw-research-service `npx vitest run` in Linux: 346 files passed, 3 skipped; 4778 tests passed, 42 skipped. `node --test tools/__tests__/no-downgrade.test.mjs`: 21 passed                                                                                               |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | Linux, Node 26, `npm ci` then build of the shared packages and all 23 backend services: `build fail=0`. `next build` of claw-frontend ok. `node tools/lint/ratchet.mjs check` for claw-research-service, claw-frontend and claw-llamacpp-service: 0 errors, within baseline. Typecheck of claw-research-service and claw-frontend: exit 0 |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | The only service source change is one condition in claw-research-service `provider-out-of-credit.utility.ts`, rewritten as an optional chain with the same result; reaching it live needs a vendor account that is out of credit. Covered by the research-service specs (L01)                                                             |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | No UI source changed; the frontend changes are dependency versions and the unit-test setup file. A smoke run was done on a local production build without a backend (`/en`, `/en/login`, `/ar/login`, `/en/pricing`: no page errors), with no screenshots and no signed-in walk                                                           |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | The batch moves `@playwright/test` to 1.66.1; `playwright test --list` loads 332 tests in 36 files, but no spec was run because they need the full stack at claw.local, whose dev containers hold old dependencies                                                                                                                        |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No permission, plan or route changed: dependency versions, one test setup file and one equivalent condition                                                                                                                                                                                                                               |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No component, style or layout source changed by this batch                                                                                                                                                                                                                                                                                |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | The acceptance criterion for these dependency and test changes is a green CI run on main, which only exists after the lead pushes                                                                                                                                                                                                         |
| L09  | Product verification (it does what the owner asked, edge cases decided) | NOT_RUN        | Same open item for the dependency and test changes: "main is green" is proven by the CI run after the push. No dependency or action moved down (`no-downgrade.mjs --lockfile` against the parent commit: 0 lower versions)                                                                                                                |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | No money, limit or copy changed by the dependency bumps fix                                                                                                                                                                                                                                                                               |
| L11  | Regression (neighbouring features still work)                           | PASS           | All 23 backend services booted in Linux against throwaway Postgres, MongoDB, Redis and RabbitMQ (each logged its start line). `patchright` 1.66.1 installed Chromium and rendered through `dist/browser-server.main.js`. `next start`: five public pages answered 200. Full suites in L01                                                 |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | `npm run security:check`: 7 PASS, 0 FAIL, 0 SKIPPED. It failed before on mysql2 (GHSA-f763-mv98-7rv9) and parse5 (GHSA-wp8c-jm64-5g84); mysql2 is now 3.27.0 and parse5 8.1.1 through `hast-util-raw` 9.2.2. No new entry point                                                                                                           |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | No runtime source that affects load or accessibility changed by this batch                                                                                                                                                                                                                                                                |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No user-facing text added or changed by this batch                                                                                                                                                                                                                                                                                        |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | `docs/07-integrations/npm-packages-frontend.md` updated for the new versions; the GitHub checks cannot be read until these dependency changes are pushed                                                                                                                                                                                  |

## Findings

1. The Dependabot merge left `package-lock.json` behind two manifests: `@playwright/test` stayed at 1.65.2 against `^1.66.1`,
   and the root `postcss` override held 8.5.34 against `8.5.35`. Both fixed forward.
2. jsdom 31.3.0 implements `window.matchMedia`, so the test setup's "only if missing" stub stopped applying and specs ran as
   a 1024px desktop. The stub is now always installed.
3. typescript-eslint 8.76.0 reports `prefer-optional-chain` in one research-service utility. Fixed.
4. Dev containers hold old `node_modules` and need a rebuild. `claw-llamacpp-service` (undici 8.13.1) crashed on its binary
   download there; with the locked undici 8.14.1 the same download installs.

## Open gaps

1. L03: not run live; closes only with an out-of-credit vendor account.
2. L04 and L05: browser and e2e walk on a rebuilt dev stack (lead).
3. L08, L09, L15: the CI run on main after the push (lead).
