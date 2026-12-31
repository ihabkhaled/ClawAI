# QA evidence - bought-credit-never-automatic

Batch: bought-credit-never-automatic
Date: 2026-12-31
Commits: the commit that adds this record
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                     |
| ---- | ----------------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | new matrix specs in auth, chat, routing, shared-entitlements; shared-entitlements 321 passed; routing 6855 passed; chat 790 files passed, 3 skipped; auth plans and entitlements 66 files passed, 6 skipped (database specs); 0 failed |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | typecheck auth, routing, chat, live, threads, workspace; oxlint --type-aware on the changed files clean                                                                                                                                |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no local stack was started (the brief reserves it for the browser check agent)                                                                                                                                                         |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | no local stack; no web code changed                                                                                                                                                                                                    |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no e2e spec covers this rule                                                                                                                                                                                                           |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | model-access.matrix.spec.ts: every seeded plan and an administrator, with real entitlements and agent-run admission over fake stores                                                                                                   |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no layout or web code changed                                                                                                                                                                                                          |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | not walked in the web app                                                                                                                                                                                                              |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | $40 opens an $8 in / $40 out model, hidden again at $3, admin sees all, server refuses; AUTO and other platform picks refuse it                                                                                                        |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | thresholds match ADR-350 (Free $15.70, Starter $13.20, Plus $10, Pro $6 extra); no price or charge changed                                                                                                                             |
| L11  | Regression (neighbouring features still work)                           | PASS           | the suites in L01; the switch stays off by default                                                                                                                                                                                     |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | the change only narrows access; security:check --offline: gitleaks and pinned actions PASS, npm audit, OSV and GitHub alerts SKIPPED (no dependency changed)                                                                           |
| L13  | Performance and accessibility                                           | NOT_RUN        | one extra in-memory pass over the price list while the switch is on; not measured                                                                                                                                                      |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user-facing text changed                                                                                                                                                                                                            |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | ADR-350, rule 37, three service guides and a change record updated; not pushed, so no GitHub check exists                                                                                                                              |

## Findings

1. A model inside the plan classes that only bought credit could afford was not marked, so AUTO and other platform picks could use it. Fixed.
2. A routed agent run, the automatic critic and the Deep research fallback writer honoured bought credit. Fixed.
3. An unmetered provider model was shown again by bought credit it never charges. Fixed.

## Open gaps

L03, L04, L05, L08 (local web walk, whoever lands this), L13 (not measured), L15 (CI after push).
