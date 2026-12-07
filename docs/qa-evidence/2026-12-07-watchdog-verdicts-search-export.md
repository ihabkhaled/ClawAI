# QA evidence - watchdog-verdicts-search-export

Batch: watchdog-verdicts-search-export
Date: 2026-12-07
Commits: the commit that adds this record
Verdict: PARTIAL

| Lane | What                                                     | Status         | Evidence or reason                                                                                                                                                                                                                                                           |
| ---- | -------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)      | PASS           | watchdog `npm test`: 121 files, 1111 passed, 10 skipped. Frontend `vitest run watchdog highlight portal-shell auth.service admin-policy-fields api-client i18n`: 130 files, 2775 passed.                                                                                     |
| L02  | Typecheck, lint and build (touched workspaces)           | PASS           | watchdog `npm run typecheck` and frontend `tsc --noEmit` clean; eslint `--max-warnings 0` on edited files; dev image of the watchdog rebuilt and healthy.                                                                                                                    |
| L03  | Manual API test with the log line proving the branch ran | PASS           | Dev stack through https://claw.local: events, alerts/search, actions/search and export (csv, json, md) 200 for admin; invalid verdict and dataset 400; export filenames and truncated header present; each export logged.                                                    |
| L04  | Manual browser test with screenshots                     | PASS           | Headless Chromium on all six tabs at 1440 and 360 px (en) and 820 px; each tab called only its own APIs; old `?view=history` redirected; a CSV downloaded. Screenshots `.clawai-lab/qa-1207/wd-*.png`, `rtl-*.png`.                                                          |
| L05  | Automation e2e (a committed or existing spec was run)    | NOT_APPLICABLE | No committed browser spec covers this page.                                                                                                                                                                                                                                  |
| L06  | RBAC across roles and plan tiers                         | PASS           | Anonymous 401 on every new route; a temporary OPERATOR user got 403 on events, alerts/search, actions/search and export, then was deleted. Plan tiers do not apply to an admin page.                                                                                         |
| L07  | Device matrix (3+ widths, RTL)                           | PASS           | 1440, 820, 360 px with horizontal overflow 0; Arabic selected in the header gave `dir=rtl`, overflow 0 and no raw keys. Landscape phone not checked separately.                                                                                                              |
| L08  | UAT (acceptance criteria walked as the user would)       | NOT_RUN        | The acceptance is the owner's production page after this deploy.                                                                                                                                                                                                             |
| L09  | Product verification                                     | PASS           | Tabs by URL, export, search and paging on alerts, verdicts and triage classes as asked; hosting agent port left alone; owner's changing IP not allow-listed (ADR-277).                                                                                                       |
| L10  | Business verification                                    | NOT_APPLICABLE | No money, plan or limit change.                                                                                                                                                                                                                                              |
| L11  | Regression                                               | PASS           | Whole watchdog workspace passes; `node --test tools/__tests__/watchdog-admin-route-only.test.mjs` 5 of 5.                                                                                                                                                                    |
| L12  | Security (authz, secrets, injection)                     | PASS           | `npm run security:check`: 7 PASS, 0 FAIL, 0 SKIPPED. Hostile search text (`$where`, nested quantifier) returned 200 with 0 rows; values regex-escaped; CSV formula guard and token redaction covered by tests; nginx location stays anchored. No pentest against production. |
| L13  | Performance and accessibility                            | NOT_RUN        | Search latency not measured against a large collection; no automated accessibility scan.                                                                                                                                                                                     |
| L14  | i18n (13 locales, RTL)                                   | PASS           | New keys in 13 locales, i18n tests pass, Arabic checked live. Non-English text wants a native review.                                                                                                                                                                        |
| L15  | Docs, knowledge delta and GitHub gates read              | PASS           | ADR-277, service guide, explorer API and UI docs, nginx reference, env variables, watchdog CLAUDE.md, change record; `akinator_trace.py check` accounts for every path; 0 open code-scanning, Dependabot and secret alerts before the push.                                  |

## Findings

- Found and fixed: the new routes were not in the anchored nginx location.
- Found and fixed: the export header was built by hand; it now uses the shared helper (the repo guard failed).
- Open: the triage of 5 to 7 December found no successful intrusion; one real operational fault (a failed mail TLS-policy unit) is the owner's decision.

## Open gaps

- L08, L13: after deploy, on the owner's production page.
