# QA evidence - the settings registry reports its health and alerts on danger changes

Batch: settings registry observability (ADR-295 addendum), the ops lens requirement before any money key is edited in production
Date: 2026-12-12
Commits: 8395bbb2c (exporter, counters, alert rules, docs)
Verdict: PARTIAL

Scope: the registry's invalid, load-failure, staleness, change and loaded-version numbers are written on the auth scrape, with five alert rules and rule tests. No running stack or live Prometheus was used, so the live lanes are NOT_RUN with the reason.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                              |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | auth-service full vitest 321 files, 4,744 tests pass (author run); new exporter, sink and constants specs assert no setting value reaches a sample or a log line                |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc --noEmit clean; eslint 0 errors on tunable-settings and metrics; pre-commit hooks passed (typecheck of auth, knowledge verify, tunables check)                              |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | the dev auth container was not rebuilt, so /api/v1/metrics was not scraped live                                                                                                 |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no UI change                                                                                                                                                                    |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | promtool test rules on settings.rules.test.yml passes (each alert fires and does not fire); promtool check rules reports 5 rules                                                |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | the scrape is internal only and no route or permission changed                                                                                                                  |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no UI change                                                                                                                                                                    |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | acceptance is an operator seeing an alert after editing a dangerous key, which needs the live stack                                                                             |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | the panel's ops lens asked for counters, staleness and invalid alerts, a danger-change alert and a loaded-version exposure; all five are present, plus a replicas-diverge alert |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | no money path changed; the danger level comes from the registry, never the caller                                                                                               |
| L11  | Regression (neighbouring features still work)                           | PASS           | the existing scrape spec passes; a section that throws is skipped and logged, so a scrape never fails                                                                           |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | labels are only a registry key, a danger level or a fingerprint hash; tests assert no value is exported or logged                                                               |
| L13  | Performance and accessibility                                           | NOT_RUN        | stale_seconds is computed at scrape time; no load test was run                                                                                                                  |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user-facing text                                                                                                                                                             |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | auth CLAUDE, auth guide and metrics-and-dashboards updated; ClawSettings rules sit beside the scanner rules, which Prometheus loads by glob                                     |

## Findings

- No Grafana panel was added: there is no auth-service dashboard yet.
- The ADR-295 addendum text is referenced from the guide; no new ADR was written.

## Open gaps

- Not scraped on a running auth-service and not loaded into a live Prometheus.
- Suite-wide coverage is 87.1 percent lines against a 90 percent global threshold; whether that predates this change was not checked.
