# QA evidence - compare-stuck-processing

Batch: compare-stuck-processing
Date: 2026-12-30
Commits: (the commit that adds this record)
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                      |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | 2 new or rewritten tests in `in-thread-compare-panel.test.tsx` failed before the fix (2 failed, 23 passed); after it, panel, hook, page, mention, layout-contract and `src/lib/i18n` specs: 79 files, 4503 tests passed |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `npx tsc --noEmit -p tsconfig.json` in claw-frontend: no errors after removing one unused import; lint runs in the pre-commit hook; build runs in CI                                                                    |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | no API, DTO or server code changed                                                                                                                                                                                      |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | before state reproduced on claw-ai.co (note shown when the dialog is reopened after both lanes ended, `before-4-reopened-panel.png`); the after state needs the deploy                                                  |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no committed e2e spec covers the in-thread Compare dialog                                                                                                                                                               |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no gate changed; the dialog is still mounted only when the plan allows Compare                                                                                                                                          |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | checked after the deploy; the classes are logical (`sm:self-end`) and the layout is one column at every width                                                                                                           |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | walked on claw-ai.co after the deploy                                                                                                                                                                                   |
| L09  | Product verification (it does what the owner asked, edge cases decided) | NOT_RUN        | walked on claw-ai.co after the deploy                                                                                                                                                                                   |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no money, plan or claim changes; one unused string removed                                                                                                                                                              |
| L11  | Regression (neighbouring features still work)                           | PASS           | the 79 spec files above, including the chat-surface layout contract; the Compare page already stacks the button under the prompt and is unchanged                                                                       |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_APPLICABLE | presentation only: no new input, request, route or rendered model text; the pre-push hook and CI run the security gates                                                                                                 |
| L13  | Performance and accessibility                                           | NOT_RUN        | no measurement taken; the button keeps its accessible name and DOM order matches the visual order                                                                                                                       |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | `compare.processingMessage` removed from all 13 locales and `i18n.types.ts`; `src/lib/i18n` completeness specs pass                                                                                                     |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | `chat-surface-layout.md` and frontend `CLAUDE.md` updated; GitHub checks are read after the push                                                                                                                        |

## Findings

- Root cause: `InThreadComparePanel` drew the note from `useInThreadCompare().result`, the mutation data of the
  "accepted" reply (`responses: []`). Nothing reset it, so it outlived the run.
- The thread itself showed the run correctly (progress, then lanes) and nothing was left on it after a reload.

## Open gaps

- Live verification after the deploy.
