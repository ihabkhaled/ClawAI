# QA evidence - openrouter-media-models

Batch: openrouter-media-models
Date: 2026-12-24
Commits: this commit
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                               |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Linux copy: vitest 8 files, 155 of 155. Against the old sources the new spec had 12 failed and 1 passed of 13                                    |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | types, lint and format PASS in connector-service (Linux check, exit 0)                                                                           |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | The app does not ask OpenRouter for media models until the shared-utilities line lands; the live sync is run after that                          |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen changed                                                                                                                                |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No end-to-end spec covers a vendor sync                                                                                                          |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No role, plan or route changed; sync stays an admin action                                                                                       |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No layout changed                                                                                                                                |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | An admin sync on production, after the shared-utilities line lands                                                                               |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Owner, 2026-12-24: sync all possible models. They are listed for admins and stay hidden from chat, because they cannot chat                      |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | A price per character, second or image is no longer read as a token price (spec); 47 of 57 decision models keep a real one                       |
| L11  | Regression (neighbouring features still work)                           | PASS           | OpenRouter's public list of today, 810 models, through the new code: 465 chat, 56 AUDIO, 45 TRANSCRIPTION, 35 VIDEO, 73 IMAGE, 57 DECISION       |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | `npm run security:check`: 7 PASS, 0 FAIL, 0 SKIPPED. The vendor list is outside input and still goes through the zod schema, one entry at a time |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | One lookup per model during a sync                                                                                                               |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No text shown to a user                                                                                                                          |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | connector-service CLAUDE.md and the connector service guide; GitHub checks are read by the landing                                               |

## Findings

- `context_length: 0`, which OpenRouter writes for video and transcription models, failed the check and dropped the model. Fixed.
- Prices per character, second or image were stored as token prices. Fixed.
- No model was called; cost $0.

## Open gaps

- L03, L05 and L08: the lead syncs OpenRouter on production once the shared-utilities line is live, and checks that no media model is
  offered in the chat dropdown.
