# Live & Videos and Highlight Studio can be switched off per role or plan

## What changed for you

- An administrator can switch off **starting** Live & Videos or Highlight Studio work for a role or a plan. A plan can
  show it as locked with an upgrade offer, or hide it.
- **Nothing you already made is taken away.** History, captions, exports, clips, downloads, deleting, cancelling an
  upload and disconnecting your YouTube channel keep working.
- If your access ends while you watch, the Live session stops at its next check and you pay only for what you got.
- If your access cannot be checked you are told to try again. A short outage no longer turns your included Live
  minutes into "credits required".
- Each plan can now set the longest video Live may play along with and how many Live sessions you can run at once.
  Unless an administrator sets them, nothing changes.
- Highlight Studio: Free videos can now use any AI model your plan allows. Free use has its own daily limit on what
  ClawAI pays, so it can never stop a paid job.
- YouTube upload is ready and waits for ClawAI's Google keys.

## For administrators

- New: `GET /live/config`, `GET /live/admin/users/:userId/usage`, `GET /highlights/admin/users/:userId/usage`.
- Live policy: per-plan `recordedVideoMaxSeconds` and `maxConcurrentSessions`, `twitchClientId`, and `baseVersion`
  on save (409 when someone else saved first).
- Highlight policy: `platformFreeDailyBudgetMicroUsd` (5 USD) and `probesPerUserPerDay` (60), both optional. Read the
  rollback warning before setting them.
- The YouTube app screen's API says what is still missing and gives the redirect address to copy into Google.
- Retiring the plan `enabled` switch of the Highlight policy: switch those plans off in the plan editor **first**, then
  publish the policy with every plan `enabled: true`.

## Where

- live-service: `modules/access/`, `modules/sessions/`, `modules/billing/`, `modules/policy/`, `modules/highlights/`.
  Migration `20261130300000_highlight_free_budget`.
- Deploy order: shared packages, then auth-service and chat-service, then live-service (API and highlight worker).
  Roll live-service back first.
- The web app does not yet hide the buttons, translate the new codes or show the new admin fields (follow-up).

Details: [service-guide-live](../04-backend/service-guide-live.md),
[ADR-242](../13-adr/adr-242-one-feature-access-rule-and-a-monthly-thread-allowance.md).
