# QA evidence - nine more auth numbers become registry settings

Batch: rule 76 second conversion in auth-service (ADR-295), ranked by a read-only audit
Date: 2026-12-12
Commits: see the commit that carries this record
Verdict: PARTIAL

Scope: network trial limit and window, login bot-check threshold and window, captcha and payment-entitlement timeouts, email-change daily cap, security-activity TTL and size are read from the registry on each call instead of constants. Defaults equal the old constants, so a deploy changes nothing. No running stack was used, so the live lanes are NOT_RUN with the reason.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                 |
| ---- | ----------------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | anti-abuse 23 files, 216 tests; auth, entitlements and app 86 files, 1,945 tests; registry spec pins all nine defaults; each converted file has a test that a changed value changes behaviour      |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc --noEmit clean for auth-service; eslint 0 errors on the changed files; the tunables ratchet passes and its auth baseline lost the nine converted constants                                     |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | the dev auth container was not rebuilt on this change, so the admin settings route was not called live                                                                                             |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no UI change; the generic admin settings page lists the new keys from the registry without new code                                                                                                |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | app-module-wiring spec compiles the real module graph with the reader injected into the anti-abuse, auth and entitlements modules                                                                  |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no route or permission changed; the settings routes keep ADMIN_SYSTEM_VIEW and ADMIN_SETTINGS_MANAGE                                                                                               |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no UI change                                                                                                                                                                                       |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | acceptance is an admin editing a key and seeing sign-up behaviour change, which needs the live stack                                                                                               |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | the owner asked for admin-editable numbers with seeded defaults; all nine are keys with bounds, a danger level and a description; credit hold lifetimes are held back for the money trade-off note |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | no money path changed; abuse numbers only decide when a bot check or an over trial is applied; bounds keep a bad edit from disabling the check (threshold at least 2, trials at least 1)           |
| L11  | Regression (neighbouring features still work)                           | PASS           | existing specs of the converted files pass unchanged apart from the reader argument; the metrics exporter spec was corrected because the new key name contains the word email                      |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | no secret is a setting; the three abuse keys are marked dangerous so a write needs a reason; values are never logged or used as metric labels                                                      |
| L13  | Performance and accessibility                                           | NOT_RUN        | the reader is an in-memory cached read; no load test was run                                                                                                                                       |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user-facing text                                                                                                                                                                                |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | auth service guide table, ADR-295 addendum and auth CLAUDE key list updated; tunables baseline for auth refreshed                                                                                  |

## Findings

- The metrics exporter spec banned the substring email anywhere in the output; the key auth.emailChangeMaxRequestsPerDay legitimately contains it, so the check now bans an email label.

## Open gaps

- Not run against a live database or API; the nine keys are seeded on the next auth boot.
- The credit hold lifetimes, chat and routing keys from the same audit are not converted.
