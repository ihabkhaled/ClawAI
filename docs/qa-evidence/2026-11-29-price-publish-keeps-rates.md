# QA evidence - price-publish-keeps-rates

Batch: price-publish-keeps-rates
Date: 2026-11-29
Commits: the fix(routing) commit that adds this record
Verdict: PARTIAL

Money bug: publishing from the admin Model Prices page cleared every rate the page does not send (cache write,
reasoning, per-unit rates). `publishModelCostSchema` gave every rate `.default(null)` and the repository wrote the body
into a new version. Wanted: an unsent rate is carried over from the replaced version; an explicit null still clears.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                        |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | New `model-cost-publish-carry-over.spec.ts` (real pipe, controller, service, repository; Prisma faked) failed 7 of 13 before the fix; now 14/14. Price specs 5 files / 183; whole routing service `npm test` 141 files / 2197                             |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | routing `npm run typecheck` exit 0; eslint `--max-warnings 0` on the 10 changed source and spec files exit 0; `prettier --end-of-line auto --check` on them clean. Build not run by hand (pre-push gate)                                                  |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | A publish writes a price row and this batch was ordered to touch no database and restart no container                                                                                                                                                     |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | No browser allowed in this batch; no frontend file changed                                                                                                                                                                                                |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No live e2e run: it needs a publish against a database                                                                                                                                                                                                    |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN        | Controller guards are unchanged (`@Roles(ADMIN)`, `ADMIN_MODELS_MANAGE`), but no live call as a FREE user was made                                                                                                                                        |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | Server-only change; no UI file touched                                                                                                                                                                                                                    |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Walking an admin publish on the page needs the running stack and a database write                                                                                                                                                                         |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Spec cases: unsent rates kept, explicit null clears, explicit 0 stays 0, half-mentioned token pair refused (4 cases), first price starts empty, dated and `models/` ids copy their own row, a longer model name copies nothing                            |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | Checked against `weighted-tokens.utility.ts`: a null cache-write, cached or audio rate bills as input, reasoning as output, a null per-unit rate as 0. Cost class is no longer reset to STANDARD by omission; per-unit family refuses a token sync (spec) |
| L11  | Regression (neighbouring features still work)                           | PASS           | Routing `npm test` 141 files / 2197 tests green, seed, catalog, fallback-rate and sync specs included. 4 mock assertions gained the new second `publish` argument; 1 DTO test now expects an absent key, not null                                         |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_RUN        | `security-check.mjs --only=audit,pins`: 2 PASS, 0 FAIL. gitleaks, history, OSV and alerts were not run (the agent was told to run no git command). Guards and bounds (0 to 1,000,000,000, integer) unchanged                                              |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | Admin write path; at most two extra unique-key reads, only for a dated or prefixed model id; no UI                                                                                                                                                        |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No user-facing string added or changed                                                                                                                                                                                                                    |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Routing service guide and billing threat model updated; the GitHub gates can only be read after the lead commits and pushes                                                                                                                               |

## Findings

1. The same loss happened on a first row under a dated or `models/` id, for an admin publish and for a provider sync:
   the model was billed from the family row, and the new exact row started empty. Both now copy from that row.
2. An omitted `costClass` reset the model to STANDARD. It is now carried over like a rate.
3. The seeders lose nothing: they only fill gaps, or replace a row the seed itself wrote with the seed's full rate set.
4. A provider sync on an exact row already carried over the columns the provider does not publish.
5. Rows published before this fix are not repaired. A read-only query for them was given to the lead.
6. Still stale, not edited here: `apps/claw-routing-service/CLAUDE.md` says an admin publish without the audio rate
   clears it, and a comment in frontend `model-cost.types.ts` says the same.

## Open gaps

- L03, L04, L05, L08: lead, on the dev stack: publish from the Model Prices page over a row with a cache-write rate, then
  read the version list.
- L06: lead, a FREE user's POST must answer 403.
- L12: lead, full `npm run security:check` before the commit.
- L15: lead, after the push.
- Test data: none created.
