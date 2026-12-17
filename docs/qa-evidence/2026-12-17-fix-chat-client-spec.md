# QA evidence - fix-chat-client-spec

Batch: fix-chat-client-spec
Date: 2026-12-17
Commits: the single commit of slice/fix-ci-flakes
Verdict: DONE

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                       |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `deep-research.client.spec.ts`: 11 passed with `GITHUB_API_URL` set and 11 without. Before the fix it fails with it set, with the error GitHub showed. Whole chat suite with it set: 532 files, 7,586 passed, 9 skipped. |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | Lint, format and typecheck run in the commit and push hooks in Linux. No product source changed, so no build.                                                                                                            |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | Test and docs only: no route changed.                                                                                                                                                                                    |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | Test and docs only: no screen changed.                                                                                                                                                                                   |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_APPLICABLE | Test and docs only: no flow changed.                                                                                                                                                                                     |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No permission or plan check changed.                                                                                                                                                                                     |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No screen changed.                                                                                                                                                                                                       |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_APPLICABLE | Nothing a user can see changed.                                                                                                                                                                                          |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | The owner asked for green commits: the one failing GitHub job is fixed at its cause.                                                                                                                                     |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | No money, limit or copy.                                                                                                                                                                                                 |
| L11  | Regression (neighbouring features still work)                           | PASS           | The whole chat suite passes in the same environment GitHub uses.                                                                                                                                                         |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | The outbound host guard is unchanged. The spec now declares its host as a deployment does, so the guard is active during the test instead of standing down.                                                              |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | No runtime code changed.                                                                                                                                                                                                 |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No user-facing text.                                                                                                                                                                                                     |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | `apps/claw-chat-service/CLAUDE.md` says how a spec declares a local server. GitHub checks are read after the push.                                                                                                       |

## Findings

- CI run 50071758227 (chat): 11 tests refused their own server on 127.0.0.1, because GitHub sets `GITHUB_API_URL` and that switches the host guard on.

## Open gaps

- None.
