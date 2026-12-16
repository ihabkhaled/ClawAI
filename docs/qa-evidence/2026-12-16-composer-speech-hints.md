# QA evidence - composer-speech-hints

Batch: composer-speech-hints
Date: 2026-12-16
Commits: 0b10166de, 4aa2d70dc
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                                 |
| ---- | ----------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `npx vitest run` on the affected specs (speech hints, composer, chunked upload, repository, layout): Test Files 17 passed, Tests 137 passed (137). New: 7 utility, 3 hook, 1 upload case.                                                                                          |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | In apps/claw-frontend: `npx eslint --max-warnings 0` on the changed files and `npx tsc --noEmit -p tsconfig.json`: no output.                                                                                                                                                      |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | Needs the deployed stack; live voice note after deploy.                                                                                                                                                                                                                            |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | No visible change; the upload body is checked live after deploy.                                                                                                                                                                                                                   |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No e2e spec covers a recorded upload body.                                                                                                                                                                                                                                         |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No permission or plan rule changed; the upload keeps its own checks.                                                                                                                                                                                                               |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No screen or layout changed.                                                                                                                                                                                                                                                       |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Waits for the deploy.                                                                                                                                                                                                                                                              |
| L09  | Product verification (it does what the owner asked, edge cases decided) | NOT_RUN        | Waits for the deploy.                                                                                                                                                                                                                                                              |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | No price, limit or claim changed.                                                                                                                                                                                                                                                  |
| L11  | Regression (neighbouring features still work)                           | PASS           | The composer, chunked upload and layout specs pass in the same run; two mocks and one expectation were updated for the new argument.                                                                                                                                               |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | The context is the user's own loaded thread, sent to the user's own upload; the server cleans and frames it as data. Lengths are capped on both sides. Security review finding fixed: no thread words are sent for a local-only, privacy-first or unknown-mode thread (hook spec). |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | Reads the in-memory message cache once per recording; no request added.                                                                                                                                                                                                            |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No user-facing string added.                                                                                                                                                                                                                                                       |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Doc section written; hooks and GitHub not read yet.                                                                                                                                                                                                                                |

## Findings

The first run showed the existing composer mock had no `locale`, so the upload failed in that test; the mock was completed. No product bug found.

## Open gaps

L03, L04, L05, L08, L09: live voice note after the deploy, by the lead. L15: after the push.
