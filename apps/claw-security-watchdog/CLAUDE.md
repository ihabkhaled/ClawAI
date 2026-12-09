# Claw Security Watchdog — Development Rules

## Service overview

Watches the production host (server logs, network, nginx, containers, MCP, Postgres/Redis/Mongo,
TLS certs, known vulnerabilities), runs AI models to analyze and safely verify suspicious events,
and alerts an admin via dashboard + email. Full contract and env vars: [`README.md`](README.md).

**HTTP surface** (`src/http/server.ts`, port 4100, plain http, no host port): `GET /api/v1/health` (liveness, health-service and the container check), `GET /health/heartbeat` (the watchers' verdict, never routed), `/api/admin/watchdog/{alerts,alerts/search,alerts/:id/ack,heartbeats,heartbeats/history,events,insights,actions,actions/search,export}` (the dashboard API; nginx routes exactly these as `/api/v1/admin/watchdog/*`, the service checks the admin JWT and the live session through auth-service's internal `sessions/:id/state`, failing closed) and `/watchdog/admin/*` (settings, never routed). A path with `..`, a backslash or an encoded dot or slash is refused.

**This is not a NestJS service** — unlike every other `apps/claw-*-service`, it has no DI
container. Each watcher is a plain module under `src/watchers/<domain>/index.ts` exporting a
`start()` function, dynamically imported by `src/main.ts` (`fs.readdir`, no hardcoded list). Keep
it that way: do not introduce `@nestjs/*` here, and do not add your watcher's name to `main.ts`.

## Ownership

- `src/shared/*` is the shared skeleton. Treat it as a stable contract: `event-bus.ts`,
  `mongo-client.ts` and `feature-flags.ts` export exactly what README.md documents. If your
  watcher needs something new from one of these files, add an export, don't change the shape of
  an existing one out from under every other watcher.
- `src/main.ts` is owned by the skeleton, not by any watcher. It needs no edit when a watcher is
  added or removed.
- `src/watchers/<your-domain>/` is yours alone once you create it. One subsystem agent per
  directory; never edit another watcher's directory.

## Baseline rules that still apply

This workspace is still a Claw backend service for everything that isn't Nest-specific:
[`docs/04-backend/backend-service-baseline.md`](../../docs/04-backend/backend-service-baseline.md)
— no `any`, no `console.log` (use `src/shared/logger.ts`), no `!` non-null assertion, no
`process.env` outside a dedicated config reader, every function has an explicit return type, no
default exports, every third-party library wrapped in its own utility file (`src/shared/logger.ts`
is that wrapper for `pino`; add one the same way for any new library).

## Safety defaults (do not change without an ADR)

- `WATCHDOG_AUTO_ACTION_ENABLED` (`src/shared/feature-flags.ts`) is hard-defaulted to `false`.
  Every watcher that can take a remediation action (stop a container, ban an IP, rotate a
  credential, …) MUST check this flag immediately before acting and treat anything other than the
  literal string `"true"` as off.
- This service has its own MongoDB, never shared with another service's database, never bound to
  a public port. See [ADR-274](../../docs/13-adr/adr-274-security-watchdog-service-exists.md).

## Commands

```bash
npm run dev
npm run build
npm run typecheck
npm run lint
npm test
```

## Per-workspace docs this file does not duplicate

Root [`CLAUDE.md`](../../CLAUDE.md) and [`AGENTS.md`](../../AGENTS.md) for monorepo-wide rules
(QA evidence, security pass, git/hooks, docs-move-with-code). This file adds only what is
specific to `claw-security-watchdog`.

## Alerting: events become alerts (no AI needed)

`src/alerting` reads **`watchdog_events`** (severity `suspicious` / `confirmed-threat`) through
`WatchdogEventsPoller` (backlog newer than `WATCHDOG_RETENTION_DAYS` once at start, then a 5 s poll;
Mongo is standalone, no change streams) and, as before, `watchdog_findings`. Identical events
collapse into ONE alert per (domain, source, summary) (`dedupeKey`, `occurrenceCount`, `lastSeenAt`);
the counter is idempotent by event order, so a restart never double counts. confirmed-threat is
high (one immediate email), suspicious is low (digest). Alert status `stored` = kept, no email sent
(email disabled); `email-failed` = send threw; only `emailed`/`digested` mean a message left.

Alerts carry `category`: `monitoring-gap` (ONLY `rawEvidence.kind` monitoring-gap / config-source-unavailable, which
a watcher declares for a gap in its own inputs) or `threat`. Tamper signals (source `watchdog-self-protection`: a broken
log chain, a silenced watcher) are always threats: they email and never auto-close. A log source that WAS readable and
stops being readable emits a `suspicious` `log-input-lost` event (a source never readable stays a quiet idle). A recurrence
that reopens an ACKNOWLEDGED alert is a new occurrence: the alert goes back to pending and can email again (not for gaps or
stale backlog). `AlertResolutionSweeper`
(on start, then every 10 min) auto-acknowledges gap alerts not seen for 6 h (`acknowledgedByUserId: 'system'`,
`resolvedReason: 'not-seen-for-6h'`); threats are never auto-closed; a newer event reopens a closed gap alert.

The nginx traffic tailer (`createFileTailer`) starts at the END of an access log that already exists (`tail -f`), and at the first
line of one that appears later. Reading the history from byte 0 counted it as one burst and raised false "baseline 0" spikes and an
email on every restart (found on production 2026-12-06).

