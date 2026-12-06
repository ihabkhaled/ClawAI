# Watchdog container and host watchers

The security watchdog has no docker socket. A root collector on the host writes JSON snapshots to
`/var/lib/claw-watchdog-host/`, mounted read-only in the watchdog at `WATCHDOG_HOST_COLLECTOR_DIR`
(default `/host-collector`). The `container` watcher reads `docker.json`; the `host` watcher reads
`host.json`. File formats: `.clawai-lab/watchdog-v2/CONTRACT.md`.

## Never "all fine" while blind

Each poll reads the file first. Result, as watcher status:

| File state                                   | Watcher status                         |
| -------------------------------------------- | -------------------------------------- |
| fresh (`collectedAt` within 120 s)           | active, detectors run                  |
| older than 120 s                             | idle, reason `host-collector-stale`    |
| missing (or directory missing)               | idle, reason `host-collector-missing`  |
| not JSON, no valid `collectedAt`, over 8 MiB | idle, reason `input-unreadable:<file>` |

The same `collectedAt` read twice is evaluated once (restart and missing-container counters never
double count).

## Container watcher (`src/watchers/container`)

Events: domain `container`, source = container name, `rawEvidence.kind` = the finding kind.

| Kind                   | Severity         | Trigger                                                                                                |
| ---------------------- | ---------------- | ------------------------------------------------------------------------------------------------------ |
| `unknown-container`    | confirmed-threat | service not on the known list                                                                          |
| `privileged-container` | confirmed-threat | `privileged` and service not allowed                                                                   |
| `docker-socket-mount`  | confirmed-threat | a mount whose source ends in `docker.sock`                                                             |
| `host-root-mount`      | confirmed-threat | a mount of `/`                                                                                         |
| `sensitive-mount`      | suspicious       | `/etc`, `/root`, `/proc`, `/sys`, `/boot`, `/dev`, docker data dir                                     |
| `host-network`         | suspicious       | `networkMode` is `host`                                                                                |
| `root-process`         | suspicious       | our backend service as root, not on the root-allowed list                                              |
| `unexpected-image`     | suspicious       | backend image repository does not start with `claw`                                                    |
| `crash-loop`           | suspicious       | `restartCount` grew by 3 within 5 minutes between snapshots                                            |
| `oom-killed`           | suspicious       | `oomKilled`                                                                                            |
| `unhealthy`            | suspicious       | `health` is `unhealthy`                                                                                |
| `not-running`          | suspicious       | known container `exited` with non-zero code, `dead` or `paused` (clean exit 0 = one-shot job, ignored) |
| `container-missing`    | suspicious       | known container absent from 3 consecutive new snapshots                                                |

A sustained finding is reported once and again only after it cleared. CPU/memory spike detection
was removed: `docker.json` carries no usage figures.

Env: `WATCHDOG_CONTAINER_INTERVAL_MS` (20000), `WATCHDOG_EXTRA_KNOWN_CONTAINERS`,
`WATCHDOG_EXTRA_ROOT_ALLOWED_CONTAINERS`, `WATCHDOG_EXTRA_PRIVILEGED_CONTAINERS`,
`WATCHDOG_EXTRA_HOST_NETWORK_CONTAINERS`, `WATCHDOG_EXTRA_SENSITIVE_MOUNT_CONTAINERS`,
`WATCHDOG_EXPECTED_BACKEND_IMAGE_PREFIXES` (`claw`), `WATCHDOG_CONTAINER_CRASH_LOOP_THRESHOLD` (3),
`WATCHDOG_CONTAINER_CRASH_LOOP_WINDOW_MS` (300000), `WATCHDOG_CONTAINER_MISSING_SNAPSHOTS` (3).

## Host watcher (`src/watchers/host`)

`WatchdogDomain` has no `host` member, so host events use domain `container`, source `host`,
`rawEvidence.kind` starting `host-` and `rawEvidence.level` (`low|medium|high`) as the intended class.
The heartbeat row is named `host`.

| Kind                    | Severity (level)                                             | Trigger                                                   |
| ----------------------- | ------------------------------------------------------------ | --------------------------------------------------------- |
| `host-disk-high`        | suspicious (medium) at 85 %, confirmed-threat (high) at 95 % | per mount                                                 |
| `host-memory-high`      | suspicious (medium)                                          | memory used >= 90 %                                       |
| `host-load-high`        | suspicious (medium)                                          | 5-minute load > `cpuCount * 2`                            |
| `host-failed-units`     | suspicious (medium)                                          | any failed systemd unit (re-reports when the set changes) |
| `host-reboot-required`  | info (low)                                                   | `rebootRequired`                                          |
| `host-security-updates` | info (low)                                                   | `securityUpdates > 0`                                     |
| `host-ssh-login`        | suspicious (medium)                                          | "ssh login from X as Y": a `user@source` not seen before  |

Login baseline: a set of `user@source` keys, capped at `WATCHDOG_HOST_MAX_LOGIN_SOURCES` (500, oldest
dropped), persisted in the `watchdog_findings` collection (`watcher: host`, `kind: ssh-login-baseline`).
On the very first run (nothing stored) the current logins are learned silently; if Mongo is down the
baseline is kept in memory and a warning is logged.

Env: `WATCHDOG_HOST_INTERVAL_MS` (30000), `WATCHDOG_HOST_DISK_MEDIUM_PERCENT` (85),
`WATCHDOG_HOST_DISK_HIGH_PERCENT` (95), `WATCHDOG_HOST_MEMORY_PERCENT` (90),
`WATCHDOG_HOST_LOAD_PER_CPU` (2).

## Wiring the lead owns

- `WatcherIdleReason` (`self-protection/watcher-reporter.ts`) lacks `host-collector-stale`; the reader
  casts it in one place (`HOST_COLLECTOR_STALE`).
- `self-protection/__tests__/watchers-report-status.test.ts` still builds `ContainerWatcher` with the
  removed `inspector` dependency.
- A `host` entry in `WATCHER_DOMAINS` / expected watchers, and a `host` dashboard domain if wanted.
