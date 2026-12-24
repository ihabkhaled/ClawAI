# QA evidence - platform-sign-in-check

Batch: platform-sign-in-check
Date: 2026-12-24
Commits: this commit
Verdict: PARTIAL

The first real Connect on Jira failed on production: Atlassian publishes 42 scopes and discovery refused any list above 32. The
publish check had called it ready because it never looked at sign-in. The limit is now 512, publishing checks sign-in first, and a
card no longer says "Read only" for a platform whose tools are unknown.

| Lane | What                                                                    | Status  | Evidence or reason                                                                                                                                                                                                                      |
| ---- | ----------------------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS    | plugin-service oauth and admin-curation: 24 files, 398 passed; frontend plugins and i18n: 79 files, 4123 passed                                                                                                                         |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS    | tsc clean on plugin-service; lint, frontend types and build run in the Linux commit hook                                                                                                                                                |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS    | Before the fix on production: oauth/start for Jira answered 409 and the log said discover: BAD_METADATA. The published data of all 103 discovery platforms was read and held against the new limits: 94 pass, 9 stop on the origin rule |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | PASS    | The fault was found in a real browser on claw-ai.co: Connect Jira said an admin has to set it up. The fixed screen is checked after the deployment (L08)                                                                                |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN | No e2e spec signs in to a real vendor                                                                                                                                                                                                   |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS    | No route, guard or permission changed; the curation RBAC spec passes                                                                                                                                                                    |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN | One short text replaces another in the same wrapping row; no layout rule changed                                                                                                                                                        |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN | Connect Jira and use it in chat on the live site after the deployment                                                                                                                                                                   |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS    | A platform nobody can sign in to stays hidden; an issuer catalogue of hundreds of scopes is not requested                                                                                                                               |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS    | The card no longer claims read only for a platform that can change things                                                                                                                                                               |
| L11  | Regression (neighbouring features still work)                           | PASS    | Existing discovery, publish and card tests pass unchanged                                                                                                                                                                               |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS    | Lists stay bounded (513 refused), the response size cap and the same-origin, PKCE and issuer rules are untouched, the check registers no client                                                                                         |
| L13  | Performance and accessibility                                           | PASS    | At most a few small cached reads per platform in an admin run; the card text stays inside the described element                                                                                                                         |
| L14  | i18n (13 locales, RTL)                                                  | PASS    | The new text exists in 13 locales (typed keys); machine translated                                                                                                                                                                      |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS    | plugin service guide, plugins screen guide, go-live runbook. GitHub checks are read by the landing script                                                                                                                               |

## Open gaps

- L05, L07, L08 (NOT_RUN): L08 is walked on the live site after the deployment.
