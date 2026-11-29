# QA evidence - files-page-speed

Batch: files-page-speed
Date: 2026-11-29
Commits: the fix(files) commit that adds this record
Verdict: DONE

Owner request: "do stress testing and big sizes on files page check why it is slow very slow".

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                                                                       |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Failing first, then green: Files page upload spec, five repository specs (list and details omit bytes and text, marker query), five stream and staging specs, two streaming download specs. `npx vitest run`: claw-file-service 91 files, 1331 passed; claw-frontend `src/hooks/files` 71 passed                         |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | claw-file-service and claw-frontend `tsc --noEmit` exit 0; root eslint `--max-warnings 0` on changed TS files exit 0; prettier check on changed files                                                                                                                                                                    |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | Live node requests: internal routes 5/5 from inside the container (ingestion state, content with and without bytes, metadata-internal without bytes or text, download-internal). Log: `downloadFile: completed ... filename="qa-size-50mb-1795934176462.txt", bytes=52428800`                                            |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | PASS           | Headless, 14/14: 390x844 with upload capped at 1.5 MB/s, a 49 MB text went up in 25 pieces in 51 s with a moving progress bar (`ui-upload-progress-390.png`, `ui-upload-done-390.png`); 1280x900, a 40 MB MP4 in 22 pieces in 4 s; no whole-file request, largest list reply 69 KB, no sideways scroll, 0 console errors |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | `scripts/qa/stress-files.mjs` (committed here) before and after; `live-files-response-size.mjs` 18/18; `live-chat-video-follow-up.mjs` 4/4; real-database video status check 3/3 (processing, failed, completed in list, details and filter)                                                                             |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No route, permission or plan change; the owner checks on list, details and download are untouched and still covered by specs                                                                                                                                                                                             |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No markup or style change: the upload zone and file cards are the same; the new upload path was checked at 390 and 1280 wide                                                                                                                                                                                             |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | On a slow phone connection: picked a 49 MB file, watched the progress bar, got the "File uploaded" message, saw the new row while it processed                                                                                                                                                                           |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Owner asked for stress testing with big sizes and why the Files page is slow. Causes found and fixed (below). Waiting audio and video rows still show processing or failed; a reader leaving mid-download only logs a warning; a missing file still fails before any byte is sent                                        |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | No price, quota, size limit or user-facing copy changed; the upload limit stays 50 MB                                                                                                                                                                                                                                    |
| L11  | Regression (neighbouring features still work)                           | PASS           | Full claw-file-service suite 1331 passed; chat read an attached video end to end (4/4); both internal callers of metadata-internal read only name, type, size and owner (checked in their schemas); 50 MB download exact                                                                                                 |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | `npm run security:check`: 7 PASS, 0 FAIL, 0 SKIPPED. Streaming keeps the storage-root path check; archive entries are now read only from the staging folder (spec refuses other paths); metadata-internal returns less                                                                                                   |
| L13  | Performance and accessibility                                           | PASS           | Same stress test before and after. List with 30 users at once: p95 8192 ms to 151 ms; peak memory 4967 MiB to 402 MiB. List during six 45 MB downloads: p95 5305 ms to 122 ms, 35 to 871 replies. List during six 45 MB uploads: p95 8372 ms to 449 ms. No restarts, no out-of-memory, every request 200 or 201          |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No new or changed string                                                                                                                                                                                                                                                                                                 |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | rules/07 item 9, claw-file-service and claw-frontend CLAUDE.md, file service guide, change note; security:check read code-scanning, Dependabot and secret alerts: 0 open                                                                                                                                                 |

## Findings

1. The list and file details loaded every file's full text from the database, then dropped it. A text
   upload is stored whole, so one page could be 360 MB to answer 10 KB (fixed).
2. Downloads read the whole file into memory before sending it (fixed: streamed from disk).
3. The Files page sent each file as one request that outlived the 30 s timeout on slow phones (fixed:
   the chunked upload the chat uses).
4. The chat readiness poll and two internal routes loaded the stored bytes and chunks they never sent
   (fixed).
5. A first guess that bigger read sizes would speed downloads showed no difference, so it was removed.

## Open gaps

- Six 45 MB uploads at once still reach about 1.5 GB of memory while the service joins the pieces.
- In the stress run six downloads took 5.3 s instead of 2.3 s because the list was answering 25 times
  more requests beside them; with nothing else running they finish in 1.6 s.
- Production proof needs the deploy.
