# QA evidence - translation-review-de-es-fr-it-pt

Batch: translation-review-de-es-fr-it-pt
Date: 2026-12-03
Commits: (fill in after committing)
Verdict: PARTIAL

Review of the de, es, fr, it and pt strings added or changed since `0d1371e9d~1` (306 keys). Wording fixes only; no
key, placeholder or component change.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                 |
| ---- | ----------------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `npx vitest run src/lib/i18n --maxWorkers=3`: Test Files 49 passed (49), Tests 1712 passed (1712)                                                                                                                                                  |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `npm run typecheck -- --incremental false` in apps/claw-frontend: no errors; `eslint --max-warnings 0` on the 9 changed files: exit 0; prettier output differs from the files only by CRLF line endings; build not run, only string values changed |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | string values in the frontend dictionaries only, no endpoint changed                                                                                                                                                                               |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | no page was opened in this review                                                                                                                                                                                                                  |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no e2e spec was run for a wording-only review                                                                                                                                                                                                      |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no permission, plan or gate is touched                                                                                                                                                                                                             |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | layout was not viewed; the five languages are left-to-right                                                                                                                                                                                        |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs a native speaker reading the screens                                                                                                                                                                                                         |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | all 306 added or changed keys read side by side with English for de, es, fr, it, pt; real errors fixed, style left alone                                                                                                                           |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | no changed string carries a price, limit or claim; meanings stay equal to English                                                                                                                                                                  |
| L11  | Regression (neighbouring features still work)                           | PASS           | component, hook and utility tests that read the changed dictionaries plus components/live and components/highlights: Test Files 56 passed (56), Tests 548 passed (548)                                                                             |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_APPLICABLE | static dictionary text only, no input, markup, secret or access path; `npm run security:check` is left to the lead's batch gate                                                                                                                    |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | no code, bundle structure or markup changed                                                                                                                                                                                                        |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | no key added or removed; a comparison script over the 306 keys found 0 missing and 0 placeholder differences; the only value equal to English is es `researchNotice.traceStatus.error` ("Error", correct Spanish)                                  |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | no doc is made stale by wording fixes; nothing is committed or pushed, so no GitHub gate exists yet                                                                                                                                                |

## Findings

- fr status "failed" read "Échouée" (stranded), now "Échec".
- de "None" read "Keiner" (wrong gender for a model), de "Multimedia" read "Multimediales", de "dieser PDF" now matches its sibling.
- it and es used words for "embeddings" that mean image vectorisation or differ from the rest of the locale; pt aligned too.
- pt "Local" flag read "No local" (at the place); pt breadcrumb used the European "Trilho".
- es new strings wrote "video" where the locale writes "vídeo".
- fr speech failure sentence was not grammatical; fr two upload strings said "import" where the screen says "téléverser".
- pt upload-space message called a Highlight job "tarefa" instead of "trabalho".

## Open gaps

- L04, L07, L08: screens not viewed and not read by a native speaker; owner or a native reviewer.
- L05: not run; the lead's batch gate or CI.
- L15: the lead commits, pushes and reads the GitHub gates.
- Older wording outside this review: de mixes "Sie" and "du"; pt Highlight strings mix European and Brazilian forms; fr
  `fr.ts` still has "Échouée" on one older action status.
