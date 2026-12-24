# QA evidence - agent-tools-every-vendor

Batch: agent-tools-every-vendor
Date: 2026-12-24
Commits: this commit
Verdict: PARTIAL

The coding agent failed on OpenRouter models because their tools were sent as text. Tools now go out natively to every model whose
catalog row says it takes them, on any vendor.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                            |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Linux copy of main 4ffabdbd1 plus this change, vitest related: chat 9,886 passed and 9 skipped in 373 files; connector 52 passed in 4 files; 0 failed                                         |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | typecheck exit 0 and type-aware oxlint 0 warnings, 0 errors in chat-service and connector-service. The build is left to CI                                                                    |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | Needs the release: a real agent run on an OpenRouter model must log "attached N native tools". Done right after the deploy                                                                    |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen changed                                                                                                                                                                             |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No committed end-to-end spec runs an agent on a paid vendor. The loop itself is driven by runtime-v2-loop.tool-lane.spec.ts with a fake vendor                                                |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No route, role or plan check changed; the internal snapshot route gained one true/false field                                                                                                 |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No layout changed                                                                                                                                                                             |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | The failed agent task is given again after the deploy, on a cheap model with a spending cap                                                                                                   |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Owner, 2026-12-24: the ClawAI agent does the work, and a failure is fixed and the same task given again. Decided cases: proven, unproven and unknown model, refused tools, quoted markup      |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | The refused call is released by the existing hold path; the one retry has its own request id and hold (spec: the two ids differ). No price or limit changed                                   |
| L11  | Regression (neighbouring features still work)                           | PASS           | All specs related to the changed files, among them the vendor-tool refusal, the repair turn, intent correction and prompt caching                                                             |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | Text is never turned into a call: vendor markup only asks for a correction and quoted markup stays an answer (4 cases). Every native call still passes the admitted-tool and read-only checks |
| L13  | Performance and accessibility                                           | PASS           | The flag comes from the snapshot chat-service already caches for a minute. A refusal costs one request per model and process                                                                  |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No text shown to a user changed                                                                                                                                                               |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | Chat and connector guides, ADR-129 addendum, memory/known-pitfalls.md. GitHub is read after the push                                                                                          |

## Findings

- Production, read only: the warning appeared 280 times, all for OpenRouter. The registry marks 558 OpenRouter models with tools and 73
  without; the custom vendors have 381 with and 396 without.
- The agent path had no fallback for a vendor that refuses tools. It has one now, once, with a spec that a second refusal ends the turn.

## Known limits

- A wrong catalog row is remembered per server process, so each replica pays one refused request after a restart.
- The sentences vendors use to refuse tools are matched by pattern. An unknown sentence ends the turn as before.
- Why some correction replies were empty is not proven; it is checked again in the run after the deploy.
