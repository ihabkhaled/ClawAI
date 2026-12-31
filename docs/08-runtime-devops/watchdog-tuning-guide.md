# Security Watchdog tuning guide

**What this is for:** every setting of the Security Watchdog, what it does and when to change it. Also how to add an allow-list entry without blinding a detector.

**Who reads it:** the operator who is getting too many or too few alerts, and a developer adding a service.

See also: [data flow](../03-architecture/watchdog-data-flow.md), [detector catalog](../04-backend/watchdog-detector-catalog.md), [infra notes](security-watchdog-infra.md).

## Before you change anything

- Values are read from the container environment. Change them in `docker/docker-compose.prod.services.yml` (and the dev file), then **recreate** the container. A restart alone does not reload them.
- A list is comma separated. Setting a list **replaces** the default list, except where the table says "adds to".
- `_MS` values are milliseconds.
- Raising a threshold hides things. Change one value at a time and write down why.
- "Default" is the value in the code. "Compose" notes where our compose files set something else.

## Core

| Variable                       | Default                  | Effect                                                              | When to change              |
| ------------------------------ | ------------------------ | ------------------------------------------------------------------- | --------------------------- |
| `WATCHDOG_MONGO_URI`           | none (required)          | Connection to the watchdog's own Mongo                              | New host or password        |
| `WATCHDOG_MONGO_DB`            | `claw_security_watchdog` | Database name                                                       | Never in normal use         |
| `WATCHDOG_MONGO_PASSWORD`      | none (infra)             | Password of the Mongo container, used by compose                    | Set once at install         |
| `WATCHDOG_LOG_LEVEL`           | `info`                   | Log detail of the service                                           | `debug` while investigating |
| `WATCHDOG_AUTO_ACTION_ENABLED` | off                      | Only the text `true` turns it on. The executor is not started today | Do not. It needs an ADR     |
| `WATCHDOG_HOST_COLLECTOR_DIR`  | `/host-collector`        | Where the host collector's snapshot files are read from             | The mount path changes      |

## Alerts, email and the admin API

| Variable                            | Default            | Effect                                                                                                      | When to change                         |
| ----------------------------------- | ------------------ | ----------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| `WATCHDOG_ALERT_DIGEST_INTERVAL_MS` | `86400000` (1 day) | How often low alerts are sent together. A served request goes within 5 minutes, at most once an hour        | The digest is too frequent or too slow |
| `WATCHDOG_QUIET_HOURS_UTC`          | unset              | Hours such as `22-07` (UTC) when the digest and weekly report wait. High alerts and served attacks still go | Nobody should be woken by low messages |
| `WATCHDOG_RENOTIFY_AFTER_MINUTES`   | `60`               | One reminder for a high alert still not acknowledged. `0` turns it off                                      | Reminders are too early or unwanted    |
| `WATCHDOG_WEBHOOK_URL`              | unset (off)        | Also POSTs every message to this URL. https and a public address only                                       | Adding a chat or paging tool           |
| `WATCHDOG_WEBHOOK_SECRET`           | unset              | Signs each webhook body (`x-claw-signature`, HMAC-SHA256)                                                   | The receiver can verify signatures     |
| `WATCHDOG_CAMPAIGN_WINDOW_MINUTES`  | `10` (1 to 1440)   | Quiet time after which a new attack run starts a new campaign alert                                         | One run is split, or two are merged    |
| `WATCHDOG_ALERTING_HTTP_PORT`       | `4100`             | Port of the service's HTTP server                                                                           | Port clash                             |
| `PUBLIC_SITE_URL`                   | `https://claw.ai`  | Base of the dashboard link in emails                                                                        | Always set it to the real site         |
| `JWT_SECRET`                        | none               | Verifies admin tokens. Unset: every admin call is refused                                                   | Platform-wide, shared                  |
| `AUTH_SERVICE_URL`                  | none               | Used to check the session and permission. Unset: refused                                                    | Platform-wide, shared                  |
| `INTER_SERVICE_AUTH_TOKEN`          | none               | Service-to-service secret, also used for the MCP feed                                                       | Platform-wide, shared                  |
| `CONTACT_EMAIL_ENABLED`             | off                | Must be `true` or no email is sent                                                                          | Turning email on                       |
| `CONTACT_EMAIL_PROVIDER`            | none               | Must be `smtp`                                                                                              | Turning email on                       |
| `CONTACT_SMTP_HOST`                 | none               | SMTP server                                                                                                 | Mail provider change                   |
| `CONTACT_SMTP_PORT`                 | `587`              | SMTP port                                                                                                   | Mail provider change                   |
| `CONTACT_SMTP_SECURE`               | off                | `true` uses TLS from the first byte                                                                         | Port 465                               |
| `CONTACT_SMTP_USER`                 | none               | SMTP user                                                                                                   | Mail provider change                   |
| `CONTACT_SMTP_PASS`                 | none               | SMTP password                                                                                               | Mail provider change                   |
| `CONTACT_EMAIL_FROM`                | none               | Sender address                                                                                              | Mail provider change                   |
| `CONTACT_EMAIL_TO`                  | none               | Who receives alerts                                                                                         | The on-call person changes             |

