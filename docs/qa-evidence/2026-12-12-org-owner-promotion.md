# QA evidence - a deleted organization owner hands the agent organization to the next person

Batch: ADR-293 addendum: agent-service promotes the longest-standing admin, else member, when the only OWNER is deleted
Date: 2026-12-12
Commits: see the commit that carries this record
Verdict: PARTIAL

Scope: `apps/claw-agent-service/src/modules/account-deletion` (new `OrganizationHandoverRepository`, the existing `user.deleted` subscriber's service calls it as its last step; the old sole-organization and membership steps left `deleteRemaining`). One transaction per organization under a row lock: promote the longest-standing ADMIN, else MEMBER (createdAt, then id), remove the leaving member; delete an organization with nobody left. No schema change, no migration, no new event or channel. The promoted member is not notified (a shared-types kind and auth-service text are needed).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                         |
| ---- | ----------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | account-deletion folder 7 files 62 tests pass; whole agent-service workspace 95 files 1,176 tests pass                                                                                                     |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | agent-service `npm run typecheck` exit 0; eslint on src/modules/account-deletion exit 0 with no warnings; prettier --write on the folder; build not run                                                    |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no running stack was used: publishing a real user.deleted event to the dev broker and reading the handle log line was not done for the new organization step                                               |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no UI changed; the organization screens read the same membership rows                                                                                                                                      |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | the new repository spec drives an in-memory database with a row lock and commit-or-discard transactions, not Postgres; a real two-connection lock test against claw_agent was not run                      |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | role rules asserted: OWNER leaving promotes ADMIN before an older MEMBER, a co-OWNER blocks any promotion, an ADMIN or MEMBER leaving never promotes; no route or plan gate changed                        |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no UI change                                                                                                                                                                                               |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | the owner's rule was checked in specs only; deleting a real account that owns a real organization and reading the result in the fleet screen was not walked                                                |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | specs cover owner with admin, owner with only members, owner alone (organization, access policies and device references removed), several organizations, repeated event, tie on createdAt, concurrent runs |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no money, quota, price or customer-visible copy changed; no new tunable number (the batch size already existed)                                                                                            |
| L11  | Regression (neighbouring features still work)                           | PASS           | every other deletion step is untouched and its specs pass; the organization counts moved from `deleteRemaining` to the new step, the service spec and repository spec were updated and pass                |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | scoped by the event's user id only; log line test shows event id, round and counts and no user or organization id; the row lock plus a guarded update stop a second promotion; `security:check` not run    |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | one short transaction per organization the user belongs to, batches of 500 ids; no UI                                                                                                                      |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user-facing text was added                                                                                                                                                                              |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | service guide section and the ADR-293 addendum are written; the agent-service CLAUDE.md line and the GitHub gates were not touched or read by this change                                                  |

## Findings

- The ADR-293 line that a shared organization may keep existing without an OWNER no longer holds for organizations deleted from now on; organizations that already lost their only OWNER are not repaired.
- A user_notification_requested path exists, but telling the promoted member needs a new `UserNotificationKind` and its text in auth-service, which this change does not own.
- The concurrency specs prove the transaction logic against a fake that serialises on the organization row lock; the `FOR UPDATE` statement itself is only asserted as the first statement, not executed.

## Open gaps

- Real Postgres concurrency (two replicas, same event) and a live user.deleted round trip (L03, L05, L08) are not run; the lead closes them in the dev stack before the push.
- agent-service CLAUDE.md still says a shared organization whose sole OWNER left has no OWNER; the lead updates that line.
- `npm run security:check` and the GitHub gates are not run by this change.
