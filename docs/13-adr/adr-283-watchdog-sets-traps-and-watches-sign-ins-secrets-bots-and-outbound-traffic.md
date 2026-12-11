# ADR-283: The watchdog sets traps and watches sign-ins, secrets, bots and outbound traffic

- Status: Accepted (2026-12-11, owner brief). Adds to
  [ADR-278](adr-278-watchdog-attack-outcome-and-grouping.md) and
  [ADR-276](adr-276-watchdog-host-collector-explorer-and-fail2ban-records.md).
- Rules: [rule 63](../../rules/63-docs-move-with-code.md), [rule 69](../../rules/69-security-pass-on-every-change.md).

What this is for: why the watchdog has decoy addresses, reads sign-ins from auth-service, looks for our own keys in
logs, counts 429s and bots, and ties a new outbound connection to a recent attack. Read it if you change
`apps/claw-security-watchdog/src/signals/`, the decoy block in `infra/nginx`, or auth-service's security-activity feed.

## Context

The watchdog read one log line at a time and counted by address. It could not say that one account was being guessed
from many addresses, that a session moved to another machine, that one of our keys had been written to a log, who was
being rate limited, whether a "Googlebot" was real, or that a container called a new host just after an attack.

## Decision

No new environment variable and no new setting. Alerts go through the existing path (events, alert, email).

1. **Decoy traps.** nginx answers a few addresses nothing real links to: a fake admin sign-in page (200, a static form
   whose inputs have no names, `noindex`) at `/administrator/login`, `/admin-console/login`, `/clawai-admin/login`, and
   403 for `/backup/env.txt`, `/config/secrets.env`, `/internal/credentials.txt`, `/clawai-backup.env`. Nothing behind
   them is real. They are not in `robots.txt` or a sitemap, so naming them would not invite a crawler. A hit is a
   confirmed threat (only suspicious for a verified crawler), once per address and path per hour.
2. **Sign-in feed.** auth-service keeps the last 5000 sign-ins and session refreshes in Redis for 7 days and serves
   them at `GET /api/v1/internal/security-activity?after=N` (service token; nginx answers 404 for `/internal/`). The
   account is a keyed hash plus a masked address. Recording never blocks or fails a sign-in.
3. **Per-account view.** 10 failed sign-ins for one account in 15 minutes is suspicious (once an hour). A success after
   that is a confirmed threat.
4. **Session watch.** A session whose program and country (or address) change together is a confirmed threat; one of
   program or country alone is suspicious; a new address alone is only recorded (phones do that all day). Country comes
   from the existing offline address file and is skipped without it.
5. **Secret-leak watch.** Log lines are matched against our key shapes, our literal secrets and session tokens that
   verify with our signing key. With `WATCHDOG_SELF_TEST_URL` set, public pages and their scripts are scanned every 6
   hours. The value is never stored or shown; the explorer export masks the same shapes. Once per shape and place per 6
   hours.
6. **Rate limits.** 429 answers are counted per hour, address and budget. nginx does not log which limit zone refused, so
   the budget is worked out from the route. 300 in 10 minutes from one address is suspicious; the sign-in budget is left
   to the existing `login-failure-flood`.
7. **Bots.** Requests are classed as verified crawler, fake crawler (a crawler name from an address that is not theirs)
   or other automation. 20 fake-crawler requests in an hour is suspicious.
8. **Outbound watch.** The existing network watcher already sees where containers connect. A public destination never
   seen before, within 10 minutes of an attack that reached a service, is a confirmed threat. The first run only learns.
9. **One admin page.** `GET /api/v1/admin/watchdog/signals?window=24h|7d|30d`, shown at
   `/admin/security/watchdog/signals`. Records expire after about 31 days (outbound destinations after 90).

## Consequences

- A sign-in feed that cannot be read for 15 minutes raises a `monitoring-gap`, not an empty table that looks calm.
- A session is only seen when it refreshes, so a stolen token used for minutes without refreshing is not seen.
- Production feeds the watchdog nginx and auth logs, not application logs, so the secret watch covers only those and the
  public pages.
- Outbound watch needs the host collector; without it nothing is recorded.
- A visitor who types a decoy address raises a real alert. That is the trade for having no false positives from
  ordinary browsing.

## Alternatives rejected

- Serving a fake file with fake keys: it teaches scanners our shapes and a fake key is indistinguishable from a leak.
- Reading sign-ins out of the auth database: a second reader of another service's database.
- Learning sessions from access logs: the logs carry no session or account.
