# QA evidence - pr-squash-message-docs-line

Batch: pr-squash-message-docs-line
Date: 2026-12-25
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                                 |
| ---- | ----------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `node --test` on commit-quality, docs-checks, version-impact, gate-registry, ci-job-boundaries: 41 pass, 1 fail, the failure being the CLAUDE.md size check caused by an uncommitted edit that is not part of this batch. The new cases failed first (no `squashProblems` export). |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | prettier and oxlint on the changed files: clean. No workspace source, so no typecheck or build applies.                                                                                                                                                                            |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | no service or route changes                                                                                                                                                                                                                                                        |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no screen changes                                                                                                                                                                                                                                                                  |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | the workflow step runs only on a pull request; it is seen on the first one opened after this lands                                                                                                                                                                                 |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no product role or plan is involved                                                                                                                                                                                                                                                |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no screen changes                                                                                                                                                                                                                                                                  |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | the checker run by hand on the files of the upgrade commit 45cad1866c: without the line it exits 1, with `Docs: updated ...` it exits 0                                                                                                                                            |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | a pull request now fails on a missing line; a push to main still only warns (owner rule unchanged, existing test kept green)                                                                                                                                                       |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no money, limit or public claim                                                                                                                                                                                                                                                    |
| L11  | Regression (neighbouring features still work)                           | PASS           | the existing commit-quality, docs and version-impact cases pass (see L01); `versionDeclaration` keeps its old default base                                                                                                                                                         |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | title and body are untrusted: read with `gh api` into a file, never put into the script or an `env` expression; job permission is read only (`contents`, `pull-requests`), no `pull_request_target`                                                                                |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | one API read in a CI job                                                                                                                                                                                                                                                           |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user text                                                                                                                                                                                                                                                                       |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | rules/63, ci-cd-pipeline.md and the pull request template updated; GitHub checks are read by whoever lands it                                                                                                                                                                      |

## Findings

A squash merge commits the title and body; the branch commits' own lines do not reach main.

## Open gaps

- L05, L15: the lead, on the first pull request and the landing run.
