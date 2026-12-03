# QA evidence - research-labels-i18n

Batch: research-labels-i18n
Date: 2026-12-03
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                                            |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Failing first (new label, warning, progress-bar specs and the two updated old specs red before the fix). After: vitest --maxWorkers=3 on research utilities and components, app/(portal)/research, chat research and provenance, models, lib/i18n: 72 files, 1887 tests passed.               |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | Frontend typecheck --incremental false: no errors; eslint --max-warnings 0 exit 0 and prettier on the changed files. Frontend build NOT_RUN (shared dev stack).                                                                                                                               |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | Frontend only; no API, service or log line changed.                                                                                                                                                                                                                                           |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | The signed-in pages were not opened in a browser by this track.                                                                                                                                                                                                                               |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No e2e spec run: research specs need the live stack and credentials.                                                                                                                                                                                                                          |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No role, guard, route or query changed.                                                                                                                                                                                                                                                       |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | No device or RTL screenshots. Direction attributes are asserted in component specs only.                                                                                                                                                                                                      |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Not walked signed in.                                                                                                                                                                                                                                                                         |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | The four production findings covered by specs: enum codes become words; title and snippet take their own direction and addresses are ltr; stored warning shapes of research-service (old rows included) and every ResearchErrorCode map to a fixed sentence; elapsed and left are translated. |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | Copy names no price or limit figure of its own; no money, limit or plan code changed.                                                                                                                                                                                                         |
| L11  | Regression (neighbouring features still work)                           | PASS           | Chat research dialog, message provenance, deep research card, research platforms page and lib/i18n specs are in the 1887 passed.                                                                                                                                                              |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_RUN        | npm run security:check not run by this track (lead runs it on the batch). Threat review with specs: no stored server text is rendered, only http(s) or host-like text is shown as detail (javascript: dropped), React text nodes only, patterns anchored with a 300k-character time test.     |
| L13  | Performance and accessibility                                           | NOT_RUN        | No axe or bundle measurement.                                                                                                                                                                                                                                                                 |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | researchNotice.*, catalog.elapsed and catalog.timeLeft added to en ar de es fa fr hi it ja pt ru th zh; lib/i18n completeness specs passed. Translations not reviewed by native speakers.                                                                                                     |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Docs updated (frontend CLAUDE.md, utilities-reference.md). GitHub gates not read, knowledge:build not run: no commit by this track.                                                                                                                                                           |

## Findings

- The views printed stored codes and stored English or vendor text; the fix maps them in the frontend, so rows already
  stored are covered. research-service is unchanged: the answering model reads its sentences, and the API still returns them.
- Also found and fixed: the chat message provenance line and the research platform test result printed raw codes.

## Open gaps

- L04, L05, L07, L08, L13: browser pass on /research/runs and a chat research answer (Arabic and English), by the QA
  track after the next deploy or on the dev stack.
- L12: security:check on the batch, by the lead.
- L15: knowledge:build and GitHub gates, by the lead at commit.
