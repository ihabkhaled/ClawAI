# QA evidence - highlight-demo-video

Batch: highlight-demo-video
Date: 2026-12-01
Commits: not committed by this track (shared tree; the lead commits)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

Requirement: a demo video on the public Highlight Studio page (rules/66): the real product flow, recorded headless
(link, model picks with "Sees images", price step with the 2-hour notice, progress, finished clips with the
countdown), openly licensed footage with credit, self-hosted, poster, play on click, a text alternative in 13
locales, structured data, under 4 MB, 720p.

## The recording

- Files: `apps/claw-frontend/public/marketing/videos/highlight-studio-demo.mp4` (2,495,427 bytes, H.264, 1280x720,
  25 fps, 62.40 s, no audio track) and `highlight-studio-demo-poster.jpg` (132,470 bytes).
- One real job, nothing stubbed and no result edited: job `cmx4x1iom00fmdxo3ao4ns1sm`, throwaway Free account, source
  `youtube.com/watch?v=KRTJyDkb0EU` (NASA Science, 4:32, YouTube licence field "Creative Commons Attribution", read on
  2026-11-30), three clips, finished in 86 s. The results were filmed a few minutes later from the same job.
- Changes to what is on screen, all disclosed in the retake guide: waiting time cut out; the app shell, trial banner,
  development overlays and plan-limit lines under the link and clip fields hidden; a pointer dot added (a headless
  recording has no cursor); every clip thumbnail blurred whole by a style rule in place before the first paint (the
  credit says so in 13 locales).
- No person on screen (rules/66): 125 frames sampled at 2 per second were looked at on 11 contact sheets, plus the
  poster: no person and no person's name. The models' titles, descriptions and tags for this job name nobody, so no
  text was blurred.
- Two earlier takes were thrown away: the first showed two plan-limit lines; the second had a description naming a
  presenter, and a thumbnail showing a person. Real model spend for the three jobs: 26,159 + 26,314 + 26,137 =
  78,610 micro-USD (0.079 USD; cap 1 USD), 47 provider calls each, paid by ClawAI as Free videos.
- Product fix in the same change: the model step read "Pick 3 to 3 AI models." when the fewest and most picks are
  equal. It now reads "Pick 3 AI models." (`highlights.wizard.modelsHintExact`, plural forms in 13 locales). Seen on
  the real screen during this recording (`model hint: Pick 3 AI models.`).

## Marketing checklist (rules/66)

route PASS (`/en/features/highlight-studio` 200) - registries PASS (unchanged; review date moved to 2026-12-01) -
footer and nav, internal links NOT_APPLICABLE (unchanged) - metadata and JSON-LD PASS (`VideoObject`, `PT1M2S`,
`uploadDate` 2026-12-01, 14 hreflang links, no `noindex`) - sitemap and llms.txt PASS (`sitemaps/en/pages-1.xml`
lastmod 2026-12-01; `llms.txt` lists the URL) - IndexNow NOT_APPLICABLE (automatic after deploy) - hero or demo video
PASS - screenshots NOT_APPLICABLE (unchanged) - alt and dimensions PASS (reserved 16:9 box; poster is decorative, the
play button carries the title) - 13 locales PASS - RTL PASS - Lighthouse PASS - AdSense and claims PASS.

