# QA evidence - thread-sensitive-details

Batch: thread-sensitive-details
Date: 2026-11-29
Commits: the feat(threads) commit that adds this record
Verdict: DONE

Owner request: an incident article with a public bank account was held by the sensitive-details scan with no way out
but editing. Wanted: explicit consent then publish, or automatic masking of only that part, auto-approved (ADR-236).

| Lane | What                                                                    | Status | Evidence or reason                                                                                                                                                                                                                  |
| ---- | ----------------------------------------------------------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS   | New spans, redaction, consent, resolution and notice tests (written first); full threads 141 files / 1213, frontend `thread i18n` 201 / 3255                                                                                        |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS   | threads and frontend typecheck 0; root eslint 0 on threads files, frontend eslint 0 on its files; prettier applied; hooks build                                                                                                     |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS   | `live-thread-safety-resolution.mjs` 7/7; log `safety resolution: publication=<id> action=CONSENT consented=1`                                                                                                                       |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | PASS   | Headless: 1280, 768, 390 and 844x390: keep disabled until ticked, hide clears the warning and the stored text is masked, 0 px overflow, 0 console errors; `ui-thread-safety-*.png` in the scratchpad                                |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS   | `scripts/qa/live-thread-safety-resolution.mjs` committed here and run                                                                                                                                                               |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS   | A new FREE user gets 404 on the admin Thread's state, review, edit, publish and safety-resolution (5/5). A resolution that needs a review uses the owner's own Threads allowance                                                    |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | PASS   | Four sizes above including landscape; the notice uses logical spacing and `dir="auto"` quotes; Arabic copy added                                                                                                                    |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS   | Blocked donation IBAN: hide, one tap, approved, only the account masked; or tick and keep, approved as written; publish stays a separate button                                                                                     |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS   | Card, secret and ID never consentable; a value in a source link answers a clear message; a never-reviewed edit still goes through review; a changed draft is refused                                                                |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS   | Auto-approval costs nothing (no model call); the review path keeps its cost and a 0.50 USD cap; copy states what is masked and what can never be published                                                                          |
| L11  | Regression (neighbouring features still work)                           | PASS   | All existing safety, lifecycle, publish and Board specs pass; the blocked-notice behaviour on old replies is unchanged (no buttons)                                                                                                 |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS   | Owner-scoped reads and writes (L06); strict DTO needs `acknowledged: true`; only hashes stored; no value logged; consent never covers cards, IDs or secrets even if a hash is stored (spec); `npm run security:check` before commit |
| L13  | Performance and accessibility                                           | PASS   | Linear regex scans as before; labelled checkbox, buttons 44 px tall on touch, alert region holds only the finding text                                                                                                              |
| L14  | i18n (13 locales, RTL)                                                  | PASS   | Ten strings in all 13 locales with types; the old "remove these passages" hint rewritten in all 13                                                                                                                                  |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS   | ADR-236 and index, threads and frontend notes, service guide, change note; security:check reads GitHub alerts (0 open); the previous push's CI and release succeeded                                                                |

## Findings

1. The old warning text said the draft could only be published after removing the passages. Rewritten.

## Open gaps

- IBANs written with spaces are not detected by the scan at all (existing behaviour).
- Production proof needs the deploy.
