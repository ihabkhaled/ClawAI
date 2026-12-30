# QA evidence - developer-disk-cleanup

Batch: developer-disk-cleanup
Date: 2026-12-30
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                  |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `node --test` on `disk-cleanup` and `container-reap` test files: pass 9, fail 0                                                                                     |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `oxlint -c oxlint.config.mts` on both new .mjs files exit 0; prettier applied; PowerShell parser on docker-compact.ps1: 0 errors; no workspace source               |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | developer-machine tooling, no API                                                                                                                                   |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no user interface in this change: a Node script and a PowerShell script                                                                                             |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_APPLICABLE | no user flow                                                                                                                                                        |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no roles or plans involved                                                                                                                                          |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no user interface in this change: a Node script and a PowerShell script                                                                                             |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | the owner has not run disk:clean or the compaction script yet                                                                                                       |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | `node tools/dev/disk-cleanup.mjs` (report mode) printed free space, the four groups and the Docker tables; D: went from 188.1 to 212.2 GB free in the same session  |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no money, limits or public claims                                                                                                                                   |
| L11  | Regression (neighbouring features still work)                           | PASS           | the change adds files and two npm scripts; `docker ps` after the manual cleanup showed claw containers still up                                                     |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | test "a junction is never followed" and "removing dependencies leaves a linked folder alone"; no secrets read; external commands run without a shell (execFileSync) |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | not a product path; one directory walk on demand                                                                                                                    |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user-facing strings                                                                                                                                              |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | rule 81, skill, indexes, change record and memory are in the patch; GitHub checks are read by the agent that lands it                                               |

## Findings

`docker-compact.ps1` would have stopped with Docker down: in Windows PowerShell a redirected `docker info` error ends
the script under `Stop`, and a failed compaction left the disk attached. Both fixed; still never run.

Running `git status` inside a copy rewrites `.git/index` and made it look recently used; the idle check ignores `.git`.

## Open gaps

- L08: the owner, when no agent is working (compaction).
- L15: the landing agent, with the push.
- `docker-compact.ps1` has only been parsed, never run.
