# Watchdog host collector

Why: the `claw-security-watchdog` container has no `docker`, `ss`, `fail2ban-client`, journal or `/var/log/fail2ban.log`, so its network,
host and fail2ban watchers could only say "host tools are not available here" (`host-collector-missing`). A small root service on the
host now writes snapshots into a directory the container mounts read-only. Run steps: [runbook](../11-runbooks/runbook-watchdog-host-collector.md).

## Pieces

| Piece                                                               | Path                                                                                                    |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Collector (Python 3 standard library, the host already has python3) | `infra/host/claw-watchdog-collector.py`                                                                 |
| systemd unit (root, hardened)                                       | `infra/host/claw-watchdog-collector.service`                                                            |
| Idempotent installer and `--check`                                  | `infra/host/install-watchdog-collector.sh`                                                              |
| Fixture tests                                                       | `infra/host/test_claw_watchdog_collector.py`                                                            |
| Host directory / container mount                                    | `/var/lib/claw-watchdog-host` -> `/host-collector:ro` (`docker/docker-compose.{prod,dev}.services.yml`) |
| Readers                                                             | `src/watchers/network/` (network.json, fail2ban.json), `src/watchers/fail2ban/` (fail2ban-events.jsonl) |
| Sign-in log reader                                                  | `src/watchers/log/` (auth.log)                                                                          |

## Files (every JSON has `collectedAt` and `collectorVersion`; atomic tmp + rename; every 15 s)

`docker.json`, `network.json`, `fail2ban.json`, `host.json` (shapes below), `fail2ban-events.jsonl`
(append-only `{ts,jail,action,ip,failures?}`, rotated at 10 MB to `.1`), `collector.json` (`{errors:{part:reason}}`, for humans).
Extras beyond the contract, all additive: `network.json` `outbound[]` rows from a container carry `container` (read from
`/proc/<pid>/net/tcp`, no exec into the container); `fail2ban-events.jsonl` ban rows carry `failures` (count of `Found` lines the
collector saw for that jail and address); `collector-error.json` appears only when the docker config directory check fails.

## The sign-in log copy

`auth.log` holds new lines of the host's `/var/log/auth.log`. The container used to mount that file itself; a single-file
mount follows the file, not the name, so after a logrotate the watchdog saw no ssh or sudo line until the container was
recreated. Mounting all of `/var/log` is not an option (rules/75 item 4: other logs there can hold secrets).

- Copied every 15 s, whole lines only, at most 16 MiB a pass; the first run starts at the END of the log. The offset is in
  `.auth-state.json`, so a collector restart loses and repeats nothing.
- A rotated source is finished from `auth.log.1` before the new file is read, and stays in use while the new one is empty.
- A source emptied in place empties the copy for one pass, so the watchdog's truncation (tamper) check still fires.
- The copy is `0640`, owner root, group = the source's group (`adm`): the same readers as the original. The unit has
  `SupplementaryGroups=adm` for that, with no extra capability. It rotates by rename at 10 MB (one old file).
- Every good pass refreshes its mtime. A copy older than 120 s makes the log watcher idle `host-collector-stale` and
  raises `log-input-lost` once; a copy never written is `input-missing:os-auth`. A source that cannot be read is the
  `auth-log` entry in `collector.json`.

## Behaviour that matters

- Read-only toward the host: `docker ps/inspect`, `ss`, `fail2ban-client status`, `df`, `systemctl --failed`, `who`, `/proc`, the fail2ban log, the sign-in log.
- A part that fails is NOT written: its old file ages past 120 s and the watcher says `host-collector-stale`. It never writes an empty
  "all fine" file. The reason is in the journal and `collector.json`.
- fail2ban log offsets live in `.collector-state.json`; first start reads from the END of the log (no backfill, no replay of old bans);
  logrotate (new inode) drains `fail2ban.log.1` first. `Found` lines are counted, not written; `restore` lines (fail2ban restart) are written
  but the watchdog ignores them.
