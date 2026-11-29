# QA evidence - chat-video-follow-up-memory

Batch: chat-video-follow-up-memory
Date: 2026-11-29
Commits: the feat(chat) commit that adds this record
Verdict: DONE

Owner request: keep each attached video's points in chat context. A follow-up carried earlier videos as
transcript only, and the same video attached twice was sent twice.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                             |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | New memory and dedupe specs plus two assembly cases; chat 5446                                                                                                                                                                 |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | chat typecheck 0; root eslint `--max-warnings 0` on changed files                                                                                                                                                              |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | Live: 6 frame descriptions saved on the first answer; `videoDelivery` logged once per video (no re-description on the follow-up)                                                                                               |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen change                                                                                                                                                                                                               |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | `scripts/qa/live-chat-video-follow-up.mjs` 4/4 committed here: a silent clip, first answer only "OK", the follow-up quoted the on-screen text                                                                                  |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No route or plan change; descriptions exist only where the helper already ran (plan-gated)                                                                                                                                     |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No layout change                                                                                                                                                                                                               |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | The follow-up described the clip exactly                                                                                                                                                                                       |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Same bytes under two names stay two files; newest saved description wins; long transcripts keep the frames                                                                                                                     |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | No new paid call: saved text is reused                                                                                                                                                                                         |
| L11  | Regression (neighbouring features still work)                           | PASS           | `npx vitest run` in claw-chat-service: 393 files, 5446 tests passed                                                                                                                                                            |     |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | Saved text is the user's own data, owner-scoped with the thread; read only from ASSISTANT rows; shared chats drop metadata (existing sanitizer spec); framed as data, not instructions; `npm run security:check` before commit |
| L13  | Performance and accessibility                                           | PASS           | Bounded: 12 frames of 600 characters per answer; dedupe is a set over this turn's files                                                                                                                                        |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No user-facing string changed                                                                                                                                                                                                  |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | rules/42 item 26, ADR-152 addendum, chat notes, change note; security:check reads GitHub alerts                                                                                                                                |

## Findings

1. A window cut keeps a long file's opening, so saved frames go before the transcript.

## Open gaps

- Consensus, Escalation and the labs store no delivery provenance, so they save no descriptions.
- Production proof needs the deploy.
