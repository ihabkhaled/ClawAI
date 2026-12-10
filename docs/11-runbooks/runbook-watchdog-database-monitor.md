# Runbook: the watchdog's read-only database monitoring identities

The Security Watchdog watches Postgres, Redis and Mongo with identities that can only look at metadata. It never uses an
application or bootstrap superuser. Until these identities exist and their URLs are in the server `.env`, the
`db-postgres` and `db-redis-mongo` watchers stay idle with reason `source-not-configured` (the dashboard says so).

## What each identity can do

| Database | Identity                                                                                                                  | Can read                                                                                                                          | Cannot                                                                                    |
| -------- | ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Postgres | role `watchdog_monitor`: `LOGIN`, `pg_monitor`, `CONNECT`, `SELECT` on `pg_hba_file_rules`; read-only, 10 s statement cap | `pg_stat_activity` (connections, running statements), `pg_roles`, `pg_extension`, `pg_settings`, `pg_hba_file_rules               | any table, `pg_read_file`, write, create, superuser                                       |
| Redis    | ACL user `watchdog_monitor`: `+ping +info +client\|list +acl\|list +acl\|log`, no key pattern                             | memory and key counts (`INFO`), clients and their last command (`CLIENT LIST`), ACL users (`ACL LIST`), failed logins (`ACL LOG`) | `GET`, `KEYS`, `CONFIG` (so `requirepass` stays unreadable), `FLUSHALL`, anything on keys |
| Mongo    | user `watchdog_monitor`: `clusterMonitor` + custom `watchdogUserViewer` (`viewUser`, `viewRole`)                          | `$currentOp` (connections and operations), start-up options (is `--auth` on), the user list with roles                            | read or write any collection, create users, read credentials                              |

Known limits, said plainly: failed Postgres and Mongo logins are written only to the server logs, so those two watchers do
not see them (Redis does, through `ACL LOG`). `usersInfo` and `ACL LIST` run with a monitor that can in principle ask for
password hashes; the password is 48 hex characters, so an offline attack on a hash is not realistic, but it is why the
identities are not shared with anything else.

`+acl|log` also allows `ACL LOG RESET`: whoever holds the monitor password can empty Redis's failed-login log. Redis cannot
allow `ACL LOG` and deny its `RESET` argument (checked on Redis 7.4), and the watcher needs `ACL LOG`, so the grant stays.
Everything else under `ACL` (`SETUSER`, `DELUSER`, `GETUSER`) is denied. A test in `self-protection/__tests__/db-provision.test.ts`
fails if the grant grows past the commands the watcher sends.

## Provision (production, run by the lead)

```bash
cd /srv/clawai
bash infra/watchdog-db-provision/provision.sh --env /srv/clawai/.env --dry-run   # look first
bash infra/watchdog-db-provision/provision.sh --env /srv/clawai/.env
docker compose ... up -d security-watchdog                                       # picks the new env up
```

The script is idempotent. It reads the root credentials from each running container (never from a file), generates
`WATCHDOG_DB_MONITOR_PASSWORD` once if missing (an existing one is never overwritten), applies the role/ACL/user to every
running `claw-pg-*` instance, `claw-redis`, `claw-mongodb` and `claw-mongo-security-watchdog`, and writes three keys:

| Key                            | Value                                                                                    |
| ------------------------------ | ---------------------------------------------------------------------------------------- |
| `WATCHDOG_DB_MONITOR_PASSWORD` | generated once, 48 hex characters                                                        |
| `WATCHDOG_POSTGRES_URL`        | comma-separated `postgres://watchdog_monitor:<pw>@<service>:5432/<db>`, one per instance |
| `WATCHDOG_REDIS_URL`           | `redis://watchdog_monitor:<pw>@redis:6379`                                               |
| `WATCHDOG_MONGO_TARGETS_URL`   | comma-separated `mongodb://watchdog_monitor:<pw>@<service>:27017/admin?authSource=admin` |

`--refresh-urls` rewrites the three URL keys (for example after adding a Postgres instance); `--only pg|redis|mongo`
limits a run; `--no-env-write` applies to the databases only. Secret values are never printed, and never put on a command
line: they travel on stdin, or as an environment variable that `docker exec -e NAME` copies without its value.

