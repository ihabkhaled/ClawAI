# QA evidence - a doc path is matched case-exactly, as Linux CI sees it

Batch: worktree closure review (the `fix/ci-red-after-gates-overhaul` worktree's one genuine finding)
Date: 2026-12-13
Commits: see the commit that carries this record
Verdict: DONE

Scope: `docs:refs` resolved a repo path with `existsSync`, which answers yes for the wrong case on Windows and macOS. A doc naming `tools/Affected/index.mjs` therefore passed the hooks on the owner's Windows machine and failed on Linux CI, which is how an earlier CI-red incident happened. `repoRefExists` now walks each path segment and demands the exact spelling, with the directory listings cached so the check stays cheap over every doc link. Rule 63 states the behaviour.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                         |
| ---- | ----------------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `node --test tools/__tests__/docs-checks.test.mjs`: 14 pass, 0 fail, including the new wrong-case case                     |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | the tools are plain ESM with no build; the commit hook linted the changed files with no warnings                           |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | a repository check script, not a service route                                                                             |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no UI: the change is in a repository check script run by the hooks and CI                                                  |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | the new case is a committed test and was run; `knowledge:verify` ran in the commit hook over the real docs with no new hit |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no runtime code                                                                                                            |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no UI: nothing is rendered, so there is no width, orientation or direction to test                                         |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | the test drives the exact case the owner hit: a path that opens on Windows and is a typo on Linux                          |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | the shorthand forms stay accepted (`rules/60`, a name without `.md`), proven by the pre-existing cases still passing       |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | a documentation check; no money, limit or claim                                                                            |
| L11  | Regression (neighbouring features still work)                           | PASS           | all 14 tests in the file pass, so links, husky skips, count fragments, trailers and wiki mirrors are unaffected            |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_APPLICABLE | reads directory names of the repository only                                                                               |
| L13  | Performance and accessibility                                           | PASS           | directory listings are cached per directory, so the whole-repo run stayed at about 3 s for the file                        |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user-facing text                                                                                                        |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | rule 63 now states that paths match case-exactly, next to the existing `docs:refs` row                                     |

## Findings

- Linux CI is unaffected: its `existsSync` was already case-sensitive. The value is that a Windows or macOS machine now fails at the hook instead of on CI.

## Open gaps

- Only the two path forms `repoRefExists` resolves are case-checked. A markdown link is resolved by the same function, so it is covered; a path inside a fenced example block is still skipped on purpose.
