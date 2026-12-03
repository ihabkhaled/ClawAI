# QA evidence - unbilled-thinking-record

Batch: unbilled-thinking-record
Date: 2026-12-03
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                                                                |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Failing first: 11 of 14 new chat tests failed before the fix. Now `npx vitest run --maxWorkers=3`: chat 442 files / 6235 tests passed, auth 297 files / 4436 tests passed. New: `unbilled-thinking.chokepoint.spec.ts`, `unbilled-thinking.client.spec.ts`, `unbilled-thinking.endpoint.spec.ts` (auth, 15)       |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `npm run typecheck` clean in chat and auth; `eslint --max-warnings 0` and prettier on the changed files clean; the local chat container compiled and started with the code (`Nest application successfully started`). Production build left to the push gates                                                     |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | Integration run, https://claw.local after the stack rebuild: internal route with no token, user bearer and wrong service token 401, bad body 400, valid 204 with one row and nothing billed; edge 404.                                                                                                            |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No UI change: nothing is shown to a user or an administrator                                                                                                                                                                                                                                                      |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No committed e2e spec covers this record.                                                                                                                                                                                                                                                                         |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No user-facing route or permission; recording does not depend on role or plan. Service-token refusals are in L12                                                                                                                                                                                                  |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No UI change                                                                                                                                                                                                                                                                                                      |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | Integration run, https://claw.local after the stack rebuild: one real Gemini send (gemini-flash-latest) answered and recorded thinking=733, context CHAT, estimated cost null (the alias has no published price). gemini-2.5-flash records nothing by design (its reasoning effort is switched off).              |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Confirmed against the real Gemini reply of L08; the other cases stay as decided in ADR-267 and covered by specs.                                                                                                                                                                                                  |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | `unbilled-thinking.chokepoint.spec.ts` compares reserve, finalize, release and recordUsage calls with and without hidden thinking: identical. The new table has one reader or writer (source-scan test)                                                                                                           |
| L11  | Regression (neighbouring features still work)                           | PASS           | Both full suites in L01, including internal generate, caller settlement, PAYG chokepoint and the auth module-wiring spec                                                                                                                                                                                          |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | `npm run security:check`: 7 PASS, 0 FAIL, 0 SKIPPED. Route: no token, user bearer and wrong service token = 401; nine bad bodies = 400; edge 404. `node --test tools/__tests__/internal-controllers-guarded.test.mjs`: 52 pass. Model and provider are URL-encoded in the rate lookup. No upload or fetched bytes |
| L13  | Performance and accessibility                                           | NOT_RUN        | No load test. The send is not awaited by the answer; one small insert per Gemini reply with hidden thinking                                                                                                                                                                                                       |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No new user-facing string                                                                                                                                                                                                                                                                                         |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Docs done (ADR-267, index, chat and auth guides, schema doc, ownership map, both CLAUDE.md). GitHub gates not read: nothing committed or pushed. `knowledge:build` left to the lead                                                                                                                               |

## Findings

- Real: ordinary chat recorded nothing for hidden thinking on the Gemini OpenAI-compatible surface.
- Migration applied twice inside a rolled-back transaction on the local `claw_auth` database: idempotent, nothing kept.
  Its columns and indexes match `prisma migrate diff --from-empty`.
- Open for the owner: Gemini's native path still bills thinking as output.

## Open gaps

- L03, L05, L08, L09: one real Gemini send and one row read, once the local auth service builds, or after deploy.
- L13: no load test.
- L15: GitHub gates after the lead commits and pushes.
