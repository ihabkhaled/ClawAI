# QA evidence - qa-scripts-forced-password-change

Batch: qa-scripts-forced-password-change
Date: 2026-12-03
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

Scope: QA and test scripts only, no product code. Since [ADR-265](../13-adr/adr-265-forced-password-change-is-enforced-by-every-service.md)
an administrator-made account is refused until it changes its password. 13 scripts now change it and sign in again.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                               |
| ---- | ----------------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `node --test tools/__tests__/qa-scripts-rotate-password.test.mjs` failed first naming the 13 scripts; with upload-scan-proof, sarif-gate-test-only and upload-entry-points-scanned tests after the fix: 74 pass, 0 fail                                                          |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `node --check` on the 12 `.mjs`, `bash -n` on the shell script; eslint `--max-warnings 0` clean with Node globals declared with `--global` (no config covers these folders); prettier clean except 4 files already unformatted before this change. No typecheck or build applies |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | `scripts/qa/live-authz-check.mjs` before: `FAIL owner session created (got 403)` then a crash; after: 13/13. `upload-scan-proof.mjs --only=files-upload,artifacts --no-outage`: 7 PASS, 0 FAIL                                                                                   |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No UI changed                                                                                                                                                                                                                                                                    |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | The two committed live checks of L03. `createIsolatedUser` and `withEvalUser` run live: authenticated read 200, accounts removed                                                                                                                                                 |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | live-authz-check: FREE user 403 on admin routes, 404 on another user's session, with the owner account now really usable                                                                                                                                                         |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No UI changed                                                                                                                                                                                                                                                                    |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | The scripts that were run reach their real checks again                                                                                                                                                                                                                          |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | `live-enhance-billing.mjs` never signs in with its account and is the one named exception in the guard test; `media-latency-bench.mjs`, `multimodal-ui-accounts.mjs` and the e2e `local-stack.ts` already did the change                                                         |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | No money, limit or user-facing copy changed                                                                                                                                                                                                                                      |
| L11  | Regression (neighbouring features still work)                           | NOT_RUN        | The model-calling and long scripts were not run (list under Open gaps)                                                                                                                                                                                                           |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | Passwords are generated at runtime and never printed; three hard-coded or time-derived passwords removed. Without the change, "refused" checks passed only because the whole account was refused                                                                                 |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | One extra sign-in and one password change per throwaway account; the lab client now waits out an edge 429                                                                                                                                                                        |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No user-facing string                                                                                                                                                                                                                                                            |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | ADR-265 already states that a script must change the password first; GitHub gates are the lead's, at landing                                                                                                                                                                     |

## Findings

- A false pass: unchanged, `live-authz-check.mjs` printed PASS for its admin-route refusals while the account was
  simply flagged. `authorization-experiment.mjs` and `file-pentest.mjs` count 403 as denied and had the same flaw.
- `scripts/qa-lab/client.mjs` `login()` had no 429 wait. A rate-limited run left one throwaway account behind; the
  wait was added and the account deactivated.

## Open gaps

- L11, not run live: authorization-experiment, file-pentest, media-latency-bench, live-billing-journey,
  live-credit-fallback-manual-pick, live-enhance-billing, live-plugin-marketplace-allowlist, live-shared-meter,
  live-shared-meter-m3, live-thread-generation-access. `qa/test-multimodal.sh` was not run as a whole (no working
  `jq` on this machine); its `create_user` ran live with a stand-in for `jq`.
- L15: lead, at landing.
