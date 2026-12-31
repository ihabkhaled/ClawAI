# 2026-12-31: the Deep research cancel and refund rules are readable everywhere

Before: the pages said nothing about cancelling Deep research until the newer price rule was in force; the success share
(how much a report must deliver before there is no refund) was not published; the paid start boxes and the Deep research
page in the app showed neither the rules nor the testing phase notice.

After, today (the price switch is off): the terms, refund policy, Deep research page, teaser, buy card, Deep research
page in the app, paid start boxes and job page say that cancelling a job after it started searching does not undo the
charge or the count and is not compensated. No number, price or option is mentioned.

After the switch: the same places add, from the admin settings: a finished report that delivered more than the success
share (seeded 30%) is not refunded, at or below it everything returns; an option that used at least the good-result share
(seeded 30%) is a good result whose work is not refunded; up to the full-price share (seeded 50%) an option costs what it
used, above it the full price. A cancel is charged what was used. Changed the same day: past the full-price share the job
itself is charged in full too, and a cancel follows the same line, options included ([record](2026-12-31-deep-research-full-price-of-the-job.md)).

13 languages. auth-service adds `deliveredBps` to `GET /api/v1/credit/pricing-stage`: deploy it with or before the web
app (without the field the web app says no number).

Decision: [ADR-342](../13-adr/adr-342-one-admin-switch-shows-the-testing-phase-notice.md).

Stale when: the price switch ships (the "today" sentence and the old chat cancel words can be removed), or a settlement
rule changes.
