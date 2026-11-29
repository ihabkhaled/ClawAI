# QA evidence - lean-file-responses

Batch: lean-file-responses
Date: 2026-11-29
Commits: the fix(files) commit that adds this record
Verdict: DONE

Owner report (phone screenshots): "Could not load your files" and endless loading in the file picker while
the phone downloaded 1.5-5 MB/s. Production nginx: `GET /api/v1/files` 200 with 41-113 MB per reply.
Owner: lists must not send full files; attaching a saved file must only reference it; test 30/40/50 MB;
fix it across the system, Files page included.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | New owner-view, chunk-preview and four list `omit` specs, plus chat tile and archive cases; `npx vitest run`: file 1319, frontend 10835, file-generation 228, memory 158, research 1166, workspace 1398                           |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | file, frontend, file-generation, memory, research, workspace typecheck 0; root eslint `--max-warnings 0` on changed files                                                                                                         |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | Reproduced before the fix: with one 5 MB file the list was 14,291 KB and one file 17,276 KB; after: list 68 KB with 5+30+40+50 MB files, details and delete 0.5 KB                                                                |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | PASS           | Headless at 390x844 and 1280x900 with a real 29 MB PNG, 43 MB MP4 and 49 MB text: + menu and library load, "Attach 3" downloads no large file, all file requests 236 KB, Files page 150 KB, no sideways scroll, no console errors |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | `scripts/qa/live-files-response-size.mjs` 18/18 committed here (5/30/40/50 MB, chunked upload, exact 50 MB download)                                                                                                              |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No route or permission change; ownership checks unchanged and still covered                                                                                                                                                       |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No layout change; tiles reuse the existing file cards, checked at 390 and 1280                                                                                                                                                    |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | Opened +, browsed every tab, attached three large saved files, opened Files: instant, no full downloads                                                                                                                           |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Large images show name and size; unknown-detail files download nothing until tapped; huge text viewer shows the first 200,000 characters and says so                                                                              |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | No price or limit change; the "first part" note reuses an existing translated string                                                                                                                                              |
| L11  | Regression (neighbouring features still work)                           | PASS           | Full suites above; chat-service reads unchanged internal routes; extension uses only ids from upload                                                                                                                              |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | Responses carry less data than before; owner checks unchanged; `npm run security:check` before commit                                                                                                                             |
| L13  | Performance and accessibility                                           | PASS           | 50 MB: list 289 ms / 68 KB, details 169 ms / 0.5 KB; downloads no longer read the stored base64 from the database                                                                                                                 |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No new string (existing `chat.attachment.previewTruncated` reused)                                                                                                                                                                |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | rules/07 item 9, six service notes, file guide, change note; security:check reads GitHub alerts                                                                                                                                   |

## Findings

1. A processed video showed an "Archive" badge on the Files page (fixed, spec added).
2. The same pattern existed in file generation (fixed), context pack versions, fetch jobs and webhooks (fixed).

## Open gaps

- Left as they are because the UI uses them or they are bounded: agent command output, research run list,
  workspace object list text (feeds workflow prompts), prompt library bodies.
- Production proof needs the deploy.