If neither email nor a webhook is configured, alerts are kept with status `stored`.

Immediate messages are limited to 20 an hour (a constant, not a setting); the rest go into one summary message an hour.

## Retention

| Variable                         | Default                                                                                  | Effect                                                                                                      | When to change                                                                                      |
| -------------------------------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `WATCHDOG_RETENTION_DAYS`        | `90`                                                                                     | Age at which records are archived and deleted; also the heartbeat history TTL and the alert backlog horizon | Owner decision is 90. What expires: [data flow](../03-architecture/watchdog-data-flow.md#retention) |
| `WATCHDOG_RETENTION_BATCH_SIZE`  | `500`                                                                                    | Records per archive file                                                                                    | A large backlog                                                                                     |
| `WATCHDOG_RETENTION_INTERVAL_MS` | `86400000` (24 h)                                                                        | How often the job runs                                                                                      | Rarely                                                                                              |
| `WATCHDOG_OFFSITE_ARCHIVE_PATH`  | `/var/lib/claw-security-watchdog/offsite-archive` (compose: `/var/lib/watchdog/archive`) | Where archives are written                                                                                  | Point it at a folder that is synced off the host                                                    |

## Self-protection

| Variable                                          | Default                                                                              | Effect                                               | When to change                     |
| ------------------------------------------------- | ------------------------------------------------------------------------------------ | ---------------------------------------------------- | ---------------------------------- |
| `WATCHDOG_SELF_PROTECTION_EXPECTED_WATCHERS`      | `log,network,container,db-postgres,db-redis-mongo,mcp,cert-vuln,nginx,fail2ban,host` | Watchers that must report, or they count as silenced | A watcher is added or removed      |
| `WATCHDOG_SELF_PROTECTION_MAX_WATCHER_SILENCE_MS` | `600000` (10 min)                                                                    | Silence longer than this raises `watchers-silenced`  | A watcher has a very long interval |
| `WATCHDOG_SELF_THROTTLE_HEARTBEAT_WINDOW_MS`      | `60000`                                                                              | Window of the heartbeat request limit                | An external monitor is refused     |
| `WATCHDOG_SELF_THROTTLE_HEARTBEAT_MAX_REQUESTS`   | `30`                                                                                 | Heartbeat calls allowed per window                   | An external monitor is refused     |
| `WATCHDOG_SELF_THROTTLE_ADMIN_WINDOW_MS`          | `60000`                                                                              | **No effect today**: the admin throttle is not wired | Not yet                            |
| `WATCHDOG_SELF_THROTTLE_ADMIN_MAX_REQUESTS`       | `120`                                                                                | **No effect today**                                  | Not yet                            |
| `WATCHDOG_SELF_FAIL2BAN_THRESHOLD`                | `5`                                                                                  | **No effect today**: the self-ban guard is not wired | Not yet                            |
| `WATCHDOG_SELF_FAIL2BAN_WINDOW_MS`                | `600000`                                                                             | **No effect today**                                  | Not yet                            |
| `WATCHDOG_SELF_FAIL2BAN_BAN_DURATION_MS`          | `3600000`                                                                            | **No effect today**                                  | Not yet                            |

## Self-test

The watchdog sends a harmless known-bad request through the real edge and checks it is refused and then seen in the log. A failure raises `monitoring-gap`.

| Variable                         | Default                                    | Effect                                                          | When to change                               |
| -------------------------------- | ------------------------------------------ | --------------------------------------------------------------- | -------------------------------------------- |
| `WATCHDOG_SELF_TEST_URL`         | unset (off); prod compose: `https://nginx` | Address of the edge inside the network, such as `https://nginx` | Turning the self-test on                     |
| `WATCHDOG_SELF_TEST_INTERVAL_MS` | `3600000` (1 h), at least `60000`          | How often it runs                                               | You want faster detection of a blind watcher |

## Address information

Offline files only. The watchdog never looks an address up on the internet.

| Variable                    | Default                                        | Effect                                                                                                            | When to change                     |
| --------------------------- | ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| `WATCHDOG_IP_DATABASE_FILE` | unset; compose: `/ip-data/ip2asn-combined.tsv` | File of address ranges (`start, end, AS number, country, description`), at most 128 MiB. Unset: no location shown | You downloaded or updated the file |
| `WATCHDOG_TOR_EXIT_FILE`    | unset; compose: `/ip-data/tor-exit.txt`        | One Tor exit address per line, at most 2 MiB. Used for the `tor-exit` tag                                         | Same                               |

## Log watcher

| Variable                                 | Default                                                                                     | Effect                                                                       | When to change                                   |
| ---------------------------------------- | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------ |
| `WATCHDOG_APP_LOG_PATHS`                 | empty                                                                                       | App log files to read                                                        | You want app error spikes                        |
| `WATCHDOG_NGINX_ACCESS_LOG_PATHS`        | `/var/log/nginx/access.log` (compose prod: `/var/log/claw-nginx/access.log`)                | Access logs. Also read by the nginx watcher                                  | The mount path changes                           |
| `WATCHDOG_NGINX_ERROR_LOG_PATHS`         | `/var/log/nginx/error.log` (compose prod: `/var/log/claw-nginx/access.log`)                 | Error logs. In prod this points at the access log file                       | The error log gets its own mount                 |
| `WATCHDOG_OS_AUTH_LOG_PATHS`             | `/var/log/auth.log` (compose prod: `/host-collector/auth.log`)                              | ssh, sudo, account and cron lines                                            | Another distribution or mount                    |
| `WATCHDOG_AUTH_FAILURE_BURST_THRESHOLD`  | `5`                                                                                         | Login failures from one source that raise an event                           | Real users trip it                               |
| `WATCHDOG_AUTH_FAILURE_BURST_WINDOW_MS`  | `60000`                                                                                     | Window for the count above                                                   | Slow guessing is missed: widen it                |
| `WATCHDOG_AUTH_ALLOWED_SSH_USERS`        | `ihabkhaled,deploy`                                                                         | A successful ssh login by anyone else is a confirmed threat                  | An operator account is added or removed          |
| `WATCHDOG_AUTH_ALLOWED_SUDO_USERS`       | same as the ssh list                                                                        | Users expected to use sudo or su                                             | A service account uses sudo                      |
| `WATCHDOG_AUTH_DEDUPE_WINDOW_MS`         | `600000`                                                                                    | One host-auth event per kind, user and source in this window                 | Too many repeats                                 |
| `WATCHDOG_AUTH_SUDO_FAILURE_THRESHOLD`   | `3`                                                                                         | Sudo password failures that raise an event                                   | An operator often mistypes                       |
| `WATCHDOG_AUTH_SUDO_FAILURE_WINDOW_MS`   | `300000`                                                                                    | Window for the count above                                                   | Rarely                                           |
| `WATCHDOG_AUTH_LEARN_WINDOW_MS`          | `3600000`                                                                                   | First start only: new ssh sources of allowed users are learned silently      | Shorten on an exposed host                       |
| `WATCHDOG_AUTH_MAX_KNOWN_SOURCES`        | `500`                                                                                       | Cap on remembered `user@source` pairs                                        | Many roaming operators                           |
| `WATCHDOG_ERROR_RATE_WINDOW_MS`          | `60000`                                                                                     | Short window for error spikes                                                | Rarely                                           |
| `WATCHDOG_ERROR_RATE_BASELINE_WINDOW_MS` | `600000`                                                                                    | Window the short one is compared with                                        | Traffic is very bursty                           |
| `WATCHDOG_ERROR_RATE_MIN_COUNT`          | `10`                                                                                        | Fewer errors than this are never a spike                                     | Noisy service                                    |
| `WATCHDOG_ERROR_RATE_MULTIPLIER`         | `3`                                                                                         | How far above baseline counts as a spike                                     | Noisy service                                    |
| `WATCHDOG_TAMPER_GAP_MS`                 | `900000` (15 min)                                                                           | A silent gap this long in a log is suspicious                                | A quiet host raises false gaps                   |
| `WATCHDOG_ADMIN_ROUTE_PREFIXES`          | `/api/v1/admin,/api/v1/users,/api/v1/audits,/api/v1/plugins/admin,/api/v1/highlights/admin` | Paths where a 401 or 403 is watched                                          | A new admin API: add it, keep the others         |
| `WATCHDOG_ADMIN_ROUTE_EXEMPT_PREFIXES`   | `/api/v1/users/me`                                                                          | A 401 under these is a signed-out browser, not an attack                     | A route every signed-in user owns                |
| `WATCHDOG_LOGIN_PATHS`                   | `/api/v1/auth/login`                                                                        | Paths a `POST` signs in on, comma separated. An empty list means the default | The sign-in route moves or a second one is added |
| `WATCHDOG_PATH_SWEEP_THRESHOLD`          | `20`                                                                                        | Different missing paths from one address that raise `path-sweep`             | Broken links trip it                             |
| `WATCHDOG_PATH_SWEEP_WINDOW_MS`          | `300000` (5 min)                                                                            | Window for the count above                                                   | Rarely                                           |
| `WATCHDOG_SLOW_SCAN_THRESHOLD`           | `5`                                                                                         | Different scanner paths that raise `slow-scan`                               | Too many low alerts                              |
| `WATCHDOG_SLOW_SCAN_WINDOW_MS`           | `86400000` (24 h)                                                                           | Window for the count above                                                   | Rarely                                           |
| `WATCHDOG_SLOW_SCAN_MIN_SPAN_MS`         | `3600000` (1 h)                                                                             | The paths must be spread over at least this long                             | Rarely                                           |
| `WATCHDOG_ATTACK_MEMORY_MS`              | `900000` (15 min)                                                                           | How long an address counts as having attacked recently                       | Attackers wait longer before using what they got |
| `WATCHDOG_LARGE_RESPONSE_BYTES`          | `1048576` (1 MiB)                                                                           | API response size that is reported after an attack                           | Normal downloads trip it                         |

## nginx watcher

| Variable                                           | Default                                                  | Effect                                                                                   | When to change                 |
| -------------------------------------------------- | -------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------ |
| `WATCHDOG_NGINX_CONTAINER_NAME`                    | `claw-nginx`                                             | Name shown in findings. Information only                                                 | The container is renamed       |
| `WATCHDOG_NGINX_COMMITTED_CONFIG_DIR`              | `/srv/clawai/infra/nginx`                                | Folder of the committed config                                                           | Deploy root moves              |
| `WATCHDOG_NGINX_COMMITTED_NGINX_CONF_PATH`         | `<committed dir>/nginx.conf`                             | Committed main config file                                                               | Non-standard file place        |
| `WATCHDOG_NGINX_COMMITTED_LOCATIONS_CONF_PATH`     | `<committed dir>/locations.conf`                         | Committed routes file                                                                    | Non-standard file place        |
| `WATCHDOG_NGINX_RUNNING_CONFIG_DIR`                | unset                                                    | Folder of the config nginx serves. Unset: drift not checked                              | Setting up drift detection     |
| `WATCHDOG_NGINX_RUNNING_NGINX_CONF_PATH`           | `<running dir>/nginx.conf`                               | Running main config. Compose sets it to the committed path, so no difference can be seen | A real running copy is mounted |
| `WATCHDOG_NGINX_RUNNING_LOCATIONS_CONF_PATH`       | `<running dir>/locations.conf`                           | Running routes file. Same note                                                           | Same                           |
| `WATCHDOG_NGINX_CONFIG_DRIFT_DEBOUNCE_MS`          | `2000`                                                   | Minimum time between drift checks                                                        | Rarely                         |
| `WATCHDOG_NGINX_CONFIG_DRIFT_CONFIRM_AFTER_CHECKS` | `2`                                                      | Drift seen this many times becomes a confirmed threat                                    | Deploys are slow and raise it  |
| `WATCHDOG_NGINX_TRAFFIC_CHECK_INTERVAL_MS`         | `30000`                                                  | How often new access lines are evaluated                                                 | Rarely                         |
| `WATCHDOG_NGINX_TRAFFIC_WINDOW_MS`                 | `60000`                                                  | Window for per-address counts                                                            | Rarely                         |
| `WATCHDOG_NGINX_TRAFFIC_BASELINE_WINDOW_MS`        | `600000`                                                 | Window used as that address's normal rate                                                | Rarely                         |
| `WATCHDOG_NGINX_TRAFFIC_SPIKE_ABSOLUTE_THRESHOLD`  | `600`                                                    | Requests per window before a spike is possible                                           | Real users or monitors trip it |
| `WATCHDOG_NGINX_TRAFFIC_SPIKE_MULTIPLIER`          | `5`                                                      | Must also be this many times the address's own baseline                                  | Same                           |
| `WATCHDOG_NGINX_ERROR_RATE_MIN_COUNT`              | `20`                                                     | Requests needed before the error ratio is judged                                         | Noise from small clients       |
| `WATCHDOG_NGINX_ERROR_RATE_THRESHOLD_RATIO`        | `0.5`                                                    | Share of 4xx and 5xx that is an anomaly                                                  | Noise                          |
| `WATCHDOG_NGINX_INTERNAL_ONLY_PATH_PREFIXES`       | `/api/v1/internal/,/api/v1/llamacpp/internal/`           | Paths that must answer 404 at the edge                                                   | A new internal prefix: add it  |
| `WATCHDOG_NGINX_TLS_CERT_PATH`                     | `/etc/nginx/certs/claw.crt` (compose: `/certs/claw.crt`) | Certificate file to check                                                                | The mount path changes         |
| `WATCHDOG_NGINX_TLS_EXPIRY_WARNING_DAYS`           | `14`                                                     | Warn this many days before expiry                                                        | You want more notice           |
| `WATCHDOG_NGINX_TLS_CHECK_INTERVAL_MS`             | `21600000` (6 h)                                         | How often the file is checked                                                            | Rarely                         |

## Network watcher

| Variable                                | Default                                                                                                                                                                              | Effect                                            | When to change                                       |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------- | ---------------------------------------------------- |
| `WATCHDOG_NETWORK_INTERVAL_MS`          | `30000`                                                                                                                                                                              | How often ports, bans and outbound are checked    | Rarely                                               |
| `WATCHDOG_NETWORK_BAN_SPIKE_THRESHOLD`  | `10`                                                                                                                                                                                 | New bans since the last check that are a spike    | Constant background scanning                         |
| `WATCHDOG_NETWORK_MONITORED_CONTAINERS` | `claw-chat-service`, `claw-routing-service`, `claw-memory-service`, `claw-file-service`, `claw-audit-service`, `claw-ollama-service`, `claw-client-logs-service`, `highlight-worker` | Containers whose outbound connections are checked | A new internal-only service: add it, keep the others |

## Container watcher

The five `EXTRA` lists **add to** the built-in lists.

| Variable                                    | Default         | Effect                                                                           | When to change                    |
| ------------------------------------------- | --------------- | -------------------------------------------------------------------------------- | --------------------------------- |
| `WATCHDOG_CONTAINER_INTERVAL_MS`            | `20000`         | How often the docker snapshot is read                                            | Rarely                            |
| `WATCHDOG_EXTRA_KNOWN_CONTAINERS`           | empty (adds to) | Services that are expected to run                                                | A new service not yet in the code |
| `WATCHDOG_EXTRA_ROOT_ALLOWED_CONTAINERS`    | empty (adds to) | Backend services allowed to run as root                                          | Only with a written reason        |
| `WATCHDOG_EXTRA_PRIVILEGED_CONTAINERS`      | empty           | Services allowed to be privileged                                                | Avoid. This is full host access   |
| `WATCHDOG_EXTRA_HOST_NETWORK_CONTAINERS`    | empty           | Services allowed on the host network                                             | Avoid                             |
| `WATCHDOG_EXTRA_SENSITIVE_MOUNT_CONTAINERS` | empty           | Services whose dangerous mounts are all ignored, **including the docker socket** | Avoid. Prefer a narrow code entry |
| `WATCHDOG_EXPECTED_BACKEND_IMAGE_PREFIXES`  | `claw`          | Our images must start with one of these                                          | The image names change            |
| `WATCHDOG_CONTAINER_CRASH_LOOP_THRESHOLD`   | `3`             | Restarts that count as a crash loop                                              | A service restarts by design      |
| `WATCHDOG_CONTAINER_CRASH_LOOP_WINDOW_MS`   | `300000`        | Window for the count above                                                       | Rarely                            |
| `WATCHDOG_CONTAINER_MISSING_SNAPSHOTS`      | `3`             | Snapshots without a container before it is missing                               | Deploys raise false "missing"     |

## Host watcher

| Variable                            | Default | Effect                                                | When to change              |
| ----------------------------------- | ------- | ----------------------------------------------------- | --------------------------- |
| `WATCHDOG_HOST_INTERVAL_MS`         | `30000` | How often the host snapshot is read                   | Rarely                      |
| `WATCHDOG_HOST_DISK_MEDIUM_PERCENT` | `85`    | Disk use that raises a medium finding                 | Small or large disk         |
| `WATCHDOG_HOST_DISK_HIGH_PERCENT`   | `95`    | Disk use that raises a high finding                   | Same                        |
| `WATCHDOG_HOST_MEMORY_PERCENT`      | `90`    | Memory use that raises a finding                      | The host normally runs full |
| `WATCHDOG_HOST_LOAD_PER_CPU`        | `2`     | 5-minute load above CPU count times this is a finding | Heavy builds on the host    |
| `WATCHDOG_HOST_MAX_LOGIN_SOURCES`   | `500`   | Cap on remembered logins                              | Many operators              |

A snapshot older than 2 minutes makes the watcher idle, not "all fine". That limit is fixed in code.

## fail2ban watcher

| Variable                                     | Default | Effect                                               | When to change      |
| -------------------------------------------- | ------- | ---------------------------------------------------- | ------------------- |
| `WATCHDOG_FAIL2BAN_INTERVAL_MS`              | `5000`  | How often the events file is read                    | Rarely              |
| `WATCHDOG_FAIL2BAN_MAX_INDIVIDUAL_PER_POLL`  | `25`    | Bans recorded one by one; the rest are summarised    | During a flood      |
| `WATCHDOG_FAIL2BAN_SSHD_FAILURES_SUSPICIOUS` | `10`    | An sshd ban after this many failures is `suspicious` | Too many low alerts |

## Postgres watcher

| Variable                                       | Default          | Effect                                                              | When to change                  |
| ---------------------------------------------- | ---------------- | ------------------------------------------------------------------- | ------------------------------- |
| `WATCHDOG_POSTGRES_URL`                        | empty (idle)     | Comma list of `postgres://` URLs of the read-only role              | Turning the watcher on          |
| `WATCHDOG_POSTGRES_SPIKE_MIN_CONNECTIONS`      | `40`             | A connection spike needs this many AND 2.5 times the baseline       | Normal pools exceed it          |
| `WATCHDOG_POSTGRES_LONG_QUERY_MS`              | `300000` (5 min) | A query running longer is reported                                  | Known long jobs                 |
| `WATCHDOG_POSTGRES_ROW_LEVEL_FLAGGING_ENABLED` | off              | Also flags that a query touched a sensitive-looking table or column | Only by deliberate owner choice |

## Redis and Mongo watcher

| Variable                                      | Default                                                                                                                           | Effect                                              | When to change                       |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- | ------------------------------------ |
| `WATCHDOG_REDIS_URL`                          | empty (idle)                                                                                                                      | URL of the Redis monitoring user                    | Turning it on                        |
| `WATCHDOG_MONGO_TARGETS_URL`                  | empty (idle)                                                                                                                      | Comma list of Mongo monitoring URLs                 | Turning it on                        |
| `WATCHDOG_DB_POLL_INTERVAL_MS`                | `15000`                                                                                                                           | How often both are polled                           | Rarely                               |
| `WATCHDOG_REDIS_RISKY_COMMANDS`               | `CONFIG,FLUSHALL,FLUSHDB,SHUTDOWN,DEBUG,MONITOR,SCRIPT,MODULE,REPLICAOF,SLAVEOF,CLUSTER,SAVE,BGSAVE,BGREWRITEAOF,SWAPDB,ACL,KEYS` | Commands that raise a finding                       | Your app uses one of them on purpose |
| `WATCHDOG_REDIS_INTERNAL_CLIENT_PREFIXES`     | `127.0.0.1,::1,172.,10.`                                                                                                          | Client addresses that are expected                  | Another internal network             |
| `WATCHDOG_REDIS_UNAUTH_BURST_THRESHOLD`       | `3`                                                                                                                               | Unauthenticated tries that raise a finding          | Rarely                               |
| `WATCHDOG_REDIS_UNAUTH_BURST_WINDOW_MS`       | `60000`                                                                                                                           | Window for the count above                          | Rarely                               |
| `WATCHDOG_REDIS_MEMORY_SPIKE_MULTIPLIER`      | `3`                                                                                                                               | Memory growth between polls that is a spike         | Large legitimate imports             |
| `WATCHDOG_REDIS_MEMORY_SPIKE_MIN_BYTES`       | `52428800` (50 MiB)                                                                                                               | Smaller growth is ignored                           | Same                                 |
| `WATCHDOG_REDIS_KEYCOUNT_SPIKE_MULTIPLIER`    | `3`                                                                                                                               | Key count growth that is a spike                    | Same                                 |
| `WATCHDOG_REDIS_KEYCOUNT_SPIKE_MIN_COUNT`     | `10000`                                                                                                                           | Smaller growth is ignored                           | Same                                 |
| `WATCHDOG_MONGO_ADMIN_DB_NAMES`               | `admin,config,local`                                                                                                              | Databases treated as admin databases                | Rarely                               |
| `WATCHDOG_MONGO_INTERNAL_CLIENT_PREFIXES`     | `127.0.0.1,::1,172.,10.`                                                                                                          | Expected admin-database clients                     | Another internal network             |
| `WATCHDOG_MONGO_AUTH_FAILURE_BURST_THRESHOLD` | `5`                                                                                                                               | Auth failures that raise a finding                  | Rarely                               |
| `WATCHDOG_MONGO_AUTH_FAILURE_BURST_WINDOW_MS` | `60000`                                                                                                                           | Window for the count above                          | Rarely                               |
| `WATCHDOG_MONGO_BULK_OP_DOC_THRESHOLD`        | `10000`                                                                                                                           | One operation touching this many documents is large | Known batch jobs                     |

## Metric alerts

| Variable                  | Default                                      | Effect                                                                        | When to change             |
| ------------------------- | -------------------------------------------- | ----------------------------------------------------------------------------- | -------------------------- |
| `WATCHDOG_PROMETHEUS_URL` | unset (idle; compose sets `prometheus:9090`) | Firing Prometheus alerts are read here and mailed; empty turns forwarding off | Prometheus moves or is off |

## MCP watcher

| Variable                                    | Default                       | Effect                                                       | When to change                |
| ------------------------------------------- | ----------------------------- | ------------------------------------------------------------ | ----------------------------- |
| `WATCHDOG_MCP_FEED_URL`                     | unset (idle; compose sets it) | plugin-service activity feed                                 | The service address changes   |
| `WATCHDOG_MCP_POLL_INTERVAL_MS`             | `5000`                        | How often the feed is read                                   | Rarely                        |
| `WATCHDOG_MCP_FEED_TIMEOUT_MS`              | `5000`                        | Request timeout                                              | Slow host                     |
| `WATCHDOG_MCP_FEED_MAX_BYTES`               | `2097152`                     | A larger answer is refused                                   | Rarely                        |
| `WATCHDOG_MCP_FEED_PAGE_SIZE`               | `200`                         | Rows per request                                             | Rarely                        |
| `WATCHDOG_MCP_FEED_MAX_PAGES`               | `5`                           | Requests per poll                                            | A backlog drains too slowly   |
| `WATCHDOG_MCP_FEED_LOOKBACK_MS`             | `600000`                      | How far back the first read looks                            | Rarely                        |
| `WATCHDOG_MCP_PROBING_FAILURE_THRESHOLD`    | `5`                           | Failed connections that are probing; twice this is confirmed | A flaky server trips it       |
| `WATCHDOG_MCP_PROBING_WINDOW_MS`            | `60000`                       | Window for the count above                                   | Rarely                        |
| `WATCHDOG_MCP_EXTRA_BLOCKED_HOSTS`          | empty                         | More host names to treat as unexpected                       | You learn of a bad host       |
| `WATCHDOG_MCP_SPIKE_THRESHOLD`              | `60`                          | Tool calls per server or user per window                     | Heavy legitimate use          |
| `WATCHDOG_MCP_SPIKE_WINDOW_MS`              | `60000`                       | Window for the count above                                   | Rarely                        |
| `WATCHDOG_MCP_DENIED_BURST_THRESHOLD`       | `10`                          | Denied or failed calls per window                            | A broken integration trips it |
| `WATCHDOG_MCP_DENIED_BURST_WINDOW_MS`       | `60000`                       | Window for the count above                                   | Rarely                        |
| `WATCHDOG_MCP_REGISTRATION_BURST_THRESHOLD` | `3`                           | Servers registered by one user per window                    | Onboarding sessions           |
| `WATCHDOG_MCP_REGISTRATION_WINDOW_MS`       | `600000`                      | Window for the count above                                   | Rarely                        |

## Certificate and vulnerability watcher

| Variable                                 | Default                      | Effect                                                 | When to change    |
| ---------------------------------------- | ---------------------------- | ------------------------------------------------------ | ----------------- |
| `WATCHDOG_MONITORED_DOMAINS`             | empty (compose prod sets it) | Domains whose TLS expiry is checked                    | A domain is added |
| `WATCHDOG_CERT_CHECK_INTERVAL_MS`        | `21600000` (6 h)             | How often certificates are checked                     | Rarely            |
| `WATCHDOG_VULN_SCAN_INTERVAL_MS`         | `86400000` (24 h)            | How often dependencies are scanned                     | Rarely            |
| `WATCHDOG_EXPLOIT_CORRELATION_WINDOW_MS` | `3600000`                    | A new vulnerability is matched with events this recent | Rarely            |

## Allow-lists in code

These are not environment variables. They change only through a code change with a test.

| What it allows                        | File (under `apps/claw-security-watchdog/src/watchers/`)   | How narrow it is                           |
| ------------------------------------- | ---------------------------------------------------------- | ------------------------------------------ |
| A service that should be running      | `container/known-services.ts`                              | Exact compose service name                 |
| A read-only host bind                 | `container/detectors.ts` (`INTENDED_READ_ONLY_BINDS`)      | One service, one path, read-only only      |
| A public port                         | `network/expected-ports.config.ts` (`EXPECTED_OPEN_PORTS`) | The port number                            |
| A public port held by one process     | `network/expected-ports.config.ts` (`PROCESS_BOUND_PORTS`) | Port plus process name                     |
| A service that may reach the internet | `network/allowed-egress.config.ts`                         | The whole container: use rarely            |
| One service calling named hosts       | `network/egress-hosts.config.ts`                           | One container, listed hosts, port 443 only |

## Adding an allow-list entry safely

1. **Prove it is normal.** Find the code or compose line that causes it. If you cannot, do not allow it.
2. **Pick the narrowest tool.** One host for one service beats opening the whole service. A read-only bind for one service beats `WATCHDOG_EXTRA_SENSITIVE_MOUNT_CONTAINERS`.
3. **Never match loosely.** No wildcards, no "starts with" on names an attacker can choose.
4. **Keep failing toward an alert.** An unreadable owner, an unresolved host or an unknown value must still alert.
5. **Write a test for both sides:** the allowed case is quiet, and the near miss (other service, other path, read-write, other port) still alerts.
6. **Say why in a comment** next to the entry, with the date.
7. **Ship it with the change that needs it.** A new service goes into `known-services.ts` in the same change as its compose entry.

An allow-list only a person with access to the code or the server config can change is safe. Never build one from data a visitor can write.
