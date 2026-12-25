# QA evidence - video-director-refusal-and-plan-input

Batch: Release 2 - drawn video voice and pictures, video director choice and no-credit price, refused media cost (content pre-check), plan input limit
Date: 2026-12-25
Commits: the commit that adds this record
Verdict: PARTIAL

Snapshot tested: main folder at af2e8844c7 plus uncommitted work, copied 00:27 UTC into a Linux container (Node 26.15.1,
fresh `npm ci`, shared packages built, Prisma clients generated). The tree kept changing afterwards: repeat on the final
tree. Full report: `.clawai-lab/research/waves/reports/w4-integration.md`.

| Lane | What                                                                    | Status  | Evidence or reason                                                                                                                                                                                                                                                                                                                     |
| ---- | ----------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS    | image-service 1326 of 1326, shared-convert 111 of 111, frontend related 11570 of 11570, chat access-control and plan-gate 198 of 198. convert-worker 1482 passed, 47 skipped, 1 failed: `worker-server.spec.ts:433`, which fails the same way on clean df91ed6cb8 in this container. The one chat-service failure belongs to Release 1 |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS    | typecheck and lint exit 0; `npm run build` exit 0 for chat, image, convert-worker, shared-convert and frontend on the rebased tree                                                                                                                                                                                                     |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN | Live lane stays open until after the deploy; new `POST /api/v1/internal/content-check`, director choice and plan input were never called on a running stack                                                                                                                                                                            |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN | Live lane stays open until after the deploy; video card notices and the priced no-credit reply were not viewed                                                                                                                                                                                                                         |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN | No e2e spec was run for the video director, refusal or plan input changes                                                                                                                                                                                                                                                              |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN | Free and paid rules of Start, voice and plan input are covered by specs only, no signed-in walk per plan                                                                                                                                                                                                                               |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN | New video-project texts (13 languages) were not viewed at any width or in Arabic                                                                                                                                                                                                                                                       |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN | Needs the deployed build: one drawn video with voice, one refused picture edit, one long Pro turn                                                                                                                                                                                                                                      |
| L09  | Product verification (it does what the owner asked, edge cases decided) | NOT_RUN | Only local renders of fixed storyboards (`screens/w4-drawn-coffee.png`, `-arabic.png`, `-noicons.png`, from w4-drawn); no real director model, no voice heard                                                                                                                                                                          |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_RUN | No paid call and no live ledger. A known open point exists in the cost limit; see the internal report                                                                                                                                                                                                                                  |
| L11  | Regression (neighbouring features still work)                           | PASS    | Full suites with coverage: image-service 130 files, chat-service 723 of 724 files (the one failure is Release 1), convert-worker 55 of 56 files (the one failure also on df91ed6cb8), shared-convert 8 files                                                                                                                           |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS    | `npm run security:check` 3 PASS 0 FAIL 4 SKIPPED in the container; skipped four run on the host: osv-scanner "No issues found", gh open alerts 0 in all three kinds. `upload-entry-points-scanned` 78 of 78 with the content-check route listed. No live abuse trial                                                                   |
| L13  | Performance and accessibility                                           | NOT_RUN | Director call count, render time and prompt assembly timing were not measured; no accessibility pass                                                                                                                                                                                                                                   |
| L14  | i18n (13 locales, RTL)                                                  | PASS    | Frontend related run: 57 i18n/locale spec files, 3775 tests passed, includes the new video-project keys. Visual RTL is open under L07                                                                                                                                                                                                  |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN | `knowledge:check` in the copy exits 1 (generated files stale); `inventory.snapshot.json` for the new route not confirmed; nothing pushed, so no GitHub run exists                                                                                                                                                                      |

## Findings

1. The earlier 87 failures in access-control and plan-gate were the container's old shared packages: with fresh builds, 198 of 198 pass.
2. Deploy order (w4-review-video): a new chat with an old image-service refuses drawn videos. Ship worker, file, image first, then chat.
3. Skipped: 44 `pdf-engine.spec.ts` and 3 `locked.spec.ts` in convert-worker (qpdf, poppler, 7zz, ffmpeg absent), 9 in chat `deep-research-surfaces.service.spec.ts`.
4. Chat pack alone (2026-12-25, Linux clone at a7bc70029 with step 1 folders overlaid): `tsc` exit 0, 323 related spec
   files and 9298 tests passed, 9 skipped, oxlint 0 errors. Same without the director hunk of `chat-execution.manager.ts`
   (322 files, 9294 passed).
5. The vendor tool part of the plan input room (`vendor-tools.manager.ts`) is not in the chat pack: until it lands, a
   vendor tool's fee still counts as prompt tokens, so the long question seen live on 1.336.0 is not fixed by it.

6. Money (review w5 point 4), proven by `__tests__/video-director-money.spec.ts` through the real managers. Before the fix
   a hand-picked model was held and charged for a storyboard on requests answered NO_CREDIT, FREE_USED, PLATFORM_CAP or
   FREE_NOT_ALLOWED, and a regenerate paid for a new plan that was thrown away (the first project's key came back).
   Now image-service is asked first (`POST /internal/video-projects/preflight`) and each run has its own ids.
7. Still possible: a story refused after it was written (invalid storyboard, its own words, too long for Free drawn) is
   paid. Two Compare lanes of one send still share one project.

## Open gaps

L03 to L10, L13: whoever lands the release, after the deploy. L15: lander (`knowledge:build`, inventory snapshot, read every
GitHub check). Test data: nothing was created on any live system.
