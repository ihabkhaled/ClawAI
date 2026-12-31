# ADR-333: An alert keeps a small snapshot of the log lines around it

- Status: Accepted
- Date: 2026-12-29

## Context

A high threat alert says what was seen, not what the services logged around it. By the time an admin looks, the
lines are hard to find, and raw log text can carry secrets.

## Decision

1. The watchdog reads a time window from server-logs-service over an internal, service-token route, after the
   window plus a delay, once per new or reopened high threat alert. A plain duplicate of an alert that is
   still open asks for nothing.
2. Only allowlisted fields are kept. Line text is never stored.
3. The snapshot is shown on the alert detail only; AI analysis, export and e-mail never read it.
4. It is off by default. Its caps (rows, size, per hour, timeouts, attempts) are registry settings of the
   `watchdog` scope, changed by an admin and audited.
5. It is stored in `watchdog_alert_evidence` under the same retention and backups as the other collections.
   One row per alert. A reopen replaces that row with a fresh `pending` snapshot (`claimedAt` null,
   `attempts` 0) even while a collection holds it; that run no longer matches `finish` and its late
   result is dropped.
6. The hourly cap is global across alerts and counts takes, not rows. Each row keeps its take times
   (`takenAt`, pruned to the last hour, carried over by a reopen), and `countSince` sums them; a
   refused request adds no take and keeps the earlier ones. Rows written before `takenAt` existed
   count once by `createdAt` unless they are `skipped`. A refused reopen never writes over a taken or
   queued snapshot; only a `skipped` row is replaced.

## Alternatives rejected

- **Store raw lines and mask them:** pattern masking kept leaking secrets.
- **Query the logs when the alert is opened:** the lines may be gone, and every view would load the log store.

## Consequences

- A busy minute can give a `partial` snapshot; an empty one does not prove nothing happened.
- An intruder who owns a service can forge or silence its lines.
- The admin web settings screen lists the `watchdog` scope at `/admin/settings/watchdog`; an admin edits the caps there.

Details: [service guide](../04-backend/service-guide-security-watchdog.md).
