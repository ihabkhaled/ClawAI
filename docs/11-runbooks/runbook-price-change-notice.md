# Runbook: the price change email

Sends real mail to paying customers. Off by default.

## What an existing customer is charged

A customer whose bought term of the plan is still running (grace included) pays what they paid until this mail was
sent to them; then they pay the price the mail named, never more than the price on sale. Everybody else pays the
price on sale. **While the mail is off, no existing customer is charged more.** A term that ran out (grace over)
makes the customer a new buyer. Details: [auth guide](../04-backend/service-guide-auth.md#what-a-buyer-is-charged-2026-12-25).

## Before switching it on

1. The new prices are published by an administrator. A price nobody published sends nothing.
2. Auth mail works (`CONTACT_EMAIL_*`, `CONTACT_SMTP_*`), and `PUBLIC_SITE_URL` is the public site.
3. payment-service is deployed with `cancelAtPeriodEnd`, `currentPeriodEnd` and `gatewayRenews` in its status answer.
   Without them nobody is mailed.
4. Read `GET /api/v1/admin/plans/price-change-notice/status` as an administrator. `recipients` is how many the change
   concerns now. `0` is normal: nothing will be sent. If you expect more, check the price dates and payment-service.

`PAYMENT_SERVICE_URL` of auth-service is a bare address (`https://payment-service:4018`, no path): the
client adds `/api/v1` itself. A wrong address sends no mail: `unanswered` counts the terms payment did not answer
for, so `recipients` 0 means nobody is due only when `unanswered` is 0 too.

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

## Numbers and warnings

- `notTold` in the status answer: paying customers with no price mail during their running term. Read it before
  publishing a new price.
- `stuck` above 0, or the log line `stuck in SENDING`: a run died or could not record a send. Check the mail
  server's log. If nothing left, delete those rows; the next run sends them.
- `run: stopped, the mail server refused too many sends in a row`: fix the mail server (quota, sender). The
  waiting customers kept their tries.
- To retry failed mails at once after their tries ran out, publish the same price again.

## Stop

Set `enabled` to off. It takes effect at the next run. Mail already handed to the mail server cannot be recalled.

## The admin card

The admin Plans page shows the status answer: customers not told yet, those to tell now, stuck mails, the number of
days and the last run with the mail on (`lastRun`: sent, refused, mail server reached). Hourly runs that find nobody
overwrite it with zeros.
