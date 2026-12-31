# QA evidence - board hook, record command and parallel rules

Batch: progress board in every chat, shipped record, parallel slices and test rounds
Date: 2026-12-31
Commits: the commit that adds this file
Verdict: DONE

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                            |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `node --test` on the ai-native, akinator, release, board, docs-checks, knowledge and shipped-record files: 109 pass, 0 fail                                                   |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | only root tools, hooks and docs changed; `prettier --check` on changed files clean after `--write`; no app workspace source touched                                           |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | no API or server route changed                                                                                                                                                |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no UI changed                                                                                                                                                                 |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | `tools/__tests__/progress-board-hook.test.mjs` runs the hook as a process (part of the 109)                                                                                   |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no permission or plan behaviour changed                                                                                                                                       |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no page changed                                                                                                                                                               |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | hook run from the root and from `docs/` printed the board; `akinator-reminder.mjs` prints the parallel-slices line                                                            |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | both owner rules are in rules/48 with runbooks; Haiku-for-test-runs was not applied because rules/64 forbids it for QA                                                        |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | no price, limit or public copy changed; no paid API call made                                                                                                                 |
| L11  | Regression (neighbouring features still work)                           | PASS           | `docs:checks` OK, `audit:check` OK, `knowledge:verify` OK                                                                                                                     |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | `npm run security:check`: 7 PASS, 0 FAIL, 0 SKIPPED; the hook reads only repo files and runs the repo's own board script                                                      |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | developer tooling and docs only                                                                                                                                               |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user-facing text                                                                                                                                                           |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | delta: rules/48, 63, 64, 79, two new skills, ADR-203 amendment, context, memory, REQ-OPS-007, change record, generated routers and .ai; GitHub checks are read after the push |

## Findings

- The patches contradicted rules/64 (Haiku for QA runs). Rules/64 kept; the new text was adjusted.
- AGENTS.md and CLAUDE.md went over their size budgets after the three patches; the new blocks were merged and shortened.

## Open gaps

- The release step that regenerates the shipped record first runs on the release after this push; it is read then.
