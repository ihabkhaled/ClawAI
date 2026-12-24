# QA evidence - automatic-pr-quality

Batch: automatic-pr-quality
Date: 2026-12-24
Commits: See commits touching this record.
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                        |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | node --test ran 48 checks across version-impact, no-downgrade, docs-checks, workspace-versions and ai-native-workflow with zero failures. |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_APPLICABLE | Changes are confined to Git and CI tooling. No application workspace, API or interface changed.                                           |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | Changes are confined to Git and CI tooling. No application workspace, API or interface changed.                                           |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | Changes are confined to Git and CI tooling. No application workspace, API or interface changed.                                           |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | node tools/knowledge/docs-impact.mjs --range replayed 87372308, a92cdba5 and 2df12478. All three passed.                                  |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | Changes are confined to Git and CI tooling. No application workspace, API or interface changed.                                           |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | Changes are confined to Git and CI tooling. No application workspace, API or interface changed.                                           |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | node tools/deps/no-downgrade.mjs --base=origin/pr-418^ --head=origin/pr-418 --lockfile rejected both stale xmldom entries.                |
| L09  | Product verification (it does what the owner asked, edge cases decided) | NOT_RUN        | GitHub Actions run on the proposed revision pending.                                                                                      |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | Changes are confined to Git and CI tooling. No application workspace, API or interface changed.                                           |
| L11  | Regression (neighbouring features still work)                           | PASS           | npm ci --ignore-scripts --no-audit --no-fund --dry-run on a78a908a reproduced ERESOLVE for typescript-eslint.                             |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_RUN        | npm run security:check reported two passes and five skips pending hosted scanners.                                                        |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | Changes are confined to Git and CI tooling. No application workspace, API or interface changed.                                           |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | Changes are confined to Git and CI tooling. No application workspace, API or interface changed.                                           |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | Read jobs 158672929115, 158672930154 and 157526815916. Updated rule 63 with automatic pin declarations.                                   |

## Findings

Version-only commits lacked documentation metadata. Keep invalid explicit trailers, mixed changes and incompatible dependencies red.

## Open gaps

L09 and L12 require the branch CI run and repository alert access before merge. The maintainer reviews both.

## CI and bot feedback

The first revision passed the pre-push suite with 1799 tests passing and 3 skipped,
including the secret scan and action pin checks. The clean audit needed the runner's
npm proxy in its isolated home. The next revision passed 43 targeted workflow,
aggregation and feedback tests and actionlint 1.7.12. The reporter used a fake API
for duplicate, stale and success transitions. A live workflow_run comment requires
the workflow on the default branch. Lab runs are drafts and do not deploy.
