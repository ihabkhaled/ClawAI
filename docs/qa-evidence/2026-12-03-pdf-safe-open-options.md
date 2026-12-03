# QA evidence - pdf-safe-open-options

Batch: pdf-safe-open-options
Date: 2026-12-03
Commits: (fill in after committing)
Verdict: PARTIAL

Change: every PDF is opened with `isEvalSupported: false`, `enableXfa: false`, `useWorkerFetch: false`
(`apps/claw-file-service/src/common/constants/pdf-parser.constants.ts`), in both openers of
`pdf-parser.utility.ts` and in the one PDF read of `scripts/qa-lab/file-pentest.mjs`.

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                                                                                                                       |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Written first: before the fix 2 failed, 24 passed (options missing; pdf.js compiled a function from the document). After: `vitest run src/common/utilities/__tests__/pdf-parser` 3 files, 26 tests passed; `vitest run src/common src/modules/files` 115 files, 1652 tests passed.                                                                                       |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `npm run typecheck` (claw-file-service) clean; `eslint --max-warnings 0` on the 4 TypeScript files exit 0; prettier clean (`--end-of-line auto`); the dev container rebuilt and logged "Nest application successfully started". `file-pentest.mjs`: `node --check` only; its eslint `no-undef` and prettier differences exist at HEAD and `.mjs` is outside lint-staged. |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | Local stack through nginx (Node fetch script, not curl): `POST /api/v1/files/extract-text` 201 for 5 PDFs (1, 1, 4, 1, 2 pages), encrypted one 500; upload of the 4-page PDF 201, ingestion COMPLETED, last chapter present, delete 200 then 404. Log: `extractTextFromPdf: extracted 140 chars from 4 of 4 pages`, `extractPdfText: ... chars=140 isScanned=false`.     |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No UI change: the web app has no PDF library and hands a PDF to the browser's own viewer.                                                                                                                                                                                                                                                                                |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | `scripts/qa-lab/file-pentest.mjs` (edited line) needs a lab admin run with exports; not run. The new real-PDF spec is in L01.                                                                                                                                                                                                                                            |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No route, guard, permission or plan check changed; the options sit below all of them.                                                                                                                                                                                                                                                                                    |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No UI or layout changed.                                                                                                                                                                                                                                                                                                                                                 |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | Attach-a-PDF path walked over the API (L03): the text of an uploaded PDF reaches its chunks as before.                                                                                                                                                                                                                                                                   |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Text and rendered pixels identical with and without the options on 5 real PDFs (4 printed by headless Chromium, 1 made with pdf-lib: `sameText=true samePixels=true`); the compiled utility in the dev container read and rendered all 5; a password-protected PDF fails with the same `PasswordException` as before.                                                    |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | No money, limit or user-facing copy.                                                                                                                                                                                                                                                                                                                                     |
| L11  | Regression (neighbouring features still work)                           | PASS           | The 1652 tests of L01 cover upload processing, scanned-PDF OCR fallback and extract-text.                                                                                                                                                                                                                                                                                |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | `npm run security:check`: 7 PASS, 0 FAIL, 0 SKIPPED, 1 INFO. Threat (code built from a hostile document): the spec wraps the global `Function` constructor to count calls; pdf.js defaults compile the PDF's PostScript function, `renderPdfPages` compiles 0 and draws the same picture. No XFA, no CMap/font/WASM URL, no worker fetch.                                |
| L13  | Performance and accessibility                                           | NOT_RUN        | Not benchmarked. PostScript functions are now interpreted instead of compiled, which can slow drawing a page that uses many (only the scanned-PDF render path; page cap unchanged).                                                                                                                                                                                      |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No user-facing string added or changed.                                                                                                                                                                                                                                                                                                                                  |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Updated: service-guide-file.md, claw-file-service CLAUDE.md, ADR-262 "Not covered". `knowledge:build`, `docs:check` and GitHub gates are the lead's, once.                                                                                                                                                                                                               |

## Findings

- OPEN, existing behaviour, not changed here: `POST /files/extract-text` answers **500** for a password-protected PDF
  (`GlobalExceptionFilter Unhandled exception: No password given`). `FilesService.extractText`
  (`files.service.ts`, the `extractTextFromPdf` call near line 1040) has no mapping for `PasswordException`. Smallest fix:
  map it to a 422 with its own code.
- OPEN, existing behaviour: Arabic and Hindi text of a Chromium-printed PDF extracts in presentation forms or with
  broken clusters, identically before and after.
- No CMap URL is configured (before and after), so a PDF using a predefined CJK CMap without ToUnicode is not expected
  to read; not tested.

## Open gaps

- L05 NOT_RUN: file-pentest lab script, whoever next runs the file lab.
- L13 NOT_RUN: no render benchmark.
- L15 NOT_RUN: knowledge:build, docs:check, GitHub gates: the lead at the end.
