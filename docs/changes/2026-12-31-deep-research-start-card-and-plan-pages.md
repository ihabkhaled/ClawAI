# 2026-12-31: the Deep research start card follows the quote; plan pages and the plan form speak of paying from credit

Built, not in use: everything here follows price rule 2, which no image runs yet. Today the quote is empty and the
catalogue carries no new field, so the screens look as before.

## Before

- The chat box and the start page decided from the monthly included count. Under rule 2 they would have sent a start
  with no budget and only asked after the server refused it.
- The chat box had no options. Nothing said how long a report is kept before payment.
- Plan cards spoke of jobs a month. An administrator could not set `deepResearchStartAllowed` or
  `deepResearchRetentionDays`.

## After

1. Every surface reads the quote before a Deep research send. It sets the range, the options and the retention line,
   or says why nothing can start.
2. Chat sends carry the ticked options (`deepResearchOptions`) through chat-service to research-service.
3. After the price cutover, plan cards say "pay as you go from your credit" with the days reports are kept.
4. The admin plan form edits the access switch and the retention days (0 = no automatic expiry).

## Deploy

auth-service, research-service, chat-service and the web app. research-service must not be older than chat-service: its
internal start refuses an unknown `options` field. No migration, setting or environment variable. Rollback: revert.

Not changed: the dropdown caption, the usage row and the buy card still describe the monthly count.

Stale when: the quote's shape or the price rule changes.
