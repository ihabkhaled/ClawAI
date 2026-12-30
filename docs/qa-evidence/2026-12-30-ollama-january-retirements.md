# QA evidence - ollama-january-retirements

Batch: ollama-january-retirements
Date: 2026-12-30
Commits: the commit that adds this record
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                            |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | vitest (no-SWC config, Windows): chat 756 files 15890 passed 12 skipped; routing 193 files 6801 passed; connector 87 files 1101 passed; node --test vendor-shutdowns 5 passed |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | TS7 --noEmit clean for chat, routing and connector; oxlint type-aware on changed files, no error; build not run                                                               |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no stack was called; not deployed                                                                                                                                             |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | not deployed                                                                                                                                                                  |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no e2e spec was run                                                                                                                                                           |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN        | no real accounts walked; no plan list names these models and every successor keeps the STANDARD class                                                                         |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no web screen changed                                                                                                                                                         |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | not walked on a deployed build                                                                                                                                                |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | specs: date gate, request and thread redirect; three migrations on a throwaway Postgres with made-up rows, each run twice                                                     |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | successor prices read on ollama.com/pricing 2026-12-30 and matching the production cost rows; Kimi picks cost more per token                                                  |
| L11  | Regression (neighbouring features still work)                           | PASS           | full chat, routing and connector suites above                                                                                                                                 |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | security:check 7 PASS 0 FAIL; the redirect rewrites only known model fields before the same guards and validation, so a successor passes the same plan and price checks       |
| L13  | Performance and accessibility                                           | NOT_RUN        | the interceptor walks the body to a fixed depth; no load measurement                                                                                                          |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no web string added; the coding agent string is in the separate patch with 12 locales                                                                                         |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | docs, ADR-338 and runbook written; knowledge:build and the GitHub checks happen at landing                                                                                    |

## Findings

- The provider publishes `retirement_on` for five models, not three; its lifecycle page lists none.
- `gemini-2.5-flash` in the helper-role seed is rerouted since 2026-12-01; found by widening the shutdown test, waived until 2027-03-01.

## Open gaps

- L03 to L06, L08: the lead runs the live checks after deploy, before 2027-01-07.
- L13: no load measurement.
- L15: the lead runs `npm run knowledge:build` and reads the GitHub checks.

## Review fixes before the first deploy

- The Highlight and Live policy migration renamed by model name alone, so DeepSeek's own `deepseek-v4-pro` and
  `deepseek-v4-flash` entries would have been renamed too. It now renames only hosted Ollama entries. Proof: the
  migration run twice on a throwaway postgres 16 with made-up rows; the Ollama entry moved once (one new version),
  the DeepSeek entries and a DeepSeek-only policy were unchanged.
- The redirect also covers `requestedProvider/requestedModel` and `targetProvider/targetModel`, leaves a tool
  result (`structured`) as sent, and never turns two Compare lanes into one model. Proof: the chat-service
  retirement specs, 19 passed.
