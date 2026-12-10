# ADR-277: Watchdog events carry a verdict, the explorer searches and exports them, and noisy detectors are narrowed

- Status: Accepted (2026-12-07, owner brief: split the page, export for a security engineer, search every table, classify the first
  days of events, report real incidents, stop alerting on everything). Amends
  [ADR-276](adr-276-watchdog-host-collector-explorer-and-fail2ban-records.md).
- Rules: [rule 65](../../rules/65-akinator-runs-on-every-change.md), [rule 69](../../rules/69-security-pass-on-every-change.md),
  [rule 63](../../rules/63-docs-move-with-code.md).
- QA: `docs/qa-evidence/2026-12-07-watchdog-verdicts-search-export.md`.

## Context

The first production days produced hundreds of events. Almost all were expected behaviour: databases mounting their own volumes,
application pools opening a few connections, an expired admin session polling, calls to provider APIs. A person could not tell an
incident from a scan or a flag, could not search the alerts, and could not hand the data to anyone. The page loaded every section at
once.

## Decision

1. **A verdict next to severity**: `incident`, `attack`, `posture`, `operational`, `activity`. Derived from `rawEvidence.kind` and
   severity by one pure function mirrored by one Mongo expression; never stored on events. Every emitter sets a `kind`.
2. **One search syntax** for events, alerts and actions: words, `"phrase"`, `field:value`, `-negation`. At most 200 characters and 10
   terms, every value regex-escaped.
3. **Export** as CSV, JSON or a Markdown report, admin only, capped at 10,000 rows with a truncation header, spreadsheet formulas
   neutralised, secret-shaped tokens redacted, and each export logged.
4. **Six URL tabs** under `/admin/security/watchdog` (overview, alerts, events, heartbeats, insights, actions). Each loads only its own
   data; the old `?view=` links redirect.
5. **Narrow the detectors, never mute them.** An allow-list entry names the exact container, path, process or host and the condition
   (for example read-only). An error or an unknown value still alerts. The exact thresholds and entries are in
   `apps/claw-security-watchdog/CLAUDE.md`.
6. **Two detectors for success, not attempts**: `probe-succeeded` (a secret path answered 200 or 206) and
   `credential-attack-succeeded` (a login that succeeds after repeated failures or an attack signature from the same address).
7. **The hosting provider's agent is left alone.** Its port is expected only while that process is the listener.
8. **No change to fail2ban.** `ignoreself` already protects the server's own addresses, and nginx logs the connection address, so a
   header cannot claim to be the server. The owner's address changes, so it is not allow-listed.

## Consequences

- Fewer alerts. Old noisy alerts stay until acknowledged.
- The egress allow-list must change together with the code that calls a new host.
- A real user who mistypes a password five times and then signs in raised `credential-attack-succeeded`. Amended 2026-12-10: the
  threshold is 10, because five typos or five people behind one office address were reported as critical.
- Search is substring matching over indexed Mongo collections, not Elasticsearch (ADR-276 point 6 still holds).
- The new admin routes are listed in the anchored nginx location; a new route needs a line there.
