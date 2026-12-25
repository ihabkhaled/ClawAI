# QA evidence - search-holds-past-the-limit

Batch: search-holds-past-the-limit
Date: 2026-12-25
Commits: the commit that adds this record (feat(billing): hold each search on bought credit past the limit)
Verdict: PARTIAL

| Lane | What                                                                    | Status  | Evidence or reason                                                                                                                                                  |
| ---- | ----------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS    | auth credit-research-unit on a throwaway PostgreSQL and Redis: 9 failed before, pass after. auth credit specs and the research-service suite pass. New specs added. |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS    | tsc 0 errors for auth and research in a Linux copy. Lint and build are run by the commit hooks.                                                                     |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN | No running stack.                                                                                                                                                   |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN | No running stack.                                                                                                                                                   |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS    | The real-database spec drives the real reservation manager, wallet and ledger.                                                                                      |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS    | Administrator never held; users under and past the limit; charging on and off.                                                                                      |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN | Only a new label in the spend list; no layout change, not looked at.                                                                                                |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN | Needs the deployed services.                                                                                                                                        |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS    | One hold per call, asked again each time, freed on failure, price 0 and no price decided.                                                                           |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS    | Bought credit only past the limit; paid calls are left out of the cost counted toward the limit; plan-allowances.md states the cases.                               |
| L11  | Regression (neighbouring features still work)                           | PASS    | auth credit specs and the research suite pass.                                                                                                                      |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS    | Two calls at once with money for one: one passes, ten rounds. Repeated request id holds once. The user id comes from the caller's token; no vendor row is logged.   |
| L13  | Performance and accessibility                                           | NOT_RUN | Not measured. One extra internal call per priced search or page read.                                                                                               |
| L14  | i18n (13 locales, RTL)                                                  | PASS    | billing.credit.surface.RESEARCH added in 13 locales and the type.                                                                                                   |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN | Guides, CLAUDE.md files and plan-allowances updated. GitHub gates are read after the push.                                                                          |

## Findings

- A priced call is not sent when auth-service does not answer, so auth-service must be live first.

## Operator steps

- auth-service must be live before research-service: until then every priced or unpriced search answers 503.
- Store unit prices for the paid search rows seeded with none (SerpAPI, Brave, Serper and the rest): past the
  limit an unpriced vendor is refused.

## Open gaps

- L03, L04, L07, L08: after deployment.
- L13: not measured.
- L15: after the push.
