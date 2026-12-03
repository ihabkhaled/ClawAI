# QA evidence - translation-review-ja-ru-zh

Batch: translation-review-ja-ru-zh
Date: 2026-12-03
Commits: (fill in after committing)
Verdict: PARTIAL

Review of the ja, ru and zh strings added or changed since `0d1371e9d~1`. Four wording fixes, no key,
placeholder or component change.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                       |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `npx vitest run src/lib/i18n --maxWorkers=3`: Test Files 48 passed (48), Tests 1709 passed (1709)                                                                                                                        |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `npm run typecheck` in apps/claw-frontend: exit 0; `eslint --max-warnings 0` on the 4 changed files: exit 0; prettier output differs from the files only by CRLF line endings; build not run, only string values changed |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | string values in the frontend dictionaries only, no endpoint changed                                                                                                                                                     |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | four string values changed; no page was opened in this review                                                                                                                                                            |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no e2e spec was run for a wording-only review                                                                                                                                                                            |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no permission, plan or gate is touched                                                                                                                                                                                   |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | layout was not viewed; ja, ru and zh are left-to-right and the changed strings are about the same length as before                                                                                                       |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs a native speaker reading the screens in ja, ru and zh                                                                                                                                                              |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | every added or changed ja, ru and zh hunk of main, highlights, live, media-ui, narration, research-notice and code-labels files was read against English; four errors fixed                                              |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | the changed strings carry no price, limit or claim; the upload-space message keeps the English meaning                                                                                                                   |
| L11  | Regression (neighbouring features still work)                           | PASS           | same i18n suite, 1709 tests passed; parity script over ja, ru, zh: 9633 main and 572 highlights keys each, 0 missing, 0 placeholder differences                                                                          |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_APPLICABLE | static dictionary text only, no input, markup, secret or access path; `npm run security:check` is left to the lead's batch gate                                                                                          |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | no code, bundle structure or markup changed                                                                                                                                                                              |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | no key added or removed; ja, ru, zh placeholders match English; the other locales are reviewed by other agents                                                                                                           |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | no doc is made stale by wording fixes; nothing is committed or pushed, so no GitHub gate exists yet                                                                                                                      |

## Findings

- ja `highlights.admin.pageNumber` read as "{page} pages" instead of "page {page}".
- ru `codeLabels.messageDetails.fallbackProvider` used a different word for "provider" than the rest of the screen.
- ru `researchNotice.page.secrets` used the wrong preposition.
- ru `highlights.errors.uploadSpaceLimit` called a job by a different word than the rest of Highlight Studio.

## Open gaps

- L04, L07, L08: screens not viewed and not read by a native speaker; owner or a native reviewer.
- L05: not run; the lead's batch gate or CI.
- L15: the lead commits, pushes and reads the GitHub gates.
