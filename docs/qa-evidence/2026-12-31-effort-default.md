# QA evidence - effort-default

Batch: effort-default
Date: 2026-12-31
Commits: (fill in after committing)
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                            |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | written first and seen failing (9 chat, 8 connector); then chat-service 16,288 passed (16 skipped), connector-service 1,117, frontend registry-setting and effort tests 2,241 |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_RUN        | tsc --noEmit passed in chat, connector and frontend, and oxlint passed on the changed files; no build was run                                                                 |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no running stack in the worktree, and paid AI calls were not allowed                                                                                                          |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | no screen changed except two admin setting texts; no running stack                                                                                                            |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no running stack                                                                                                                                                              |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN        | no access rule changed; not walked with real accounts                                                                                                                         |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no layout changed                                                                                                                                                             |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs the running app and one answer per provider                                                                                                                             |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | chat-execution-turn-effort.spec.ts asserts the request body: streamed and buffered, judge, helpers, no levels, off switch, choice off, refused level, Ollama                  |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | levels checked against the vendor pages on 2026-12-31, so the default never raises thinking on a model that is off by default; both setting texts say what the code does      |
| L11  | Regression (neighbouring features still work)                           | PASS           | the full chat-service and connector-service suites above                                                                                                                      |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | npm run security:check: 7 PASS, 0 FAIL, 0 SKIPPED. No new input: a client header can only pick a listed level, and the OpenRouter field is schema-checked                     |
| L13  | Performance and accessibility                                           | NOT_RUN        | one catalog read per model call, cached for a minute (10 s after a failure, at most 2.5 s wait); not measured                                                                 |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | one new and one changed setting text in 13 locales, registry-setting guard test; not read by native speakers                                                                  |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | docs are in the same patch; knowledge:build and the GitHub gates run at landing                                                                                               |

## Findings

- Sending `low` as the default would have made GPT-5.1, 5.2, 5.4 and Gemini 2.5 Flash-Lite think more, because their
  own default is off. Their lists now hold `none` or `minimal`.
- A refused level was only retried inside a request; background work would have failed. Fixed.

## Follow-up fixes (same day)

- Fixed, red first then green: a pick under the model's lowest level sent nothing; Gemini native bodies carried no
  level; the office edit plan and platform summary used the pick; `internal/generate` sent no level; some refusal shapes
  were not retried; the retry dropped the field at once. Targeted specs with fake providers only: 3,256 passed, and the
  file-turn case-table specs could not run in the copy (their `tools/file-cases` data was not there).
- Still open: Anthropic outside the native Messages transport; Highlight caller-settled picks; Gemini 2.5 budgets and the
  refusal shapes are not confirmed against a live provider.

## Open gaps

L02 (build), L03, L04, L05, L06, L08, L13, L15: whoever lands the patch. The migration ran on a throwaway Postgres 16 with
made-up rows (only the intended rows changed), not on a copy of a real catalog.
