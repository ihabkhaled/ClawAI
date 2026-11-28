# QA evidence - gemini-december-reroute

Batch: gemini-december-reroute
Date: 2026-11-29
Commits: the fix(chat) commit that adds this record
Verdict: DONE

From 2026-12-01 Google serves `gemini-2.5-flash` with `gemini-3.5-flash-lite` and
`gemini-2.5-pro` with `gemini-3.8-flash`. All findings below were reproduced against the live
Gemini API with the local connector before any code changed.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                                                                                          |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Tests written first and seen failing (5 file-service, 4 + 1 chat). Full suites after the change: chat-service 391 files / 5432 tests passed; file-service 89 files / 1313 tests passed                                                                                                                                                      |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `npm run typecheck` and `npm run build` in claw-chat-service and claw-file-service exit 0; `eslint --max-warnings=0` on the changed source files exit 0; prettier check clean                                                                                                                                                               |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | `scripts/qa/live-gemini-tool-turn.mjs gemini-3.5-flash-lite`: 7/7 passed; chat log `extractNativeToolCalls: 1 native tool call(s) — generate_audio/generate`, file log `transcribeWithGemini: model=models/gemini-2.5-flash-lite ... finishReason=STOP thoughtChars=0`                                                                      |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No frontend file changed and no response field changed; the chat card and answer come from the same API shape the existing media UI reads                                                                                                                                                                                                   |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | `scripts/qa/live-gemini-tool-turn.mjs` is committed with this change and was run end to end (7/7)                                                                                                                                                                                                                                           |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No permission, plan, quota or entitlement code changed; the media plan gate in `MediaToolLoopManager` is untouched                                                                                                                                                                                                                          |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No UI change                                                                                                                                                                                                                                                                                                                                |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | A user asks a Gemini 3 chat for a spoken clip: the tool runs, the clip downloads (48,570 bytes WAV), transcribes to "Hello world", and the model answers after the tool result. Same turn on `gemini-2.5-flash` also completed the audio tool                                                                                               |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | All Dec 1 breakages fixed: signature replay (live 400 without it, 200 with it or with Google's documented skip value), index-less parallel calls (live reader run: 2 calls, Cairo and Alexandria, first one signed), missing operation (real app log showed only `{"arguments":...}`), thinking budget (live: 0 is a 400 on 3.5-flash-lite) |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | No price row, plan number, hold or settlement path changed. Price mismatches found are listed below for the owner, not changed                                                                                                                                                                                                              |
| L11  | Regression (neighbouring features still work)                           | PASS           | Full chat and file suites pass; `gemini-2.5-flash` live turn completed; other providers receive no `extra_content` (unit test for OPENAI, GROQ and no provider)                                                                                                                                                                             |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | `npm run security:check`: 7 PASS, 0 FAIL, 0 SKIPPED. Provider-owned `extra_content` is sent back only to Gemini, never to another provider. Probe scripts printed no key or header. A wrong operation is still refused on a one-operation tool                                                                                              |
| L13  | Performance and accessibility                                           | PASS           | One map lookup per unindexed stream delta (a handful per turn); no new request, query or UI                                                                                                                                                                                                                                                 |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No user-visible string added or changed                                                                                                                                                                                                                                                                                                     |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | Updated service guides (chat, file), both workspace CLAUDE.md files, rules/42, the voice-note skill, docs/changes/2026-11-29-gemini-december-reroute.md                                                                                                                                                                                     |

## Findings

1. Gemini 3 refuses a replayed tool call without its thought signature (HTTP 400). Fixed.
2. Gemini 3 streams parallel calls without `index`; the reader merged them into one broken call. Fixed.
3. `gemini-3.5-flash-lite` can omit `operation`; the whole media round was dropped. Fixed.
4. `thinkingBudget: 0` is a 400 on `gemini-3.5-flash-lite`; 2.5 Flash no longer gets it. Fixed.
5. Dev stack only: a rebuild could leave the old `node dist/main.js` holding port 4002 (new
   process fails with EADDRINUSE), so live checks silently run old code. Restarting the container
   fixed it. The dev entrypoint fix is not part of this change.

## Open gaps

- Money, owner decision: `gemini-2.5-flash-lite` audio costs $0.30/M and is billed at the $0.10/M text
  rate; the model behind `gemini-2.5-pro` is $0.75 in / $3.75 out until 2026-12-31, then $1.50 /
  $7.50, against our $1.25 / $10 row.
- The Gemini 2.5 preview TTS models close on 2026-12-18; the replacement needs price rows.
- Not verified: Gemini 3 served through OpenRouter may need its own `reasoning_details` replayed.
