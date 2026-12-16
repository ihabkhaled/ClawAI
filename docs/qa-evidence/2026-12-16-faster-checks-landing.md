# QA evidence - faster-checks-landing

Batch: faster-checks-landing
Date: 2026-12-16
Commits: ea98a88bb, f2788f984, d9f194091, 796589d55, 0414f6032, 7f853b751, 0da13b86a, 6d7ec69e6, 21df36624, 233c9d587
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                           |
| ---- | ----------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `npm run test -w` in the four workspaces `main` changed: chat 7,254, file 2,207, research 2,904 and frontend 14,926 tests passed, 0 failed.                                                                                  |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | Typecheck and lint exit 0 in the same four workspaces; `lint:ratchet` within baseline. The frontend production image was built in the lab on `29115692b`; GitHub builds every workspace.                                     |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | Tooling change: `git diff origin/main HEAD -- apps/*/src packages/*/src` is empty, so no route or response changed.                                                                                                          |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | No screen changed and no browser was opened; only the frontend build script changed.                                                                                                                                         |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No e2e spec was run by hand; no product source changed.                                                                                                                                                                      |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No permission, role or plan check changed.                                                                                                                                                                                   |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No screen or style changed.                                                                                                                                                                                                  |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | The owner asked for the merge and release; the live site is checked after the deployment.                                                                                                                                    |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | The branch holds `main` at `13b972870` and the new tools accept the new work: `parity.mjs diff` reports 0 unexplained differences in chat, file, research and frontend.                                                      |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | No price, limit or plan number changed; `tunables:check` OK over the full tree, no new tunable constant.                                                                                                                     |
| L11  | Regression (neighbouring features still work)                           | PASS           | Runs 49886097783 and 49886097807 passed for every workspace before the merge of `main`; the four changed workspaces were run again after it.                                                                                 |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | `security:check`: npm audit 0 at every severity and actions pinned. GitHub shows 0 open Dependabot, secret-scanning and code-scanning alerts. Skipped in the lab: gitleaks (old version there), OSV-Scanner; both run in CI. |
| L13  | Performance and accessibility                                           | PASS           | Full GitHub check 837 s to 299 s, lint with no cache 201 s to 52 s (medians, `PERFORMANCE-LAB-REPORT.md`). Local frontend test memory rose from 3.8 GB to 15.5 GB.                                                           |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No user-facing text changed.                                                                                                                                                                                                 |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | ADR-306, its index row, `docs/changes/2026-12-16-faster-checks-oxlint-and-ci-jobs.md` and the report status were written; the CI and build docs came with the branch.                                                        |

## Findings

- Files with non-English names, and some renamed files, could skip the local gates on `main`. Fixed by `ea98a88bb`.
- A shallow checkout broke the advisory tooling tests on GitHub; `21df36624` gave them their full history back.
- One live-service test failed once in the lab under heavy load. The cause is not proven; it passed in every GitHub run.

## Open gaps

- L04, L05, L08: the live site is checked after the deployment.
- The file-name weakness remains in `tools/deps/no-downgrade.mjs`, `tools/security/audit-fix.mjs` and
  `scripts/hooks/restore-stash.sh`.
