# QA evidence - message-save-postgres-safe

Batch: message-save-postgres-safe
Date: 2026-12-06
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                        |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | New `chat-messages-postgres-safe-write.spec.ts` (lone surrogate and NUL in content, nested metadata and keys; whole emoji kept; later metadata write) and database-text cases in `provider-http-failure.utility.spec.ts`. |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `npx tsc --noEmit -p tsconfig.json` and `npx eslint --max-warnings 0` on the 8 touched files print nothing.                                                                                                               |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | Needs a signed-in user and a provider answer whose metadata carries a lone surrogate; the dev stack has no sign-in. Closes with the owner's chat on the deployed app.                                                     |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | No UI changed and no sign-in is available; the owner's screenshot is the before state.                                                                                                                                    |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_APPLICABLE | No browser flow or client code changed.                                                                                                                                                                                   |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No permission or plan check changed.                                                                                                                                                                                      |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No markup or style changed.                                                                                                                                                                                               |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Acceptance: the owner's Fortnite table request saves its answer. Recorded after the deploy.                                                                                                                               |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Two asks: the answer saves, and database text is never shown. Decided: U+FFFD replaces a lone surrogate; the user sees "We could not save this answer" for any database failure.                                          |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | No price, quota or plan rule changed.                                                                                                                                                                                     |
| L11  | Regression (neighbouring features still work)                           | PASS           | `npx vitest run src/modules/chat-messages src/common`: 390 files, 5717 tests passed.                                                                                                                                      |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | Removes a leak of internal detail (driver text naming the table and call) to users. No new input or endpoint. Raw text stays in the redacted server log only.                                                             |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | One linear pass over a message's metadata per write; no markup change.                                                                                                                                                    |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | The new sentence is English like the existing `PROVIDER_REQUEST_FAILED_MESSAGE`; localisation of server error sentences is an existing gap, not changed here.                                                             |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | chat-service CLAUDE.md section "A saved message is Postgres-safe". Commit carries a Docs trailer.                                                                                                                         |

## Findings

- Found: a lone surrogate (or NUL) in message `metadata` made `prisma.chatMessage.create()` fail after the model had already answered, so the user lost the answer. Fixed at the repository write chokepoint.
- Found: `sanitizeUserFacingErrorMessage` only masked URLs and JSON-shaped text, so Prisma text reached the stored reply and the SSE error. Fixed for every lane that uses it.
- Not confirmed: which exact field held the surrogate in the owner's chat (the production log gives the message id only). Both known causes of this Postgres error are repaired.

## Open gaps

- L03, L04, L08: the owner's chat on the deployed app after this ships.
