# ADR-285: The watchdog guards itself, and tells the internet only ok or not ok

- Status: Accepted (2026-12-11). Amends [ADR-274](adr-274-security-watchdog-service-exists.md): one more path of the
  watchdog is routed, `/api/v1/watchdog-check`, and it needs no sign-in.
- Rules: [rule 63](../../rules/63-docs-move-with-code.md), [rule 69](../../rules/69-security-pass-on-every-change.md).

What this is for: how the watchdog notices tampering with itself, who it refuses, what an outsider may learn about it,
and which row-level flagging setting wins. Read it before changing `src/self-protection/`,
`src/alerting/http/admin-api-gate.ts` or the public check.

## Context

The self-protection code existed but did little. Nothing wrote the hash chain, so an empty chain "verified". The admin
request limit and the ban of repeated bad sign-ins were never called. The heartbeat endpoint had no route, so nothing
outside the server could notice a dead or silenced watchdog. The row-level flagging switch was saved but the Postgres
watcher read only the environment.

## Decision

### 1. Every stored event goes into the chain

The event queue tells self-protection after a batch is stored; one `insertMany` appends one small entry per event
(a digest, not a copy). A unique index on the position makes two writers safe. A separate marks document records how far
the chain got, so truncation and wiping are detected. Once a minute one bounded slice is verified. A broken chain is
never repaired or pruned by the service. Three failed appends in a row make the service unhealthy.

### 2. The admin API refuses floods and forgers, not the admin

The admin's address changes and their dashboard polls, so:

- A token signed with our secret, expired or not, is never counted as an attack and a ban never applies to it. It is
  limited per user, at ten times the anonymous budget.
- A missing token is limited by address but never counted towards a ban.
- Only forged tokens ban: 5 in 10 minutes refuse that address for an hour and raise `watchdog-admin-forged-token`.
- The ban is in memory. It is not a firewall rule, and a restart clears it.

### 3. The internet learns one bit

`/api/v1/watchdog-check` answers `{"ok":true}` (200) or `{"ok":false}` (503): no watcher names, reasons or counts. The
answer is cached for 30 seconds, nginx allows 12 requests a minute per address, and failing to find out is "not ok".
`uptime-check.yml` asks it. `GET /health/heartbeat` stays internal.

### 4. A saved row-level switch beats the environment

Once an admin saves it on the dashboard, the watcher uses that value (re-read every 30 seconds; a failed read keeps the
last one). Until then the environment variable decides. One alert per hour for the same database and names.

## Consequences

- Someone who can write to the watchdog's database and rewrites both the chain and the marks is not detected.
- Automatic-action records are not chained: nothing runs automatic actions today. fail2ban action rows are not chained
  either; the event each ban raises is.
- An outsider can learn that the watchdog is unhealthy, which tells an attacker whether silencing it worked. Accepted:
  without it nobody outside the server can tell at all, and the alert has already been raised by then.
- A broken chain keeps the public check failing until a person resets it
  ([runbook section 5](../11-runbooks/runbook-security-watchdog-setup.md#5-the-outside-check-on-the-watchdog-itself)).
