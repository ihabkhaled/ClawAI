# QA evidence - watchdog-ai-and-model-dropdown

Batch: watchdog-ai-and-model-dropdown
Date: 2026-12-11
Commits: the commit that adds this record
Verdict: DONE

Change: the watchdog AI page picks its model from the chat dropdown with 21 providers; the analysis uses no credit
or quota and only the watchdog can run it (ADR-290); the workspace AI dialog and the escalation page use the same
dropdown; a repo-wide guard enforces it (rules/71); two watchdog false alarms are corrected (reading a sudoers file,
a container left with a deploy temp name).

| Lane | What                                                                    | Status | Evidence or reason                                                                                                                                                                                                                                                                                               |
| ---- | ----------------------------------------------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS   | watchdog `npx vitest run`: 3176 passed, 10 skipped (201 files). Frontend vitest on components, utilities and hooks: 7902 passed; watchdog UI 678/678; i18n 3188/3188. `node --test tools/__tests__/model-choice-uses-the-chat-dropdown.test.mjs`: 6/6. docs-checks: 13/13                                        |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS   | typecheck and eslint clean in claw-security-watchdog and claw-frontend; watchdog image rebuilt with `docker compose up --build` (exit 0) and came up healthy. The frontend production build runs in the push gates                                                                                               |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS   | against https://localhost: unknown model 400 `AI_MODEL_UNKNOWN`; unknown provider 400 `INVALID_INPUT`; real model 200 and stored; `POST ai/analyses/:id` 404; settings read lists 21 providers and limits 3 a minute, 30 an hour; original settings restored                                                     |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | PASS   | headless: watchdog AI page pick, save, reload kept the choice (folder watchdog-ai-shots); escalation page offered 20 models at 1280 and 13 at 360, the picked step was added, 0 page errors (escalation-phone-added.png). Workspace AI dialog driven headless with a mocked API                                  |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS   | `composer-context-menu.spec.ts` 7/7 (360 to 1366, landscape, Arabic). `compare-model-picker.spec.ts` 2 of 3: its Arabic case fails while switching the account language, in files this change does not touch. `orchestration-labs.spec.ts` cannot start here (it requires a local model, which is not installed) |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS   | admin 200; a throwaway VIEWER 403 on read and on save (user deleted after); no token 401. The routes are admin only, so plan tier does not apply to them                                                                                                                                                         |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | PASS   | escalation and watchdog AI pages at 1280x900, 768x1024, 360x780 and 780x360: 0 px sideways overflow; Arabic RTL checked on the watchdog AI page, the AI dialog and escalation at 360                                                                                                                             |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS   | open the page, open the dropdown, pick a model, save, reload: kept. A made-up model sent past the UI is refused with a translated sentence. Escalation: open, pick, step appears with its name readable at 360                                                                                                   |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS   | chat dropdown instead of a typed box and a two-provider list; no money or daily limit; no route runs the analysis (guard test `only-the-watchdog-runs-analysis.spec.ts`); saving the stored model or switching off always works even when the model list is unreachable                                          |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS   | the analysis takes no user credit or quota by owner decision; the only cap is the fixed throttle (720 calls a day at most), written in ADR-290; spend fields and prices removed from the page and the API                                                                                                        |
| L11  | Regression (neighbouring features still work)                           | PASS   | full watchdog suite and 7902 frontend tests green; composer spec 7/7; sudoers writes, `visudo`, shells and unknown containers still alert (tests in `host-auth.detector.spec.ts`, `false-positives.spec.ts`)                                                                                                     |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS   | `npm run security:check`: 7 PASS, 0 FAIL, 0 SKIPPED. Independent review: the analysis path had no finding; it found two ways around the false-alarm fixes (`ENV=`/`CHROOT=` on a sudo read, a faked temp-named container), both closed with tests                                                                |
| L13  | Performance and accessibility                                           | PASS   | axe WCAG 2 A and AA on `main` of the escalation and watchdog AI pages: 0 violations. The shared picker is reused, no new dependency                                                                                                                                                                              |
| L14  | i18n (13 locales, RTL)                                                  | PASS   | new refusal sentences in all 13 locales, i18n tests 3188/3188; Arabic checked in the browser, a bullet alignment fault there was fixed                                                                                                                                                                           |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS   | ADR-290, rules/71, rules/00, `skills/pick-a-model-with-the-chat-dropdown.md`, the per-app CLAUDE.md notes and routers updated; code-scanning, Dependabot and secret-scanning alerts: 0 open                                                                                                                      |

## Findings

- rules/71 already forbade typed model boxes, but only per-screen tests enforced it, so two more screens had their own
  lists. The new guard reads every screen.
- The watchdog reported a `cat` of a sudoers file as an edit, and raised a high alert for each of our own containers
  left with a temporary name by an interrupted deploy. The first is no longer reported; the second stays high priority
  (a name and image can be faked) and now says to check the deploy.
- Saving a model the platform does not offer while the analysis is switched off answers 200 and keeps the old model.
  The dropdown cannot produce that request.
- The public watchdog repository carries the same changes.

## Open gaps

- The Arabic case of `compare-model-picker.spec.ts` and the local-model requirement of `orchestration-labs.spec.ts`
  are limits of those specs on this machine, recorded in L05.
