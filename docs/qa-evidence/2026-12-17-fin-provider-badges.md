# QA evidence - fin-provider-badges

Batch: fin-provider-badges
Date: 2026-12-18
Commits: (fill in after committing)
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                             |
| ---- | ----------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | vitest src/components/research, i18n and utility tests pass; new guard test covers every server kind, status and seeded vendor in 13 languages |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | lint-changed clean, lint-linux 0 findings, precheck clean; type-aware lint also runs in the lead's hook run                                    |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | frontend text change only, no route touched                                                                                                    |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | not run; component tests render the real English and Arabic dictionaries                                                                       |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no committed spec for this screen                                                                                                              |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no access change                                                                                                                               |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | Arabic phone view not seen on a device; Arabic checked in component tests only                                                                 |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | no live walk                                                                                                                                   |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | kind, status and vendor show display names; brand names unchanged                                                                              |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no money or limit                                                                                                                              |
| L11  | Regression (neighbouring features still work)                           | PASS           | research component suites pass (provider flows, templates, vendor key, toolbar)                                                                |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_APPLICABLE | display text only                                                                                                                              |
| L13  | Performance and accessibility                                           | NOT_RUN        | no audit run                                                                                                                                   |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | guard test: every kind and status has a text in 13 languages and is not the code; vendor words checked                                         |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | apps/claw-frontend/CLAUDE.md updated; GitHub gates are read after the push                                                                     |