### The Redis user survives a restart

This Redis has no `aclfile`, so a user made with `ACL SETUSER` dies with the process. The `redis` service in both
databases compose files therefore declares `watchdog_monitor` again on every start, from `WATCHDOG_DB_MONITOR_PASSWORD`
(by SHA-256 hash, same rights, no key pattern). An empty or malformed value adds no user and Redis starts as before. No
ACL file is used: a bad one stops Redis, and one without a `default` entry resets the default user.

A container reads the variable only when it is created, so after the first provisioning run, or after changing the
password, recreate Redis once (a few seconds of downtime; the data volume is kept). A deploy never recreates databases:

```bash
cd /srv/clawai
docker compose --env-file /srv/clawai/.env -p claw -f docker/docker-compose.prod.databases.yml up -d --no-deps redis
```

Check after a restart: `docker restart claw-redis`, then the `db-redis-mongo` heartbeat returns to `active` on its own.
`provision.sh` prints a line when the running container does not hold the current password.

The Postgres half is `infra/postgres/watchdog-readonly-role.sql`; run by hand it needs the password as a psql variable on
stdin, never in a file or an argument (see the header of the file).

## Check it works

- Dashboard heartbeats: `db-postgres` and `db-redis-mongo` show `active`, not `idle`.
- `idle` with `input-unreadable:postgres` or `input-unreadable:redis-mongo`: the message names the instance and the error
  (wrong password, role missing, container down). Re-run the script.
- Dev proof (2026-12-06): the integration tests in `apps/claw-security-watchdog/src/watchers/db-postgres/__tests__/live-integration.test.ts`
  and `.../db-redis-mongo/__tests__/live-integration.test.ts` run against the dev stack when `WATCHDOG_IT_*_URL` is set
  (monitor identity) and `WATCHDOG_IT_*_ADMIN_URL` (a superuser, for the crafted conditions). They prove the monitors are
  denied table/key/collection access, that the watchers leave idle and heartbeat, and that a crafted superuser, a
  no-password ACL user, failed logins and a root Mongo user are detected, then removed.

## What the watchers report

- Postgres: connection spike, injection-shaped statement (statements are reduced to their shape before leaving the
  watcher), `trust` in `pg_hba` from the network, weak auth method or `password_encryption`, a new role or one that gained
  SUPERUSER/REPLICATION/CREATEROLE/BYPASSRLS, a new extension (dangerous ones are confirmed threats), a query running longer
  than `WATCHDOG_POSTGRES_LONG_QUERY_MS` (default 300000).
- Redis: an enabled `nopass` user with full access, a new ACL user (confirmed when unrestricted), failed-login bursts,
  risky commands from clients outside the internal prefixes, memory and key-count spikes.
- Mongo: access control off, a new user (confirmed when it holds a powerful role), an admin database used from an
  unexpected address, very large operations.
- Not detectable with these identities and not claimed: reachability from the internet (the docker network cannot probe
  itself; the host collector's `network.json` is the source for listening ports), failed Postgres and Mongo logins.
- A failed-login burst finding carries outcome `refused`, so it counts on the attack dashboard. Today only the Redis one
  can fire: [outcome coverage](../04-backend/watchdog-outcome-coverage.md).

## Remove

Postgres: `DROP OWNED BY watchdog_monitor; DROP ROLE watchdog_monitor;` in each instance's application database.
Redis: `ACL DELUSER watchdog_monitor`. Mongo: `db.getSiblingDB('admin').dropUser('watchdog_monitor')` and
`dropRole('watchdogUserViewer')`. Then delete the four `.env` keys; the watchers fall back to `source-not-configured`.

## Password method (2026-12-06)

The watchdog's Postgres client supports `scram-sha-256` only. A server that asks for md5 or a cleartext password is refused with `unsupported postgres authentication method (only scram-sha-256 is supported)`, and that watcher goes idle. Set `password_encryption = scram-sha-256` and `host all all all scram-sha-256` in `pg_hba.conf`, then re-run `provision.sh` so the monitoring role's password is stored as a SCRAM verifier.
