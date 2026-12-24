# QA evidence - publish-chosen-platforms

Batch: publish-chosen-platforms
Date: 2026-12-24
Commits: this commit
Verdict: PARTIAL

An administrator could only publish every ready platform at once (144 on production). The call now takes an optional list of slugs,
so the platforms whose sign-in is proven go live first.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                             |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | admin-curation specs: 10 files, 235 passed; new: only the named platform is published, an empty or malformed list is refused   |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc and oxlint clean on the changed files; the full lint and build run in the Linux commit hook                                |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | Run on production after the deployment with a dry run first                                                                    |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen changed; the admin button still publishes every ready platform                                                       |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No e2e spec publishes a platform; the service is driven in unit tests with a fake server                                       |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | Same route, guard and permission as before; the existing controller permission tests are unchanged                             |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No layout changed                                                                                                              |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | The owner signs in to the first platforms after the deployment                                                                 |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | No list means every ready platform, as before; an unknown slug publishes nothing                                               |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | No price, limit or claim changed                                                                                               |
| L11  | Regression (neighbouring features still work)                           | PASS           | The existing publish tests pass unchanged                                                                                      |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | Each slug must match the slug pattern and the list is bounded; the list only narrows what an administrator may already publish |
| L13  | Performance and accessibility                                           | PASS           | Fewer probes per call when a list is given                                                                                     |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No text changed                                                                                                                |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | go-live runbook, plugin service guide. GitHub checks are read by the landing script                                            |

## Open gaps

- L03, L05, L08 (NOT_RUN): L03 and L08 are done on the live site after the deployment.
