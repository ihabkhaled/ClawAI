# ADR-276: The watchdog sees the host through a read-only collector, searches its own history, and records every fail2ban ban

- Status: Accepted (2026-12-06, owner brief: heartbeat and event tables with search, filters and classes; find out why watchers are
  idle; fail2ban must work and say when an IP is banned; the watchdog must see every kind of server incident). Amends
  [ADR-274](adr-274-security-watchdog-service-exists.md).
- Rules: [rule 65](../../rules/65-akinator-runs-on-every-change.md), [rule 69](../../rules/69-security-pass-on-every-change.md),
  [rule 63](../../rules/63-docs-move-with-code.md).
- QA: `docs/qa-evidence/2026-12-06-watchdog-explorer-host-collector-and-fail2ban.md`.
- Code: `apps/claw-security-watchdog/src/explorer/`, `src/watchers/{network,fail2ban,container,host,mcp,db-postgres,db-redis-mongo,log}/`,
  `infra/host/`, `infra/watchdog-db-provision/`, `apps/claw-plugin-service/src/modules/activity-feed/`, the admin page `/admin/security/watchdog`.

## Context

On production five of eight watchers were idle: network and container had no host tools in their container, the three database
watchers had no credentials, MCP had no feed. fail2ban worked on the host (seven jails, over 100 IPs banned) but the watchdog never
saw a ban. The admin page showed cards only: no search, no filters, no history.

## Decision

1. **A root host collector, not the docker socket.** `claw-watchdog-collector.service` (python3 stdlib, hardened systemd unit) writes
   JSON snapshots of docker, ports, fail2ban and host health into `/var/lib/claw-watchdog-host`, mounted read-only at `/host-collector`.
   The container never gets the socket or a root shell. A snapshot older than 120 s makes the reading watcher idle (`host-collector-stale`);
   a blind watcher never reports "all fine". Shapes: [watchdog-host-collector.md](../08-runtime-devops/watchdog-host-collector.md).
2. **fail2ban acts, the watchdog records.** Every ban/unban becomes an event and a "Recent actions" row (source `fail2ban`, target the
   IP). A ban burst is collapsed after 25 per jail per poll. The watchdog never bans (`WATCHDOG_AUTO_ACTION_ENABLED` stays false).
3. **Read-only monitoring identities for the databases.** Postgres `pg_monitor` + CONNECT, a Redis ACL user without key or CONFIG access,
   a Mongo monitor user. Provisioned by `infra/watchdog-db-provision/provision.sh`; the URLs live in the server `.env`, never in a file in git.
4. **An MCP activity feed.** plugin-service gains one internal, token-gated, metadata-only endpoint (no arguments, no results, hashed user id);
   the watcher polls it with a persisted cursor.
5. **Four severity classes, derived not stored.** low, medium, high, critical come from one pure function
   (`src/explorer/classify-severity.ts`) mirrored by one Mongo expression; a test keeps them equal.
6. **Search is Mongo-powered.** Text index plus escaped substring match, aggregation facets, histograms and a z-score anomaly list.
   **No Elasticsearch**: one more stateful service to run, secure and register everywhere is not justified at this event volume
   (90-day retention). Revisit if events exceed what an indexed Mongo aggregation answers in well under a second.
7. **Heartbeat history** is written on every state change and sampled every 5 minutes into its own TTL collection.

## Consequences

- Two more heartbeat rows (`fail2ban`, `host`): twelve dashboard domains.
- The collector is a host unit installed by a person (like the other host units); deploys update its script, not its unit file.
- Redis ACL users are runtime-only on this Redis: after a Redis restart `provision.sh` must run again, until then that watcher says so.
  **Superseded 2026-12-10:** the `redis` compose service declares the monitoring user on every start from
  `WATCHDOG_DB_MONITOR_PASSWORD`. Command-line `user` rules, not an `aclfile`: a broken file stops Redis, and one without a `default`
  entry replaces the password-protected default user.
- **Amended 2026-12-10:** the collector also copies new lines of `/var/log/auth.log` (`0640 root:adm`) into its directory. The
  single-file mount of that log went blind at every logrotate, and mounting all of `/var/log` was rejected (other logs hold secrets).
- No failed-login detection for Postgres or Mongo (those only appear in server logs); not claimed.
- Not covered yet, written down on purpose: file integrity (AIDE), kernel/rootkit, backup success checks.
- Residual risk, accepted: the auth log is plain text, so a local user can write a forged `sshd` line (`logger -t sshd`) that pre-learns an `ssh user@source` baseline entry. It needs a shell on the host already, and it can only hide one low-severity new-source event; journald trusted fields would close it.
- Residual risk, accepted: sudo failures are counted per username. Accounts at threshold-1 are never evicted and the map is hard-capped at five times its size; a flood of many distinct usernames is not counted as one burst (the sshd failure-burst detector covers the network side).
