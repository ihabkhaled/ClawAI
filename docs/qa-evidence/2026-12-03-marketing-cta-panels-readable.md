# QA evidence - marketing-cta-panels-readable

Batch: marketing-cta-panels-readable
Date: 2026-12-03
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                                        |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `editorial-cta-panel-layout.test.tsx` failed first (4 of 4 on markup, then 1 of 5 on the layout rule). After the fix `npx vitest run src/components/marketing` plus every test that reads globals.css: 45 files, 362 tests passed                                                         |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `npm run typecheck -- --incremental false` exit 0; `eslint --max-warnings 0` exit 0 on the six changed ts/tsx files. No production build was run; the pre-push gate runs it                                                                                                               |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | No API changed: markup and one stylesheet rule on public pages                                                                                                                                                                                                                            |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | PASS           | Headless Chromium on https://claw.local: 70 panel checks on six pages, widths 390/768/1024/1280/1440, light and dark, 0 failures (title contrast 16.77 light and 16.92 dark, buttons 44px high, no horizontal overflow). 30 more on a capability, a learn and a use-case page, 0 failures |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No committed spec covers these panels and none was added; the headless check was a one-off script                                                                                                                                                                                         |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | Public marketing pages with no session, role or plan branch                                                                                                                                                                                                                               |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | PASS           | Five widths above; Arabic and German at 390, 844 (landscape width) and 1440: 21 checks each, 0 failures                                                                                                                                                                                   |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | Screenshots read: Threads announcement and Live closing panel at 1440 light, Highlight Studio closing panel at 768 dark, Arabic Threads announcement at 1440: title visible, copy readable, each button on one line                                                                       |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | The reported faults (title ink on ink, squashed titles, three-line buttons) are gone on the three named pages and the Threads announcement panel. Also found: the shared grid left the title 0px wide at 768 (Highlight Studio included), fixed by the same rule                          |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | No copy, price, limit or claim changed                                                                                                                                                                                                                                                    |
| L11  | Regression (neighbouring features still work)                           | PASS           | The panel rule is shared: compare, coding-agent, capability, learn, use-case and Highlight Studio panels rendered with 0 failures; marketing suite green                                                                                                                                  |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | `npm run security:check`: 7 PASS, 0 FAIL, 0 SKIPPED. No input, request, auth or HTML injection surface changed                                                                                                                                                                            |
| L13  | Performance and accessibility                                           | PASS           | Title contrast went from 1.0 to 16.77/16.92 on the panel ground; headings stay `h2`; CSS only, no script added. Lighthouse not run locally                                                                                                                                                |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | No new string. Arabic (RTL) and German rendered, see L07; the other locales were not rendered                                                                                                                                                                                             |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | `docs/05-frontend/styling-guide.md` section 11 added; open GitHub alerts read as 0 by security:check. Nothing is pushed yet, so there are no CI gates to read                                                                                                                             |

## Findings

- Title ink on ink: `__section-heading` inside the inverted panel (Live overview and platforms closing panels, Threads
  announcement and closing panels). Fixed.
- Loose eyebrow, title and sentence as grid children in the same four panels. Fixed with one wrapper `div`.
- Shared `.editorial-comparison__cta` grid (`minmax(0, 1fr) auto` from 48rem) measured 0px to 63px copy columns at 768
  and 1024. Replaced by a wrapping flex row.
- Local only: the dev frontend answered 500 (`postcss ... deadline has elapsed`) before the check; its Next cache was
  cleared and the container restarted. Not caused by this change.

## Open gaps

- L05: no committed end-to-end spec for the panels; the contract test pins the markup and the rule.
- L15: the lead reads the CI gates after the push.
