# QA evidence - deploy-second-runner

Batch: deploy-second-runner
Date: 2026-12-24
Commits: this commit
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                      |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | node --test on deploy-workflow, release-workflow, gate-registry, affected-ci and ci-parity: 83 of 83; the three reviewer checks failed before the fix (25 of 28)        |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | actionlint 1.7.7 exit 0 on deploy-production, deploy-attempt and release; prettier clean. No TypeScript changed; the tooling lint runs in the commit hooks              |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | The real SSH step was run against a fake ssh: never connected = 6 calls and unreachable=true; dropped after connecting or a failed deploy = 1 call and no second runner |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen changed                                                                                                                                                       |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | GitHub alone can run the two workflow levels; the first real release after this commit is the proof and is watched                                                      |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No role or plan is involved                                                                                                                                             |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No screen changed                                                                                                                                                       |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | The handover to a second runner happens only when a GitHub runner cannot reach the server                                                                               |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Release run 51619855896 failed on 6 connection timeouts and a rerun worked; the same case is now retried once by itself, and only when nothing started on the server    |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | No price, limit or public text                                                                                                                                          |
| L11  | Regression (neighbouring features still work)                           | PASS           | The admin deployment page keeps its job prefix; the concurrency group is held once by the caller, so no release cancels or blocks itself (independent review)           |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | Permissions stay contents: read; secrets come only from the production environment; known hosts stay checked; actions stay pinned; no secret is printed                 |
| L13  | Performance and accessibility                                           | PASS           | No added time when the first runner connects; at most one more runner when it does not                                                                                  |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No text shown to a user                                                                                                                                                 |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | New runbook-deploy-ssh-unreachable.md and its row, PRODUCTION_DEPLOYMENT.md; ci-cd-pipeline.md follows in the backup commit; GitHub checks are read by the landing      |

## Findings

- Independent review found two defects, both fixed: a first runner that ended green without any output counted as deployed;
  the runbook told people to rerun the whole release, which skips the deploy and ends green.
- Where today's 57 minutes went: backend images 37.6, frontend 5.9, backup 10.2, rollout 3.4.

## Open gaps

- L05 and L08: the lead watches the first release after this commit. Expected: first runner green, second runner skipped, verdict
  green. Way back: revert this one commit.
