# QA evidence - link-block-reason-in-work-log

Batch: link-block-reason-in-work-log
Date: 2026-12-11
Commits: (fill in after committing)
Verdict: PARTIAL

The web work log now says why a pasted link could not be read (`blockedReason`) and when its text came from an
archived copy or a search snippet (`provenance`), the two narration params of ADR-275 it ignored. Frontend only.

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                          |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `npx vitest run` on narration utilities, `narration-log`, `virtualized-messages-footer`, orchestration, lab and parallel stream narration and `src/lib/i18n`: 70 files, 2163 tests passed.                                                                  |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_RUN        | `tsc --noEmit --incremental false` exit 0 and `eslint --max-warnings 0` on the changed files exit 0. The production build was not run: other agents were editing the same tree.                                                                             |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | No API changed; chat-service already sends both params.                                                                                                                                                                                                     |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | No signed-in browser run; the line is checked by rendering `NarrationLog` in jsdom with the real English and Arabic dictionaries.                                                                                                                           |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_APPLICABLE | No browser flow changed, only the words of two work-log lines.                                                                                                                                                                                              |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No route, permission or plan gate changed.                                                                                                                                                                                                                  |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | No layout change; the lines wrap in the existing log. Direction is tested (Arabic and Persian lines resolve right to left); widths were not walked.                                                                                                         |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Needs a pasted blocked link on a running stack with a signed-in account.                                                                                                                                                                                    |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | All 9 blocked reasons have a plain sentence; archived and snippet reads say so; live, missing or unknown values read exactly as before. All four places that draw narration use the one `NarrationLog` (stored answer, live chat, Compare lane card, labs). |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | Nothing billed or limited; copy follows ADR-275's reasons.                                                                                                                                                                                                  |
| L11  | Regression (neighbouring features still work)                           | PASS           | The existing media-link, narration log, counters, long-input and lab work-log tests pass unchanged (in the L01 run).                                                                                                                                        |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_RUN        | `npm run security:check`: 5 PASS, 0 FAIL, 2 SKIPPED (gitleaks and OSV-Scanner not installed here; CI runs them). Hostile param values (`constructor`, `__proto__`, unknown codes) are tested to fall back, and params render as text nodes only.            |
| L13  | Performance and accessibility                                           | NOT_RUN        | Two map lookups per line; no markup change. No axe run.                                                                                                                                                                                                     |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | 9 new keys in all 13 locales; per-locale tests check every reason has its own translated sentence with no raw key or wire code, and that Arabic and Persian lines read right to left.                                                                       |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | `docs/05-frontend/sse-and-realtime.md` item 12 and ADR-275 updated. CI has not run: nothing is committed yet.                                                                                                                                               |

## Findings

- The web app ignored both params, so every blocked page read "the platform blocked it" (the open gap of
  `2026-12-06-platform-content-and-auto-gate-fallback.md`) and an archived copy or search snippet looked like a live read.

## Open gaps

- L02: production build, closed by the commit hooks or CI.
- L04, L07, L08, L13: a signed-in session with a pasted blocked link.
- L12: gitleaks and OSV-Scanner run in CI.
- L15: CI is read after the push.
