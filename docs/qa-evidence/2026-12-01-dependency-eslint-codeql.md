# QA evidence - dependency-eslint-codeql

Batch: dependency-eslint-codeql
Date: 2026-12-01
Commits: (fill in after committing)
Verdict: PARTIAL

Dependabot PRs [#370](https://github.com/ihabkhaled/ClawAI/pull/370) (eslint, lint-staged),
[#361](https://github.com/ihabkhaled/ClawAI/pull/361) and
[#360](https://github.com/ihabkhaled/ClawAI/pull/360) (`github/codeql-action` `init` and `analyze`),
applied in one batch on base `ce7e0fb18`
([rules/70](../../rules/70-dependency-upgrades-only-move-up.md),
[skill](../../skills/upgrade-or-merge-a-dependency-pr.md)). Those were the only open PRs. There were
0 open Dependabot alerts and `npm audit` found 0 vulnerabilities.

| Change                                                 | From               | To                 | Published  |
| ------------------------------------------------------ | ------------------ | ------------------ | ---------- |
| `eslint` (29 manifests `^10.15.0`, live `^10.13.0`)    | 10.15.0 (lock)     | 10.16.0            | 2026-11-27 |
| `lint-staged` (root, frontend, spec `^17.6.1`)         | 17.6.2 (lock)      | 17.6.3             | 2026-11-28 |
| `@eslint/config-array` (eslint now asks `^0.23.7`)     | 0.23.6             | 0.23.7             | 2026-11-27 |
| `tinyexec` (lint-staged now asks `^1.4.0`)             | 1.3.1              | 1.4.0              | 2026-11-24 |
| `github/codeql-action/init` and `/analyze` in `ci.yml` | v4.39.4 `1bd86f2f` | v4.39.5 `915412ff` | 2026-11-24 |

The lockfile has 1978 entries before and after, no entry added or removed, and nothing down. Platform
binding package names are unchanged (linux 79, darwin 24, win32 24, wasm32 6). The only other
difference is that `npm install` re-synced the workspace version stamps from 1.260.2 to 1.262.0, which
the manifests already declared.

Every release is at least three days old and is the newest one. `git/tags/e274593e...` (the annotated
tag `v4.39.5`) points to commit `915412ff23e8b7659517e607487dbeae018f2934`. The tag is unsigned; the
commit signature is verified by GitHub. `ci.yml` holds the only two `codeql-action` uses. Release
notes read: v4.39.5 only moves the default CodeQL bundle to 2.27.6; lint-staged 17.6.2 and 17.6.3 are
patch fixes; eslint 10.16.0 adds suggestions and TypeScript handling fixes in `no-shadow`,
`no-use-before-define`, `no-invalid-this` and `no-unused-vars`.

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | A lockfile change, so every suite, with the CI coverage floors: 29 workspaces, 3599 test files passed and 6 skipped, 44544 tests passed, 0 failed, 146 skipped. 25 workspaces ran on the host; chat, file, live and frontend ran on a clean Linux copy (Findings 1). The 146 are claw-live-service specs that skip themselves without a real Postgres or ffmpeg. `npm run knowledge:test:fast`: 811 tests, 807 pass, 0 fail, 4 skipped (POSIX signals, Docker opt-in). `no-downgrade` and `hoisted-test-environment`: 22 of 22 |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | Typecheck 29 of 29 exit 0. Lint with every ESLint cache deleted: 29 of 29 exit 0, 0 errors; `tools/lint/ratchet.mjs check` 29 of 29, so no warning above the baseline and no new finding from eslint 10.16.0. The four workspaces of Findings 1 repeated all three on the clean copy. Builds on the clean copy: 6 shared packages and 23 apps exit 0                                                                                                                                                                           |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | No application source, route or runtime dependency changed, so there is no changed branch to call. The boot proof is in L11                                                                                                                                                                                                                                                                                                                                                                                                    |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | Nothing a user can see changed: lint tools and a CI action only                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_APPLICABLE | No product behaviour changed; the dev stack was not touched                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No route, permission or plan rule changed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No UI changed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | The order was the three PRs in one batch, versions only up. Each PR diff was compared with the result: both versions of #370 in all its manifests, and the same SHA as #361 and #360 on both action lines                                                                                                                                                                                                                                                                                                                      |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | `npm run deps:check -- --base=HEAD --lockfile`: 0 lockfile versions down, no dependency or action down, exit 0. `npm ls --all` exit 0 with no invalid entry. `npm ci --dry-run` passed for all 45 `npm ci` commands of the 23 production Dockerfiles; a real `npm ci` on Linux (Node 24.23.0) exit 0. The coding agent keeps its own `eslint ^9` (not touched)                                                                                                                                                                 |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | No money, limit or copy changed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| L11  | Regression (neighbouring features still work)                           | PASS           | Full suites (L01). After CI's `npm install --no-save vite`, `jsdom` still resolves from the root `node_modules`. Production images built from the clean copy: auth-service applied its migrations on a throwaway Postgres, connected to RabbitMQ, logged 0 error lines and answered health `ok` (database and redis up); the frontend returned 200 for `/`, `/pricing` and `/ar`                                                                                                                                               |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | `npm run security:check`: 7 PASS, 0 FAIL, 0 SKIPPED, exit 0 (npm audit 0, gitleaks, OSV 1449 packages, action SHA pins, 0 open code-scanning, Dependabot and secret alerts). Trivy 0.70.0 on both saved images (HIGH and CRITICAL, fixed only, no Docker socket): exit 0                                                                                                                                                                                                                                                       |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | Developer tools and CI only; no shipped code or UI changed                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No user-facing string changed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | The skill's shared-package build order is corrected and this record written. CI on the base `ce7e0fb18` is green. The new CodeQL pin only runs in CI after the push, and the PRs close only then, so neither could be read                                                                                                                                                                                                                                                                                                     |

## Findings

1. Another session was editing this tree during the proof (`claw-live-service`, `claw-file-service`,
   `claw-chat-service`, frontend marketing files, docs). On the host that gave 31 failures in
   claw-live-service (`this.pricing.rateFor is not a function`) and 3 in the frontend
   `marketing-videos.constants.test.ts`. Proof that the batch is not the cause: a clean copy of
   `ce7e0fb18` with only this batch's 32 files, in a `node:24-bookworm` container, passed all four
   affected workspaces (live 3127, file 1428, chat 6107, frontend 12059). None of that work was
   touched.
2. The first `npm run security:check` failed on 4 code-scanning alerts (#106 to #109) raised against
   `a7747c012`. `ce7e0fb18` had already changed the flagged lines; its CodeQL run had not finished.
   After it finished the same command passed with 0 open alerts. No code was changed for this.
3. The skill said to build `shared-types` first. On a tree with no `dist` that fails, because it
   imports `shared-constants`. The skill is corrected.
4. During the proof the release bot pushed `11506acef` (v1.263.0) to `origin/main`. It edits the same
   30 `package.json` files on other lines and not the lockfile. This batch is proven on `ce7e0fb18`.
5. Seen, not caused by this batch, not changed: the host has Node 24.18.0, below the `engines` floor
   24.22.1 (`EBADENGINE` warning; the container run used 24.23.0); `allowScripts` in the root
   manifest names older versions of `argon2` and `better-sqlite3`; the dev `claw-image-service`
   container was already unhealthy before this work began.

## Open gaps

- L15: after the lead brings in `11506acef` and runs `npm install`, run
  `npm run deps:check -- --base=<new base> --lockfile` again; after the push, read CI (the `codeql`
  job runs the new pin) and confirm that PRs #370, #361 and #360 closed.
