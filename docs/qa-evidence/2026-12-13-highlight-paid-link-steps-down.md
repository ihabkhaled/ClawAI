# QA evidence - highlight-paid-link-steps-down

Batch: highlight-paid-link-steps-down
Date: 2026-12-13
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                                 |
| ---- | ----------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `npx vitest run src/modules/highlights/gateway/__tests__/highlight-gateway-source-fetch.spec.ts src/modules/highlights/source-fetch`: 10 files passed, 1 skipped; 178 tests passed, 5 skipped. New: each miss asks one quality lower (1080, 480, 360, 360); attempts count per run |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `npx tsc --noEmit -p tsconfig.json` (live-service): exit 0; `npx eslint` on the three changed files: exit 0                                                                                                                                                                        |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | Direct vendor call for the owner's 98-minute video: `720p` answered `ok:false download.failed`; `480p` and `360p` answered `ok:true` with a link on `api.fastsaver.io`. A short video at 720p answered `ok:true`. Production logs: two 720p asks, "paid link not given"            |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | API-role gateway change, no screen changed                                                                                                                                                                                                                                         |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | production runner `prod-hl.mjs` on a TED link (admin, no upload): probe 200, estimate 200, job COMPLETED 100% through every stage in 4 minutes                                                                                                                                     |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no route or permission changed; the gateway still needs the running job's lease                                                                                                                                                                                                    |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no screen changed                                                                                                                                                                                                                                                                  |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | the owner's failed job is continued on production after the deploy                                                                                                                                                                                                                 |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | owner: "it should always try to make it up". A vendor miss now gets a lower quality instead of the same refused ask, and a continued job gets fresh attempts                                                                                                                       |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | each ask is still one counted attempt under `maxAttemptsPerJob` and the daily cap; a continue is bounded by the plan's daily job limit (continue rows count)                                                                                                                       |
| L11  | Regression (neighbouring features still work)                           | PASS           | every earlier gateway source-fetch case passes unchanged (ceiling, feature off, lease, logs never hold the signed link)                                                                                                                                                            |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | `npm run security:check`: 7 PASS, 0 FAIL, 0 SKIPPED. No new input; the counter key is the job id and a timestamp; the key file stays outside git                                                                                                                                   |
| L13  | Performance and accessibility                                           | PASS           | no extra call: the lower quality replaces the repeated ask                                                                                                                                                                                                                         |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user-facing text added                                                                                                                                                                                                                                                          |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | knowledge delta: `apps/claw-live-service/CLAUDE.md`, `docs/04-backend/service-guide-live.md`, `docs/13-adr/adr-302-highlight-paid-fetch-for-refused-youtube-links.md`, this record. `npm run tunables:check`: OK                                                                   |

## Findings

- The owner's video failed at ACQUIRE: YouTube refused our download, and the vendor refused 720p twice
  (`download.failed`), which used both paid attempts. The same video at 480p and 360p is given at once.
- The per-job count never reset, so a continued job could not ask the vendor again. It now counts per run.

## Open gaps

- L08: continue the owner's job on production after the deploy and watch ACQUIRE get the 480p file.
