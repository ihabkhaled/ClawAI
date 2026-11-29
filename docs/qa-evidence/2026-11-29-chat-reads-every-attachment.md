# QA evidence - chat-reads-every-attachment

Batch: chat-reads-every-attachment
Date: 2026-11-29
Commits: the fix(chat) commit that adds this record
Verdict: DONE

Owner report (production, 02:17 UTC): five videos of film scenes about judgement and corruption, three images and
two documents on a text-only model were called "not directly related". Production metadata for that turn: 18,576
input tokens, 1,119 output; one video got one described frame, the other four none (`vision_helper_limit` and
`video_frames_unavailable`): the three images used three of the four shared helper slots and frames went to videos
in attachment order (6, 2, 0, 0, 0). The model's window is 1M tokens, so the size budget was not the cause.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                     |
| ---- | ----------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | 8 new or changed tests seen failing first; then 3 files / 78 pass; full chat-service 391 files / 5438 tests                                                                                                            |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | chat typecheck exit 0; root eslint `--max-warnings 0` on every changed TS file; two older warnings in touched files fixed; hooks build                                                                                 |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | `live-chat-themed-videos.mjs` on a blind model (OLLAMA deepseek-v4.1-flash): three `videoDelivery ... frameDelivery":"HELPER_OBSERVATIONS","frames":4` lines, one per clip                                             |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No frontend change: the same chips and answer rendering                                                                                                                                                                |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | `scripts/qa/live-chat-themed-videos.mjs` committed here and run, long and short variants                                                                                                                               |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | The helper plan gate is unchanged and still tested (a plan without helper vision fetches no frames and makes no paid call)                                                                                             |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No layout change                                                                                                                                                                                                       |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | Three silent clips with on-screen lines, asked about a real bridge collapse: the answer (5,426 chars) goes through each clip, quotes its line and ties it to the incident by theme. Asked for two sentences: 471 chars |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Every video gets frames; images no longer take video slots; themes weighed before "unrelated"; long unless the user asks short. More than 12 videos: the last ones say why they have no described frame                |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | Each described frame is one paid helper call as before; the most a turn can pay for rises from 4 calls to 4 images plus 12 video frames, stated in the change note and ADR-120 addendum 5                              |
| L11  | Regression (neighbouring features still work)                           | PASS           | Full chat-service suite including image helper, compare sharing, native video and judge paths                                                                                                                          |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | Attachment text stays framed as data; the new instruction is a server constant; no new route or data read; `npm run security:check` before commit                                                                      |
| L13  | Performance and accessibility                                           | PASS           | Frame descriptions run in parallel per video; one frames request per video, at most 6 timestamps (file-service accepts 8)                                                                                              |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No user-facing string changed; the instruction goes to the model                                                                                                                                                       |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | chat workspace notes, ADR-120 addendum 5, rules/42 item 25, change note; security:check reads GitHub alerts (0 open); main CI for the previous commits succeeded                                                       |

## Findings

1. Frames went to videos in order, so videos 3 to 5 got none; images shared the helper cap. Fixed (even shares,
   separate video-frame budget).
2. Nothing asked the model to analyse attachments or weigh themes. Fixed with one instruction on every surface.
3. One video had been attached twice (same file name); duplicates are not merged (open gap).

## Open gaps

- Frame observations are not stored for later turns: an earlier turn's videos come back as transcript only. The first
  answer (which now covers each file) stays in the history and memory.
- The same file attached twice still counts as two videos.
- Production proof needs the deploy.
