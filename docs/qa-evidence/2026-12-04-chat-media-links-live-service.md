# QA evidence - chat-media-links-live-service

Batch: chat-media-links-live-service
Date: 2026-12-04
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

Scope: the live-service half of chat link analysis (ADR-271): `modules/media-links`, `ServiceTokenGuard`, the
optional policy key `chatMediaLinksEnabled`. The chat-service caller and the frontend texts are other batches.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `npx vitest run src/modules/media-links src/modules/policy src/modules/access/__tests__/route-gates.spec.ts src/app` in claw-live-service: 11 files, 194 tests passed. The policy-switch and route-gate cases were seen failing first                                                                                                                                                                                                                              |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | claw-live-service `npm run typecheck` 0 errors, `eslint --max-warnings 0` on every changed file exit 0, `npm run build` exit 0                                                                                                                                                                                                                                                                                                                                     |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | Tester retest, 2026-12-04, rebuilt local stack. First pass: token, SSRF and body checks refused, nginx variants 404, daily caps. Retest with a wrapper that fails every `--load-info-json` run: log `captions could not be read (UNAVAILABLE)`, describe counted, no fetch                                                                                                                                                                                         |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | PASS           | Tester, 2026-12-04, rebuilt local stack through https://claw.local, throw-away accounts. Reached through the chat UI (caller record screenshots)                                                                                                                                                                                                                                                                                                                   |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | Tester, 2026-12-04, rebuilt local stack through https://claw.local, throw-away accounts. No e2e spec reaches these routes                                                                                                                                                                                                                                                                                                                                          |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | The routes take no user token: only the inter-service token opens them (user bearer, wrong and missing token are 401 in `media-links.http.spec.ts`). Plan limits are decided by the chat caller and passed as `maxDurationSeconds`                                                                                                                                                                                                                                 |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No UI in this batch                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | Tester retest, 2026-12-04, rebuilt local stack. Public video read and downloaded, picture post fetched, Vimeo and Reddit refused, daily caps; unread captions kept title and description and nothing was downloaded                                                                                                                                                                                                                                                |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | HTTP specs: captions and text without download, image and text posts with null duration, live, too long, unknown length, too large, blocked and private answers, off-registry links with no network request, kill switch, daily caps                                                                                                                                                                                                                               |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | Tester, 2026-12-04, rebuilt local stack through https://claw.local, throw-away accounts. One transcription charge per downloaded video; files stored and scanned (`runAllChecks`)                                                                                                                                                                                                                                                                                  |
| L11  | Regression (neighbouring features still work)                           | PASS           | `npx vitest run` in claw-live-service (before the last two media-links-only edits): 268 files passed, 16 skipped; 4226 tests passed, 239 skipped                                                                                                                                                                                                                                                                                                                   |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | `npm run security:check`: 7 PASS, 0 FAIL, 0 SKIPPED. `node --test tools/__tests__/upload-entry-points-scanned.test.mjs internal-controllers-guarded.test.mjs`: 112 passed. HTTP specs: private and spoofed hosts, credentials in URL, argument injection, caption keys, hostile captions, huge metadata, thumbnail addresses, egress refusal, path outside the run folder, scan verdicts before ffmpeg, concurrency and caps. A real ClamAV EICAR run was not done |
| L13  | Performance and accessibility                                           | NOT_RUN        | Tester, 2026-12-04, rebuilt local stack through https://claw.local, throw-away accounts. No load run. Seen once: `captions could not be read (TIMEOUT)` (10 s limit), so a captioned video was treated as uncaptioned and downloaded                                                                                                                                                                                                                               |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | live-service returns codes only, no user-facing text                                                                                                                                                                                                                                                                                                                                                                                                               |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | ADR-271 and its index row, amendment lines in ADR-243 and ADR-251, live-service CLAUDE.md, service-guide-live, context/upload-entry-points.md row 21c. Code-scanning, Dependabot and secret-scanning alerts: 0 open (security:check). Nothing pushed, so no CI run for this change                                                                                                                                                                                 |

## Findings

- yt-dlp 2026.10.26 in the dev container fails YouTube's `n` challenge; no single-file 360p format is offered. The
  existing recorded-video format `b[height<=480]/b/ba` therefore returns sound only for YouTube. Not fixed here.
- With `--quiet --no-warnings`, a `--max-filesize` skip prints nothing and exits 0, so the recorded-video mark
  `larger than max-filesize` is likely never seen. Not fixed here.

