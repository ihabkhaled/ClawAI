# QA evidence - highlight-retry-visibility-frontend

Batch: highlight-retry-visibility-frontend
Date: 2026-12-04
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

Scope: the Highlight Studio frontend of [ADR-270](../13-adr/adr-270-highlight-retry-style-request-visibility-and-kept-upload.md):
Retry on unsuccessful jobs, visibility of automatic uploads, "Instructions for the AI". All tests run against mocked
API calls; no page was opened in a browser.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                          |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Red first: 7 files, 19 tests failed. After: `npx vitest run --maxWorkers=3 highlight youtube` = 52 files, 760 tests passed                                                                                                                  |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | Tester, 2026-12-04, rebuilt local stack through https://claw.local, throw-away accounts. `npm run typecheck`, `eslint --max-warnings 0` on changed files and `npm run build` of the frontend exit 0                                         |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | Frontend only; the retry-draft route belongs to the backend record of the same date                                                                                                                                                         |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | PASS           | Tester, 2026-12-04, rebuilt local stack through https://claw.local, throw-away accounts. Headless 1280 px English: Retry only on cancelled jobs, `?retry=` prefills, kept file named, price shown before Start, no job created before Start |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No Playwright spec was written or run, same reason as L04                                                                                                                                                                                   |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN        | Only a component test: no Retry button without `retryable` or when the user cannot start work. No live roles                                                                                                                                |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | No browser run (L04)                                                                                                                                                                                                                        |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | Tester, 2026-12-04, rebuilt local stack through https://claw.local, throw-away accounts. Same walk on a real cancelled upload job. FAILED job and auto-upload visibility not walked                                                         |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Tester, 2026-12-04, rebuilt local stack through https://claw.local, throw-away accounts. Same walk, style request prefilled. Link retry and gone-file cases stay mock-only                                                                  |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_RUN        | Tests prove Retry creates nothing until Start and uses a new key. The "Public" wording is unproven against a real YouTube upload (see Findings)                                                                                             |
| L11  | Regression (neighbouring features still work)                           | PASS           | Full frontend `npx vitest run`: 1256 files passed, 1 failed (`narration-media-link.utility.test.ts`, 13 tests, another batch still being written); that file rerun afterwards: 30 of 30 passed                                              |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | `npm run security:check`: 7 PASS, 0 FAIL, 0 SKIPPED. Job id is URL-encoded (`highlight-retry.utility.test.ts`); no new upload path; owner check is server side (backend record)                                                             |
| L13  | Performance and accessibility                                           | NOT_RUN        | Tests assert labels, alerts and the described-by text of the visibility select; no accessibility or performance audit ran                                                                                                                   |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | 13 locales, 14 new key names checked by script: 0 missing, 0 non-English equal to English; the typed dictionaries typecheck. RTL layout itself is L07                                                                                       |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | `docs/05-frontend/highlight-studio.md` updated; GitHub alerts 0 open (security check); CI has not run, nothing is committed                                                                                                                 |

## Findings

- A retry takes the user to "Price and start" with the rights box unticked. If automatic upload was on and the box stays
  unticked, Start creates the job without automatic upload and shows the existing blocker notice (behaviour that already
  existed).
- YouTube may force uploads from an unaudited API project to private, whatever visibility is sent. Not verified here;
  if it applies, the Public and Unlisted choices promise more than YouTube does.

## Open gaps

- L02 build, L04, L05, L07, L08, L09, L13: the tester, after the dev containers are restarted.
- L06, L10: the tester on a live stack with real roles; the YouTube visibility check needs the owner's channel.
- L15: the lead, after commit and CI.

After the tester pass (2026-12-04), replacing the tester items above: L05, L06, L07, L10, L13, L15 not closed (no retry e2e spec, one width and language, no YouTube channel).
