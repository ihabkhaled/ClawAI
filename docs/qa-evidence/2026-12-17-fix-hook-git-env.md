# QA evidence - fix-hook-git-env

Batch: fix-hook-git-env
Date: 2026-12-17
Commits: the squash commit of slice/fix-hook-git-env
Verdict: DONE

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                   |
| ---- | ----------------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `node --test` on the seven changed test files: 108 tests, 107 passed; the one failure (a file name with a quote character, impossible on Windows) was on `main` before this change, is fixed here, and `changed-paths.test.mjs` passes on its own after it.          |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | The commit hook ran in Linux, where it lints every staged file with zero warnings allowed and checks formatting; this commit exists only because it passed (the type-aware lint binary is blocked on this Windows machine). No typecheck or build for tooling files. |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | No route or service changed.                                                                                                                                                                                                                                         |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen changed.                                                                                                                                                                                                                                                   |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_APPLICABLE | Git hook tooling: no user flow for an e2e spec.                                                                                                                                                                                                                      |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No role, permission or plan check changed.                                                                                                                                                                                                                           |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No screen or style changed.                                                                                                                                                                                                                                          |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | The incident replayed: six repository-creating test files run with `GIT_DIR` set to a decoy repository; its config and every ref were identical afterwards ("decoy repository untouched").                                                                           |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Both layers hold alone: the pre-push runner drops the variables, and a guard test fails for any tooling test that creates a repository without the isolation import.                                                                                                 |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | No money, limit or copy.                                                                                                                                                                                                                                             |
| L11  | Regression (neighbouring features still work)                           | PASS           | Slice, landing, CI-parity, no-downgrade, tunables and autofix tests pass with the shared import; `tools/slice/lib/test-repo.mjs` keeps its behaviour through the same helper.                                                                                        |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | No secret, network call or new dependency; `tools/gates/secret-scan.mjs` runs on the commit. The variables are only removed from the runner's own process.                                                                                                           |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | Seven property deletions at start; no screen.                                                                                                                                                                                                                        |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No user-facing text.                                                                                                                                                                                                                                                 |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | rules/23 item 9 and its Enforcement list updated. GitHub checks are read before the merge.                                                                                                                                                                           |

## Findings

- 2026-12-17: a push from a slice worktree ran the tooling tests with the hook's `GIT_DIR`. They made the shared config bare,
  wrote a test identity and committed fixtures to the slice branch. Repaired by hand the same night; nothing was lost and GitHub
  was never touched.
- The first push from Windows failed on eight other tooling tests that pass in Linux: fixtures read with CRLF line endings, a broken
  `jq` shim found first on PATH (the Windows `jq` also writes CRLF, so the four release-gate tests are skipped on Windows, as they
  already were without `jq`, and run on GitHub), and a backup test that met its two-minute limit on a busy machine. Each cause is fixed; no check
  was removed or loosened in Linux.
- `gitPaths reads names untouched` could never pass on Windows, which blocked tooling pushes from a Windows machine.

## Open gaps

None.
