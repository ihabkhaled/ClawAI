# Runbook: the price change email

Sends real mail to paying customers. Off by default.

## Before switching it on

1. The new prices are published by an administrator. A price nobody published sends nothing.
2. Auth mail works (`CONTACT_EMAIL_*`, `CONTACT_SMTP_*`), and `PUBLIC_SITE_URL` is the public site.
3. payment-service is deployed with `cancelAtPeriodEnd`, `currentPeriodEnd` and `gatewayRenews` in its status answer.
   Without them nobody is mailed.
4. Read `GET /api/v1/admin/plans/price-change-notice/status` as an administrator. `recipients` is how many the change
   concerns now. `0` is normal: nothing will be sent. If you expect more, check the price dates and payment-service.

## Switch on

Set `auth.billing.priceChangeNotice.enabled` to on at `/admin/settings`, with a reason. The next hourly run sends, at
most `batchSize` mails a run.

## Check

- Log lines `notify: price change notice sent to user=<id>`.
- Table `price_change_notices`: `SENT`; `FAILED` is retried up to `maxAttempts`; `SENDING` older than an hour is a run
  that died. It is not retried. To send again after confirming nothing left the mail server, delete that row.

A mail server that cannot be reached uses up nobody's attempts: the run logs `run: the mail server cannot be reached`
and tries again next hour. A server that answers but refuses every send (a sending limit, a refused sender) does use
them; after fixing it, delete the `FAILED` rows of terms that have not ended.

## Stop

Set `enabled` to off. It takes effect at the next run. Mail already handed to the mail server cannot be recalled.
