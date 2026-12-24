# QA evidence - resilient-answers

Batch: resilient-answers
Date: 2026-12-24
Commits: this commit
Verdict: PARTIAL

Three things that made chat fail: a restart lost the answers being written, web search stopped when Ollama Cloud refused,
and most AUTO turns tried a retired Claude model first after a failure.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                            |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Linux copy of main plus this change: chat 14,299 passed and 9 skipped in 650 files; routing 6,617 in 178 files; shared-rabbitmq 37; plugin oauth 158; model picker 19; release script 84, 0 failed            |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc clean and type-aware oxlint 0 warnings, 0 errors in chat, routing and plugin; shared packages built                                                                                                       |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | Runs on the live site after the deployment: the Gemini row is added to the planner list and forced once                                                                                                       |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | Runs with L03; the only screen change is that the planner's model picker also offers Gemini                                                                                                                   |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | The restart was run against a real RabbitMQ container (swallowed error loses the message, handing back delivers it once). A whole chat-service restart with real databases was not run                        |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | No route changed. The planner has no user, so it answers the same for every plan; plan gating of `claude-sonnet-4-6` covered by routing.plan-gate.spec.ts                                                     |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No layout changed                                                                                                                                                                                             |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | Walked in specs: a turn that ends within 10 s answers; a cut text turn is answered by the other replica; a cut picture gets one notice; all Ollama models refusing still gives a web search                   |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Owner, 2026-12-24: remove only the retired model (OpenAI stays), yes to Gemini as last search backup, yes to fixing lost answers                                                                              |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | Search planning on Gemini is paid by the platform and recorded with prompt and answer price. Charges of a restarted turn are claimed once. `claude-sonnet-4-6` has the price and class of the retired model   |
| L11  | Regression (neighbouring features still work)                           | PASS           | Whole chat and routing suites; production data holds no plan, chain or assistant row with the retired name                                                                                                    |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | Two independent reviews. The Gemini key is only a header and never logged; a local-only turn cannot reach it (allow-list of local providers); three CodeQL alerts in tests from another change are fixed here |
| L13  | Performance and accessibility                                           | PASS           | A replica that is writing an answer stops up to 10 s later, an idle one as before. Models that hang are waited for 6 s each before Gemini                                                                     |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No text on a screen changed; the interrupted notice was English before and still is                                                                                                                           |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | ADR-326, ADR-327, chat and routing guides, both service notes, routing engine, billing threat model. GitHub is read after the push                                                                            |

## Findings

- **Review, fixed:** a turn handed back while its media tool was starting would have been answered "I could not generate it".
- **Review, fixed:** the recorded cost left out the prompt; a zero-retention turn that still ended after the hand-back was not purged.

## Known limits

- The first release that carries this still stops the old replicas without the grace time.
- A coding-agent run cut by a restart is delivered again; that path was not proven end to end.
- There is no separate daily cap on the platform's Gemini planning calls; the users' message limits bound them.
