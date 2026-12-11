# Watchdog FAQ

What this is for: short answers to the questions the watchdog's alerts raise most.
Who reads it: the operator who receives the alerts.

Words are defined in the [glossary](watchdog-glossary.md).

## Why so many Low alerts?

The internet is scanned all day. Bots ask every site for files like `.env` or `/etc/passwd`. nginx refuses these, and the
watchdog still records them. A request that got nothing back is graded Low.

One scan run is grouped into one alert. A group in which everything was refused at the edge is background noise: the main alert
list hides it, and the "Refused at edge" view shows it. Nothing is deleted or closed. A request that was served, caused a server
error or has an unknown outcome is never grouped.

## Is a 404 safe?

For that one request, yes: nothing was returned. The alert shows it as **Refused at the edge** (nginx refused it by policy) or
**Not found** (it reached the site and there was nothing there).

It says nothing about the other requests from the same address. Check them:
[triage runbook, step 3](../11-runbooks/runbook-watchdog-alert-triage.md#3-check-the-related-events).

## What does "Sent in digest" mean?

The alert is Low, so it did not get its own email. It was put into one summary email with the other Low alerts. The digest goes
out once a day by default (`WATCHDOG_ALERT_DIGEST_INTERVAL_MS`).

A High alert can show it too: only 20 High alerts an hour get their own email, and the rest are listed in one summary.

It is about the email only. It does not mean anyone has looked at the alert or that it is closed.

## Why did the same attacker create several alerts?

Requests that got nothing back are grouped into one **campaign** alert while the run keeps going. You still see several alerts
when:

- it paused for more than 10 minutes, so a new campaign started;
- it tried different kinds of attack;
- a request was served, caused a server error, had an unknown outcome or was a confirmed threat. Those keep their own alert, so
  they cannot hide inside a refused group;
- the alert is older than campaign grouping, when every path made its own alert.

To see everything one address did, search `ip:192.0.2.7` (use the real address) on the Events page.

## What can the watchdog not see?

- **Request bodies.** They are not logged. An attack inside a form or a JSON body is invisible to the log watcher.
- **What was in the answer.** It sees the status and the number of bytes, not the content.
- **Where a redirect went.** The follow-up request, if there is one, is graded on its own.
- **Anything whose watcher has no input.** A watcher that cannot read its source shows as not receiving input on the dashboard.
  An empty alert list does not prove that everything is monitored.

It does block one thing: an address whose attack the access log confirms, for 24 hours. See
[the auto-block runbook](../11-runbooks/runbook-watchdog-auto-block.md). Every other ban is fail2ban's own; the watchdog only records those.
