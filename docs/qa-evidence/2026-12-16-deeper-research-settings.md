# QA evidence - deeper-research-settings

Batch: deeper-research-settings
Date: 2026-12-16
Commits: to be filled by the lead
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                            | Status         | Evidence or reason                                                                                                                                                                                                                                         |
| ---- | --------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)             | PASS           | Linux container node:24-bookworm: research-service `npx vitest run` 204 files, 2904 tests passed; chat-service targeted (tunable-settings, research-request, research-client) 15 files, 190 tests passed.                                                  |
| L02  | Typecheck, lint and build (touched workspaces)                  | PASS           | research-service typecheck clean (run-ts7 --noEmit); eslint on changed files: 0 errors (9 warnings, none new rule classes). Chat typecheck only error is another change's spoken-research-intent spec.                                                     |
| L03  | Manual API test (curl) with the log line proving the branch ran | NOT_RUN        | Needs a local or dev stack with provider keys; script scripts/qa/research-depth-measure.mjs is ready, not run.                                                                                                                                             |
| L04  | Manual browser test (Playwright against the real UI)            | NOT_APPLICABLE | No UI file changed; keys appear on the generic /admin/settings/research page.                                                                                                                                                                              |
| L05  | Automation e2e                                                  | NOT_RUN        | No e2e covers research width; measure script is the live check on dev.                                                                                                                                                                                     |
| L06  | RBAC across roles and plan tiers                                | NOT_APPLICABLE | No route or permission changed; settings routes keep ADMIN_SETTINGS_MANAGE.                                                                                                                                                                                |
| L07  | Device matrix                                                   | NOT_APPLICABLE | No screen changed.                                                                                                                                                                                                                                         |
| L08  | UAT                                                             | NOT_RUN        | Needs live providers; not run (no load on production).                                                                                                                                                                                                     |
| L09  | Product verification                                            | NOT_RUN        | Owner decision Aggressive implemented as settings; live depth numbers not measured.                                                                                                                                                                        |
| L10  | Business verification (money, limits, claims)                   | NOT_RUN        | Paid-call growth up to about 3x approved by the owner; real cost per turn not measured.                                                                                                                                                                    |
| L11  | Regression                                                      | PASS           | Full research-service suite 2904 tests green, including updated cache-key, Google, platforms and governance specs.                                                                                                                                         |
| L12  | Security (authz, secrets, injection)                            | PASS           | SSRF, robots and scan paths untouched; provider text used only when domain policy and robots outcome allow; SerpAPI extras schema-validated and length-bounded; unit specs for thin and short content still fetching. npm run security:check not run here. |
| L13  | Performance and accessibility                                   | NOT_RUN        | Run deadline kept <= 53500 ms (pinned by the time-budget spec); live timing not measured.                                                                                                                                                                  |
| L14  | i18n                                                            | NOT_APPLICABLE | No user-facing text added.                                                                                                                                                                                                                                 |
| L15  | Docs, knowledge delta and GitHub gates read                     | NOT_RUN        | Docs written (CLAUDE.md, service guide, change note); tunables baselines updated; hooks and GitHub not read yet.                                                                                                                                           |

## Findings

Eight items built as registry settings (39 research keys, 2 chat keys). Not done: chat RESEARCH_DEFAULT_SEARCH_DEPTH conversion, SerpAPI related questions as follow-up queries.

## Open gaps

L03, L05, L08, L09, L10, L13: live proof on a local or dev stack with the measure script, by the lead. L15: after push.
