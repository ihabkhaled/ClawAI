# QA evidence - deep-research-private-share-link

Batch: deep-research-private-share-link
Date: 2026-12-31
Commits: the commit that adds this record
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status  | Evidence or reason                                                                                                                                                                                |
| ---- | ----------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS    | Windows, vitest, on `bae5bf5bf8` with both share patches: whole research-service 5430 passed, 147 skipped, 0 failed; web components, i18n and app tests 10227 passed; nginx tool tests 100 passed |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS    | `tsc --noEmit` exit 0 and oxlint without errors on the changed files of research and web; prettier applied; builds left to the pre-push gates                                                     |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN | no running stack; routes proven over real HTTP in a Nest test app                                                                                                                                 |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN | the dialog and the public page were not opened in a browser                                                                                                                                       |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN | the deep research e2e lane needs the full stack                                                                                                                                                   |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS    | spec: another user 404, anonymous refused on owner routes, permission guard in front                                                                                                              |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN | no width or right-to-left check in a browser                                                                                                                                                      |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN | needs a running stack                                                                                                                                                                             |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS    | specs: live state of a running job, chosen lifetime, replace, stop, report expiry                                                                                                                 |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS    | spec: the public answer holds no cost, price, model or question; no money path is touched                                                                                                         |
| L11  | Regression (neighbouring features still work)                           | PASS    | the older deep research, analytics, proxy and dictionary specs pass                                                                                                                               |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS    | `npm run security:check` 7 pass, 0 fail; threat specs in `deep-share.spec.ts`                                                                                                                     |
| L13  | Performance and accessibility                                           | NOT_RUN | not measured                                                                                                                                                                                      |
| L14  | i18n (13 locales, RTL)                                                  | PASS    | 13 locales; dictionary parity specs pass; not read by native speakers                                                                                                                             |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN | docs updated; `knowledge:build` and GitHub gates belong to the landing                                                                                                                            |

## Findings

- A security review of the first version said do not land: no off switch, path variants skipped the edge limit, an
  owner could lose the right to stop a link, and the "no question" claim was wrong. All fixed, with tests that failed
  first.
- Found by test and fixed: the analytics check hid the tags on every page when the header was absent.
- Throwaway Postgres 16: all migrations apply, no drift, replace, removal and cascade behave.

## Open gaps

- L03, L04, L05, L07, L08, L13: whoever lands it, on a local stack, before announcing it.
- L15: whoever lands it reads every GitHub check.
