# Owner-approved decisions and bugs after the every-byte release (2026-12-03)

The owner approved the whole list recorded after v1.268.4 ("fix them all, yes to all your picks"). Production was not
signed in to or changed while this was built; each item has its own QA record under
[docs/qa-evidence](../qa-evidence/).

## Decisions now enforced

| Decision                                                                       | Record                                                                                            |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| Every service refuses an account that still has to change its password         | [ADR-265](../13-adr/adr-265-forced-password-change-is-enforced-by-every-service.md)               |
| Deleting an account deletes its files                                          | [ADR-266](../13-adr/adr-266-deleting-an-account-deletes-its-files.md)                             |
| Hidden Gemini thinking is recorded and never billed                            | [ADR-267](../13-adr/adr-267-hidden-gemini-thinking-is-recorded-and-never-billed.md)               |
| The operator gets mail when a virus scanner stays down                         | [ADR-268](../13-adr/adr-268-health-service-mails-the-operator-when-a-virus-scanner-stays-down.md) |
| Blocked or deleted accounts lose agent devices, session keys and runner tokens | [ADR-269](../13-adr/adr-269-agent-credentials-stay-in-agent-service-and-end-with-the-account.md)  |
| A client can only raise a memory's sensitivity                                 | [rules/57](../../rules/57-memory-and-context-pack-integrity.md)                                   |
| Admin user actions sit in a "More" menu; deleting a file asks first            | frontend                                                                                          |

## Fixed

- file-service: protected or unreadable PDF answers 422; stuck archives recover; wrong archive password is its own
  error; password-protected ZIPs unlock and are still scanned; a retried unlock no longer duplicates files.
- Gmail attachments download through the authenticated route.
- workspace-service: a long chain run answers `RUNNING` instead of timing out; orphaned runs are swept.
- live-service: a failed or viewerless Live run ends; open upload space is capped across free accounts.
- research-service: provider replies are validated, size-capped and replaced by fixed messages; a paid provider that
  refuses is rested for 15 minutes.
- Whole private-key blocks are masked everywhere text is published or stored (`@claw/shared-utilities`).
- Remaining English strings, raw codes, right-to-left and wrapping flaws; AI review of all 13 locales (no native
  speaker has read them).
- The first revocation or password-change check after a service restart answered "no" (found in integration).

## Deploy notes

- Two additive migrations: auth (`unbilled_thinking_records`), file (`deleted_accounts`). No new environment variable.
- Every image rebuilds (shared packages). auth-service should be up before agent-service and chat-service.
- Accounts already flagged to change their password lose device and runner access until they change it.

## Known gaps, recorded

- A Live run waiting for a worker slot still accrues billable viewer time.
- A chain run does not survive a redeploy.
- The VS Code extension does not handle `PASSWORD_CHANGE_REQUIRED`.
- Native Gemini calls bill thinking while the compatible path does not.

knowledge delta: ADR-265 to ADR-269, ADR-144 and ADR-259 amendments, ADR index, rules/16 and rules/57, context maps,
service guides, workspace CLAUDE.md notes, package READMEs, runbooks, QA records and this change record.

Repo QA scripts that create throwaway accounts now change the first password before using them
(`tools/__tests__/qa-scripts-rotate-password.test.mjs` guards it): under ADR-265 they were refused, and some counted
that refusal as a passing authorization check.
