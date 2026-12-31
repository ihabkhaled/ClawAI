# QA evidence - effort-reaches-model

Batch: effort-reaches-model
Date: 2026-12-30
Commits: the commit that adds this record
Verdict: PARTIAL

Run on Windows in a copy of the tree. No claw-ai.co request and no paid call.

| Lane | What                                                                    | Status  | Evidence or reason                                                                                                                                                                                     |
| ---- | ----------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS    | Vitest: chat effort and related files, connector 1105, frontend 19724 passed with 7 failures (media files left out of the copy, 2 load timeouts that pass alone), coding agent unit suite (see README) |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS    | tsc clean in chat, connector, frontend and the coding agent; lint on changed files; no build                                                                                                           |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN | needs a deployed build; paid calls are not allowed here                                                                                                                                                |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN | needs a running build with the switch on                                                                                                                                                               |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN | no e2e spec covers the picker                                                                                                                                                                          |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN | no permission or plan gate changed; the switch is admin-only settings; a FREE user can pick a level and pays from the same quota, not walked live                                                      |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN | needs the running UI                                                                                                                                                                                   |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN | needs a running build                                                                                                                                                                                  |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS    | nothing sent until a pick; six levels on every composer and in the agent; a missing level steps down and the answer says so                                                                            |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS    | dark by default; a higher level costs more tokens; Gemini hidden thinking and Grok over-hold are stated in the setting text; Grok reasoning counted from this release, past use not re-billed          |
| L11  | Regression (neighbouring features still work)                           | PASS    | see L01; a request without a pick is unchanged, proved by a chokepoint-to-provider-body test                                                                                                           |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_RUN | header and query are checked against fixed lists (unit tested), the new GET is behind the same auth guard; npm run security:check was not run on the copy                                              |
| L13  | Performance and accessibility                                           | NOT_RUN | one capability lookup per call with a picked level; not measured                                                                                                                                       |
| L14  | i18n (13 locales, RTL)                                                  | PASS    | new keys in all 13 web locales and the agent bundles; guard tests pass; not reviewed by native speakers                                                                                                |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN | docs updated; knowledge:build and GitHub gates run when the patch is applied and pushed                                                                                                                |

## Findings

A test drives a level through ChatExecutionManager to the provider body. The model value table is from public
documentation and unproved.

## Open gaps

L03, L04, L08: on production after the deploy with the switch on, within the owner's cap, never Claude. L05, L07, L13:
not planned.
