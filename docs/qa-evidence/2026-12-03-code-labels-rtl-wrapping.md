# QA evidence - code-labels-rtl-wrapping

Batch: code-labels-rtl-wrapping
Date: 2026-12-03
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `vitest run` on the 13 changed or new test files: 13 files, 67 tests passed. The new tests failed first (14 failing) before the fix                                                                                                                                                                                                                                                                                                              |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | Integration run: frontend typecheck, lint and build (278/278 pages) exit 0; next-env.d.ts restored afterwards.                                                                                                                                                                                                                                                                                                                                   |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | Frontend wording, direction and layout only; no endpoint or payload changed                                                                                                                                                                                                                                                                                                                                                                      |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | PASS           | Headless Chromium on https://claw.local, en and ar, throw-away admin deleted (200). `/routing/models` list and drawer translated; ar research domains joined with the Arabic list word; long user name one line (19px, was 37px) at touch 1024; title clipped 0 and page overflow 0 on `/workspace/sync-health` and `/research/platforms` at 768, 1024, 1440. Screenshots in the session scratch folder (`w9-fe-i18n/after`, `w9-fe-i18n/title`) |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No Playwright spec was run; none under `apps/claw-frontend/tests` asserts the breadcrumb or these labels                                                                                                                                                                                                                                                                                                                                         |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No permission, plan gate or request changed                                                                                                                                                                                                                                                                                                                                                                                                      |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | PASS           | Top bar and title at 768x1024 touch (portrait), 1024x768 touch (landscape) and 1440x900, en and ar: title clipped 0, page overflow 0. Breadcrumb hidden at 768, shown at 1024 and 1440. Phone widths were not run                                                                                                                                                                                                                                |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Only partly walked: the local stack has no Ollama (catalog and local frontier say "Model service unavailable"), so download rows, Hugging Face panel, message details, highlight rows, transcript panel and archive names are proven by unit tests only                                                                                                                                                                                          |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Items 22 and 23 were each reproduced by a failing test, then passed (L01). Decided: an unknown code is shown as sent; an admin-defined provider with no display name stays as stored                                                                                                                                                                                                                                                             |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | No money, limit, plan or public claim changed                                                                                                                                                                                                                                                                                                                                                                                                    |
| L11  | Regression (neighbouring features still work)                           | PASS           | `vitest run src/components src/utilities src/constants src/lib src/hooks/layout`: 862 files, 10565 tests passed                                                                                                                                                                                                                                                                                                                                  |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | `npm run security:check`: 7 PASS, 0 FAIL, 0 SKIPPED. Hostile values tested: codes `constructor`, `toString`, `__proto__` and HTML-like text render as text (`router-registry-wording.test.tsx`, `message-provenance-wording.test.tsx`); NaN duration reads `0s` (`download-status-wording.test.tsx`)                                                                                                                                             |
| L13  | Performance and accessibility                                           | NOT_RUN        | No axe, Lighthouse or bundle measurement; the change adds one dictionary file spread into 13 locales and no dependency                                                                                                                                                                                                                                                                                                                           |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | Script comparing `CODE_LABELS_TRANSLATIONS`: 13 locales, 135 keys, missing 0, identical to English 0. `vitest run src/lib/i18n src/components/routing`: 51 files, 1717 tests passed. ar checked in the browser (L04)                                                                                                                                                                                                                             |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | `docs/05-frontend/utilities-reference.md` and `apps/claw-frontend/CLAUDE.md` updated; `knowledge:build` and CI belong to the lead at integration. GitHub alerts read: 0 open (L12)                                                                                                                                                                                                                                                               |

## Findings

Fixed:

- Raw codes and hard-coded English: routing mode names, download status and categories, duration and speed units,
  message details and routing transparency, router model list and drawer, Hugging Face details and sort list,
  highlight platform names.
- Direction and wrapping: research transcript panel direction, research domain and language lists (Latin comma),
  archive file and folder names, long user name wrapping on touch, router drawer physical `right`/`left` classes.
- Page title cut off at 768 with the sidebar open: `/workspace/sync-health` was clipped 9px and
  `/research/platforms` 47px. The breadcrumb now shows by the bar's width (`@2xl`), not the window's.
- French `costConfidence.EXACT` was identical to English.

Still open, outside the listed items:

- Raw capability chips on catalog cards (`replaceAll('_', ' ')`); `ms`/`s` literals on compare and judge cards.
- Server-sent English progress labels; `join(', ')` in client surface, file delivery, context warning and skipped
  provider utilities and in the highlight models step label; raw download `installStep`.
- Archive member dialog title does not isolate the file name; routing transparency toggle has no `aria-label` and
  shows raw reason tags; quality tier badge `aria-label` is English; Hugging Face search uses physical `left`/`pl`.
- `/research/platforms` showed "Could not load the research platforms." once in en on the shared stack; the later
  runs rendered the list.

## Open gaps

- L02 build, L05 e2e, L13 accessibility and performance: lead or CI at integration.
- L08: walk the model download, Hugging Face, highlight, transcript and archive screens on a stack with those
  services and data.
- L15: `knowledge:build` and CI result: lead.
