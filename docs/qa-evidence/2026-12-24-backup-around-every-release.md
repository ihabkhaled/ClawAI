# QA evidence - backup-around-every-release

Batch: backup-around-every-release
Date: 2026-12-24
Commits: this commit
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                      |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | node --test on deploy-prod, deploy-prod-rollback-rehearsal, deploy-workflow and backup-scripts: 156 pass, 0 fail, 3 skipped (the shell rehearsals, run under L05)                                                       |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | bash -n on the three shell files; prettier clean; shellcheck reports the same findings before and after, so it adds no new one. No TypeScript changed; no ESLint config covers tools/ from the root                     |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | A deploy script, no HTTP route changed; the script itself is run under L05                                                                                                                                              |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen changed                                                                                                                                                                                                       |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | Linux container without network: deploy-prod-e2e.sh 369 passed, 0 failed; rollback rehearsal with its fake daemon 62 passed, 0 failed. Two real claw-backup.sh runs with real flock: the second waited, both ended good |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No role or plan is involved                                                                                                                                                                                             |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No screen changed                                                                                                                                                                                                       |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Only a real release can show the two backups; the check is under Open gaps                                                                                                                                              |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | REQ-OPS-002: before and after every release, with or without a migration, also one that rebuilds nothing; deploying the live commit again takes no backup; failure and override cases are in the rehearsal              |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | The runbook, ADR-304 and PRODUCTION_DEPLOYMENT were read against the script. No price or public text. More backup storage is used; the owner is told outside the repository                                             |
| L11  | Regression (neighbouring features still work)                           | PASS           | The second-runner workflow tests pass; a second runner starts only if the first never connected, so nothing of the first runs on the server; nightly lock behaviour unchanged                                           |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | npm run security:check: 7 PASS, 0 FAIL, 0 SKIPPED. The command the deployer runs through sudo keeps the same form; no new input, secret or permission                                                                   |
| L13  | Performance and accessibility                                           | PASS           | Measured from release logs: one run takes about 10 minutes, so a release is about 10 minutes longer (about 20 when nothing is rebuilt), inside the job limit                                                            |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No text shown to a user                                                                                                                                                                                                 |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Docs updated (runbook, ADR-304, PRODUCTION_DEPLOYMENT, ci-cd-pipeline, requirements register); GitHub checks can only be read after the push                                                                            |

## Findings

- A release that rebuilt no service took no backup at all: fixed, test first.
- A failed second backup was one line in a green log: now also a warning on the run.
- A stopped database container now aborts every release, urgent fixes too. The override works only on the server, by hand; the
  runbook gives the command.
- The release is checked out before the first backup, so an aborted release leaves the new files on disk (as a failed build does).

## Open gaps

- L08 and L15, owner of the gap: the lead. The release that carries this change is still run by the previous deployer, so
  judge the change on the NEXT release. Its deploy log must show, in order: "Backing up before the release (release vX)",
  "Pre-release backup of vX done.", then "Deploying services..." (or the nginx reload), "Deployment successful.",
  "Backing up the new release", "Post-release backup done.", and no "No release backup" warning. On the server,
  /var/lib/claw-backup/status.json shows lastRunOk true for the post-release run.
- Not run: a real backup, restore or deployment; the rollback rehearsal against a real Docker daemon; what sudo does with the
  kill signal when a job is cancelled during a backup.
