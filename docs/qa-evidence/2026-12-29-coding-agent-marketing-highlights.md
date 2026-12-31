# QA evidence - coding-agent-marketing-highlights

Batch: coding-agent-marketing-highlights
Date: 2026-12-29
Commits: 85d51a7f18 (highlights); the media and video change is the next commit
Verdict: PARTIAL

Local stack only (https://claw.local, dev server in Docker), headless. Production was not touched.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                           |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | vitest src/components/marketing src/constants: 90 files, 2154 tests passed                                                                                   |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_RUN        | tsc --noEmit exit 0, oxlint and prettier clean; the production build was not run                                                                             |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | static marketing page, no API change; curl of https://claw.local/coding-agent answered 200                                                                   |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | PASS           | headless Chromium, en and ar, light and dark: 16 runs, 200, no console errors, no failed requests, one h1, 2 images with alt; screenshots/coding-agent-*.png |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no e2e spec was run for this page                                                                                                                            |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | public page, signed out, same for every role and plan                                                                                                        |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | PASS           | 1440x900, 768x1024, 390x844, 844x390 in en and ar (rtl): horizontal overflow 0 in all                                                                        |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | the section shows three highlights and two screenshots that load, on desktop and phone (screenshots read)                                                    |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | copy now says every desktop action still asks in Bypass, matching the extension CHANGELOG and docs/SECURITY.md                                               |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | Bypass claim corrected in 13 locales; no 1.98 left in the rendered page                                                                                      |
| L11  | Regression (neighbouring features still work)                           | PASS           | same 90 marketing and constants spec files passed; the install page was not opened in a browser                                                              |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | npm run security:check: 7 PASS, 0 FAIL, 0 SKIPPED; static text and two local images with invented data                                                       |
| L13  | Performance and accessibility                                           | PASS           | Lighthouse on the dev server: desktop 1.00 in all four; mobile performance 0.89, accessibility 1, best practices 1, SEO 1                                    |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | all 13 locales answered 200 at 390px with 3 highlights and overflow 0; ar and fa are rtl                                                                     |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | docs/features/coding-agent/marketing-screenshots.md exists; nothing is pushed, so GitHub checks cannot be read                                               |

## Findings

- The Bypass highlight said single desktop actions do not ask. Wrong since the extension fix; corrected in all 13 locales.
- Screenshots show the English panel in every locale; this is documented.
- Lighthouse printed source-map warnings for dev-server chunks.

## Open gaps

- L02 production build: CI, at push.
- L05 e2e: no spec run; lead decides.
- L15 GitHub checks: lead, after the push.

## Second change: new media and demo videos (overview page)

- Two screenshots replaced with the redesigned panel; two videos with posters added, copy in 13 locales.
- Headless run, en and ar, light and dark, 1440, 390 and 844x390: both videos play, muted, with controls and a label,
  nothing fetched before play, overflow 0, no console errors. Screenshots coding-agent-videos-*.png.
- The 16-run page check was repeated with the new images: 200, no console errors, overflow 0.
- tsc exit 0, oxlint clean, prettier clean with --end-of-line auto, the 90 marketing and constants spec files passed.
- Lighthouse was not repeated after the videos.
- The code was written by the ClawAI agent (DeepSeek V4.1 Flash) and reviewed; its own tsc step hung and was stopped.
- Install page tour video added by the ClawAI agent after the window was relaunched: same headless run on
  /coding-agent/install (en and ar, 1440, 390, 844x390): plays, muted, controls, label, nothing fetched before play,
  overflow 0, no console errors. tsc, oxlint, prettier and 2154 tests passed again.
- Seen while driving: in a development host after a window reload, "Connect to ClawAI" left the chat panel blank
  (ERR_BLOCKED_BY_CLIENT on the webview page). A relaunch with the installed extension was signed in and worked, so it
  is not shown to be a user bug.
- GitHub for 85d51a7f18: Lighthouse, ai-native-os and wiki succeeded; CI was cancelled; CodeQL was still running.
