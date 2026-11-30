# QA evidence - highlight-prelaunch

Batch: highlight-prelaunch
Date: 2026-11-30
Commits: not committed (left in the working tree for the lead)
Verdict: PARTIAL

Highlight Studio gaps closed before it is switched on, plus three owner decisions (ClawAI pays the model calls of a
Free job; the real wallet charge is shown; an honest narrated-video label). Local Docker stack (`https://claw.local`),
real providers, video: NASA ScienceCasts "Strange Flames" on archive.org (4:18). `claw-live-service` was rebuilt;
`claw-auth-service` was only restarted. Real provider spend for the two jobs: about 0.13 USD.

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason.

| Lane | What                                                                    | Status  | Evidence or reason                                                                                                                                                                                                                                                                                                                        |
| ---- | ----------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS    | live `vitest run` exit 0: 2853 passed, 127 skipped; frontend `vitest run highlight Highlight i18n` exit 0: 1963 passed; frontend `src/repositories` 261 passed; auth `src/app` and `src/modules/credit` 627 passed                                                                                                                        |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS    | typecheck exit 0 for live, frontend (`--incremental false`) and auth (re-run at the end, with auth `src/modules/credit` 573 passed); eslint `--max-warnings=0` exit 0 on this batch's files; prettier clean; shared-types build exit 0; live dev image build exit 0. A frontend production build was not run                              |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS    | Node fetch through nginx. Free job `cmx34efmd000155ob32uvxxc7` created 201, COMPLETED, 3 of 3 clips, 136 s. The platform-paid branch logs nothing on success; its proof is 8 `highlight_provider_costs` rows keyed `pick:%`, which only that branch writes. Paid job `cmx351rlb0000hfobz4b6ixbf` COMPLETED, 3 of 3, 127 s, 0 `pick:` rows |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | PASS    | headless Playwright: `wizard-source/models/picked/output/price-{en-1280,ar-360}`, `job-*` and `list-*` for Free and Pro, `admin-bounds-en-1280` (rendered in Arabic, the admin's own language). Plan-locked models shown dimmed "Not on your plan". Kept in the session scratchpad, not committed                                         |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN | no committed Playwright spec for Highlight Studio was run; the browser walk used throw-away scripts                                                                                                                                                                                                                                       |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS    | admin, Pro and two Free users. Pro reading the Free job: 404 `HIGHLIGHT_NOT_FOUND`; Pro reading the admin policy: 403; eligibility anonymous: 401; Free eligibility refused premium and off-chain models with `HIGHLIGHT_MODEL_NOT_ALLOWED`                                                                                               |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | PASS    | 360x780, 768x1024, 740x360 landscape (Arabic, `dir=rtl`) and 1280x800: every screenshot logged horizontal overflow 0 px. In Arabic dev runs the Next.js dev badge covered the Next button, so the script hid it (dev builds only)                                                                                                         |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS    | wizard walked in the UI from link to price step in English and Arabic; finished job and history pages read for Free and Pro. The two real jobs were started through the API, so the Start button itself was not clicked                                                                                                                   |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS    | the Free user's daily quota was spent first (used 25000 of 20000); chat's internal generate then answered 429 `QUOTA_DAILY_EXCEEDED`, and the Free job still completed. Four picks on Free: 400 `HIGHLIGHT_MODELS_INVALID`. Second Free job in the month: 429 `HIGHLIGHT_MONTHLY_JOB_LIMIT`                                               |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS    | Free: wallet 0, 0 auth ledger rows, 0 spend reservations, ClawAI's cost 0.037 USD. Pro: page and API show 228991 micro-USD, equal to the ledger CONSUMPTION sum (78991 + 150000), while 371102 was counted toward the approval                                                                                                            |
| L11  | Regression (neighbouring features still work)                           | PASS    | paid job kept the chat path (10 MODEL reservations, `HIGHLIGHT_MODELS` and `HIGHLIGHT_STUDIO` ledger debits); full live suite and auth credit tests green. Chat screens were not walked                                                                                                                                                   |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS    | `npm run security:check` exit 0: 7 PASS, 0 FAIL, 0 SKIPPED. `internal/credit/job-debits`: no token, wrong token and user JWT 401, through nginx 404, 51 groups 400. Eligibility: 201 models 400, extra `userId` field 400. The 60-a-day probe cap is proven by unit tests, not by a live flood                                            |
| L13  | Performance and accessibility                                           | NOT_RUN | no timing budget, load or accessibility audit was run for this batch                                                                                                                                                                                                                                                                      |
| L14  | i18n (13 locales, RTL)                                                  | PASS    | locale tests are inside the 1963 passing frontend tests; Arabic wizard, job page and history read in the browser. The other 11 languages were not viewed in a browser                                                                                                                                                                     |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN | docs updated with the code; `npm run knowledge:check` exit 1 (20 stale generated files) and was not rebuilt because the tree holds other batches' work; nothing was pushed, so no CI run exists                                                                                                                                           |

## Findings

1. First Free run: clips 2 and 3 kept template titles (COPY units DEGRADED). Local auth was restarting in that window
   (another batch was saving auth files; job reads answered 503), so the pick could not be re-checked. This is the
   likely cause, not a proven one. That path logged nothing; one warning line was added after the run. The paid run got
   model-written copy on all 3 clips. A Free run was not repeated.
2. First Free run: `gemini-3-flash-preview` gave an unreadable judge reply twice for one batch
   (`HIGHLIGHT_MODEL_REPLY_INVALID`); the job finished on the other judges. Cause not determined. One thing to check:
   the platform call sends `max_tokens`, and a thinking model may spend part of it before answering.
3. A finished paid job still reads "Taken from your wallet so far". The amount is right; the wording was not changed.
4. One dev run of the admin walk logged a React hydration error; the next two runs logged 0 problems. Cause not
   determined.
5. Admin bounds in the browser: an out-of-range value showed the summary problem and disabled Save (nothing was saved).
   The per-field message is covered by unit tests; it was below the captured viewport.
6. Local only: every login answered 500 because another batch's auth migration
   `20261130210000_role_offered_permissions` was not applied. Restarting auth applied it.
7. Cleanup: both QA jobs deleted (202), 0 open spend reservations, 0 running jobs, policy restored and identical to the
   original with `featureEnabled` false. The three users were deleted through the API, which leaves them `SUSPENDED`.

## Open gaps

- L05, L13: not run. Owner of the landing batch decides before the feature is switched on.
- L15: the lead rebuilds knowledge, commits and reads CI once all batches stop writing.
