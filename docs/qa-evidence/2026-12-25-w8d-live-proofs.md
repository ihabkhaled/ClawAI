# QA evidence - w8d-live-proofs

Batch: w8d-live-proofs
Date: 2026-12-25
Commits: the commit that adds this file (no code changed)
Verdict: PARTIAL

Live checks on https://claw-ai.co. Live version: v1.341.1 (recorded deployed commit 0f81c209ae, version shown on the
screen). v1.342.0 and v1.343.0 are tagged but not deployed (their releases failed or were cancelled), so nothing in
them was tested. Headless browser only. Model: OpenRouter `deepseek/deepseek-v4.1-flash-1214`.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                     |
| ---- | ----------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | NOT_APPLICABLE | No code changed.                                                                                                                                                       |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_APPLICABLE | No code changed.                                                                                                                                                       |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | Scripted API calls; at the money limit a chat send answered 429 `PROVIDER_COST_BUDGET_EXCEEDED` "Monthly plan usage limit reached". Server logs were not read.         |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | PASS           | `card-once.png`, `card-always.png`, `answer-once.png`, `money-refusal.png` (kept outside the repository, in the git-ignored lab folder `prod-qa/w8d`).                 |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No committed spec covers these live paths.                                                                                                                             |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN        | Card checked as administrator only (the one account with GitHub connected); refusal checked on one non-administrator test account only.                                |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | One desktop width, English.                                                                                                                                            |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | Allow once ran one read; "Always allow this tool" made the next read of that tool run with no card; the limit shows a plain panel with the reset date and "See plans". |
| L09  | Product verification (it does what the owner asked, edge cases decided) | FAIL           | A GitHub file's content never reaches the model (finding 1). A card of another chat can be shown in this one (finding 2).                                              |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_RUN        | Refusal at the limit proven. Use continuing on bought credit NOT proven: charging is off (see below).                                                                  |
| L11  | Regression (neighbouring features still work)                           | NOT_RUN        | Only the three paths above were exercised.                                                                                                                             |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | Each read asked first; no card was answered for any other repository (read only calls); no value of any login printed. No abuse testing on production.                 |
| L13  | Performance and accessibility                                           | NOT_RUN        | Not measured. Answers with a tool call took 14 to 24 seconds.                                                                                                          |
| L14  | i18n (13 locales, RTL)                                                  | NOT_RUN        | English only.                                                                                                                                                          |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | This record only; nothing pushed by this agent.                                                                                                                        |

## Results

1. Connected app (GitHub, throwaway test repository): PASS for the card. It offers "Allow once", "Allow for this chat",
   "Always allow this tool", "Deny", with a countdown. Listing the repository root answered correctly. The "always"
   rule set by the check was put back to "ask"; before and after, no GitHub tool had a standing permission.
2. Plan monthly money limit refusal: PASS. A temporary non-public plan with a money ceiling of 0 was created through
   the admin API and given for under a minute to one test account (Unlimited). The send was refused (429, no model
   call) and the screen showed "You have reached this month's usage limit". The account was put back on Unlimited
   (limit flag false again, usage unchanged) and the temporary plan was retired with no users on it. Leftovers: the
   retired plan row; the account's Unlimited grant now runs 12 months from today (the earlier end date is not readable
   through the API).
3. Continuing on bought credit past the limit: NOT PROVEN. `payg.credit.enabled` and `payg.credit.pilot_user_ids` have
   no value on production, every test account reports `meteringEnabled: false` and holds no bought credit. Proving it
   needs credit charging switched on for one test account (the pilot list) and bought credit on it. Neither was done.

## Findings

1. High for the GitHub app. `get_file_contents` on a file answers OK, but the model gets no file text: the result's
   non-text (embedded resource) block is dropped. Cause in code:
   `apps/claw-plugin-service/src/modules/mcp-servers/managers/mcp-client.manager.ts`, `toCallResult` keeps `text`
   blocks only. Not fixed (no code in this task).
2. Medium. A waiting card of one chat also appears in another chat of the same user while a reply is in flight:
   `apps/claw-frontend/src/hooks/plugins/use-plugin-consent-prompts.ts` asks for all pending requests, not the
   conversation's. Seen once, after the earlier chat's script was stopped with a card still waiting. Not fixed.

## Spend

About 8 tool-using chat turns of about 18,500 input tokens each on the flash model; estimated under 0.05 USD (not read
from the ledger). The refused send cost nothing. No Claude model.

## Open gaps

- L05, L11, L13, L14: not run; lead decides.
- L06, L07: other roles, widths and Arabic not checked.
- L09: findings 1 and 2, owner of the plugin and frontend code.
- L10: bought credit past the limit, needs the lead's or owner's order for the pilot list.
- L15: the lead, at commit time.