The log watcher's admin-route detector flags a 401/403 under `WATCHDOG_ADMIN_ROUTE_PREFIXES`, except under
`WATCHDOG_ADMIN_ROUTE_EXEMPT_PREFIXES` (default `/api/v1/users/me`): a signed-out browser pinging its own routes is not an attack.
A 403 reports on the first hit. A 401 reports only when one source reaches 10 in 5 minutes with no 2xx on an admin route in the
last 30 minutes (OPTIONS, HEAD and exempt paths never count as that 2xx); a tricky path or a same-line attack signature reports at once.

## Detector allow-lists and limits (production triage 2026-12-07)

Every event carries `rawEvidence.kind`; add it with any new emitter. An allow-list entry stays as narrow as these, and an error or an
unknown value fails toward alerting. Per-source maps are bounded (`src/watchers/bounded-map.ts`).

- Container: `/var/lib/docker/volumes/<name>/_data` is normal. Intended binds are normal only read-only: `claw-nginx` ->
  `/etc/letsencrypt`, `claw-log-shipper` -> `/var/lib/docker/containers`. A compose recreate name (`<12 hex>_claw-<service>`) is known
  only while `created`. `claw-crawler-ranges-refresh` (named by `infra/host/refresh-crawler-ranges.sh`) is expected only with a
  `node:*-alpine` image.
- Postgres `connection-spike` needs `WATCHDOG_POSTGRES_SPIKE_MIN_CONNECTIONS` (default 40) AND 2.5x the baseline, once per database per 6 h.
- Network: port 2224 is expected only while every public listener on it is `nydus-ex-api` (the hosting agent). A monitored service may
  reach port 443 of the hosts in `network/egress-hosts.config.ts` (only hosts its code calls; add one with the code that calls it).
  Addresses are the bounded union of DNS answers over 24 h; a host that does not resolve on this pass allows nothing.
- nginx: the spike threshold default is 600. An address with a 2xx on `/api/v1/admin` in the last 30 minutes stays `suspicious` for
  spike-plus-errors, never `confirmed-threat`.
- `probe-succeeded` (confirmed-threat): a secret path (`.env*`, `.git/`, `.aws/`, `.ssh/`, SSH keys, `wp-config.php`, `phpinfo.php`,
  `.sql`/`.bak`) answered 200 or 206. `/api/v1/` is excluded (user file names).
- `credential-attack-succeeded` (confirmed-threat): a 2xx on `POST /api/v1/auth/login` from an address with 5 failed logins or an
  attack signature in the last 15 minutes.

## Host collector, explorer and fail2ban (ADR-276)

- The network, container, host and fail2ban watchers read `docker.json`, `network.json`, `fail2ban.json`, `host.json` and
  `fail2ban-events.jsonl` from `WATCHDOG_HOST_COLLECTOR_DIR` (default `/host-collector`, read-only), written by the root
  `claw-watchdog-collector.service` (`infra/host/`). Never add the docker socket or a host tool to this container. A stale or missing
  snapshot is an idle reason (`host-collector-stale` / `host-collector-missing`), never "all fine".
- fail2ban acts, this service records: a ban or unban is an event (`fail2ban-ban` / `fail2ban-unban`, domain `network`) plus an actions
  row (`actionSource: 'fail2ban'`). It never bans on its own.
- Severity classes (low, medium, high, critical) are derived by `src/explorer/classify-severity.ts` and mirrored in
  `severity-expression.ts`; change both together, the parity test fails otherwise. Search is Mongo-powered (no Elasticsearch).
- Database watchers use read-only identities (`WATCHDOG_POSTGRES_URL`, `WATCHDOG_REDIS_URL`, `WATCHDOG_MONGO_TARGETS_URL`); the MCP
  watcher polls `WATCHDOG_MCP_FEED_URL` (plugin-service, metadata only). Heartbeat domains are twelve: the ten dashboard domains plus
  `fail2ban` and `host`.
- Admin-route exemption (`WATCHDOG_ADMIN_ROUTE_EXEMPT_PREFIXES`) applies to a 401 only, on a path-segment boundary, never to a path with
  dot segments, doubled or encoded slashes or backslashes.
- Text a user types reaches the logs and the database views the watchers read (sudo TTY, PWD and arguments, Postgres literals). The sudo parser takes the first `; COMMAND=`, searches the whole line for `/etc/sudoers` and flags a repeated `COMMAND=` or `; USER=` (`auth-sudo-ambiguous-line`, and it never narrows the sudoers and root-shell checks: every `COMMAND=` field is checked, and the evidence says `ambiguous`); the query shape redacts plain, `E''` (only when the E is a token of its own) and dollar-quoted strings and everything after an unclosed quote.
- The ssh and host login baselines fail toward alert: a baseline that cannot be loaded is empty (every new source alerts), never a first run that learns silently. Auth dedupe keys carry the command or target, and the failure counters evict expired and fewest-failure entries first and never an account one failure short of the threshold (the map is hard-capped at five times its size; among equals the youngest entry goes first, so a flood of fresh fake names loses to older real counters), so forged lines or a flood of fake usernames cannot silence or reset a real finding. Forged `logger -t sshd` lines can still pre-learn a source (the plain-text log has no trusted origin): a local-shell risk recorded in ADR-276.
- The Postgres client in `src/watchers/db-postgres/pg-wire.ts` speaks scram-sha-256 only: md5 and cleartext password methods are refused (CodeQL flagged the md5 hash), so a server must use `scram-sha-256` in `pg_hba.conf` (every ClawAI Postgres does). The fail2ban events tailer treats a changed file birth time like a changed inode, so a deleted and recreated file that reuses its inode is still read from the start.
