# QA evidence - watchdog-reopen-snapshot

Batch: watchdog-reopen-snapshot
Date: 2026-12-29
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                                              |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `npx vitest run` in claw-security-watchdog: 3438 passed, 10 skipped, 217 files passed, 2 skipped. `MongoEvidenceStore` also ran against a throwaway `mongo:7` container with made-up rows: temporary spec, 5 passed, then 1 passed for the refused-reopen fix, spec and container removed after |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `npx tsc --noEmit -p tsconfig.json` exit 0; `npx oxlint --type-aware src/`: exit 0, 1 warning in `src/ai-analysis/pipeline.ts` (file not changed here); build not run                                                                                                                           |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no running stack was called                                                                                                                                                                                                                                                                     |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | this change adds no screen or web code                                                                                                                                                                                                                                                          |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no e2e spec exists for this collector                                                                                                                                                                                                                                                           |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN        | admin-only route was not called with real user accounts                                                                                                                                                                                                                                         |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | this change adds no screen at any width                                                                                                                                                                                                                                                         |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | no real reopened alert has produced a snapshot yet                                                                                                                                                                                                                                              |
| L09  | Product verification (it does what the owner asked, edge cases decided) | NOT_RUN        | the owner has not seen a reopened alert's new snapshot yet                                                                                                                                                                                                                                      |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no money, plan or customer copy changes                                                                                                                                                                                                                                                         |
| L11  | Regression (neighbouring features still work)                           | PASS           | `npx vitest run` in claw-security-watchdog: the whole app suite passed (3438 passed, 10 skipped)                                                                                                                                                                                                |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_RUN        | `npm run security:check`: 7 PASS, 0 FAIL, 0 SKIPPED, exit 0. The authz, IDOR and injection threats were not tried through a running entry point                                                                                                                                                 |
| L13  | Performance and accessibility                                           | NOT_RUN        | no load measurement was taken                                                                                                                                                                                                                                                                   |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | the change shows no user facing text                                                                                                                                                                                                                                                            |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | ADR-333 and service guide written; GitHub checks are read after push                                                                                                                                                                                                                            |

## Findings

- The hourly cap is now global again: `countSince` sums the take times kept on each row (Mongo
  `$unwind`/`$match`/`$count`, the fake store the same way), so retakes of one alert count and a
  refused take adds none but keeps the earlier ones.
- Rows written before `takenAt` existed still count once by `createdAt` unless they are `skipped`.
- A reopen replaces the row even mid-collection, so the late `finish` of that run is no longer
  matched and its result is dropped.
- The real MongoDB run covered `insert`, `replace`, `countSince` (with legacy and skipped rows),
  `claimDue`, `abandonExhausted`, `finish`, `find` and a reopen during a collection. No bug was found
  in the queries.
- Fixed: a refused reopen (`hourly-cap` or `too-old`) replaced the row with an empty `skipped` one,
  losing the collected rows. It now writes nothing unless the row is already `skipped`.

## Open gaps

- Add the `watchdog` scope to the admin web settings screen.
- Not tried against a running stack.
- The build was not run.
