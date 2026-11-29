# QA evidence - highlight-stream-frame

Batch: highlight-stream-frame
Date: 2026-11-29
Commits: the fix(highlights) commit that adds this record
Verdict: PARTIAL

CodeQL raised `js/reflected-xss` (alert #99, high) on the Highlight job stream after the Highlight commit reached
`main`: the requested job id and the job's own text are written to the response.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                     |
| ---- | ----------------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `highlight-stream-frame.spec.ts`: 2 of 3 failed before the fix (raw `<` in the frame, no nosniff header). `npx vitest run src/modules/highlights/realtime`: 3 files, 44 passed, 1 skipped                                              |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `run-ts7.mjs --noEmit -p tsconfig.json` clean; `eslint --max-warnings 0` on the changed files clean, with one explained disable (only the regex form is read as an HTML escape by CodeQL)                                              |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | The feature is off, so no job can be created through the API; the frame function is covered by L01 and L05                                                                                                                             |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No page or visible output changes: the parsed event is identical                                                                                                                                                                       |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | The committed stream spec runs the real controller and connection over HTTP (part of the 44 in L01)                                                                                                                                    |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No guard, permission or ownership check changed                                                                                                                                                                                        |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No interface change                                                                                                                                                                                                                    |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Needs the feature switched on                                                                                                                                                                                                          |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Same event for the reader: a spec parses the data line back to an equal object, including `<` inside job text                                                                                                                          |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | No money, limit or copy                                                                                                                                                                                                                |
| L11  | Regression (neighbouring features still work)                           | PASS           | Realtime specs green; Live's own stream code is untouched                                                                                                                                                                              |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_RUN        | The job id is already limited to the cuid alphabet and the reply is `text/event-stream`; the added escape and `nosniff` are hardening. Alert #99 closes only after CodeQL runs on the pushed commit; the lead re-reads the alerts then |
| L13  | Performance and accessibility                                           | PASS           | One linear replace over a frame of at most 8 KB                                                                                                                                                                                        |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No string changed                                                                                                                                                                                                                      |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | `gh api repos/ihabkhaled/ClawAI/code-scanning/alerts?state=open` returned 1 alert, #99 js/reflected-xss; Dependabot alerts: 0 open; secret scanning alerts: 0 open. No documented contract changed: the event is the same              |

## Findings

1. Not exploitable as it stood (validated id, event-stream content type), but the alert is closed at the cause rather
   than dismissed.

## Open gaps

- L03, L08: when Highlight Studio is switched on (lead, launch live test).
- L12: after CodeQL runs on the pushed commit (lead).