## Extension: image posts (2026-12-04)

`fetch` now also stores the one public picture of a post with no video (`durationSeconds: 0`).

- L01, L11: the new cases failed first (no image manager). `npx vitest run --maxWorkers=3` in claw-live-service: 268
  files passed, 16 skipped; 4267 tests passed, 239 skipped.
- L02: `npm run typecheck` exit 0, `eslint --max-warnings 0` on the changed files exit 0, `npm run build` exit 0.
- L03 (partial, still NOT_RUN for the route): real yt-dlp in the dev container on the public post
  `instagram.com/p/CUbHfhpswxt`, then the built `mediaLinkImageUrl` and `MediaLinkImageManager` on the host:
  `image/jpeg 399620`, same size on disk. The scan was replaced by the content sniff in that run.
- L12: HTTP specs for private addresses, redirects to private, internal, http and file targets, redirect limit, size
  cap, HTML/SVG/program/wave bytes, rejected and unavailable scans, daily cap, kill switch. `node --test` on
  upload-entry-points-scanned and internal-controllers-guarded: 114 passed. `npm run security:check`: 7 PASS, 0 FAIL.
- L15: ADR-271, live-service CLAUDE.md, service-guide-live, context/upload-entry-points.md row 21c.
- Limits: X photo posts yield no picture address; video carousels are not downloaded.

## Security review fixes (2026-12-04)

Store only with the full store timeout left, delete after a caller who left; replica slot race and per-user slots;
500 MB per user and day; captions scanned before parsing; `maxDurationSeconds: 0` is picture only.

- L01, L11: 14 new cases failed first. `npx vitest run --maxWorkers=3` in claw-live-service: 269 files passed,
  16 skipped; 4283 tests passed, 239 skipped.
- L02: typecheck exit 0, `eslint --max-warnings 0` on the changed files exit 0, build exit 0.
- L12: `node --test` on upload-entry-points-scanned, internal-controllers-guarded, service-fetch-url-guarded and
  upload-scan-cap-agree: 128 passed. The review probe `live.probe.ts`: 2 passed, burst peak 6 of 8 for 6 users,
  caption parse of hostile 2 MiB input at most 127 ms.
- L03, L04, L05, L08, L10, L13 stay NOT_RUN: no rebuilt stack. The delete route and a `text/plain` caption scan were
  not called on a real file-service.

## Money fix: unread captions are not "no captions" (2026-12-04)

Found live (L13 above): the caption run passed its 10 s limit, `describe` answered `ok: true` with an empty transcript,
and chat paid for a download and transcription of a captioned video. Any failure to read a listed track now fails the
item (`ok: false` with a code), which the chat caller never downloads. 12 s an attempt, one retry for
`TIMEOUT`/`UNAVAILABLE`, inside the unchanged 27 s describe deadline.

- L01: 11 cases failed first, then `npx vitest run src/modules/media-links --maxWorkers=3`: 3 files, 123 tests passed.
- L02: `npm run typecheck` exit 0; `eslint --max-warnings 0` and prettier on the 6 changed files exit 0.
- L09, L10: by test, not live: timeout, 429, empty run, half-written file, scan refusal and no verdict fail the item;
  a track with no words and a format that cannot be read still answer no captions.
- L11: `npx vitest run --maxWorkers=3` in claw-live-service: 269 files passed, 16 skipped; 4292 tests passed, 239 skipped.
- L12: caption bytes are still scanned before parsing; a refusal now also fails the item.
- L03, L04, L05, L08, L13: NOT_RUN for this fix: containers were not rebuilt (shared tree).
- Cost of the fix: a question about what is seen in that video is not served until the captions can be read.

Follow-up, same day: such an item now also carries `description` (probe text, empty transcript) for every caption
failure, scan refusal included (title and description never came from the caption bytes, which stay unparsed). Chat
side: see the caller record.

- L01: 3 live cases failed first, then media-links 124 passed.
- L02: shared-types build; typecheck, `eslint --max-warnings 0` and prettier on the changed files clean.
- L11: live-service 269 files passed, 16 skipped; 4293 tests passed, 239 skipped.
- L12: `node --test` upload-entry-points-scanned and internal-controllers-guarded: 115 passed.

## Open gaps

L03, L04, L05, L08, L10, L13: the tester closes them after rebuilding live-service, chat-service and the frontend.

After the tester retest (2026-12-04): L05, L13 not run. The unread-captions fix is now walked live (L03, L08).
