# QA evidence - highlight-tiktok-publishing

Batch: highlight-tiktok-publishing
Date: 2026-12-22
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status  | Evidence or reason                                                                                                                                                                      |
| ---- | ----------------------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS    | live-service 5469 passed, 263 skipped; shared-types 91; frontend highlight, TikTok, privacy, marketing and i18n 4958 (166 files); nginx node tests 128, docker edge 17, callback log 10 |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS    | tsc, oxlint and prettier clean on changed files; tunables:check and architecture:check OK                                                                                               |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN | no running TikTok app behind the API yet; routes covered by specs against a fake TikTok                                                                                                 |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN | no browser session; connecting needs the owner TikTok sign-in on a sandbox                                                                                                              |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN | no e2e spec covers the TikTok dialog                                                                                                                                                    |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS    | owner-scoped lookups and ADMIN_HIGHLIGHTS_MANAGE on the app routes covered by specs; no new permission                                                                                  |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN | no device matrix                                                                                                                                                                        |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN | owner walkthrough on a TikTok sandbox pending; it is also the review demo video                                                                                                         |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS    | owner decisions covered by specs: ClawAI holds the clip, deletes after posting, 60 minute gap, daily roll-over, clips only                                                              |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS    | no money path touched; limits are policy settings; marketing says TikTok posting is not available yet                                                                                   |
| L11  | Regression (neighbouring features still work)                           | PASS    | YouTube publishing and publish-now specs green in the full live-service run                                                                                                             |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS    | npm run security:check 7 PASS 0 FAIL 0 SKIPPED; independent review, two blockers and four defects fixed with failing-first tests; media token never logged when throttled               |
| L13  | Performance and accessibility                                           | NOT_RUN | no load or accessibility audit                                                                                                                                                          |
| L14  | i18n (13 locales, RTL)                                                  | PASS    | strings in all 13 locales, i18n specs pass; no native-speaker review                                                                                                                    |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS    | ADR-314, runbook, live and frontend CLAUDE.md, knowledge:check 72 current; GitHub gates read after push                                                                                 |

## Findings

Review: a deleted clip could still post; the daily cap reset on job delete; a stale clock; releasing could delete newer files; a kill switch failed posts; a throttled media request logged its token. All fixed. Open: never run against real TikTok; a fake-crawler refusal logs the full media path (older behaviour).

## Open gaps

L03, L04, L05, L07, L08, L13: owner and lead on the TikTok sandbox after deploy; the feature stays off until then.
