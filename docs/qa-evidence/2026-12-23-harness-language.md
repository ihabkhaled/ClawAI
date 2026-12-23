# QA evidence - harness-language

Batch: harness-language
Date: 2026-12-23
Commits: this commit
Verdict: PARTIAL

The work log is written in the app's language and the answer in the language of the newest message (ADR-323).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                                                                                                                                                      |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | First change: 12,381 chat tests in 511 files and 10,987 web tests, Linux checkout of main plus the change. Second change (short follow-ups): 8,153 chat-messages tests in 491 files passed; the note was also built for every one of the 402 written live cases and named no wrong language: the three differences were cases whose expected answer was written wrong                                   |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | chat-service: tsc clean, type-aware oxlint 0 warnings and 0 errors on 23 files. Web: tsc clean, type-aware oxlint 0 warnings and 0 errors on 53 files                                                                                                                                                                                                                                                   |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | Production before the change, 10 chats: "what is the latest news there" after Arabic got an Arabic line, "latest iphone price" got a French line on an English and on an Arabic page, the 1 TB question was answered in Arabic, "und yaml?" was answered in English                                                                                                                                     |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | PASS           | Headless Chromium on claw-ai.co, version 1.328.10, one chat, language switched with the top bar: Arabic, German, Japanese, English. The steps and thinking lines followed the page each time and the answer followed the message; screenshots s-ar-done, s-de-live, s-ja-done in the git-ignored lab folder                                                                                             |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | 150 live chats read on 1.329.0 and 1.329.1: every thinking line that was shown is in the app language; 146 answers in the right language, 2 follow-ups in the language of the chat (fixed here), 2 without an answer because a release restarted chat. The run was stopped after that, because the hosted models refused every request. The same chats have to be repeated on the version with this fix |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | No route or permission changed; the language is read the same way for every account and decides no limit                                                                                                                                                                                                                                                                                                |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No layout changed; each line already takes its own direction                                                                                                                                                                                                                                                                                                                                            |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | Walked in tests: English page and message after Arabic turns, Arabic page with an English message, a client that names no language                                                                                                                                                                                                                                                                      |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | The owner asked on 2026-12-23 for the harness to follow the app's language and the reply the message. Decided: a line in the wrong language is left out; a message without a language of its own falls back to the chat, then to the app                                                                                                                                                                |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | No extra model call. The answer prompt grows by one note of about 150 tokens on turns that did not have it, counted in the user's usage like the rest of the prompt                                                                                                                                                                                                                                     |
| L11  | Regression (neighbouring features still work)                           | PASS           | Notes on linked videos, older chats and lab turns keep their tests; a turn the platform appends still gets no note                                                                                                                                                                                                                                                                                      |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | The header is matched against 13 fixed tags, so no text of it reaches a prompt; a header with a line break and an order in it is tested. Message words stay quoted as before                                                                                                                                                                                                                            |
| L13  | Performance and accessibility                                           | PASS           | Text checks on two short lines per turn; no request added                                                                                                                                                                                                                                                                                                                                               |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | The line about the platform's own site exists in 13 languages, checked against the list of app languages. Web: 161 step texts in each of the 13 dictionaries, checked for the same keys, the same placeholders and no English left                                                                                                                                                                      |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | ADR-323, chat guide, service notes and rule 50 updated. For 04eb9fc31 GitHub showed CI, CodeQL, Lighthouse, ai-native-os and wiki green, and the release ended completed/success as 1.328.10                                                                                                                                                                                                            |

## Findings

- The planner was told "in the user's language" and also read the earlier chat, so it picked one. It never knew the app's language.
- The answer had no language rule on ordinary turns, only on turns with a link or an older chat.
- An independent review found that a browser's own language list was read as the app's language (a page opened before this version). Only the single tag our page sends counts now.
- The second review found correct lines left out because of a web address or a quoted search in another script, and modes that lost the app's language for a message without words of its own. Both fixed and tested.

- Live test: "ok" and an emoji were answered in English or in the page's language after a chat in another one, and
  "best free pdf editor 2026" on a German page was answered in German. The model was left to work the language out, and a
  message without letters had no note at all. Code now names the language; 10 tests cover it.
- The first research planner model had been retired by its provider and answered 410 on every message. It was switched off
  in the admin list, and its successor added as the last one.

- 150 live chats: a Spanish follow-up in a Portuguese chat was answered in Portuguese, and "ok and hbo max?" in German.
  Code could read both messages but only told the model to work it out. It names the language now.
- The word lists gave shared words to one language: "in" made a German message English, "de la" a Spanish one French.
- Building the note for all written cases before the release showed that "ya3ni eh inflation?" (Arabic in Latin letters)
  counted as a product name because of its digit. Fixed before it was released.

- Live retest on 1.330.0: 9 of 9 formerly failing chats right while the hosted models refused requests, so without web
  sources. With the search back, 2 of 3 were right and "ok and hbo max?" was German again, because its sources were. The
  note now ends with the language. The longer system rule was tried first and overflowed an 8,192-token window in a test.

## Known limits

- With the hosted planner models over their limit, no thinking lines are written and the web is not searched.
- Hindi typed in Latin letters is sometimes answered in Hindi script.

- The saved step summary of Pipeline and Task decomposition, and the reason line of "Why this model?", are still English.
- A wrong Latin-script language is noticed only from three of its common words, so a very short line can slip through.

## Open gaps

1. L05: the repeated live chats, against the version with this fix.
