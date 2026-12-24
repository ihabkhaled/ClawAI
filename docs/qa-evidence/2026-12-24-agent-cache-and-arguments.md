# QA evidence - agent-cache-and-arguments

Batch: agent-cache-and-arguments
Date: 2026-12-24
Commits: this commit
Verdict: PARTIAL

A coding-agent step paid full price for its whole history, because all system parts were joined into one text that changed on every step.
Each part is now its own block, so the next step can read the earlier ones from the cache.
Tool arguments sent as text or beside an empty object no longer become an empty call.
The code, tests and docs were written by the ClawAI coding agent (Claude Sonnet 5.5) and reviewed by the lead.

| Lane | What                                                                    | Status  | Evidence or reason                                                                                                                                                                              |
| ---- | ----------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS    | chat-service managers and utilities of chat-messages: 272 files, 4,759 passed; new specs for the block order, the marks, caching off, two consecutive steps, and seven shapes of tool arguments |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS    | tsc clean on chat-service; changed files lint with zero warnings; build runs in the Linux commit hook                                                                                           |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS    | Before the fix on production: each coding-agent step read about 6,000 tokens from cache and wrote about 30,000; three tool calls in one run arrived empty after 6,000 to 12,000 output tokens   |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN | No screen changed                                                                                                                                                                               |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN | The live measurement of cache reads follows the deployment                                                                                                                                      |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS    | No route, guard or permission changed                                                                                                                                                           |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN | No layout changed                                                                                                                                                                               |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN | A long coding run on the live site after the deployment                                                                                                                                         |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS    | Broken or non-object arguments ask the model again instead of running an empty call; an operation without arguments still gets an empty object                                                  |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS    | Reads cost a tenth or less of input and writes were already billed; at most three of the four allowed marks are used; the saving is claimed only as unmeasured                                  |
| L11  | Regression (neighbouring features still work)                           | PASS    | With caching off the request body is byte-identical (tested); one system part gives the same single marked block                                                                                |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS    | Caches stay per organisation and need an identical prefix; tool arguments are still validated by the existing schema after parsing                                                              |
| L13  | Performance and accessibility                                           | PASS    | No new call or query                                                                                                                                                                            |
| L14  | i18n (13 locales, RTL)                                                  | PASS    | No user-facing text: 0 locale files changed in the diff                                                                                                                                         |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS    | ADR-153 amendment, chat service guide, chat-service notes, rule 29 (always reply in English). GitHub checks are read by the landing script                                                      |

## Open gaps

- L04, L05, L07, L08 (NOT_RUN): L05 and L08 are walked on the live site after the deployment.
