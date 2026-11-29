# QA evidence - live-context-export-and-thread-review

Batch: live-context-export-and-thread-review
Date: 2026-11-29
Commits: the feat(live) and fix(threads) commits that add this record
Verdict: DONE

Two owner requests. Live & Videos: an export carries summary, context and research, highlights and captions, and
each analysis gets a researched context card (hundreds of keywords, explained terms, cited facts). Threads
(production bug, phone screenshots): after "Submit revision for review" the Thread stayed "generating" and every
submit failed. Production proof before the fix: the review job reached `READY_FOR_REVIEW` at 02:25:38, the page's
last status poll was 02:25:02, the revision row stayed `PENDING`, and three later `POST .../revisions` answered 409.

| Lane | What                                                                    | Status | Evidence or reason                                                                                                                                                                                                                                                                                                                                                |
| ---- | ----------------------------------------------------------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS   | Written first and seen failing for the Threads bug (6/6 red). Full suites on the final tree: live 99 files / 953, threads 139 / 1198, file-generation 21 / 228, frontend `live thread i18n` 239 / 3543                                                                                                                                                            |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS   | typecheck exit 0 for live, threads, frontend; `eslint --max-warnings=0` clean on every changed TS file; prettier applied. The commit and push hooks run the affected build                                                                                                                                                                                        |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS   | `live-context-export.mjs` 7/7 in English and Arabic; log `context: run=... keywords=97 queries=12 sources=20 facts=15`. `live-thread-unwatched-review.mjs` 4/4 through the owner API against the local database                                                                                                                                                   |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | PASS   | Headless Playwright (no window). Context card: en 1280 and 768, ar 390 and 844x390, 0 console errors, 0 px sideways overflow. Thread review page with a stuck edit at 1280, 768, 390, 844x390: opening the page closed it, 0 console errors. Screenshots `ui-context-*.png`, `ui-thread-review-*.png` in the session scratchpad                                   |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS   | `scripts/qa/live-context-export.mjs` and `scripts/qa/live-thread-unwatched-review.mjs` are committed here and were run; existing `live-authz-check.mjs` 13/13                                                                                                                                                                                                     |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS   | A new FREE user: another user's live events, export, stream and delete all 404 or 403 (13/13); on the admin's Thread, owner state, review state, new revision and publish all 404 (4/4). The context card uses no user credit on any plan                                                                                                                         |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | PASS   | 1280, 768, 390 portrait and 844x390 landscape; Arabic card content right to left                                                                                                                                                                                                                                                                                  |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS   | A real talk summarized as a viewer: the card arrived in 77 s with topic, background, terms, 15 cited facts, 20 sources and 97 keywords (118 on another run); the three exports held summary, context, highlights and captions with video positions. Thread: opening the stuck draft's page unsticks it, and the next submit is accepted                           |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS   | Keywords come from the speech and from the pages read; a fact without a real source number is dropped; a silent or very short video costs nothing. Thread edge cases: job still running (coded message, page follows it), job gone (closed as failed), service down (stays pending, page loads)                                                                   |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS   | The context is platform-paid and bounded by policy `contextBrief` (queries 12, depth 3, one rewrite per 900 s on live streams); at depth 3 a rewrite costs about four Google searches, recorded in the service guide. Viewer billing unchanged. Thread edit review cost unchanged: no new model call                                                              |
| L11  | Regression (neighbouring features still work)                           | PASS   | Full live and threads suites; summary, report and highlight cards still arrive in the live runs; publish, unpublish and safety-block specs pass                                                                                                                                                                                                                   |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS   | Pages and speech are delimited untrusted data; a link or markup the source text lacked rejects the brief; HTML entities are decoded only when harmless (never angle brackets); caption SQL is parameterised and runs after the ownership check; the new repository query is owner-scoped. IDOR runs in L06. `npm run security:check` 7 PASS 0 FAIL, 0 open alerts |
| L13  | Performance and accessibility                                           | PASS   | Export captions capped at 20,000 and PDF text at 600,000 characters; research runs beside the summary job; the lease heartbeat is one update per 5 s only during end-of-run work. The card kind is text, not colour alone                                                                                                                                         |
| L14  | i18n (13 locales, RTL)                                                  | PASS   | `live.card.kindContext` and `chat.threadProgress.startError.revisionInProgress` in all 13 locales with types; export and card headings in 13 languages; Arabic checked live (headings, card, captions, PDF)                                                                                                                                                       |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS   | live, threads, frontend and file-generation workspace notes, service guides, filegen API reference, ADR-221 addendum, two change notes; main CI, Release and CodeQL green before the push; 0 open code-scanning, Dependabot and secret alerts                                                                                                                     |

## Findings

1. The context research sent workflow `SEARCH_FETCH`, which research-service does not have: a silent 400 and a card
   with no sources. Fixed; a contract spec reads research-service's enum.
2. The end of a run renewed its 15 s lease only once per loop pass. Research made the last pass longer, a second
   worker claimed the run and the context was lost. The worker now renews during end-of-run work.
3. A video summary's export printed the clock time of the processing instead of the position in the video. Fixed.
4. First live run: 25 keywords and 3 facts. Prompts widened and keywords also taken from the pages read: 97 to 118
   keywords, 15 facts.
5. Threads: the review verdict was saved only by the browser's poll; the review id lived only in React state. Fixed
   on the server and in the page.
6. Threads: a closed review whose job was gone still answered 404 on its status route. Found by the live check, fixed.
7. Local dev only: an old live image had no `yt-dlp`, so every platform read as unavailable. Rebuilt.

## Open gaps

- Production proof needs the deploy (checked right after it).
- Not in this batch: the in-app history dialog still shows clock times for a video summary's cards.
- Queued owner requests, not in this batch: consent or auto-redaction for a public bank account in a Thread,
  multi-language Thread research, deeper chat attachment analysis.