| Lane | What                                                                    | Status  | Evidence or reason                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ---- | ----------------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS    | New assertions written first and seen failing (video: 9 of 58; model hint: 17 of 18). Last run after every change, `vitest run src/constants src/components src/hooks/highlights src/utilities src/lib src/app`: 859 files, 10,199 tests passed                                                                                                                                                                                                                                                                  |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_RUN | Partly done: frontend typecheck with `--incremental false` exit 0; `eslint --max-warnings=0` and Prettier clean on the changed files. `next build` was not run                                                                                                                                                                                                                                                                                                                                                   |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS    | `curl -k` of the mp4: 200, 2495427 bytes (earlier take also checked: `video/mp4`, `Accept-Ranges: bytes`, immutable cache, range request 206; poster 200 `image/jpeg`; headers come from the unchanged `next.config` rule). Live log for a recorded job of this track: requestId `08939e67-1e32-4693-bd8a-6929a5c607fe`, `job cmx4w83a1007sdxo3m4o05uru created under policy 24`, 201; the shipped job `cmx4x1iom00fmdxo3ao4ns1sm` answered 201 to the recorder. Served page carries `PT1M2S` and the new credit |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | PASS    | Headless Chromium on the final files, 7 views: no mp4 request before the click and one after; Enter starts it (62.4 s, 1280 wide, no media error), the player takes focus; one `h1`, no raw keys, no console error. Video checked as 125 frames (2 per second). Model step seen reading "Pick 3 AI models." Screenshots `hl-demo/page-shots/` and `hl-demo/review/` in the session scratchpad                                                                                                                    |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN | No committed Playwright spec was run; the recording and page checks were one-off headless scripts                                                                                                                                                                                                                                                                                                                                                                                                                |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS    | The recorded flow ran as a real Free account from link to finished clips (3 picks, "ClawAI pays for this video"). Admin only switched the local policy and created the accounts. The public page needs no sign-in. No paid account was driven; no permission or route changed                                                                                                                                                                                                                                    |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | PASS    | Public page at 390x844 (en, ar), 768x1024 (en), 844x390 landscape (fa), 1280x800 (en, ar, ja): `dir=rtl` for ar and fa, horizontal overflow 0 on all, video box 16:9 (350x197 to 768x432)                                                                                                                                                                                                                                                                                                                        |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS    | Walked headless on the real UI: paste, check link, "Pick 3 AI models.", three picks from a list that marks "Sees images", clip settings, price step with the 2-hour notice, Start, progress, countdown, three clips, Copy tags shows "Copied"                                                                                                                                                                                                                                                                    |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS    | All asked scenes are in the video, with no person and no person's name on any sampled frame or the poster. Decided: a Free account, so the price step is real and carries no money figure; thumbnails blurred whole; no caption track because there is no sound; the model step shows model names (the owner asked for that step) while the page text names no model                                                                                                                                             |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS    | No price, plan limit or allowance added to the page; the plan-limit lines are off the frames. The text alternative lists only what the frames show. Spend above; `highlight_spend_reservations` with an active key for the two jobs: 0                                                                                                                                                                                                                                                                           |
| L11  | Regression (neighbouring features still work)                           | PASS    | The video registry, section and placement tests and every marketing, i18n, discovery and app test pass. The one shared change (`uploadDate` per local video) falls back to the old date for the five older videos                                                                                                                                                                                                                                                                                                |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS    | `npm run security:check` on the final tree: 7 PASS, 0 FAIL, 0 SKIPPED (gitleaks scanned the tree including the new files; its 3 skips are older videos over 5 MB). Frames: no account name or email (the script also searched the page text), no person or person's name, sign-in done in an unrecorded context. mp4 encoded with `-map_metadata -1`. JSON-LD goes through `serializeJsonLd`. No new route, host or CSP change (`media-src 'self'`)                                                              |
| L13  | Performance and accessibility                                           | PASS    | Headless Lighthouse (desktop, dev server, first take of the video; the page markup is unchanged since): en 0.94 / 1 / 1 / 1, ar 0.92 / 1 / 1 / 1 (performance, accessibility, best practices, SEO). No video byte before the click and keyboard start, both rechecked on the final files. A production-build performance run was not done. The URL was already in `lighthouserc.json`                                                                                                                            |
| L14  | i18n (13 locales, RTL)                                                  | PASS    | Video text: four new strings in 13 locales; a test requires each non-English text to differ from English and every description to credit NASA Science and CC BY. Model hint: `modelsHintExact` in 13 locales, a test walks counts 1 to 12 in each language's plural categories (Arabic and Russian forms asserted). RTL page checked in ar and fa. The hint on screen was seen in English only. No native-speaker review                                                                                         |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN | Docs done: retake guide, flagship list, SEO architecture note, frontend CLAUDE.md. `knowledge:build` is the lead's step (shared tree) and nothing is committed or pushed, so no CI run exists                                                                                                                                                                                                                                                                                                                    |

## Findings

1. Fixed before shipping: the footage carries NASA's insignia, people and photographer credits; every clip
   thumbnail is blurred whole. The first take also showed two plan-limit lines and was recorded again.
2. Fixed: the model step read "Pick 3 to 3 AI models." for a Free account. It now reads "Pick 3 AI models.".
3. Open (dev stack): under load from other jobs (load average about 75 on 22 cores; reading 34 MB of frontend source
   over the bind mount took 178 s) every page answered 500, `postcss ... deadline has elapsed`, and kept answering it
   until `.next/dev/cache` and `.next/dev/build` were removed and the container restarted.
4. Fixed before shipping: the second take had a description naming a presenter and a thumbnail showing a person
   (rules/66). Recorded again. The titles and descriptions in the shipped video are the models' own output, name
   nobody, and were not fact-checked against the footage.
5. The footage review samples 2 frames a second. Between samples, the thumbnails cannot appear unblurred (the
   style rule is in place before the first paint), and no other element on these screens shows a person.

## Cleanup

All three jobs deleted through the API (0 left), all three throwaway accounts deleted (they remain as SUSPENDED
rows, as user deletion does). Highlight policy `featureEnabled` back to `false` (version 27; this track had
published versions 24 and 26).
`claw-frontend` (dev) was restarted several times and its dev cache removed once. No other container was restarted.

## Open gaps

- L02: `next build`, the lead's push gates.
- L05: no committed Highlight e2e spec.
- L15: `knowledge:build`, commit, push and CI, by the lead.
