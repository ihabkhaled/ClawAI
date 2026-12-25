# QA evidence - connector-settings-scrape

Batch: connector-settings-scrape
Date: 2026-12-25
Commits: this commit
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                                    |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | promtool check rules, test rules and config syntax (prom/prometheus:v3.5.5); tools observability spec |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_APPLICABLE | No source code changed                                                                                |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | Needs the deploy: the Prometheus target must show up                                                  |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen changed                                                                                     |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No spec drives Prometheus                                                                             |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | Internal endpoint, no role involved                                                                   |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No screen changed                                                                                     |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | After deployment                                                                                      |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | The connector settings counters are scraped and alerted like the other services                       |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | No money or limit changed                                                                             |
| L11  | Regression (neighbouring features still work)                           | PASS           | The other jobs and rule files are unchanged and still pass promtool                                   |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | Internal network only, nginx has no route; labels are bounded (rules/19)                              |
| L13  | Performance and accessibility                                           | PASS           | One scrape of a small page per interval                                                               |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No user text                                                                                          |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Docs done; GitHub checks are read after the push                                                      |

## Findings

connector-service served /api/v1/metrics but no Prometheus job read it.

## Open gaps

L03, L08, L15: after the deployment (scripts/deploy-prod.sh recreates prometheus for this directory).
