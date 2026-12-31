# QA evidence - bought-credit-opens-models

Batch: bought-credit-opens-models
Date: 2026-12-30
Commits: the commit that adds this record
Verdict: PARTIAL

| Lane | What                                                                    | Status  | Evidence or reason                                                                                                                                                                                                                                                    |
| ---- | ----------------------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS    | auth 6043 passed, 406 skipped or pending; chat-messages 9682; routing 5375; Highlight models 256; shared-entitlements 316; frontend credit, i18n, plans, settings 4632; 0 failed. `credit-bought-continuation.postgres.spec.ts` 19 of 19 on a real throwaway Postgres |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS    | typecheck auth, chat, routing, live, frontend, threads, workspace; oxlint on the changed files with 0 warnings; build auth, chat, routing                                                                                                                             |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS    | real auth, routing and chat over HTTP, tables below; log line `accessFor: no price list, every model hidden for plan`                                                                                                                                                 |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN | no web app in the throwaway stack; the picker reads the same `model-access` answer tested in L03                                                                                                                                                                      |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN | no e2e spec covers this rule                                                                                                                                                                                                                                          |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS    | anonymous, Free, Starter, Plus, Pro, Team, Scale, Unlimited and an administrator over HTTP                                                                                                                                                                            |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN | no layout changed; two longer sentences on one admin page were not looked at in a browser                                                                                                                                                                             |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN | the owner's example passes over HTTP; not walked in the web app                                                                                                                                                                                                       |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS    | appears with $40, hides again at $3; decisions in the ADR-350 amendment                                                                                                                                                                                               |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS    | no price, hold or charge changed; thresholds in the ADR checked one cent below the line over HTTP                                                                                                                                                                     |
| L11  | Regression (neighbouring features still work)                           | PASS    | the suites in L01; with the switch off Starter and Pro behave as before                                                                                                                                                                                               |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS    | unreadable wallet, unread prices, force-off and money on hold all refuse; `security:check --offline`: gitleaks and pinned actions PASS, npm audit, OSV and GitHub alerts SKIPPED (no dependency changed)                                                              |
| L13  | Performance and accessibility                                           | NOT_RUN | one wallet read per entitlements answer while the switch is on; not measured                                                                                                                                                                                          |
| L14  | i18n (13 locales, RTL)                                                  | PASS    | page text and two setting descriptions in 13 locales; type check and i18n tests; translations not read by a native speaker                                                                                                                                            |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN | docs, ADR, rule 37 and context updated; not pushed, so no GitHub check exists                                                                                                                                                                                         |

## Live setup

Throwaway containers on a Docker network without internet. Auth, routing and chat were the real builds; connector and
the other services were a stub, so no AI model could be called. Credit was written straight into made-up wallet rows.
The model `OPENAI/cu-astra` cost $8 in and $40 out (class ULTRA). The switch was on.

## Live results: listing, send, compare, judge and coding-agent start

"Open" means `model-access` said allowed and all four starts answered 201. "Shut" means it said not allowed, send,
compare and judge answered 403 `MODEL_NOT_ALLOWED_FOR_PLAN` and the agent start 403 `RUNTIME_ADMISSION_DENIED`. A cheap
model stayed listed as allowed in every row.

| User                   | $0             | One cent short | $40  | Spent down to $3                                                |
| ---------------------- | -------------- | -------------- | ---- | --------------------------------------------------------------- |
| Free                   | Shut           | Shut ($15.69)  | Open | Shut (fresh user; the first one had used up its daily messages) |
| Starter                | Shut           | Shut ($13.19)  | Open | Shut                                                            |
| Plus                   | Shut           | Shut ($9.99)   | Open | Shut                                                            |
| Pro                    | Shut           | Shut ($5.99)   | Open | Shut                                                            |
| Team, Scale, Unlimited | Open           | -              | -    | -                                                               |
| Administrator          | Open           | -              | -    | -                                                               |
| Anonymous              | 401 everywhere | -              | -    | -                                                               |

| Case                                                 | Result                                                                                                                                          |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Starter $40, the picked model in `routing_decisions` | `OPENAI/cu-astra`, not swapped                                                                                                                  |
| Starter $40, AUTO                                    | another model; the opened model is not offered                                                                                                  |
| Starter $40 with $30 on hold                         | Shut                                                                                                                                            |
| Starter $40, model forced off; class forced off      | Shut; Shut                                                                                                                                      |
| Starter $40, wallet table unreadable, then back      | Shut, then Open                                                                                                                                 |
| Starter $40, credit charging off                     | Shut                                                                                                                                            |
| Price list never read: Starter $40, Pro $0           | every model shut, the cheap one too                                                                                                             |
| Price list never read: administrator                 | Open                                                                                                                                            |
| Price list never read: Unlimited                     | listing, send, compare, judge Open; agent start 403, because auth asks routing for the class itself (unchanged code)                            |
| Switch off: Starter $40; Pro $0                      | Shut by cost class; Open, as before this change                                                                                                 |
| Search send: Starter and Pro $40, administrator      | 201; Shut at $0 and Starter $3                                                                                                                  |
| Deep research: same users                            | passes the model check, then 400 `DEEP_RESEARCH_REFUSED` from the stubbed research service; at $0 and $3 it is 403 `MODEL_NOT_ALLOWED_FOR_PLAN` |

## Open gaps

- "Spent down" was a wallet row set to $3, not a real charge.
- No answer was generated: 201 means accepted, routed to the picked model for the one message looked up.
- Threads, workspace AI actions and Highlight use the same shared check and were only typechecked or unit-tested.
- Models without a token price are not covered by the rule (as before).

## Security review follow-up (2026-12-30)

Three findings fixed, each with a test that failed first: platform-paid picks honoured bought credit (shared helper,
chat); exempt and unmetered providers were opened (auth); routing honoured it beyond the hand-picked model (routing).
Run after the fix, all passing: shared-entitlements 317, routing 6850, auth 6134 (402 database specs skipped), chat
16095, threads 1517, live 5690 (282 skipped), workspace 1826; typecheck of the six services. Not run: any real call
with the switch on.
