# QA evidence - agent-run-effort-and-sources

Batch: agent-run-effort-and-sources
Date: 2026-12-30
Commits: the commit that adds this record
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                           |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | chat-service managers and services: 2,513 passed, 1 skipped, 0 failed; connector utilities 389 passed                                                        |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | typecheck of chat and connector services clean; oxlint: no new warning; development images of both built and healthy                                         |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | signed-in agent starts through the public API of a local stack, real models: the user row stores `"effortProfile": "LOW"`, the answer row stores `citations` |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | PASS           | real VS Code 1.151.1, signed in: "Sources (10)" under an answer citing `[1][2][3]`; screenshot read                                                          |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | `live-session`, scenario `rich-answers`, in the coding-agent repo: 9 of 9 checks                                                                             |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN        | only an administrator was used; no permission or plan rule changed                                                                                           |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no web layout changed                                                                                                                                        |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | picked a level, asked a web question, opened the list of sources                                                                                             |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | the level changes the answer cost: Low 490, High 1,442 output tokens; without web results no list is stored                                                  |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | no price or charge rule changed; a higher level now really costs the user more, as the picker says                                                           |
| L11  | Regression (neighbouring features still work)                           | PASS           | the suites in L01; two test doubles got the title and snippet the type requires                                                                              |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | sources come from the server evidence, not from the client; `security:check` 6 PASS, 1 FAIL: OSV on `js-yaml` 4.3.2, fixed on main by aad9228089             |
| L13  | Performance and accessibility                                           | NOT_RUN        | one more read of a row by id per start; not measured                                                                                                         |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user-facing text                                                                                                                                          |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | docs and indexes updated; not pushed, so no GitHub check exists                                                                                              |

## Findings

- Fixed: every agent run lost the picked effort and the app language (`markPublished` replaced the stored metadata).
  Same question, `openai/gpt-oss-20b`: Low 560 and High 606 output tokens before; 490 and 1,442 after.
- Fixed: an agent answer cited `[3][4][7]` and its source list was not stored, so no client could show it.
- Found, separate patch `GEMINI-EFFORT`: no Gemini model had a level, because its keys start with `models/`.
- Live preview against the same call without it: Gemini 3.5 Flash Lite 3,213 in and 30 out both ways, Grok 4.20
  non-reasoning 3,233 and 30 both ways (one of three calls without it counted 3,175 in).
- With `chat.richAnswersChartsEnabled` on, a real answer drew a bar chart with the four given values.

## Open gaps

- L06: a paid and a Free user, by whoever runs the plan matrix next.
- L13: not planned; one indexed read.
- L15: the committer reads the GitHub checks after the push.
- OpenAI, Anthropic and DeepSeek were not called: the local OpenAI connection points at a test stub, and Claude is off
  limits for paid tests.
