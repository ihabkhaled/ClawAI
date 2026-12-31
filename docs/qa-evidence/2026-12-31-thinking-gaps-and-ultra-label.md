# QA evidence - thinking-gaps-and-ultra-label

Batch: thinking-gaps-and-ultra-label
Date: 2026-12-31
Commits: (fill in after committing)
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                              |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | full chat-service suite 16,308 passed, 16 skipped; shared-utilities token-usage and gemini-thinking 131; frontend effort, composer and setting texts 4,689. With the old rule put back, 4 of the new tests fail |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_RUN        | tsc passed in chat-service and frontend, oxlint has no error on the changed files, shared-utilities was built; the chat-service and frontend builds were not run                                                |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no running stack in the worktree and no paid AI call allowed                                                                                                                                                    |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | no running stack; one label changed                                                                                                                                                                             |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no running stack                                                                                                                                                                                                |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN        | no access rule changed                                                                                                                                                                                          |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | the new label is shorter than the old one in most languages; not looked at in a browser                                                                                                                         |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs the running app                                                                                                                                                                                           |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | level names match the owner's list; Perplexity deep research settled once, buffered and streamed with repeated usage frames, in hidden-thinking.chokepoint.spec.ts                                              |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | nothing is added when reasoning is inside completion (OpenAI, DeepSeek, OpenRouter, Anthropic, Ollama, Grok, Gemini rows), and an unproven gap stays unbilled                                                   |
| L11  | Regression (neighbouring features still work)                           | PASS           | the full chat-service suite above                                                                                                                                                                               |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | npm run security:check: 7 PASS, 0 FAIL, 0 SKIPPED; settlement still never passes the hold                                                                                                                       |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | arithmetic on a reply already in memory                                                                                                                                                                         |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | label and setting text changed in 13 locales, guard tests pass; not read by native speakers                                                                                                                     |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | docs:checks and tunables:check pass; knowledge:build and the GitHub gates run at landing                                                                                                                        |

## Findings

The test round read the rule as "only Gemini and xAI". Any provider whose gap equals its stated reasoning was already
billed. Two real leaks were found and closed: Gemini relayed raw by another connector, and Perplexity deep research.

## Open gaps

L02 (builds), L03 to L08 and L15: whoever lands the patch. The Perplexity and relayed Gemini shapes come from published
documentation and an earlier Gemini measurement, not from a live reply of those connectors.
