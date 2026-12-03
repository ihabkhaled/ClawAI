# QA evidence - topbar-title-and-rtl-table-headers

Batch: topbar-title-and-rtl-table-headers
Date: 2026-12-03
Commits: (fill in after committing)
Verdict: PARTIAL

Two rounds. Round 1 shipped in v1.268.3 (top bar title, `text-start` on tables). Round 2 closes what the production
re-test of v1.268.3 found: centred table headers, an English "Privacy" header, doubled research wording and tall
user rows.

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                           |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Round 2 failing first (33 failed in the 3 new files), then fixed. `app/__tests__`, research, routing, admin, ui, i18n and two chat specs: 172 files, 2482 passed. `vitest related` on the changed files: 15 files, 107 passed                                |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_RUN        | `npm run typecheck` (claw-frontend) exit 0; `eslint --max-warnings 0` on the 39 changed TS files exit 0. `next build` was not run: it is the lead's gate                                                                                                     |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | Frontend only; no API or service code changed                                                                                                                                                                                                                |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | PASS           | Headless Chromium on `https://claw.local`, throw-away accounts (`cleanup users=1`). Scratchpad `qa8/hdrfix/after/`: `users-{en,ar}-1440.png`, `routing-models-en.png`, `research-runs-{en,ar}.png`. The research run in those two was a synthetic API answer |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | `tests/e2e/topbar-title-table-rtl.spec.ts`: both header tests failed on the old code (four pages `center`), then `6 passed (2.3m)`                                                                                                                           |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | Round 1: administrator and ordinary user. Round 2 touches admin screens and shared research wording only; no gate changed                                                                                                                                    |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | PASS           | Title test re-run in en and ar at nine sizes (390x844 to 1440x900): bar overflow 0, no clipped control. Round 2 table and wording measurements are at 1440x900 only                                                                                          |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | The four production findings re-walked in en and ar; measurements below                                                                                                                                                                                      |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | One base rule instead of a class on each header, so a new table cannot forget it; `text-end` headers keep their side. User row actions get a minimum width rather than a new menu                                                                            |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | No money, limit or product claim changed; labels only                                                                                                                                                                                                        |
| L11  | Regression (neighbouring features still work)                           | NOT_RUN        | Only the specs of L01; the full frontend suite is the lead's gate. Browser check of other headers is under Findings                                                                                                                                          |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | No input, request, permission or HTML sink changed; new strings render as React text. `npm run security:check`: 7 PASS, 0 FAIL, 0 SKIPPED, 1 INFO                                                                                                            |
| L13  | Performance and accessibility                                           | PASS           | Round 1 keyboard walk of More unchanged and re-run by the spec. Round 2 adds no script; headers keep their elements and text. axe was not run                                                                                                                |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | 8 new `routing.models.*` keys and 14 changed narration values in all 13 locales; Privacy header reuses `routingPlayground.result.privacy`; i18n specs pass; en and ar read in the browser. The other 11 languages were not read by a native speaker          |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | `apps/claw-frontend/CLAUDE.md`, `docs/05-frontend/mixed-direction-text.md`, `docs/09-testing/e2e-testing-guide.md` updated; `knowledge:build` is the lead's; nothing committed or pushed, so no GitHub gate to read                                          |

## Findings, round 1

Page title width at 844x390 on a touch phone (bar 844px), before and after:

| Account, page          | en before          | en after | ar before | ar after |
| ---------------------- | ------------------ | -------- | --------- | -------- |
| user, Files            | 0 of 39            | 39       | 18 of 43  | 43       |
| admin, Highlight admin | seen on production | 191      | 13 of 132 | 132      |

- Narrowest after, any size: en admin 133 of 191 at 768x1024 (ellipsis, as before this change); with every control
  inline, en admin 171 of 191 at the 1264x720 edge.
- 18 lines in 12 files had physical table classes. That fix was incomplete: see round 2.
- Still open, not changed: `components/layout/user-menu.tsx` uses `truncate`, which wraps on touch, so a long user
  name takes two lines in the bar. `truncate-fixed` would keep it on one.

## Findings, round 2

Computed side of header cells at 1440x900 (en reads left, ar reads right):

| Page                     | Before                | After                    |
| ------------------------ | --------------------- | ------------------------ |
| `/routing/models`        | 7 of 7 `center`       | 7 of 7 start             |
| `/workspace/sync-health` | 7 of 7 `center`       | 7 of 7 start             |
| `/workspace/app-configs` | 6 `center`, 1 end     | 6 start, 1 end           |
| `/research/providers`    | 5 `center`, 1 end     | 5 start, 1 end           |
| `/admin/users`           | already matched cells | unchanged, 7 start 1 end |

- Cause: `text-start` on `thead`/`tr`/`table` does not reach a `th`, which has the browser's own `center`. Fixed by
  `th { text-align: inherit }` in `@layer base`. Why it breaks nothing: no CSS or class in the frontend relies on the
  centre default; utilities and the `.editorial-comparison__table` rules sit in later layers. Measured after:
  `/research/governance` 13 start, `/research/platforms` 54 start 9 end, `/admin/feedback` 9 start,
  `/compare/chatgpt` 11 start, `/features/live-intelligence` 8 start, in en and ar. Speech costs, sessions,
  connectors and highlights drew no `th` for that account, so they were not measured.
- Research source line, before "Page read" + "Read via Firecrawl", after "Page read" + "Method: Firecrawl". Arabic
  chip `الطريقة: عرض المتصفح` (no repeated `عبر`). Tools: "Web search, Page reading, and Content extraction";
  Arabic joins with `و`.
- `/admin/users` rows at 1440: 358px in BOTH languages, not only Arabic. Cause: the actions column was squeezed to its
  min-content (139px en, 113px ar) and its seven controls stacked one per line. The v1.268.3 change did not cause it
  (it changed text alignment and `pr`/`pe` only). After (`min-w-56` on the actions, `px-2` cells): 221px in en and ar;
  actions column 240px; table width 1169 to 1159 (en) and 1112 to 1129 (ar) in a 1086px scroller.
- Still open on `/admin/users`: the table is wider than its box at 1440 (en 73px, ar 43px; before 83 and 26), so part
  of the actions column needs a sideways scroll, and seven controls per row keep rows at 221px. An actions menu would
  fix both; it is a design change and was not made.
- Seen, not changed: enum codes in cells (`ACTIVE`, `CLOUD_PERMITTED`, `ALL`) on `/routing/models`; the router model
  detail drawer is English only; `components/chat/message-provenance.tsx` has English labels; research platform
  domains and languages are joined with a Latin comma.

## Open gaps

- L02, L11: the lead's build and full suite.
- L15: the lead runs `knowledge:build`, commits, pushes and reads the GitHub gates; re-check on production after deploy.
