# The web can show a Deep research job's money

Date: 2026-12-30. Service: frontend.

## Before

The chat card and the job page showed a paused job's status, but no money. The job page did not say why it was paused.

## After

Both read an optional `money` view and the decision deadline of a job paused at its limit, in 13 languages. The job page
names the pause reason.

**Nothing changes on screen yet:** no server sends these fields.

## Why this order

The web must read a field before a service writes it.

## Left open

- The quote form, and pause, resume and finish now: they need endpoints that do not exist.