- Subprocesses: absolute binary paths from fixed root-owned directories, fixed `PATH`, no inherited environment, `docker` with
  `DOCKER_HOST=unix:///var/run/docker.sock` and a root-owned `0700` `DOCKER_CONFIG` (`/var/lib/claw-watchdog-host/.docker`) that is verified
  (uid 0, not group/other writable, not a symlink) before every cycle; otherwise docker is skipped and `collector-error.json` is written.
- Unit hardening: `NoNewPrivileges`, `PrivateTmp`, `ProtectSystem=strict` with the output directory as the only writable path, `ProtectHome`,
  kernel/cgroup/clock protections, `MemoryDenyWriteExecute`, address families limited to unix/inet/netlink, capability bound
  `CAP_SYS_PTRACE CAP_DAC_READ_SEARCH CAP_DAC_OVERRIDE`, `MemoryMax=256M`.

## What the dashboard shows

Each fail2ban ban/unban is a watchdog event (domain `network`, source = the IP, `rawEvidence.kind` `fail2ban-ban` / `fail2ban-unban`) and a
`watchdog_actions` row (`actionSource: 'fail2ban'`, status `executed`, `dryRun: false`, target = the IP, justification "Executed by fail2ban on
the host; the watchdog only recorded it"). The watchdog never bans anything. Stored severity: `suspicious` for a `recidive` ban and for an
sshd ban with >= 10 counted failures (`WATCHDOG_FAIL2BAN_SSHD_FAILURES_SUSPICIOUS`), else `info`. A burst is capped at 25 individual
events and rows per jail and action per 5 s poll (`WATCHDOG_FAIL2BAN_MAX_INDIVIDUAL_PER_POLL`); the rest is one `fail2ban-ban-burst`
event and row with a count and 20 sample addresses.

## Env (watchdog container)

`WATCHDOG_HOST_COLLECTOR_DIR` (default `/host-collector`), `WATCHDOG_FAIL2BAN_INTERVAL_MS` (5000), `WATCHDOG_FAIL2BAN_MAX_INDIVIDUAL_PER_POLL`,
`WATCHDOG_FAIL2BAN_SSHD_FAILURES_SUSPICIOUS`. Collector: `CLAW_WATCHDOG_HOST_DIR` (default `/var/lib/claw-watchdog-host`).

## File shapes (the contract between the collector and the watchers)

A file older than 120 s is stale: the reading watcher goes idle with reason `host-collector-stale` and never reports "all fine"; a
missing directory or file is `host-collector-missing`; an unparseable file is `input-unreadable:<file>`.

- `docker.json`: `{containers:[{id,name,image,state,status,health,restartCount,oomKilled,exitCode,startedAt,privileged,networkMode,user,ports:[],mounts:[{source,destination,rw}]}]}`
- `network.json`: `{listening:[{proto,localAddress,port,process}], establishedCount, outbound:[{remoteAddress,remotePort,process}]}`
- `fail2ban.json`: `{jails:[{name,currentlyFailed,totalFailed,currentlyBanned,totalBanned,bannedIPs:[]}]}`
- `host.json`: `{disk:[{mount,usedPercent}], memory:{usedPercent}, load:[1m,5m,15m], cpuCount, failedUnits:[], rebootRequired, securityUpdates, uptimeSeconds, loggedInUsers:[{user,from}]}`
- `fail2ban-events.jsonl`: one JSON per line `{ts,jail,action:'ban'|'unban'|'found'|'restore',ip,failures?}`.

## What the dashboard shows for a ban

Each ban or unban is a watchdog event (domain `network`, source = the IP, kind `fail2ban-ban` or `fail2ban-unban`) and a row in
"Recent actions" (source `fail2ban`, target = the IP, outcome succeeded). The watchdog never bans: fail2ban acts, the watchdog records.

The same events drive the **Banned** badge on the dashboard's top attackers (the latest record for the address is a
ban) and the ban history on the address page. Without the collector every address reads "Not banned".
Severity: a ban is low; a ban in `recidive`, or of an IP with 10 or more failures, is medium.
